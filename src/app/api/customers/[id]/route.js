import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/db';
import { ObjectId } from 'mongodb';
import { authenticateRequest } from '@/lib/serverAuth';

export async function PUT(request, { params }) {
  try {
    const { user, errorResponse } = await authenticateRequest(request, ['admin', 'manager']);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid customer ID' }, { status: 400 });
    }
    const body = await request.json();
    const collection = await getCollection('customers');

    // Case 1: Recording a payment received against customer's khata
    if (body.paymentAmount !== undefined) {
      const payment = Math.round((parseFloat(body.paymentAmount) || 0) * 100) / 100;
      if (payment <= 0) {
        return NextResponse.json({ error: 'Payment amount must be greater than zero' }, { status: 400 });
      }

      const customer = await collection.findOne({ _id: new ObjectId(id) });
      if (!customer) {
        return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
      }

      const paymentMode = typeof body.paymentMode === 'string' && body.paymentMode.trim() ? body.paymentMode.trim() : 'Cash';
      const now = new Date();
      const paymentDate = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const paymentsCollection = await getCollection('customerPayments');

      // Cheque payments stay pending until admin marks them cleared in the bank
      if (paymentMode === 'Cheque') {
        const chequeNumber = typeof body.chequeNumber === 'string' ? body.chequeNumber.trim().toUpperCase() : '';
        const bankName = typeof body.bankName === 'string' ? body.bankName.trim() : '';
        const chequeDate = typeof body.chequeDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.chequeDate.trim())
          ? body.chequeDate.trim()
          : paymentDate;

        // Global unique cheque number across all customers (excludes bounced cheques)
        if (chequeNumber) {
          const dupCheque = await paymentsCollection.findOne({
            paymentMode: 'Cheque',
            chequeNumber,
            status: { $in: ['pending', 'cleared'] },
          });
          if (dupCheque) {
            return NextResponse.json(
              { error: `Cheque #${chequeNumber} is already recorded under "${dupCheque.customerName}" (status: ${dupCheque.status}).` },
              { status: 409 }
            );
          }
        }

        const chequeDoc = {
          customerId: new ObjectId(id),
          customerName: customer.name,
          amount: payment,
          previousBalance: null,
          newBalance: null,
          paymentMode: 'Cheque',
          status: 'pending',
          chequeNumber,
          bankName,
          chequeDate,
          clearedDate: null,
          bounceReason: '',
          notes: typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : 'Pending cheque payment',
          date: paymentDate,
          recordedBy: user?.username || '',
          createdAt: now,
          updatedAt: now,
        };

        try {
          const insertRes = await paymentsCollection.insertOne(chequeDoc);
          return NextResponse.json({
            ...customer,
            pendingChequeRecorded: true,
            payment: { ...chequeDoc, _id: insertRes.insertedId },
          });
        } catch (insertErr) {
          if (insertErr?.code === 11000) {
            return NextResponse.json(
              { error: `Cheque #${chequeNumber} is already recorded in the system.` },
              { status: 409 }
            );
          }
          throw insertErr;
        }
      }

      const previousBalance = Math.round((Number(customer.currentBalance) || 0) * 100) / 100;
      const updatedBalance = Math.round((previousBalance - payment) * 100) / 100;

      // Update customer balance first, then log transaction in customerPayments collection
      const updated = await collection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: { currentBalance: updatedBalance, updatedAt: now } },
        { returnDocument: 'after' }
      );

      if (!updated) {
        return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
      }

      try {
        await paymentsCollection.insertOne({
          customerId: new ObjectId(id),
          customerName: customer.name,
          amount: payment,
          previousBalance,
          newBalance: updatedBalance,
          paymentMode,
          status: 'cleared',
          notes: typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : 'Khata payment',
          date: paymentDate,
          recordedBy: user?.username || '',
          createdAt: now,
          updatedAt: now,
        });
      } catch (insertErr) {
        // Roll back customer balance if payment ledger insert fails
        await collection.updateOne(
          { _id: new ObjectId(id) },
          { $set: { currentBalance: previousBalance, updatedAt: new Date() } }
        );
        throw insertErr;
      }

      return NextResponse.json(updated);
    }

    // Case 2: General update of customer information
    const existingCustomer = await collection.findOne({ _id: new ObjectId(id) });
    if (!existingCustomer) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    const updateData = { updatedAt: new Date() };
    let renamedTo = null;
    if (body.name !== undefined) {
      const nextName = String(body.name).trim();
      if (!nextName) {
        return NextResponse.json({ error: 'Customer name cannot be empty' }, { status: 400 });
      }
      if (nextName !== existingCustomer.name) {
        if (user.role !== 'admin') {
          return NextResponse.json({ error: 'Only admins can edit customer names' }, { status: 403 });
        }
        const escaped = nextName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const duplicate = await collection.findOne({
          _id: { $ne: new ObjectId(id) },
          active: { $ne: false },
          name: new RegExp(`^\\s*${escaped}\\s*$`, 'i'),
        });
        if (duplicate) {
          return NextResponse.json({ error: 'Another active customer with this name already exists' }, { status: 400 });
        }
        updateData.name = nextName;
        renamedTo = nextName;
      }
    }
    if (body.phone !== undefined) updateData.phone = body.phone.trim();
    if (body.vehicleNumber !== undefined) updateData.vehicleNumber = body.vehicleNumber.trim().toUpperCase();
    if (body.currentBalance !== undefined) updateData.currentBalance = parseFloat(body.currentBalance) || 0;

    const result = await collection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: updateData },
      { returnDocument: 'after' }
    );

    if (!result) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    // Keep linked display snapshots in sync when an admin renames a customer
    if (renamedTo) {
      const oid = new ObjectId(id);
      try {
        const salesCollection = await getCollection('dailySales');
        await salesCollection.updateMany(
          { 'debtEntries.customerId': oid },
          { $set: { 'debtEntries.$[elem].clientName': renamedTo } },
          { arrayFilters: [{ 'elem.customerId': oid }] }
        );
        const paymentsCollection = await getCollection('customerPayments');
        await paymentsCollection.updateMany(
          { customerId: oid },
          { $set: { customerName: renamedTo } }
        );
      } catch (syncErr) {
        console.error('Error syncing renamed customer snapshots:', syncErr);
      }
    }

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  try {
    const { errorResponse } = await authenticateRequest(request, ['admin']);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const collection = await getCollection('customers');

    // 1. Check if customer exists and balance is fully cleared (0)
    const customer = await collection.findOne({ _id: new ObjectId(id) });
    if (!customer) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    if ((customer.currentBalance || 0) !== 0) {
      return NextResponse.json(
        { error: `Cannot delete customer: Account balance of ₹${Math.abs(customer.currentBalance).toLocaleString('en-IN')} must be cleared to ₹0 first.` },
        { status: 400 }
      );
    }

    const paymentsCollection = await getCollection('customerPayments');
    const pendingCheques = await paymentsCollection.countDocuments({
      customerId: new ObjectId(id),
      paymentMode: 'Cheque',
      status: 'pending',
    });
    if (pendingCheques > 0) {
      return NextResponse.json(
        { error: `Cannot delete customer: ${pendingCheques} pending cheque(s) must be marked cleared or bounced first.` },
        { status: 400 }
      );
    }

    // 2. Soft delete - mark as inactive (safely preserves all sales, debts, and transaction history)
    await collection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: { active: false, updatedAt: new Date() } },
      { returnDocument: 'after' }
    );

    return NextResponse.json({ success: true, message: 'Customer deactivated successfully' });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
