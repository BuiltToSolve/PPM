import { NextResponse } from 'next/server';
import { getCollection, ensureIndexes } from '@/lib/db';
import { ObjectId } from 'mongodb';
import { authenticateRequest } from '@/lib/serverAuth';
import { operatorAdvanceSchema } from '@/lib/validations';
import { computeNextAdvanceBalance, roundMoney } from '@/lib/operatorFinance';

export async function POST(request, { params }) {
  try {
    const { user, errorResponse } = await authenticateRequest(request, ['admin', 'manager']);
    if (errorResponse) return errorResponse;

    ensureIndexes().catch(() => {});

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid operator ID' }, { status: 400 });
    }

    const rawBody = await request.json();
    const parseResult = operatorAdvanceSchema.safeParse(rawBody);
    if (!parseResult.success) {
      const firstError = parseResult.error.errors[0];
      return NextResponse.json(
        { error: `${firstError.path.join('.')}: ${firstError.message}` },
        { status: 400 }
      );
    }

    const { type, amount, paymentMode, notes } = parseResult.data;
    const now = new Date();
    const date = parseResult.data.date || now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const month = date.slice(0, 7);
    const oid = new ObjectId(id);

    const operatorsCol = await getCollection('operators');
    const ledgerCol = await getCollection('operatorLedger');

    const operator = await operatorsCol.findOne({ _id: oid, deleted: { $ne: true } });
    if (!operator) {
      return NextResponse.json({ error: 'Operator not found' }, { status: 404 });
    }

    const prevBalance = roundMoney(operator.advanceBalance || 0);
    const nextBalance = computeNextAdvanceBalance(prevBalance, type, amount);
    const direction = type === 'advance_given' ? 'debit' : 'credit';

    const entry = {
      operatorId: oid,
      operatorName: operator.name,
      type,
      amount: roundMoney(amount),
      direction,
      paymentMode,
      date,
      month,
      previousBalance: prevBalance,
      newBalance: nextBalance,
      sourceSaleId: null,
      salaryPaymentId: null,
      notes: notes || (type === 'advance_given' ? 'Cash advance' : 'Advance repayment'),
      recordedBy: user?.username || '',
      createdAt: now,
    };

    const insertRes = await ledgerCol.insertOne(entry);

    const updatedOperator = await operatorsCol.findOneAndUpdate(
      { _id: oid },
      { $set: { advanceBalance: nextBalance, updatedAt: now } },
      { returnDocument: 'after' }
    );

    return NextResponse.json(
      { entry: { ...entry, _id: insertRes.insertedId }, operator: updatedOperator },
      { status: 201 }
    );
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
