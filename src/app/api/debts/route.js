import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/db';

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') || 'all';
    const clientName = searchParams.get('clientName')?.trim() || '';

    const collection = await getCollection('dailySales');

    let query = { debtAmount: { $gt: 0 } };
    if (status === 'unsettled') {
      query.debtSettled = { $ne: true };
    } else if (status === 'settled') {
      query.debtSettled = true;
    }

    if (clientName) {
      const nameRegex = new RegExp(`^\\s*${escapeRegex(clientName)}\\s*$`, 'i');
      if (status === 'unsettled') {
        query.debtEntries = {
          $elemMatch: { clientName: nameRegex, settled: { $ne: true } },
        };
      } else if (status === 'settled') {
        query.debtEntries = {
          $elemMatch: { clientName: nameRegex, settled: true },
        };
      } else {
        query['debtEntries.clientName'] = nameRegex;
      }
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
