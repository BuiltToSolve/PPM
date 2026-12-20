'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import Modal from '@/components/Modal';
import Toast from '@/components/Toast';
import { apiFetch } from '@/lib/apiClient';
import { downloadCSV } from '@/lib/exportCsv';
import { TrendingUp, TrendingDown, AlertTriangle, Plus, Trash2, RefreshCw } from 'lucide-react';

const EXPENSE_CATEGORIES = [
  'Electricity',
  'Staff Salary',
  'Maintenance & Repair',
  'Generator Diesel',
  'Rent / Lease',
  'Stationery & Misc',
  'Other',
];

function formatCurrency(val) {
  const num = Number(val) || 0;
  const abs = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-₹${abs}` : `₹${abs}`;
}

function formatSignedLiters(val) {
  if (val === null || val === undefined) return '—';
  const num = Number(val) || 0;
  const formatted = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  if (num > 0) return `+${formatted} L`;
  if (num < 0) return `-${formatted} L`;
  return '0 L';
}

export default function ProfitLossPage() {
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const currentMonthStr = todayStr.slice(0, 7);

  const [mode, setMode] = useState('day'); // 'day' | 'month'
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [selectedMonth, setSelectedMonth] = useState(currentMonthStr);
  const [includeExpenses, setIncludeExpenses] = useState(true);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [accessDenied, setAccessDenied] = useState(false);
  const [userRole, setUserRole] = useState('admin');
  const [toast, setToast] = useState('');
  const [isExporting, setIsExporting] = useState(false);

  // Add Station Expense Modal
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [expDate, setExpDate] = useState(todayStr);
  const [expCategory, setExpCategory] = useState('Electricity');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [savingExpense, setSavingExpense] = useState(false);

  const queryStr = mode === 'month'
    ? `mode=month&month=${selectedMonth}`
    : `mode=day&date=${selectedDate}`;

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setAccessDenied(false);
    try {
      const [data, auth] = await Promise.all([
        apiFetch(`/api/profit-loss?${queryStr}`),
        apiFetch('/api/auth/me').catch(() => null),
      ]);
      setReport(data);
      if (auth?.role) setUserRole(auth.role);
    } catch (err) {
      if (err.message && err.message.toLowerCase().includes('forbidden')) {
        setAccessDenied(true);
      } else {
        setToast(err.message || 'Error loading Profit & Loss report');
      }
    } finally {
      setLoading(false);
    }
  }, [queryStr]);

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const [data, auth] = await Promise.all([
          apiFetch(`/api/profit-loss?${queryStr}`),
          apiFetch('/api/auth/me').catch(() => null),
        ]);
        if (!ignore) {
          setReport(data);
          setAccessDenied(false);
          if (auth?.role) setUserRole(auth.role);
        }
      } catch (err) {
        if (!ignore) {
          if (err.message && err.message.toLowerCase().includes('forbidden')) {
            setAccessDenied(true);
          } else {
            setToast(err.message || 'Error loading Profit & Loss report');
          }
        }
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, [queryStr]);

  function openAddExpense() {
    setExpDate(mode === 'day' ? selectedDate : todayStr);
    setExpCategory('Electricity');
    setExpDesc('');
    setExpAmount('');
    setShowExpenseModal(true);
  }

  async function handleAddExpense(e) {
    e.preventDefault();
    if (!expDesc.trim() || !expAmount || parseFloat(expAmount) <= 0) {
      setToast('Please enter a valid description and positive amount');
      return;
    }
    setSavingExpense(true);
    try {
      await apiFetch('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          date: expDate,
          category: expCategory,
          description: expDesc.trim(),
          amount: parseFloat(expAmount),
        }),
      });
      setToast('Station expense recorded');
      setShowExpenseModal(false);
      fetchReport();
    } catch (err) {
      setToast(err.message || 'Error saving expense');
    } finally {
      setSavingExpense(false);
    }
  }

  async function handleDeleteExpense(id) {
    if (!confirm('Delete this station expense?')) return;
    try {
      await apiFetch(`/api/expenses/${id}`, { method: 'DELETE' });
      setToast('Expense deleted');
      fetchReport();
    } catch (err) {
      setToast(err.message || 'Error deleting expense');
    }
  }

  const exportToCSV = () => {
    if (!report) return;
    const rows = (report.fuelReconciliation || []).map((f) => ({
      Period: mode === 'month' ? selectedMonth : selectedDate,
      FuelType: f.fuelType,
      OpeningDipL: f.openingStockL ?? '',
      ReceivedL: f.receivedL ?? 0,
      ClosingDipL: f.closingStockL ?? '',
      DippedOutL: f.dippedOutL ?? '',
      MeterSaleL: f.meterSaleL,
      VarianceL: f.varianceL ?? '',
      SellingRate: f.sellingRate,
      PurchaseRate: f.purchaseRate,
      MeterRevenue: f.meterRevenue,
      FuelCost: f.fuelCost,
      DipVarianceValue: f.dipVarianceValue ?? '',
      GrossProfit: f.grossProfit,
    }));

    const ok = downloadCSV(
      `profit-loss-${mode === 'month' ? selectedMonth : selectedDate}.csv`,
      rows
    );
    setToast(ok ? 'CSV exported successfully' : 'No records to export');
  };

  const exportToPDF = async () => {
    setIsExporting(true);
    try {
      const html2pdf = (await import('html2pdf.js')).default;
      const element = document.getElementById('pnl-report-content');
      const opt = {
        margin: [10, 10, 10, 10],
        filename: `profit-loss-${mode === 'month' ? selectedMonth : selectedDate}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      };

      const buttons = element.querySelectorAll('button');
      buttons.forEach((btn) => { btn.style.display = 'none'; });
      const pdfHeader = element.querySelector('.pdf-header');
      if (pdfHeader) pdfHeader.style.display = 'block';
      element.classList.add('pdf-export-mode');

      try {
        await html2pdf().set(opt).from(element).save();
      } finally {
        element.classList.remove('pdf-export-mode');
        if (pdfHeader) pdfHeader.style.display = 'none';
        buttons.forEach((btn) => { btn.style.display = ''; });
      }
      setToast('PDF exported successfully');
    } catch (err) {
      console.error(err);
      setToast('Error exporting PDF');
    } finally {
      setIsExporting(false);
    }
  };

  const summary = report?.summary;
  const displayedFinalProfit = summary
    ? (includeExpenses ? summary.netProfit : summary.grossProfit)
    : 0;

  if (accessDenied) {
    return (
      <div className="page pnl-page">
        <div className="pnl-header">
          <h1 className="pnl-title">Profit &amp; Loss Report</h1>
        </div>
        <div className="empty-state">
          <div className="empty-state-icon">🔒</div>
          <div className="empty-state-text">Access to Profit &amp; Loss reports is restricted to Admin and Manager accounts.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="page pnl-page">
      <div className="pnl-header">
        <h1 className="pnl-title">Profit &amp; Loss</h1>
        <div className="pnl-actions">
          <button className="btn btn-sm btn-primary" onClick={openAddExpense}>
            <Plus size={14} /> Add Expense
          </button>
          {report && (
            <>
              <button className="btn btn-sm btn-outline" onClick={exportToCSV}>
                Export CSV
              </button>
              <button className="btn btn-sm btn-outline" onClick={exportToPDF} disabled={isExporting}>
                {isExporting ? 'Exporting...' : 'Export PDF'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Period & Calculation Controls */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <button
            type="button"
            className={`btn btn-sm ${mode === 'day' ? 'btn-primary' : 'btn-outline'}`}
            style={{ flex: 1 }}
            onClick={() => { if (mode !== 'day') { setLoading(true); setMode('day'); } }}
          >
            Daily P&amp;L
          </button>
          <button
            type="button"
            className={`btn btn-sm ${mode === 'month' ? 'btn-primary' : 'btn-outline'}`}
            style={{ flex: 1 }}
            onClick={() => { if (mode !== 'month') { setLoading(true); setMode('month'); } }}
          >
            Monthly P&amp;L
          </button>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          {mode === 'day' ? (
            <div className="form-group" style={{ flex: '1 1 160px', minWidth: 0, marginBottom: 0 }}>
              <label className="form-label">Select Date</label>
              <input
                type="date"
                className="form-input"
                value={selectedDate}
                max={todayStr}
                onChange={(e) => { setLoading(true); setSelectedDate(e.target.value); }}
                style={{ marginBottom: 0, minWidth: 0 }}
              />
            </div>
          ) : (
            <div className="form-group" style={{ flex: '1 1 160px', minWidth: 0, marginBottom: 0 }}>
              <label className="form-label">Select Month</label>
              <input
                type="month"
                className="form-input"
                value={selectedMonth}
                max={currentMonthStr}
                onChange={(e) => { setLoading(true); setSelectedMonth(e.target.value); }}
                style={{ marginBottom: 0, minWidth: 0 }}
              />
            </div>
          )}

          <button
            type="button"
            className="btn btn-outline"
            onClick={fetchReport}
            disabled={loading}
            style={{ height: 42, flex: '0 0 auto', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border-light)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={includeExpenses}
              onChange={(e) => setIncludeExpenses(e.target.checked)}
              style={{ width: 16, height: 16 }}
            />
            Include Shift &amp; Station Expenses in Net P&amp;L
          </label>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {report?.period ? `Period: ${report.period.startDate} to ${report.period.endDate}` : ''}
          </span>
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 30, color: 'var(--text-muted)' }}>
          Calculating profit &amp; loss...
        </div>
      ) : report && summary ? (
        <div id="pnl-report-content">
          <div className="pdf-header" style={{ display: 'none', marginBottom: 18 }}>
            <h2 style={{ fontSize: 20, margin: 0 }}>Profit &amp; Loss Report</h2>
            <div style={{ color: '#666', fontSize: 13, marginTop: 4 }}>
              Period: {report.period.startDate} to {report.period.endDate} ({includeExpenses ? 'Net P&L incl. Expenses' : 'Gross Profit excl. Expenses'})
            </div>
            <div style={{ height: 1, background: '#eee', margin: '10px 0' }}></div>
          </div>

          {/* Warnings for missing dips or purchase rates */}
          {report.warnings?.length > 0 && (
            <div
              className="card"
              style={{
                marginBottom: 16,
                background: 'rgba(255, 193, 7, 0.08)',
                border: '1px solid rgba(255, 193, 7, 0.45)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13, color: '#b45309', marginBottom: 6 }}>
                <AlertTriangle size={16} /> Data Completeness Notes
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                {report.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
              <div style={{ display: 'flex', gap: 12, marginTop: 8, fontSize: 12, fontWeight: 600 }}>
                <Link href="/tanks" style={{ color: 'var(--accent)' }}>Log Tank Dips →</Link>
                <Link href="/fuel-rates" style={{ color: 'var(--accent)' }}>Configure Purchase Rates →</Link>
              </div>
            </div>
          )}

          {/* Hero Summary Cards */}
          <div className="stats-grid" style={{ marginBottom: 20 }}>
            <div
              className="stat-card full-width"
              style={{
                textAlign: 'center',
                background: displayedFinalProfit >= 0 ? 'rgba(64, 192, 87, 0.1)' : 'rgba(250, 82, 82, 0.1)',
                border: `2px solid ${displayedFinalProfit >= 0 ? 'var(--success)' : 'var(--danger)'}`,
              }}
            >
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: displayedFinalProfit >= 0 ? 'var(--success)' : 'var(--danger)', textTransform: 'uppercase' }}>
                {displayedFinalProfit >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                {includeExpenses
                  ? (displayedFinalProfit >= 0 ? 'Net Profit' : 'Net Loss')
                  : (displayedFinalProfit >= 0 ? 'Gross Profit (Before Expenses)' : 'Gross Loss (Before Expenses)')}
              </div>
              <div
                className="stat-value"
                style={{
                  fontSize: 28,
                  marginTop: 6,
                  color: displayedFinalProfit >= 0 ? 'var(--success)' : 'var(--danger)',
                }}
              >
                {formatCurrency(displayedFinalProfit)}
              </div>
              {!summary.hasPurchaseRates && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                  Based on Dip Variance (set Purchase Rates in Fuel Rates for full dealer margin)
                </div>
              )}
            </div>

            <div className="stat-card" style={{ textAlign: 'center' }}>
              <div className="stat-value" style={{ fontSize: 18, color: 'var(--accent)' }}>
                {formatCurrency(summary.totalMeterRevenue)}
              </div>
              <div className="stat-label">Fuel Revenue ({summary.totalMeterSaleL.toLocaleString('en-IN')} L)</div>
            </div>

            <div className="stat-card" style={{ textAlign: 'center' }}>
              <div className="stat-value" style={{ fontSize: 18, color: summary.grossProfit >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                {formatCurrency(summary.grossProfit)}
              </div>
              <div className="stat-label">Gross Profit (Fuel &amp; Dip)</div>
            </div>

            <div className="stat-card" style={{ textAlign: 'center' }}>
              <div
                className="stat-value"
                style={{
                  fontSize: 18,
                  color: summary.totalVarianceL === null
                    ? 'var(--text-muted)'
                    : summary.totalVarianceL >= 0 ? 'var(--success)' : 'var(--danger)',
                }}
              >
                {formatSignedLiters(summary.totalVarianceL)}
              </div>
              <div className="stat-label">
                Dip Variance {summary.totalDipVarianceValue !== null ? `(${formatCurrency(summary.totalDipVarianceValue)})` : ''}
              </div>
            </div>

            <div className="stat-card" style={{ textAlign: 'center' }}>
              <div className="stat-value" style={{ fontSize: 18, color: 'var(--danger)' }}>
                {formatCurrency(summary.totalExpenses)}
              </div>
              <div className="stat-label">
                Total Expenses {includeExpenses ? '(Deducted)' : '(Excluded)'}
              </div>
            </div>
          </div>

          {/* Fuel Dip vs Meter Sale Reconciliation */}
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <span className="card-title" style={{ margin: 0 }}>Tank Dip vs. Meter Sale Reconciliation</span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Dipped Out = Opening + Received − Closing
              </span>
            </div>

            {report.fuelReconciliation.length === 0 ? (
              <div className="empty-state" style={{ padding: 20 }}>
                <div className="empty-state-text">No liquid fuel data for this period.</div>
              </div>
            ) : (
              <>
                <div className="table-responsive pnl-desktop-only">
                  <table className="report-table pnl-table">
                    <thead>
                      <tr>
                        <th>Fuel</th>
                        <th className="text-right">Open Dip</th>
                        <th className="text-right">Received</th>
                        <th className="text-right">Close Dip</th>
                        <th className="text-right">Dipped Out</th>
                        <th className="text-right">Meter Sale</th>
                        <th className="text-right">Variance</th>
                        <th className="text-right">Revenue</th>
                        <th className="text-right">Fuel Cost</th>
                        <th className="text-right">Gross P&amp;L</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.fuelReconciliation.map((f) => (
                        <tr key={f.fuelType}>
                          <td style={{ fontWeight: 600 }}>{f.fuelType}</td>
                          <td className="text-right">{f.openingStockL !== null ? `${f.openingStockL.toLocaleString('en-IN')} L` : '—'}</td>
                          <td className="text-right">{f.receivedL > 0 ? `+${f.receivedL.toLocaleString('en-IN')} L` : '0 L'}</td>
                          <td className="text-right">{f.closingStockL !== null ? `${f.closingStockL.toLocaleString('en-IN')} L` : '—'}</td>
                          <td className="text-right" style={{ fontWeight: 600 }}>
                            {f.dippedOutL !== null ? `${f.dippedOutL.toLocaleString('en-IN')} L` : '—'}
                          </td>
                          <td className="text-right" style={{ fontWeight: 600 }}>
                            {f.meterSaleL.toLocaleString('en-IN')} L
                          </td>
                          <td
                            className="text-right"
                            style={{
                              fontWeight: 600,
                              color: f.varianceL === null ? 'var(--text-muted)' : f.varianceL >= 0 ? 'var(--success)' : 'var(--danger)',
                            }}
                          >
                            {formatSignedLiters(f.varianceL)}
                          </td>
                          <td className="text-right">{formatCurrency(f.meterRevenue)}</td>
                          <td className="text-right">{f.hasPurchaseRate ? formatCurrency(f.fuelCost) : '—'}</td>
                          <td
                            className="text-right"
                            style={{
                              fontWeight: 700,
                              color: f.grossProfit >= 0 ? 'var(--success)' : 'var(--danger)',
                            }}
                          >
                            {formatCurrency(f.grossProfit)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Total</td>
                        <td colSpan={3}></td>
                        <td className="text-right">
                          {summary.totalDippedOutL !== null ? `${summary.totalDippedOutL.toLocaleString('en-IN')} L` : '—'}
                        </td>
                        <td className="text-right">{summary.totalMeterSaleL.toLocaleString('en-IN')} L</td>
                        <td
                          className="text-right"
                          style={{ color: summary.totalVarianceL === null ? 'var(--text-muted)' : summary.totalVarianceL >= 0 ? 'var(--success)' : 'var(--danger)' }}
                        >
                          {formatSignedLiters(summary.totalVarianceL)}
                        </td>
                        <td className="text-right">{formatCurrency(summary.totalMeterRevenue)}</td>
                        <td className="text-right">{summary.totalFuelCost > 0 ? formatCurrency(summary.totalFuelCost) : '—'}</td>
                        <td
                          className="text-right"
                          style={{ color: summary.grossProfit >= 0 ? 'var(--success)' : 'var(--danger)' }}
                        >
                          {formatCurrency(summary.grossProfit)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Mobile Card List */}
                <div className="pnl-mobile-only">
                  {report.fuelReconciliation.map((f) => (
                    <div key={f.fuelType} className="pnl-mobile-card">
                      <div className="pnl-mobile-card-head">
                        <span style={{ fontWeight: 700, fontSize: 14 }}>{f.fuelType}</span>
                        <span style={{ fontWeight: 700, fontSize: 14, color: f.grossProfit >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                          {formatCurrency(f.grossProfit)}
                        </span>
                      </div>
                      <div className="pnl-mobile-grid">
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Open / Close Dip</span>
                          <span className="pnl-mobile-v">
                            {f.openingStockL !== null ? f.openingStockL.toLocaleString('en-IN') : '—'} → {f.closingStockL !== null ? `${f.closingStockL.toLocaleString('en-IN')} L` : '—'}
                          </span>
                        </div>
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Tanker Received</span>
                          <span className="pnl-mobile-v">{f.receivedL > 0 ? `+${f.receivedL.toLocaleString('en-IN')} L` : '0 L'}</span>
                        </div>
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Dipped Out</span>
                          <span className="pnl-mobile-v">{f.dippedOutL !== null ? `${f.dippedOutL.toLocaleString('en-IN')} L` : '—'}</span>
                        </div>
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Meter Sale</span>
                          <span className="pnl-mobile-v">{f.meterSaleL.toLocaleString('en-IN')} L</span>
                        </div>
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Dip Variance</span>
                          <span className="pnl-mobile-v" style={{ color: f.varianceL === null ? 'var(--text-muted)' : f.varianceL >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                            {formatSignedLiters(f.varianceL)}
                          </span>
                        </div>
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Sale Revenue</span>
                          <span className="pnl-mobile-v">{formatCurrency(f.meterRevenue)}</span>
                        </div>
                        {f.hasPurchaseRate && (
                          <div className="pnl-mobile-kv">
                            <span className="pnl-mobile-k">Fuel Cost</span>
                            <span className="pnl-mobile-v">{formatCurrency(f.fuelCost)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Non-Tank Sales (CNG & Inventory) */}
          {(report.otherRevenue.cngRevenue > 0 || report.otherRevenue.inventoryRevenue > 0) && (
            <div className="card" style={{ marginBottom: 16 }}>
              <div className="card-header">
                <span className="card-title" style={{ margin: 0 }}>Non-Tank Sales (Excluded from Liquid Dip Variance)</span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 13 }}>
                {report.otherRevenue.cngRevenue > 0 && (
                  <div style={{ flex: '1 1 200px', padding: 12, background: 'var(--bg-input)', borderRadius: 8 }}>
                    <div style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>CNG Sales ({report.otherRevenue.cngQtyKg.toLocaleString('en-IN')} kg)</div>
                    <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{formatCurrency(report.otherRevenue.cngRevenue)}</div>
                    {report.otherRevenue.cngGrossProfit > 0 && (
                      <div style={{ fontSize: 12, color: 'var(--success)', marginTop: 2 }}>
                        Margin: {formatCurrency(report.otherRevenue.cngGrossProfit)}
                      </div>
                    )}
                  </div>
                )}
                {report.otherRevenue.inventoryRevenue > 0 && (
                  <div style={{ flex: '1 1 200px', padding: 12, background: 'var(--bg-input)', borderRadius: 8 }}>
                    <div style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>Packaged Lubes / Inventory ({report.otherRevenue.inventoryCount} entries)</div>
                    <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{formatCurrency(report.otherRevenue.inventoryRevenue)}</div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Expenses Breakdown */}
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <span className="card-title" style={{ margin: 0 }}>
                Expenses Breakdown ({formatCurrency(report.expensesSummary.totalExpenses)})
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                Shift: {formatCurrency(report.expensesSummary.shiftExpensesTotal)} · Station: {formatCurrency(report.expensesSummary.stationExpensesTotal)}
              </span>
            </div>

            {report.expensesSummary.shiftExpenseItems.length === 0 && report.expensesSummary.stationExpenseItems.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '8px 0' }}>
                No shift or station overhead expenses recorded for this period.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {report.expensesSummary.stationExpenseItems.length > 0 && (
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6, textTransform: 'uppercase' }}>
                      Station Overhead Expenses
                    </div>
                    <div className="table-responsive pnl-desktop-only">
                      <table className="report-table pnl-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Category</th>
                            <th>Description</th>
                            <th className="text-right">Amount</th>
                            {userRole === 'admin' && <th></th>}
                          </tr>
                        </thead>
                        <tbody>
                          {report.expensesSummary.stationExpenseItems.map((exp) => (
                            <tr key={exp._id}>
                              <td>{exp.date}</td>
                              <td><span className="badge">{exp.category}</span></td>
                              <td style={{ whiteSpace: 'normal' }}>{exp.description}</td>
                              <td className="text-right" style={{ fontWeight: 600, color: 'var(--danger)' }}>
                                {formatCurrency(exp.amount)}
                              </td>
                              {userRole === 'admin' && (
                                <td className="text-right">
                                  <button
                                    type="button"
                                    className="btn-icon danger"
                                    title="Delete expense"
                                    onClick={() => handleDeleteExpense(exp._id)}
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="pnl-mobile-only">
                      {report.expensesSummary.stationExpenseItems.map((exp) => (
                        <div key={exp._id} className="pnl-mobile-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>{exp.description}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                              {exp.date} · {exp.category}
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                            <span style={{ fontWeight: 700, color: 'var(--danger)', fontSize: 13 }}>
                              {formatCurrency(exp.amount)}
                            </span>
                            {userRole === 'admin' && (
                              <button
                                type="button"
                                className="btn-icon danger"
                                title="Delete expense"
                                onClick={() => handleDeleteExpense(exp._id)}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {report.expensesSummary.shiftExpenseItems.length > 0 && (
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6, textTransform: 'uppercase' }}>
                      Shift Expenses (From Daily Sales)
                    </div>
                    <div className="table-responsive pnl-desktop-only">
                      <table className="report-table pnl-table">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Operator</th>
                            <th>Description</th>
                            <th className="text-right">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {report.expensesSummary.shiftExpenseItems.map((exp, idx) => (
                            <tr key={idx}>
                              <td>{exp.date}</td>
                              <td>{exp.operatorName || '—'}</td>
                              <td style={{ whiteSpace: 'normal' }}>{exp.description}</td>
                              <td className="text-right" style={{ fontWeight: 600, color: 'var(--danger)' }}>
                                {formatCurrency(exp.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="pnl-mobile-only">
                      {report.expensesSummary.shiftExpenseItems.map((exp, idx) => (
                        <div key={idx} className="pnl-mobile-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>{exp.description}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                              {exp.date} · {exp.operatorName || '—'}
                            </div>
                          </div>
                          <span style={{ fontWeight: 700, color: 'var(--danger)', fontSize: 13, flexShrink: 0 }}>
                            {formatCurrency(exp.amount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Daily Trend Table (Month mode) */}
          {mode === 'month' && report.dailyBreakdown.length > 0 && (
            <div className="card">
              <div className="card-header">
                <span className="card-title" style={{ margin: 0 }}>Day-by-Day Profit &amp; Loss</span>
              </div>
              <div className="table-responsive pnl-desktop-only">
                <table className="report-table pnl-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className="text-right">Dipped Out</th>
                      <th className="text-right">Meter Sale</th>
                      <th className="text-right">Variance</th>
                      <th className="text-right">Revenue</th>
                      <th className="text-right">Gross P&amp;L</th>
                      <th className="text-right">Expenses</th>
                      <th className="text-right">{includeExpenses ? 'Net P&L' : 'Final P&L'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.dailyBreakdown.map((d) => {
                      const dayFinal = includeExpenses ? d.netProfit : d.grossProfit;
                      return (
                        <tr key={d.date} className="hover-row">
                          <td>{d.date}</td>
                          <td className="text-right">{d.dippedOutL !== null ? `${d.dippedOutL.toLocaleString('en-IN')} L` : '—'}</td>
                          <td className="text-right">{d.meterSaleL.toLocaleString('en-IN')} L</td>
                          <td
                            className="text-right"
                            style={{ color: d.varianceL === null ? 'var(--text-muted)' : d.varianceL >= 0 ? 'var(--success)' : 'var(--danger)' }}
                          >
                            {formatSignedLiters(d.varianceL)}
                          </td>
                          <td className="text-right">{formatCurrency(d.meterRevenue)}</td>
                          <td className="text-right" style={{ color: d.grossProfit >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                            {formatCurrency(d.grossProfit)}
                          </td>
                          <td className="text-right" style={{ color: d.totalExpenses > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
                            {formatCurrency(d.totalExpenses)}
                          </td>
                          <td className="text-right" style={{ fontWeight: 700, color: dayFinal >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                            {formatCurrency(dayFinal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="pnl-mobile-only">
                {report.dailyBreakdown.map((d) => {
                  const dayFinal = includeExpenses ? d.netProfit : d.grossProfit;
                  return (
                    <div key={d.date} className="pnl-mobile-card">
                      <div className="pnl-mobile-card-head">
                        <span style={{ fontWeight: 700, fontSize: 13 }}>{d.date}</span>
                        <span style={{ fontWeight: 700, fontSize: 14, color: dayFinal >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                          {formatCurrency(dayFinal)}
                        </span>
                      </div>
                      <div className="pnl-mobile-grid">
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Dipped Out</span>
                          <span className="pnl-mobile-v">{d.dippedOutL !== null ? `${d.dippedOutL.toLocaleString('en-IN')} L` : '—'}</span>
                        </div>
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Meter Sale</span>
                          <span className="pnl-mobile-v">{d.meterSaleL.toLocaleString('en-IN')} L</span>
                        </div>
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Variance</span>
                          <span className="pnl-mobile-v" style={{ color: d.varianceL === null ? 'var(--text-muted)' : d.varianceL >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                            {formatSignedLiters(d.varianceL)}
                          </span>
                        </div>
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Revenue</span>
                          <span className="pnl-mobile-v">{formatCurrency(d.meterRevenue)}</span>
                        </div>
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Gross P&amp;L</span>
                          <span className="pnl-mobile-v" style={{ color: d.grossProfit >= 0 ? 'var(--success)' : 'var(--danger)' }}>
                            {formatCurrency(d.grossProfit)}
                          </span>
                        </div>
                        <div className="pnl-mobile-kv">
                          <span className="pnl-mobile-k">Expenses</span>
                          <span className="pnl-mobile-v" style={{ color: d.totalExpenses > 0 ? 'var(--danger)' : 'var(--text-muted)' }}>
                            {formatCurrency(d.totalExpenses)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Add Station Expense Modal */}
      <Modal isOpen={showExpenseModal} onClose={() => setShowExpenseModal(false)} title="Add Station Expense">
        <form onSubmit={handleAddExpense}>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Date *</label>
              <input
                className="form-input"
                type="date"
                value={expDate}
                max={todayStr}
                onChange={(e) => setExpDate(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Category *</label>
              <select
                className="form-input"
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Description *</label>
            <input
              className="form-input"
              type="text"
              value={expDesc}
              onChange={(e) => setExpDesc(e.target.value)}
              placeholder="e.g. Monthly Electricity Bill"
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Amount (₹) *</label>
            <input
              className="form-input"
              type="number"
              step="0.01"
              min="0.01"
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={savingExpense} style={{ marginTop: 12 }}>
            {savingExpense ? 'Saving...' : 'Save Expense'}
          </button>
        </form>
      </Modal>

      {toast && <Toast message={toast} onDone={() => setToast('')} />}
    </div>
  );
}
