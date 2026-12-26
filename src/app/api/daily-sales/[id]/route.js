import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/db';
import { ObjectId } from 'mongodb';
import { authenticateRequest } from '@/lib/serverAuth';
import {
  toObjectIdOrNull,
  resolveDebtEntry,
  applyCustomerBalanceDeltas,
} from '@/lib/debtLinking';

export async function PUT(request, { params }) {
  try {
    const { user, errorResponse } = await authenticateRequest(request, ['admin', 'manager']);
    if (errorResponse) return errorResponse;

    const { id } = await params;
    const body = await request.json();

    const isDebtOnlyAction = (body.debtSettled !== undefined || body.settleDebtEntryIndex !== undefined) && Object.keys(body).length <= 2;
    if (!isDebtOnlyAction && user.role === 'manager') {
      return NextResponse.json({ error: 'Managers cannot edit sales details' }, { status: 403 });
    }

    const collection = await getCollection('dailySales');
    const customersCollection = await getCollection('customers');

    const updateData = { ...body, updatedAt: new Date() };
    delete updateData._id;
    if (updateData.pumpNumber !== undefined && updateData.pumpNumber !== '') {
      updateData.pumpNumber = parseInt(updateData.pumpNumber, 10);
    }
    if (updateData.operatorId !== undefined) {
      const parsedOpId = toObjectIdOrNull(updateData.operatorId);
      if (parsedOpId) updateData.operatorId = parsedOpId;
    }

    // Handle debt settle action
    if (body.debtSettled !== undefined && Object.keys(body).length <= 2) {
      const existingSale = await collection.findOne({ _id: new ObjectId(id) });
      if (!existingSale) {
        return NextResponse.json({ error: 'Sale entry not found' }, { status: 404 });
      }

      const oldEntries = existingSale.debtEntries || [];
      const oldSettled = Boolean(existingSale.debtSettled);
      const setUpdates = { debtSettled: body.debtSettled, updatedAt: new Date() };
      let newEntries = oldEntries;

      if (body.debtSettled === true && oldEntries.length > 0) {
        newEntries = oldEntries.map(e => ({ ...e, settled: true }));
        setUpdates.debtEntries = newEntries;
      } else if (body.debtSettled === false && oldEntries.length > 0) {
        newEntries = oldEntries;
      }

      const result = await collection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: setUpdates },
        { returnDocument: 'after' }
      );

      if (!result) {
        return NextResponse.json({ error: 'Sale entry not found' }, { status: 404 });
      }

      try {
        await applyCustomerBalanceDeltas(
          customersCollection,
          oldEntries,
          oldSettled,
          newEntries,
          Boolean(body.debtSettled)
        );
      } catch (err) {
        console.error('Error syncing customer balance on settle:', err);
      }

      return NextResponse.json(result);
    }

    // Handle individual debt entry settlement
    if (body.settleDebtEntryIndex !== undefined && Object.keys(body).length <= 2) {
      const sale = await collection.findOne({ _id: new ObjectId(id) });
      if (!sale) return NextResponse.json({ error: 'Sale not found' }, { status: 404 });

      const oldEntries = (sale.debtEntries || []).map(e => ({ ...e }));
      const oldSettled = Boolean(sale.debtSettled);

      if (sale.debtEntries && sale.debtEntries[body.settleDebtEntryIndex]) {
        sale.debtEntries[body.settleDebtEntryIndex].settled = true;

        // Check if all are settled
        const allSettled = sale.debtEntries.every(e => e.settled);

        const result = await collection.findOneAndUpdate(
          { _id: new ObjectId(id) },
          { $set: { debtEntries: sale.debtEntries, debtSettled: allSettled, updatedAt: new Date() } },
          { returnDocument: 'after' }
        );

        try {
          await applyCustomerBalanceDeltas(
            customersCollection,
            oldEntries,
            oldSettled,
            sale.debtEntries,
            allSettled
          );
        } catch (err) {
          console.error('Error syncing customer balance on entry settle:', err);
        }

        return NextResponse.json(result);
      }
      return NextResponse.json({ error: 'Debt entry not found' }, { status: 404 });
    }

    // Recalculate if readings or items changed
    const existingSale = await collection.findOne({ _id: new ObjectId(id) });
    if (!existingSale) {
      return NextResponse.json({ error: 'Sale entry not found' }, { status: 404 });
    }
    const oldDebtEntries = existingSale.debtEntries || [];
    const oldDebtSettled = Boolean(existingSale.debtSettled);

    if (body.fuels !== undefined || body.items !== undefined) {
      const operatorsCollection = await getCollection('operators');
      const [operatorsList, customersList] = await Promise.all([
        operatorsCollection.find({}).toArray(),
        customersCollection.find({}).toArray(),
      ]);

      let grandTotalAmount = 0;
      const saleType = existingSale ? existingSale.saleType || 'fuel' : 'fuel';

      if (saleType === 'fuel' && body.fuels !== undefined) {
        const processedFuels = body.fuels.map(f => {
          const opening = parseFloat(f.openingReading) || 0;
          const closing = parseFloat(f.closingReading) || 0;
          const testing = parseFloat(f.testingQty) || 0;
          const fuelRate = parseFloat(f.rate) || 0;

          const totalQty = closing - opening;
          const saleQty = totalQty - testing;
          const totalAmount = saleQty * fuelRate;
          const roundedTotal = Math.round(totalAmount * 100) / 100;

          grandTotalAmount += roundedTotal;

          return {
            fuelType: f.fuelType,
            openingReading: opening,
            closingReading: closing,
            totalQty,
            testingQty: testing,
            saleQty,
            rate: fuelRate,
            totalAmount: roundedTotal,
          };
        });
        updateData.fuels = processedFuels;
      } else if (saleType === 'inventory' && body.items !== undefined) {
        const inventoryCollection = await getCollection('inventory');

        // Restore previous stock
        if (existingSale.items) {
          for (const item of existingSale.items) {
            if (item.inventoryId) {
              await inventoryCollection.updateOne(
                { _id: new ObjectId(item.inventoryId) },
                { $inc: { stock: item.quantity } }
              );
            }
          }
        }

        const processedItems = [];
        for (const item of body.items) {
          const qty = parseFloat(item.quantity) || 0;
          const rate = parseFloat(item.rate) || 0;
          const totalAmount = qty * rate;
          const roundedTotal = Math.round(totalAmount * 100) / 100;

          grandTotalAmount += roundedTotal;

          processedItems.push({
            inventoryId: item.inventoryId,
            name: item.name,
            quantity: qty,
            rate,
            totalAmount: roundedTotal
          });

          // Deduct new stock
          if (item.inventoryId) {
            await inventoryCollection.updateOne(
              { _id: new ObjectId(item.inventoryId) },
              { $inc: { stock: -qty } }
            );
          }
        }
        updateData.items = processedItems;
      } else if (saleType === 'fuel') {
        // Did not update fuels but updating payment for fuel sale
        grandTotalAmount = existingSale.totalAmount;
      } else if (saleType === 'inventory') {
        // Did not update items but updating payment for inventory sale
        grandTotalAmount = existingSale.totalAmount;
      }

      updateData.totalAmount = Math.round(grandTotalAmount * 100) / 100;
      updateData.cashAmount = parseFloat(body.cashAmount) || 0;
      updateData.digitalAmount = parseFloat(body.digitalAmount) || 0;
      updateData.hpAmount = parseFloat(body.hpAmount) || 0;

      let expensesTotal = 0;
      const finalExpenses = [];
      const expensesSource = body.expenses !== undefined ? body.expenses : (existingSale.expenses || []);
      if (Array.isArray(expensesSource)) {
        expensesSource.forEach(exp => {
          const amt = parseFloat(exp.amount) || 0;
          if (amt > 0 && exp.description) {
            expensesTotal += amt;
            finalExpenses.push({ description: exp.description, amount: amt });
          }
        });
      }
      updateData.expenses = finalExpenses;
      updateData.expensesTotal = expensesTotal;

      // Recalculate debt
      const netExpected = updateData.totalAmount - expensesTotal;
      const rawDiff = Math.round((netExpected - updateData.cashAmount - updateData.digitalAmount - updateData.hpAmount) * 100) / 100;
      const inputDebtEntries = Array.isArray(body.debtEntries) ? body.debtEntries : [];
      let sumOfDebts = 0;
      const finalDebtEntries = [];

      inputDebtEntries.forEach(entry => {
        const amt = parseFloat(entry.amount) || 0;
        if (amt > 0) {
          sumOfDebts += amt;
          finalDebtEntries.push(
            resolveDebtEntry(
              { ...entry, amount: amt, settled: Boolean(entry.settled) },
              { operators: operatorsList, customers: customersList }
            )
          );
        }
      });

      let debtAmount = 0;
      let extraIncome = 0;
      const pendingDebt = Math.round((rawDiff - sumOfDebts) * 100) / 100;

      if (pendingDebt > 0) {
        const effectiveOpId = toObjectIdOrNull(updateData.operatorId || existingSale.operatorId);
        const effectiveOp = operatorsList.find(o => String(o._id) === String(effectiveOpId));
        finalDebtEntries.push({
          entityType: 'operator',
          operatorId: effectiveOpId,
          customerId: null,
          clientName: effectiveOp ? effectiveOp.name : (updateData.operatorName || body.operatorName || existingSale.operatorName),
          amount: pendingDebt,
          settled: false,
        });
        debtAmount = Math.round((sumOfDebts + pendingDebt) * 100) / 100;
      } else {
        extraIncome = Math.abs(pendingDebt);
        debtAmount = sumOfDebts;
      }

      updateData.debtAmount = debtAmount;
      updateData.extraIncome = extraIncome;
      updateData.debtEntries = finalDebtEntries;
      updateData.debtSettled = debtAmount <= 0;
    }

    const result = await collection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: updateData },
      { returnDocument: 'after' }
    );

    if (!result) {
      return NextResponse.json({ error: 'Sale entry not found' }, { status: 404 });
    }

    if (updateData.debtEntries !== undefined) {
      try {
        await applyCustomerBalanceDeltas(
          customersCollection,
          oldDebtEntries,
          oldDebtSettled,
          updateData.debtEntries,
          Boolean(updateData.debtSettled)
        );
      } catch (err) {
        console.error('Error syncing customer balance on edit:', err);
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
    const collection = await getCollection('dailySales');

    const sale = await collection.findOne({ _id: new ObjectId(id) });
    if (!sale) {
      return NextResponse.json({ error: 'Sale entry not found' }, { status: 404 });
    }

    const result = await collection.deleteOne({ _id: new ObjectId(id) });

    if (result.deletedCount > 0) {
      if (sale.saleType === 'inventory' && sale.items) {
        const inventoryCollection = await getCollection('inventory');
        for (const item of sale.items) {
          if (item.inventoryId) {
            await inventoryCollection.updateOne(
              { _id: new ObjectId(item.inventoryId) },
              { $inc: { stock: item.quantity } }
            );
          }
        }
      }

      if (Array.isArray(sale.debtEntries) && sale.debtEntries.length > 0 && !sale.debtSettled) {
        try {
          const customersCollection = await getCollection('customers');
          await applyCustomerBalanceDeltas(
            customersCollection,
            sale.debtEntries,
            Boolean(sale.debtSettled),
            [],
            false
          );
        } catch (err) {
          console.error('Error syncing customer balance on delete:', err);
        }
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
