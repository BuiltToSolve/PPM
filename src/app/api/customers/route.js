import { NextResponse } from 'next/server';
import { getCollection, ensureIndexes } from '@/lib/db';
import { authenticateRequest } from '@/lib/serverAuth';

export async function GET(request) {
  try {
    ensureIndexes().catch(() => {});
    const { searchParams } = new URL(request.url);
    const onlyInactive = searchParams.get('status') === 'inactive';

    const collection = await getCollection('customers');
    const paymentsCollection = await getCollection('customerPayments');

    if (onlyInactive) {
      const inactive = await collection.find({ active: false }).sort({ updatedAt: -1, name: 1 }).toArray();
      const targetIds = inactive
        .map((c) => c.mergedInto)
        .filter(Boolean);
      const targets = targetIds.length > 0
        ? await collection.find({ _id: { $in: targetIds } }, { projection: { name: 1 } }).toArray()
        : [];
      const targetMap = new Map(targets.map((t) => [String(t._id), t.name]));

      const enrichedInactive = inactive.map((c) => ({
        ...c,
        mergedIntoName: c.mergedInto ? (targetMap.get(String(c.mergedInto)) || null) : null,
      }));
      return NextResponse.json(enrichedInactive);
    }

    const [customers, pendingAgg] = await Promise.all([
      collection.find({ active: { $ne: false } }).sort({ name: 1 }).toArray(),
      paymentsCollection.aggregate([
        { $match: { status: 'pending', paymentMode: 'Cheque' } },
        {
          $group: {
            _id: '$customerId',
            pendingChequeAmount: { $sum: '$amount' },
            pendingChequeCount: { $sum: 1 },
          },
        },
      ]).toArray(),
    ]);

    const pendingMap = new Map(pendingAgg.map((p) => [String(p._id), p]));
    const enriched = customers.map((c) => {
      const pending = pendingMap.get(String(c._id));
      return {
        ...c,
        pendingChequeAmount: pending ? Math.round((Number(pending.pendingChequeAmount) || 0) * 100) / 100 : 0,
        pendingChequeCount: pending ? pending.pendingChequeCount : 0,
      };
    });

    return NextResponse.json(enriched);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const { errorResponse } = await authenticateRequest(request, ['admin', 'manager']);
    if (errorResponse) return errorResponse;

    const body = await request.json();
    const { name, phone = '', vehicleNumber = '' } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: 'Customer name is required' }, { status: 400 });
    }

    const collection = await getCollection('customers');
    const existing = await collection.findOne({ name: name.trim() });
    if (existing && existing.active !== false) {
      return NextResponse.json({ error: 'Customer with this name already exists' }, { status: 400 });
    }

    const newCustomer = {
      name: name.trim(),
      phone: phone.trim(),
      vehicleNumber: vehicleNumber.trim().toUpperCase(),
      currentBalance: 0,
      active: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const result = await collection.insertOne(newCustomer);
    return NextResponse.json({ ...newCustomer, _id: result.insertedId }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
