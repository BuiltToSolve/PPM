import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/db';
import { ObjectId } from 'mongodb';
import { authenticateRequest } from '@/lib/serverAuth';

export async function PUT(request, { params }) {
  try {
    const { errorResponse } = await authenticateRequest(request, ['admin']);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const body = await request.json();
    const { rate, purchaseRate } = body;

    if (rate === undefined) {
      return NextResponse.json({ error: 'Rate is required' }, { status: 400 });
    }

    const updateFields = { rate: parseFloat(rate), updatedAt: new Date() };
    if (purchaseRate !== undefined && purchaseRate !== '') {
      updateFields.purchaseRate = Math.max(0, parseFloat(purchaseRate) || 0);
    }

    const collection = await getCollection('fuelRates');
    const result = await collection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: updateFields },
      { returnDocument: 'after' }
    );

    if (!result) {
      return NextResponse.json({ error: 'Fuel rate not found' }, { status: 404 });
    }

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
