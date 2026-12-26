import { NextResponse } from 'next/server';
import { getCollection, ensureIndexes } from '@/lib/db';
import { ObjectId } from 'mongodb';
import { authenticateRequest } from '@/lib/serverAuth';
import { operatorSalarySchema } from '@/lib/validations';
import { calculateSalaryBreakdown, computeNextAdvanceBalance, roundMoney } from '@/lib/operatorFinance';

export async function GET(request, { params }) {
  try {
    const { errorResponse } = await authenticateRequest(request, ['admin', 'manager', 'viewer']);
    if (errorResponse) return errorResponse;

    ensureIndexes().catch(() => {});

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid operator ID' }, { status: 400 });
    }

    const salaryCol = await getCollection('operatorSalaryPayments');
    const salaries = await salaryCol
      .find({ operatorId: new ObjectId(id) })
      .sort({ month: -1, createdAt: -1 })
      .toArray();

    return NextResponse.json(salaries);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request, { params }) {
  try {
    const { user, errorResponse } = await authenticateRequest(request, ['admin']);
    if (errorResponse) return errorResponse;

    ensureIndexes().catch(() => {});

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid operator ID' }, { status: 400 });
    }

    const rawBody = await request.json();
    const parseResult = operatorSalarySchema.safeParse(rawBody);
    if (!parseResult.success) {
      const firstError = parseResult.error.errors[0];
      return NextResponse.json(
        { error: `${firstError.path.join('.')}: ${firstError.message}` },
        { status: 400 }
      );
    }

    const data = parseResult.data;
    const now = new Date();
    const paymentDate = data.paymentDate || now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const oid = new ObjectId(id);

    const [operatorsCol, salaryCol, ledgerCol, expensesCol] = await Promise.all([
      getCollection('operators'),
      getCollection('operatorSalaryPayments'),
      getCollection('operatorLedger'),
      getCollection('expenses'),
    ]);

    const operator = await operatorsCol.findOne({ _id: oid, deleted: { $ne: true } });
    if (!operator) {
      return NextResponse.json({ error: 'Operator not found' }, { status: 404 });
    }

    const breakdown = calculateSalaryBreakdown({
      month: data.month,
      baseSalary: data.baseSalary,
      workingDays: data.workingDays,
      totalDaysInMonth: data.totalDaysInMonth,
      bonus: data.bonus,
      advanceDeducted: data.advanceDeducted,
      shortageDeducted: data.shortageDeducted,
    });

    if (breakdown.netPaid < 0) {
      return NextResponse.json(
        { error: `Deductions exceed earned salary (net payable: ₹${breakdown.netPaid}). Reduce advance/shortage deduction.` },
        { status: 400 }
      );
    }

    const salaryDoc = {
      operatorId: oid,
      operatorName: operator.name,
      ...breakdown,
      paymentMode: data.paymentMode,
      paymentDate,
      notes: data.notes || `${data.month} salary`,
      recordedBy: user?.username || '',
      createdAt: now,
    };

    const insertRes = await salaryCol.insertOne(salaryDoc);
    const salaryPaymentId = insertRes.insertedId;

    let updatedOperator = operator;
    if (breakdown.advanceDeducted > 0) {
      const prevBal = roundMoney(operator.advanceBalance || 0);
      const nextBal = computeNextAdvanceBalance(prevBal, 'salary_adjustment', breakdown.advanceDeducted);

      await ledgerCol.insertOne({
        operatorId: oid,
        operatorName: operator.name,
        type: 'salary_adjustment',
        amount: breakdown.advanceDeducted,
        direction: 'credit',
        paymentMode: 'Salary Deduction',
        date: paymentDate,
        month: data.month,
        previousBalance: prevBal,
        newBalance: nextBal,
        sourceSaleId: null,
        salaryPaymentId,
        notes: `Adjusted from ${data.month} salary`,
        recordedBy: user?.username || '',
        createdAt: now,
      });

      updatedOperator = await operatorsCol.findOneAndUpdate(
        { _id: oid },
        { $set: { advanceBalance: nextBal, updatedAt: now } },
        { returnDocument: 'after' }
      );
    }

    // Automatically log net salary paid in expenses for Profit & Loss
    if (data.recordExpense && breakdown.netPaid > 0) {
      await expensesCol.insertOne({
        date: paymentDate,
        category: 'Salary',
        description: `Salary - ${operator.name} (${data.month})${breakdown.advanceDeducted > 0 ? ` [Adv adj: ₹${breakdown.advanceDeducted}]` : ''}`,
        amount: breakdown.netPaid,
        salaryPaymentId,
        operatorId: oid,
        recordedBy: user?.username || '',
        createdAt: now,
        updatedAt: now,
      });
    }

    return NextResponse.json(
      { salary: { ...salaryDoc, _id: salaryPaymentId }, operator: updatedOperator },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
