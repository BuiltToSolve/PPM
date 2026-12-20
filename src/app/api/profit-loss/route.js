import { NextResponse } from 'next/server';
import { getCollection } from '@/lib/db';
import { authenticateRequest } from '@/lib/serverAuth';

function round2(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

function getPreviousDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

function getMonthRange(monthStr) {
  const [y, m] = monthStr.split('-').map(Number);
  const startDate = `${monthStr}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endDate = `${monthStr}-${String(lastDay).padStart(2, '0')}`;
  return { startDate, endDate };
}

function sortDipsAsc(a, b) {
  if (a.date !== b.date) return a.date.localeCompare(b.date);
  return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
}

/**
 * Computes physical tank consumption (Opening + Received - Closing) for a tank in [startDate, endDate].
 */
function computeTankDipStats(tank, periodDips, prevDip, mode, startDate) {
  const sorted = [...periodDips].sort(sortDipsAsc);
  const prevDate = getPreviousDateStr(startDate);

  if (sorted.length === 0) {
    return {
      tankId: tank._id.toString(),
      tankNumber: tank.tankNumber,
      fuelType: tank.fuelType,
      hasCompleteDip: false,
      dipCount: 0,
      openingStockL: prevDip ? prevDip.physicalStockLiters : null,
      receivedL: 0,
      closingStockL: null,
      dippedOutL: null,
      openingSource: prevDip ? 'previous_period' : 'none',
    };
  }

  const usePrevAsOpening = Boolean(
    prevDip && (sorted.length === 1 || mode === 'month' || prevDip.date === prevDate)
  );

  if (usePrevAsOpening) {
    const openingStockL = Number(prevDip.physicalStockLiters) || 0;
    const closingStockL = Number(sorted[sorted.length - 1].physicalStockLiters) || 0;
    const receivedL = sorted.reduce((sum, d) => sum + (Number(d.receivedLiters) || 0), 0);
    const dippedOutL = round2(openingStockL + receivedL - closingStockL);

    return {
      tankId: tank._id.toString(),
      tankNumber: tank.tankNumber,
      fuelType: tank.fuelType,
      hasCompleteDip: true,
      dipCount: sorted.length,
      openingStockL: round2(openingStockL),
      receivedL: round2(receivedL),
      closingStockL: round2(closingStockL),
      dippedOutL,
      openingSource: 'previous_period',
    };
  }

  if (sorted.length >= 2) {
    const openingStockL = Number(sorted[0].physicalStockLiters) || 0;
    const closingStockL = Number(sorted[sorted.length - 1].physicalStockLiters) || 0;
    // Only add receipts logged after the opening dip snapshot
    const receivedL = sorted.slice(1).reduce((sum, d) => sum + (Number(d.receivedLiters) || 0), 0);
    const dippedOutL = round2(openingStockL + receivedL - closingStockL);

    return {
      tankId: tank._id.toString(),
      tankNumber: tank.tankNumber,
      fuelType: tank.fuelType,
      hasCompleteDip: true,
      dipCount: sorted.length,
      openingStockL: round2(openingStockL),
      receivedL: round2(receivedL),
      closingStockL: round2(closingStockL),
      dippedOutL,
      openingSource: 'first_in_period',
    };
  }

  // Only 1 dip in period and no prior dip
  return {
    tankId: tank._id.toString(),
    tankNumber: tank.tankNumber,
    fuelType: tank.fuelType,
    hasCompleteDip: false,
    dipCount: 1,
    openingStockL: round2(sorted[0].physicalStockLiters),
    receivedL: round2(sorted[0].receivedLiters || 0),
    closingStockL: null,
    dippedOutL: null,
    openingSource: 'single_snapshot',
  };
}

export async function GET(request) {
  try {
    const { errorResponse } = await authenticateRequest(request, ['admin', 'manager']);
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const modeParam = searchParams.get('mode');
    const dateParam = searchParams.get('date');
    const monthParam = searchParams.get('month');
    const startParam = searchParams.get('startDate');
    const endParam = searchParams.get('endDate');

    let mode = modeParam === 'month' ? 'month' : 'day';
    let startDate = '';
    let endDate = '';

    if (startParam && endParam) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startParam) || !/^\d{4}-\d{2}-\d{2}$/.test(endParam)) {
        return NextResponse.json({ error: 'startDate and endDate must be in YYYY-MM-DD format' }, { status: 400 });
      }
      mode = startParam === endParam ? 'day' : 'month';
      startDate = startParam;
      endDate = endParam;
    } else if (mode === 'month' || monthParam) {
      mode = 'month';
      if (!monthParam || !/^\d{4}-\d{2}$/.test(monthParam)) {
        return NextResponse.json({ error: 'month is required in YYYY-MM format' }, { status: 400 });
      }
      const range = getMonthRange(monthParam);
      startDate = range.startDate;
      endDate = range.endDate;
    } else {
      if (!dateParam || !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
        return NextResponse.json({ error: 'date is required in YYYY-MM-DD format' }, { status: 400 });
      }
      startDate = dateParam;
      endDate = dateParam;
    }

    const [tanksCol, dipLogsCol, salesCol, fuelRatesCol, expensesCol] = await Promise.all([
      getCollection('tanks'),
      getCollection('tankDipLogs'),
      getCollection('dailySales'),
      getCollection('fuelRates'),
      getCollection('expenses'),
    ]);

    const [tanks, periodDips, priorDipsAll, sales, fuelRates, stationExpenses] = await Promise.all([
      tanksCol.find({ active: { $ne: false } }).sort({ tankNumber: 1 }).toArray(),
      dipLogsCol.find({ date: { $gte: startDate, $lte: endDate } }).sort({ date: 1, createdAt: 1 }).toArray(),
      dipLogsCol.find({ date: { $lt: startDate } }).sort({ date: -1, createdAt: -1 }).toArray(),
      salesCol.find({ date: { $gte: startDate, $lte: endDate } }).sort({ date: 1, createdAt: 1 }).toArray(),
      fuelRatesCol.find({}).toArray(),
      expensesCol.find({ date: { $gte: startDate, $lte: endDate } }).sort({ date: 1, createdAt: 1 }).toArray(),
    ]);

    // Build rate lookup: { fuelType: { rate, purchaseRate } }
    const rateLookup = {};
    fuelRates.forEach((r) => {
      rateLookup[r.fuelType] = {
        rate: Number(r.rate) || 0,
        purchaseRate: Number(r.purchaseRate) || 0,
      };
    });

    // Latest prior dip per tankId
    const latestPriorDipByTank = {};
    priorDipsAll.forEach((dip) => {
      const tid = dip.tankId?.toString();
      if (tid && !latestPriorDipByTank[tid]) {
        latestPriorDipByTank[tid] = dip;
      }
    });

    // Group period dips by tankId
    const periodDipsByTank = {};
    periodDips.forEach((dip) => {
      const tid = dip.tankId?.toString();
      if (tid) {
        if (!periodDipsByTank[tid]) periodDipsByTank[tid] = [];
        periodDipsByTank[tid].push(dip);
      }
    });

    // Group metered fuel sales by fuelType & by date
    const meterSalesByFuel = {};
    const cngSales = { qty: 0, revenue: 0 };
    const inventorySales = { revenue: 0, count: 0 };
    let shiftExpensesTotal = 0;
    const shiftExpenseItems = [];
    let extraIncomeTotal = 0;

    // Daily aggregation buckets (used in month mode or day summary)
    const dailyMap = {};
    const ensureDay = (d) => {
      if (!dailyMap[d]) {
        dailyMap[d] = {
          date: d,
          meterSaleL: 0,
          meterRevenue: 0,
          cngRevenue: 0,
          inventoryRevenue: 0,
          shiftExpenses: 0,
          stationExpenses: 0,
          extraIncome: 0,
          salesByFuel: {},
        };
      }
      return dailyMap[d];
    };

    sales.forEach((sale) => {
      const dayBucket = ensureDay(sale.date);
      const saleExpenses = Number(sale.expensesTotal) || 0;
      shiftExpensesTotal += saleExpenses;
      dayBucket.shiftExpenses += saleExpenses;

      if (Array.isArray(sale.expenses)) {
        sale.expenses.forEach((exp) => {
          if ((Number(exp.amount) || 0) > 0) {
            shiftExpenseItems.push({
              date: sale.date,
              operatorName: sale.operatorName || '',
              description: exp.description,
              amount: round2(exp.amount),
            });
          }
        });
      }

      const extra = Number(sale.extraIncome) || 0;
      extraIncomeTotal += extra;
      dayBucket.extraIncome += extra;

      if (sale.saleType === 'inventory') {
        const amt = Number(sale.totalAmount) || 0;
        inventorySales.revenue += amt;
        inventorySales.count += 1;
        dayBucket.inventoryRevenue += amt;
        return;
      }

      const fuelRows = Array.isArray(sale.fuels) && sale.fuels.length > 0
        ? sale.fuels
        : sale.fuelType
          ? [{ fuelType: sale.fuelType, saleQty: sale.saleQty, totalAmount: sale.totalAmount, rate: sale.rate }]
          : [];

      fuelRows.forEach((f) => {
        const fType = f.fuelType || 'Unknown';
        const qty = Number(f.saleQty) || 0;
        const amt = Number(f.totalAmount) || 0;

        if (fType.startsWith('CNG')) {
          cngSales.qty += qty;
          cngSales.revenue += amt;
          dayBucket.cngRevenue += amt;
        } else {
          if (!meterSalesByFuel[fType]) {
            meterSalesByFuel[fType] = { qty: 0, revenue: 0, weightedRateSum: 0 };
          }
          meterSalesByFuel[fType].qty += qty;
          meterSalesByFuel[fType].revenue += amt;
          meterSalesByFuel[fType].weightedRateSum += amt;

          dayBucket.meterSaleL += qty;
          dayBucket.meterRevenue += amt;
          if (!dayBucket.salesByFuel[fType]) {
            dayBucket.salesByFuel[fType] = { qty: 0, revenue: 0 };
          }
          dayBucket.salesByFuel[fType].qty += qty;
          dayBucket.salesByFuel[fType].revenue += amt;
        }
      });
    });

    let stationExpensesTotal = 0;
    const stationExpenseItems = stationExpenses.map((exp) => {
      const amt = round2(exp.amount);
      stationExpensesTotal += amt;
      ensureDay(exp.date).stationExpenses += amt;
      return {
        _id: exp._id,
        date: exp.date,
        category: exp.category,
        description: exp.description,
        amount: amt,
      };
    });

    // Compute per-tank dip stats, then roll up by fuelType
    const tankStats = tanks.map((tank) => {
      const tid = tank._id.toString();
      return computeTankDipStats(
        tank,
        periodDipsByTank[tid] || [],
        latestPriorDipByTank[tid] || null,
        mode,
        startDate
      );
    });

    const fuelTypesSet = new Set([
      ...tanks.map((t) => t.fuelType),
      ...Object.keys(meterSalesByFuel),
    ]);

    const warnings = [];
    const fuelReconciliation = [];

    let totalMeterSaleL = 0;
    let totalMeterRevenue = 0;
    let totalDippedOutL = 0;
    let totalVarianceL = 0;
    let totalDipVarianceValue = 0;
    let totalFuelCost = 0;
    let totalGrossProfit = 0;
    let anyTankHasCompleteDip = false;
    let anyFuelMissingPurchaseRate = false;

    for (const fuelType of fuelTypesSet) {
      const matchingTanks = tankStats.filter((t) => t.fuelType === fuelType);
      const salesData = meterSalesByFuel[fuelType] || { qty: 0, revenue: 0 };
      const meterSaleL = round2(salesData.qty);
      const meterRevenue = round2(salesData.revenue);

      const rateInfo = rateLookup[fuelType] || { rate: 0, purchaseRate: 0 };
      const avgSellingRate = meterSaleL > 0 ? round2(meterRevenue / meterSaleL) : rateInfo.rate;
      const purchaseRate = rateInfo.purchaseRate;
      const hasPurchaseRate = purchaseRate > 0;

      if (!hasPurchaseRate && (meterSaleL > 0 || matchingTanks.length > 0)) {
        anyFuelMissingPurchaseRate = true;
      }

      const allTanksComplete = matchingTanks.length > 0 && matchingTanks.every((t) => t.hasCompleteDip);
      const someTankComplete = matchingTanks.some((t) => t.hasCompleteDip);

      let openingStockL = null;
      let receivedL = 0;
      let closingStockL = null;
      let dippedOutL = null;
      let varianceL = null;

      if (matchingTanks.length > 0) {
        const tanksWithOpening = matchingTanks.filter((t) => t.openingStockL !== null);
        if (tanksWithOpening.length === matchingTanks.length) {
          openingStockL = round2(tanksWithOpening.reduce((s, t) => s + t.openingStockL, 0));
        }
        receivedL = round2(matchingTanks.reduce((s, t) => s + (t.receivedL || 0), 0));

        if (allTanksComplete) {
          anyTankHasCompleteDip = true;
          closingStockL = round2(matchingTanks.reduce((s, t) => s + t.closingStockL, 0));
          dippedOutL = round2(matchingTanks.reduce((s, t) => s + t.dippedOutL, 0));
          varianceL = round2(meterSaleL - dippedOutL);
        } else if (someTankComplete) {
          warnings.push(`Partial dip logs for ${fuelType}: not all tanks have opening & closing dip readings.`);
        } else {
          warnings.push(`Missing opening & closing dip logs for ${fuelType} in this period.`);
        }
      }

      if (allTanksComplete && dippedOutL < 0) {
        warnings.push(`${fuelType} shows negative dipped consumption (${dippedOutL} L). Check if a tanker delivery (Received L) was not logged.`);
      }

      // Cost & profit math:
      // When dip data is complete and purchaseRate is set, COGS uses physical dippedOutL * purchaseRate
      // (so dip gain/loss is naturally included in Gross Profit).
      // Otherwise fallback to metered qty * purchaseRate (if set).
      const effectiveCostQty = dippedOutL !== null ? dippedOutL : meterSaleL;
      const fuelCost = hasPurchaseRate ? round2(effectiveCostQty * purchaseRate) : 0;
      const dealerMargin = hasPurchaseRate ? round2(meterRevenue - meterSaleL * purchaseRate) : 0;

      // Monetary value of dip variance: at purchaseRate if configured, else at selling rate so user sees ₹ impact
      const valuationRate = hasPurchaseRate ? purchaseRate : avgSellingRate;
      const dipVarianceValue = varianceL !== null ? round2(varianceL * valuationRate) : null;

      const grossProfit = hasPurchaseRate
        ? round2(meterRevenue - fuelCost)
        : (dipVarianceValue !== null ? dipVarianceValue : 0);

      totalMeterSaleL += meterSaleL;
      totalMeterRevenue += meterRevenue;
      if (dippedOutL !== null) totalDippedOutL += dippedOutL;
      if (varianceL !== null) totalVarianceL += varianceL;
      if (dipVarianceValue !== null) totalDipVarianceValue += dipVarianceValue;
      totalFuelCost += fuelCost;
      totalGrossProfit += grossProfit;

      fuelReconciliation.push({
        fuelType,
        tankNumbers: matchingTanks.map((t) => t.tankNumber),
        hasCompleteDip: allTanksComplete,
        openingStockL,
        receivedL,
        closingStockL,
        dippedOutL,
        meterSaleL,
        varianceL,
        sellingRate: avgSellingRate,
        purchaseRate,
        hasPurchaseRate,
        meterRevenue,
        fuelCost,
        dealerMargin,
        dipVarianceValue,
        grossProfit,
      });
    }

    if (anyFuelMissingPurchaseRate) {
      warnings.push('Purchase / cost rate is not configured for one or more fuels in Fuel Rates. Gross Profit falls back to Dip Variance value until purchase rates are added.');
    }

    // Add CNG margin if CNG purchaseRate is configured
    const cngRateInfo = rateLookup['CNG'] || { rate: 0, purchaseRate: 0 };
    const cngCost = cngRateInfo.purchaseRate > 0 ? round2(cngSales.qty * cngRateInfo.purchaseRate) : 0;
    const cngGrossProfit = cngRateInfo.purchaseRate > 0 ? round2(cngSales.revenue - cngCost) : 0;

    // Build dailyBreakdown for Month mode (or Day mode completeness)
    // Walk dip logs per tank chronologically for daily dip stats
    const allDates = Object.keys(dailyMap).sort();
    periodDips.forEach((d) => {
      if (!allDates.includes(d.date)) {
        ensureDay(d.date);
      }
    });

    const sortedDates = Object.keys(dailyMap).sort();
    const dailyBreakdown = sortedDates.map((d) => {
      const bucket = dailyMap[d];
      const dayDips = periodDips.filter((dip) => dip.date === d);

      // Compute per-tank dippedOut for day `d` if possible
      let dayDippedOutL = 0;
      let dayFuelCost = 0;
      let dayHasAnyDip = false;
      let dayAllTanksDipped = tanks.length > 0;

      tanks.forEach((tank) => {
        const tid = tank._id.toString();
        const tankDayDips = dayDips.filter((dip) => dip.tankId?.toString() === tid);
        // Prior dip strictly before date `d`
        const tankPrevDips = [
          ...(latestPriorDipByTank[tid] ? [latestPriorDipByTank[tid]] : []),
          ...periodDips.filter((dip) => dip.tankId?.toString() === tid && dip.date < d),
        ].sort(sortDipsAsc);
        const prevDipForDay = tankPrevDips.length > 0 ? tankPrevDips[tankPrevDips.length - 1] : null;

        const stats = computeTankDipStats(tank, tankDayDips, prevDipForDay, 'day', d);
        if (stats.hasCompleteDip) {
          dayHasAnyDip = true;
          dayDippedOutL += stats.dippedOutL;
          const pRate = rateLookup[tank.fuelType]?.purchaseRate || 0;
          if (pRate > 0) {
            dayFuelCost += stats.dippedOutL * pRate;
          }
        } else {
          dayAllTanksDipped = false;
        }
      });

      // Fallback cost for fuels without complete dip on that day if purchaseRate is set
      if (!dayAllTanksDipped) {
        Object.entries(bucket.salesByFuel).forEach(([fType, fSale]) => {
          const hasCompleteFuelDip = tanks
            .filter((t) => t.fuelType === fType)
            .every((t) => {
              const tid = t._id.toString();
              const tankDayDips = dayDips.filter((dip) => dip.tankId?.toString() === tid);
              const tankPrevDips = [
                ...(latestPriorDipByTank[tid] ? [latestPriorDipByTank[tid]] : []),
                ...periodDips.filter((dip) => dip.tankId?.toString() === tid && dip.date < d),
              ].sort(sortDipsAsc);
              const prevDipForDay = tankPrevDips.length > 0 ? tankPrevDips[tankPrevDips.length - 1] : null;
              return computeTankDipStats(t, tankDayDips, prevDipForDay, 'day', d).hasCompleteDip;
            });
          if (!hasCompleteFuelDip) {
            const pRate = rateLookup[fType]?.purchaseRate || 0;
            if (pRate > 0) {
              dayFuelCost += fSale.qty * pRate;
            }
          }
        });
      }

      const dayVarianceL = dayHasAnyDip ? round2(bucket.meterSaleL - dayDippedOutL) : null;
      const hasAnyPurchaseRate = Object.values(rateLookup).some((r) => r.purchaseRate > 0);
      const dayGrossProfit = hasAnyPurchaseRate
        ? round2(bucket.meterRevenue - dayFuelCost)
        : (dayVarianceL !== null ? round2(dayVarianceL * (bucket.meterSaleL > 0 ? bucket.meterRevenue / bucket.meterSaleL : 0)) : 0);

      const dayTotalExpenses = round2(bucket.shiftExpenses + bucket.stationExpenses);
      const dayNetProfit = round2(dayGrossProfit - dayTotalExpenses);

      return {
        date: d,
        meterSaleL: round2(bucket.meterSaleL),
        meterRevenue: round2(bucket.meterRevenue),
        dippedOutL: dayHasAnyDip ? round2(dayDippedOutL) : null,
        varianceL: dayVarianceL,
        grossProfit: dayGrossProfit,
        shiftExpenses: round2(bucket.shiftExpenses),
        stationExpenses: round2(bucket.stationExpenses),
        totalExpenses: dayTotalExpenses,
        netProfit: dayNetProfit,
      };
    });

    const totalExpenses = round2(shiftExpensesTotal + stationExpensesTotal);
    const netProfit = round2(totalGrossProfit - totalExpenses);

    return NextResponse.json({
      period: { mode, startDate, endDate },
      warnings,
      fuelReconciliation,
      tankDetails: tankStats,
      otherRevenue: {
        cngQtyKg: round2(cngSales.qty),
        cngRevenue: round2(cngSales.revenue),
        cngCost,
        cngGrossProfit,
        inventoryRevenue: round2(inventorySales.revenue),
        inventoryCount: inventorySales.count,
      },
      expensesSummary: {
        shiftExpensesTotal: round2(shiftExpensesTotal),
        stationExpensesTotal: round2(stationExpensesTotal),
        totalExpenses,
        extraIncomeTotal: round2(extraIncomeTotal),
        shiftExpenseItems,
        stationExpenseItems,
      },
      summary: {
        hasCompleteDipData: anyTankHasCompleteDip,
        hasPurchaseRates: !anyFuelMissingPurchaseRate,
        totalMeterSaleL: round2(totalMeterSaleL),
        totalMeterRevenue: round2(totalMeterRevenue),
        totalDippedOutL: anyTankHasCompleteDip ? round2(totalDippedOutL) : null,
        totalVarianceL: anyTankHasCompleteDip ? round2(totalVarianceL) : null,
        totalDipVarianceValue: anyTankHasCompleteDip ? round2(totalDipVarianceValue) : null,
        totalFuelCost: round2(totalFuelCost),
        grossProfit: round2(totalGrossProfit),
        totalExpenses,
        netProfit,
      },
      dailyBreakdown,
    });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
