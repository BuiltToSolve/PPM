import { NextResponse } from 'next/server';
import { getCollection, ensureIndexes } from '@/lib/db';
import { ObjectId } from 'mongodb';
import { authenticateRequest } from '@/lib/serverAuth';

export async function GET(request, { params }) {
  try {
    const { errorResponse } = await authenticateRequest(request, ['admin', 'manager', 'viewer']);
    if (errorResponse) return errorResponse;

    ensureIndexes().catch(() => {});

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid operator ID' }, { status: 400 });
    }

    const oid = new ObjectId(id);
    const [operatorsCol, ledgerCol, salaryCol] = await Promise.all([
      getCollection('operators'),
      getCollection('operatorLedger'),
      getCollection('operatorSalaryPayments'),
    ]);

    const operator = await operatorsCol.findOne({ _id: oid, deleted: { $ne: true } });
    if (!operator) {
      return NextResponse.json({ error: 'Operator not found' }, { status: 404 });
    }

    const [ledger, salaries] = await Promise.all([
      ledgerCol.find({ operatorId: oid }).sort({ date: -1, createdAt: -1 }).toArray(),
      salaryCol.find({ operatorId: oid }).sort({ month: -1, createdAt: -1 }).toArray(),
    ]);

    return NextResponse.json({
      operator,
      ledger,
      salaries,
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
