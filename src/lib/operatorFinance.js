export function roundMoney(val) {
  return Math.round((Number(val) || 0) * 100) / 100;
}

/**
 * Returns total calendar days in a YYYY-MM month string (e.g., "2026-12" -> 31).
 */
export function getDaysInMonth(monthStr) {
  if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return 30;
  const [y, m] = monthStr.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

/**
 * Computes monthly salary breakdown including proration, bonus, and advance/shortage deductions.
 */
export function calculateSalaryBreakdown({
  month,
  baseSalary = 0,
  workingDays,
  totalDaysInMonth,
  bonus = 0,
  advanceDeducted = 0,
  shortageDeducted = 0,
}) {
  const daysInMonth = Number(totalDaysInMonth) || getDaysInMonth(month);
  const workedDays = workingDays !== undefined && workingDays !== null && workingDays !== ''
    ? Math.max(0, Number(workingDays))
    : daysInMonth;

  const base = roundMoney(baseSalary);
  const earnedSalary = daysInMonth > 0
    ? roundMoney(base * (workedDays / daysInMonth))
    : base;
  const bonusAmt = roundMoney(Math.max(0, Number(bonus) || 0));
  const advDed = roundMoney(Math.max(0, Number(advanceDeducted) || 0));
  const shortDed = roundMoney(Math.max(0, Number(shortageDeducted) || 0));
  const netPaid = roundMoney(earnedSalary + bonusAmt - advDed - shortDed);

  return {
    month,
    baseSalary: base,
    workingDays: workedDays,
    totalDaysInMonth: daysInMonth,
    earnedSalary,
    bonus: bonusAmt,
    advanceDeducted: advDed,
    shortageDeducted: shortDed,
    netPaid,
  };
}

/**
 * Computes updated operator advanceBalance from a ledger event.
 * Positive balance = operator owes the pump (advance/shortage).
 * Negative balance = pump owes the operator (repaid extra).
 */
export function computeNextAdvanceBalance(currentBalance, type, amount) {
  const cur = roundMoney(currentBalance);
  const amt = roundMoney(amount);
  if (type === 'advance_given' || type === 'shift_shortage') {
    return roundMoney(cur + amt);
  }
  if (type === 'repayment_received' || type === 'salary_adjustment') {
    return roundMoney(cur - amt);
  }
  return cur;
}
