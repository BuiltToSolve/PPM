import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loginAs, apiGet, apiPost, apiDelete } from '../helpers/testUtils.js';
import { stationExpenseSchema } from '../../src/lib/validations.js';

describe('Screen 15: Profit & Loss Report (/profit-loss)', () => {
  let adminCookie = '';
  let managerCookie = '';
  let viewerCookie = '';
  let createdExpenseId = '';
  let createdSaleId = '';
  let createdDipIds = [];
  let targetTank = null;

  // Unique isolated test date so repeated test runs stay idempotent
  const randYear = 2090 + (Date.now() % 9);
  const randMonthNum = ((Math.floor(Date.now() / 1000) % 12) + 1);
  const randDayNum = (Math.floor(Math.random() * 28) + 1);
  const testMonth = `${randYear}-${String(randMonthNum).padStart(2, '0')}`;
  const testDate = `${testMonth}-${String(randDayNum).padStart(2, '0')}`;

  test('Authenticate as admin, manager, and viewer', async () => {
    const [admin, mgr, vwr] = await Promise.all([
      loginAs('admin', 'RV@321'),
      loginAs('manager', 'Manager@123'),
      loginAs('viewer', 'Viewer@123'),
    ]);
    assert.equal(admin.status, 200);
    assert.equal(mgr.status, 200);
    assert.equal(vwr.status, 200);
    adminCookie = admin.cookie;
    managerCookie = mgr.cookie;
    viewerCookie = vwr.cookie;
  });

  test('Zod Unit Validation: stationExpenseSchema validates positive expense and rejects invalid date', () => {
    const ok = stationExpenseSchema.safeParse({
      date: testDate,
      category: 'Electricity',
      description: 'EB Bill',
      amount: 1200,
    });
    assert.equal(ok.success, true);

    const bad = stationExpenseSchema.safeParse({
      date: 'invalid-date',
      category: 'Electricity',
      description: 'EB Bill',
      amount: -50,
    });
    assert.equal(bad.success, false);
  });

  test('RBAC & Validation: GET /api/profit-loss rejects unauthenticated (401), viewer (403), and invalid date (400)', async () => {
    const unauth = await apiGet(`/api/profit-loss?mode=day&date=${testDate}`);
    assert.equal(unauth.status, 401);

    const viewerRes = await apiGet(`/api/profit-loss?mode=day&date=${testDate}`, viewerCookie);
    assert.equal(viewerRes.status, 403);

    const invalidDate = await apiGet('/api/profit-loss?mode=day&date=not-a-date', adminCookie);
    assert.equal(invalidDate.status, 400);

    const invalidMonth = await apiGet('/api/profit-loss?mode=month&month=2026', adminCookie);
    assert.equal(invalidMonth.status, 400);
  });

  test('POST /api/tanks/dip-log supports receivedLiters and adjusts varianceLiters', async () => {
    const tanksRes = await apiGet('/api/tanks', adminCookie);
    assert.equal(tanksRes.status, 200);
    assert.ok(Array.isArray(tanksRes.data) && tanksRes.data.length > 0);
    // Use Diesel tank if available to avoid colliding with Screen 5 Petrol dip test
    targetTank = tanksRes.data.find((t) => t.fuelType === 'Diesel') || tanksRes.data[0];

    const morningDip = await apiPost('/api/tanks/dip-log', {
      tankId: targetTank._id,
      tankNumber: targetTank.tankNumber,
      fuelType: targetTank.fuelType,
      date: testDate,
      shift: 'Morning',
      dipCm: 120,
      physicalStockLiters: 10000,
      receivedLiters: 0,
    }, adminCookie);
    assert.equal(morningDip.status, 201);
    createdDipIds.push(morningDip.data._id);

    // Tanker unloaded 2000 L, then evening dip shows 11400 L => 600 L dispensed
    const eveningDip = await apiPost('/api/tanks/dip-log', {
      tankId: targetTank._id,
      tankNumber: targetTank.tankNumber,
      fuelType: targetTank.fuelType,
      date: testDate,
      shift: 'Evening',
      dipCm: 132,
      physicalStockLiters: 11400,
      receivedLiters: 2000,
    }, adminCookie);
    assert.equal(eveningDip.status, 201);
    createdDipIds.push(eveningDip.data._id);
    assert.equal(eveningDip.data.receivedLiters, 2000);
    assert.equal(eveningDip.data.varianceLiters, -600);
  });

  test('POST /api/expenses creates station expense and GET /api/expenses lists it', async () => {
    const createRes = await apiPost('/api/expenses', {
      date: testDate,
      category: 'Electricity',
      description: 'Test Generator & Lights',
      amount: 500,
    }, managerCookie);
    assert.equal(createRes.status, 201);
    assert.ok(createRes.data._id);
    assert.equal(createRes.data.amount, 500);
    createdExpenseId = createRes.data._id;

    const listRes = await apiGet(`/api/expenses?date=${testDate}`, adminCookie);
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.some((e) => e._id === createdExpenseId));
  });

  test('GET /api/profit-loss calculates Day and Month dip reconciliation and expenses accurately', async () => {
    // Record a metered sale for 590 L (meaning 10 L dip shortage vs 600 L dipped out) + 100 shift expense
    const opsRes = await apiGet('/api/operators', adminCookie);
    const activeOp = opsRes.data.find((o) => o.active) || opsRes.data[0];
    assert.ok(activeOp);

    const saleRes = await apiPost('/api/daily-sales', {
      saleType: 'fuel',
      date: testDate,
      operatorId: activeOp._id,
      operatorName: activeOp.name,
      pumpNumber: 1,
      fuels: [
        {
          fuelType: targetTank.fuelType,
          openingReading: 1000,
          closingReading: 1590,
          testingQty: 0,
          rate: 100,
        },
      ],
      cashAmount: 58900,
      digitalAmount: 0,
      hpAmount: 0,
      expenses: [{ description: 'Shift Tea', amount: 100 }],
    }, adminCookie);
    assert.equal(saleRes.status, 201);
    createdSaleId = saleRes.data._id;

    // Day P&L check
    const dayRes = await apiGet(`/api/profit-loss?mode=day&date=${testDate}`, adminCookie);
    assert.equal(dayRes.status, 200);
    assert.equal(dayRes.data.period.mode, 'day');
    assert.equal(dayRes.data.period.startDate, testDate);
    assert.equal(dayRes.data.period.endDate, testDate);

    const fuelRow = dayRes.data.fuelReconciliation.find((f) => f.fuelType === targetTank.fuelType);
    assert.ok(fuelRow);
    assert.equal(fuelRow.openingStockL, 10000);
    assert.equal(fuelRow.receivedL, 2000);
    assert.equal(fuelRow.closingStockL, 11400);
    assert.equal(fuelRow.dippedOutL, 600);
    assert.equal(fuelRow.meterSaleL, 590);
    assert.equal(fuelRow.varianceL, -10);

    assert.equal(dayRes.data.expensesSummary.shiftExpensesTotal, 100);
    assert.equal(dayRes.data.expensesSummary.stationExpensesTotal, 500);
    assert.equal(dayRes.data.expensesSummary.totalExpenses, 600);
    assert.equal(dayRes.data.summary.netProfit, Math.round((dayRes.data.summary.grossProfit - 600) * 100) / 100);

    // Month P&L check
    const monthRes = await apiGet(`/api/profit-loss?mode=month&month=${testMonth}`, adminCookie);
    assert.equal(monthRes.status, 200);
    assert.equal(monthRes.data.period.mode, 'month');
    assert.ok(Array.isArray(monthRes.data.dailyBreakdown));
    const dayEntry = monthRes.data.dailyBreakdown.find((d) => d.date === testDate);
    assert.ok(dayEntry);
    assert.equal(dayEntry.dippedOutL, 600);
    assert.equal(dayEntry.meterSaleL, 590);
    assert.equal(dayEntry.totalExpenses, 600);
  });

  test('Cleanup: Manager rejected (403) and Admin deletes test expense and sale', async () => {
    assert.ok(createdExpenseId);
    const mgrDel = await apiDelete(`/api/expenses/${createdExpenseId}`, managerCookie);
    assert.equal(mgrDel.status, 403);

    const adminDelExp = await apiDelete(`/api/expenses/${createdExpenseId}`, adminCookie);
    assert.equal(adminDelExp.status, 200);

    if (createdSaleId) {
      const adminDelSale = await apiDelete(`/api/daily-sales/${createdSaleId}`, adminCookie);
      assert.equal(adminDelSale.status, 200);
    }

    for (const dipId of createdDipIds) {
      const delDip = await apiDelete(`/api/tanks/dip-log/${dipId}`, adminCookie);
      assert.equal(delDip.status, 200);
    }
  });
});
