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
      return NextResponse.json({ error: 'Invalid customer ID' }, { status: 400 });
    }

    const paymentsCollection = await getCollection('customerPayments');
    const payments = await paymentsCollection
      .find({ customerId: new ObjectId(id) })
      .sort({ createdAt: -1 })
      .toArray();

    return NextResponse.json(payments);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
