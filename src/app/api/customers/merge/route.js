import { NextResponse } from 'next/server';
import { getCollection, ensureIndexes } from '@/lib/db';
import { ObjectId } from 'mongodb';
import { authenticateRequest } from '@/lib/serverAuth';

function roundMoney(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function POST(request) {
  try {
    const { user, errorResponse } = await authenticateRequest(request, ['admin']);
    if (errorResponse) return errorResponse;

    ensureIndexes().catch(() => {});

    const body = await request.json();
    const rawIds = Array.isArray(body?.sourceCustomerIds) ? body.sourceCustomerIds : [];
    const uniqueIds = [...new Set(rawIds.map((id) => String(id).trim()).filter(Boolean))];
    const targetName = typeof body?.targetName === 'string' ? body.targetName.trim().replace(/\s+/g, ' ') : '';

    if (uniqueIds.length < 2) {
      return NextResponse.json({ error: 'Select at least 2 customers to merge' }, { status: 400 });
    }
    if (!uniqueIds.every((id) => ObjectId.isValid(id))) {
      return NextResponse.json({ error: 'Invalid customer ID in merge list' }, { status: 400 });
    }
    if (!targetName) {
      return NextResponse.json({ error: 'Target customer name is required' }, { status: 400 });
    }

    const sourceOids = uniqueIds.map((id) => new ObjectId(id));
    const customersCol = await getCollection('customers');
    const salesCol = await getCollection('dailySales');
    const paymentsCol = await getCollection('customerPayments');

    const sources = await customersCol
      .find({ _id: { $in: sourceOids }, active: { $ne: false } })
      .toArray();

    if (sources.length !== uniqueIds.length) {
      return NextResponse.json(
        { error: 'One or more selected customers were not found or are already deactivated' },
        { status: 400 }
      );
    }

    // Ensure targetName does not collide with another active customer outside the merge set
    const collision = await customersCol.findOne({
      _id: { $nin: sourceOids },
      active: { $ne: false },
      name: new RegExp(`^\\s*${escapeRegex(targetName)}\\s*$`, 'i'),
    });
    if (collision) {
      return NextResponse.json(
        { error: `Another active customer named "${collision.name}" already exists. Include it in the merge or choose another name.` },
        { status: 409 }
      );
    }

    // Pick primary survivor record (highest absolute balance, fallback first)
    const sortedSources = [...sources].sort(
      (a, b) => Math.abs(Number(b.currentBalance) || 0) - Math.abs(Number(a.currentBalance) || 0)
    );
    const primary = sortedSources[0];
    const targetId = primary._id;
    const mergedDocs = sortedSources.slice(1);
    const mergedIds = mergedDocs.map((d) => d._id);

    const mergedBalance = roundMoney(
      sources.reduce((sum, c) => sum + (Number(c.currentBalance) || 0), 0)
    );
    const finalPhone = typeof body.phone === 'string' && body.phone.trim()
      ? body.phone.trim()
      : (sources.find((c) => c.phone && c.phone.trim())?.phone || '');
    const finalVehicle = typeof body.vehicleNumber === 'string' && body.vehicleNumber.trim()
      ? body.vehicleNumber.trim().toUpperCase()
      : (sources.find((c) => c.vehicleNumber && c.vehicleNumber.trim())?.vehicleNumber || '');

    const now = new Date();

    // 1. Update dailySales.debtEntries[] for mergedIds (reassign ObjectId + preserve originalClientName)
    let debtEntriesUpdated = 0;
    const salesWithEntries = await salesCol
      .find({ 'debtEntries.customerId': { $in: sourceOids } })
      .toArray();

    for (const sale of salesWithEntries) {
      let changed = false;
      const nextEntries = sale.debtEntries.map((e) => {
        if (e.entityType !== 'customer' || !e.customerId) return e;
        const cid = String(e.customerId);
        if (!uniqueIds.includes(cid)) return e;

        const isReassigned = cid !== String(targetId);
        const nameChanged = e.clientName !== targetName;
        if (!isReassigned && !nameChanged) return e;

        changed = true;
        debtEntriesUpdated++;
        const next = {
          ...e,
          customerId: targetId,
          clientName: targetName,
        };
        if (!next.originalClientName && nameChanged) {
          next.originalClientName = e.clientName;
        }
        return next;
      });

      if (changed) {
        await salesCol.updateOne(
          { _id: sale._id },
          { $set: { debtEntries: nextEntries, updatedAt: now } }
        );
      }
    }

    // 2. Reassign customerPayments from mergedIds to targetId (keeping mergedFromCustomerId audit)
    const payResReassign = await paymentsCol.updateMany(
      { customerId: { $in: mergedIds } },
      [
        {
          $set: {
            mergedFromCustomerId: '$customerId',
            customerId: targetId,
            customerName: targetName,
            updatedAt: now,
          },
        },
      ]
    );

    await paymentsCol.updateMany(
      { customerId: targetId },
      { $set: { customerName: targetName, updatedAt: now } }
    );

    // 3. Update primary survivor customer
    const existingMergedFrom = Array.isArray(primary.mergedFromIds) ? primary.mergedFromIds : [];
    const updatedPrimary = await customersCol.findOneAndUpdate(
      { _id: targetId },
      {
        $set: {
          name: targetName,
          phone: finalPhone,
          vehicleNumber: finalVehicle,
          currentBalance: mergedBalance,
          mergedFromIds: [...existingMergedFrom, ...mergedIds],
          updatedAt: now,
        },
      },
      { returnDocument: 'after' }
    );

    // 4. Soft-deactivate merged duplicates (zero data loss, full audit trail)
    await customersCol.updateMany(
      { _id: { $in: mergedIds } },
      {
        $set: {
          active: false,
          currentBalance: 0,
          mergedInto: targetId,
          mergedBy: user?.username || '',
          mergedAt: now,
          updatedAt: now,
        },
      }
    );

    return NextResponse.json({
      customer: updatedPrimary,
      mergedCount: mergedIds.length,
      debtEntriesUpdated,
      paymentsMoved: payResReassign.modifiedCount || 0,
      mergedBalance,
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
