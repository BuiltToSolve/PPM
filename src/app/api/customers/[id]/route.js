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

      const previousBalance = Math.round((Number(customer.currentBalance) || 0) * 100) / 100;
      const updatedBalance = Math.round(Math.max(0, previousBalance - payment) * 100) / 100;
      const now = new Date();
      const paymentDate = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

      // Update customer balance first, then log transaction in customerPayments collection
      const updated = await collection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: { currentBalance: updatedBalance, updatedAt: now } },
        { returnDocument: 'after' }
      );

      if (!updated) {
        return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
      }

      const paymentsCollection = await getCollection('customerPayments');
      try {
        await paymentsCollection.insertOne({
          customerId: new ObjectId(id),
          customerName: customer.name,
          amount: payment,
          previousBalance,
          newBalance: updatedBalance,
          paymentMode: typeof body.paymentMode === 'string' && body.paymentMode.trim() ? body.paymentMode.trim() : 'Cash',
          notes: typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : 'Khata payment',
          date: paymentDate,
          recordedBy: user?.username || '',
          createdAt: now,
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
    const updateData = { updatedAt: new Date() };
    if (body.name) updateData.name = body.name.trim();
    if (body.phone !== undefined) updateData.phone = body.phone.trim();
    if (body.vehicleNumber !== undefined) updateData.vehicleNumber = body.vehicleNumber.trim().toUpperCase();
    if (body.creditLimit !== undefined) updateData.creditLimit = parseFloat(body.creditLimit) || 0;
    if (body.currentBalance !== undefined) updateData.currentBalance = parseFloat(body.currentBalance) || 0;

    const result = await collection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: updateData },
      { returnDocument: 'after' }
    );

    if (!result) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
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

    if ((customer.currentBalance || 0) > 0) {
      return NextResponse.json(
        { error: `Cannot delete customer: Outstanding balance of ₹${customer.currentBalance.toLocaleString('en-IN')} must be cleared first.` },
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
