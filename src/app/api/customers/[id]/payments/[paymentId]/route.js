import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/db';
import { ObjectId } from 'mongodb';
import { authenticateRequest } from '@/lib/serverAuth';

function roundMoney(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export async function PATCH(request, { params }) {
  try {
    // Only admin can mark cheques cleared or bounced
    const { user, errorResponse } = await authenticateRequest(request, ['admin']);
    if (errorResponse) return errorResponse;

    const { id, paymentId } = await params;
    if (!ObjectId.isValid(id) || !ObjectId.isValid(paymentId)) {
      return NextResponse.json({ error: 'Invalid customer or payment ID' }, { status: 400 });
    }

    const body = await request.json();
    const action = body?.action;
    if (action !== 'clear' && action !== 'bounce') {
      return NextResponse.json({ error: 'Action must be "clear" or "bounce"' }, { status: 400 });
    }

    const customerOid = new ObjectId(id);
    const paymentOid = new ObjectId(paymentId);
    const now = new Date();
    const todayStr = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    const customersCollection = await getCollection('customers');
    const paymentsCollection = await getCollection('customerPayments');

    const customer = await customersCollection.findOne({ _id: customerOid });
    if (!customer) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    if (action === 'bounce') {
      const bounceReason = typeof body.bounceReason === 'string' ? body.bounceReason.trim() : '';
      const updatedPayment = await paymentsCollection.findOneAndUpdate(
        { _id: paymentOid, customerId: customerOid, status: 'pending', paymentMode: 'Cheque' },
        {
          $set: {
            status: 'bounced',
            bounceReason,
            bouncedDate: todayStr,
            bouncedBy: user?.username || '',
            updatedAt: now,
          },
        },
        { returnDocument: 'after' }
      );

      if (!updatedPayment) {
        return NextResponse.json({ error: 'Pending cheque not found or already processed' }, { status: 409 });
      }

      return NextResponse.json({ payment: updatedPayment, customer });
    }

    // action === 'clear'
    const clearedDate = typeof body.clearedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.clearedDate.trim())
      ? body.clearedDate.trim()
      : todayStr;

    // Atomic state transition prevents double deduction if clicked twice
    const lockedPayment = await paymentsCollection.findOneAndUpdate(
      { _id: paymentOid, customerId: customerOid, status: 'pending', paymentMode: 'Cheque' },
      {
        $set: {
          status: 'cleared',
          clearedDate,
          clearedBy: user?.username || '',
          updatedAt: now,
        },
      },
      { returnDocument: 'after' }
    );

    if (!lockedPayment) {
      return NextResponse.json({ error: 'Pending cheque not found or already processed' }, { status: 409 });
    }

    const previousBalance = roundMoney(customer.currentBalance || 0);
    const updatedBalance = roundMoney(previousBalance - roundMoney(lockedPayment.amount));

    let updatedCustomer;
    try {
      updatedCustomer = await customersCollection.findOneAndUpdate(
        { _id: customerOid },
        { $set: { currentBalance: updatedBalance, updatedAt: now } },
        { returnDocument: 'after' }
      );

      const finalizedPayment = await paymentsCollection.findOneAndUpdate(
        { _id: paymentOid },
        { $set: { previousBalance, newBalance: updatedBalance, updatedAt: new Date() } },
        { returnDocument: 'after' }
      );

      return NextResponse.json({ payment: finalizedPayment, customer: updatedCustomer });
    } catch (err) {
      // Roll back payment status if balance update fails
      await paymentsCollection.updateOne(
        { _id: paymentOid },
        { $set: { status: 'pending', clearedDate: null, clearedBy: '', updatedAt: new Date() } }
      );
      throw err;
    }
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(request, { params }) {
  try {
    // Only admin can delete payment entries
    const { errorResponse } = await authenticateRequest(request, ['admin']);
    if (errorResponse) return errorResponse;

    const { id, paymentId } = await params;
    if (!ObjectId.isValid(id) || !ObjectId.isValid(paymentId)) {
      return NextResponse.json({ error: 'Invalid customer or payment ID' }, { status: 400 });
    }

    const customerOid = new ObjectId(id);
    const paymentOid = new ObjectId(paymentId);

    const customersCollection = await getCollection('customers');
    const paymentsCollection = await getCollection('customerPayments');

    const customer = await customersCollection.findOne({ _id: customerOid });
    if (!customer) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    // Atomic delete prevents double balance reversal
    const deletedPayment = await paymentsCollection.findOneAndDelete({
      _id: paymentOid,
      customerId: customerOid,
    });

    if (!deletedPayment) {
      return NextResponse.json({ error: 'Payment entry not found' }, { status: 404 });
    }

    const status = deletedPayment.status || 'cleared';
    let updatedCustomer = customer;
    let balanceReversed = false;

    if (status === 'cleared') {
      const amount = roundMoney(deletedPayment.amount);
      const nextBalance = roundMoney((Number(customer.currentBalance) || 0) + amount);
      try {
        updatedCustomer = await customersCollection.findOneAndUpdate(
          { _id: customerOid },
          { $set: { currentBalance: nextBalance, updatedAt: new Date() } },
          { returnDocument: 'after' }
        );
        balanceReversed = true;
      } catch (err) {
        // Restore deleted payment if balance update fails
        await paymentsCollection.insertOne(deletedPayment);
        throw err;
      }
    }

    return NextResponse.json({
      success: true,
      deletedPayment,
      balanceReversed,
      customer: updatedCustomer,
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
