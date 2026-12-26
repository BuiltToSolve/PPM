import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/db';
import { ObjectId } from 'mongodb';

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') || 'all';
    const clientName = searchParams.get('clientName')?.trim() || '';
    const operatorId = searchParams.get('operatorId')?.trim() || '';
    const customerId = searchParams.get('customerId')?.trim() || '';
    const entityType = searchParams.get('entityType')?.trim() || '';

    const collection = await getCollection('dailySales');

    const query = { debtAmount: { $gt: 0 } };
    if (status === 'unsettled') {
      query.debtSettled = { $ne: true };
    } else if (status === 'settled') {
      query.debtSettled = true;
    }

    const elemMatch = {};
    if (status === 'unsettled') elemMatch.settled = { $ne: true };
    if (status === 'settled') elemMatch.settled = true;

    if (entityType === 'operator' || entityType === 'customer') {
      elemMatch.entityType = entityType;
    }

    if (operatorId && ObjectId.isValid(operatorId)) {
      elemMatch.operatorId = new ObjectId(operatorId);
    } else if (customerId && ObjectId.isValid(customerId)) {
      elemMatch.customerId = new ObjectId(customerId);
    } else if (clientName) {
      elemMatch.clientName = new RegExp(`^\\s*${escapeRegex(clientName)}\\s*$`, 'i');
    }

    if (Object.keys(elemMatch).length > 0 && (operatorId || customerId || clientName || entityType)) {
      query.debtEntries = { $elemMatch: elemMatch };
    }

    const debts = await collection
      .find(query)
      .sort({ date: -1, createdAt: -1 })
      .toArray();

    return NextResponse.json(debts);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
