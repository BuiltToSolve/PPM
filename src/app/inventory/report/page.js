'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Toast from '@/components/Toast';
import { apiFetch } from '@/lib/apiClient';
import { downloadCSV } from '@/lib/exportCsv';

function InventoryReportContent() {
  const searchParams = useSearchParams();
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  
  const queryStartDate = searchParams.get('startDate');
  const queryEndDate = searchParams.get('endDate');
  const [startDate, setStartDate] = useState(queryStartDate || todayStr);
  const [endDate, setEndDate] = useState(queryEndDate || todayStr);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');
  const [userRole, setUserRole] = useState('admin');
  const [isExporting, setIsExporting] = useState(false);

  const fetchReport = useCallback(async (sDate = startDate, eDate = endDate) => {
    if (!sDate || !eDate) {
      setToast('Please select start and end dates');
      return;
    }
    if (sDate > eDate) {
      setToast('Start date cannot be after end date');
      return;
    }
    setLoading(true);
    try {
      const [data, authData] = await Promise.all([
        apiFetch(`/api/inventory-report?startDate=${sDate}&endDate=${eDate}`),
        apiFetch('/api/auth/me')
      ]);
      setReport(data);
      setUserRole(authData.role);
    } catch (err) {
      setToast(err.message || 'Error loading report');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    let ignore = false;
    async function load() {
      if (queryStartDate && queryEndDate) {
        setLoading(true);
        try {
          const [data, authData] = await Promise.all([
            apiFetch(`/api/inventory-report?startDate=${queryStartDate}&endDate=${queryEndDate}`),
            apiFetch('/api/auth/me')
          ]);
          if (!ignore) {
            setReport(data);
            setUserRole(authData.role);
          }
        } catch (err) {
          if (!ignore) setToast(err.message || 'Error loading report');
        } finally {
          if (!ignore) setLoading(false);
        }
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, [queryStartDate, queryEndDate]);

  async function handleSettle(saleId) {
    try {
      await apiFetch(`/api/daily-sales/${saleId}`, {
        method: 'PUT',
        body: JSON.stringify({ debtSettled: true }),
      });
      setToast('Debt marked as settled');
      fetchReport();
    } catch (err) {
      setToast(err.message || 'Error settling debt');
    }
  }

  async function handleSettleEntry(saleId, index) {
    try {
      await apiFetch(`/api/daily-sales/${saleId}`, {
        method: 'PUT',
        body: JSON.stringify({ settleDebtEntryIndex: index }),
      });
      setToast('Debt entry settled');
      fetchReport();
    } catch (err) {
      setToast(err.message || 'Error settling debt entry');
    }
  }

  const exportToPDF = async () => {
    setIsExporting(true);
    try {
      const html2pdf = (await import('html2pdf.js')).default;
      const element = document.getElementById('report-content');
      
      const opt = {
        margin:       [10, 10, 10, 10],
        filename:     `inventory-report-${startDate}-to-${endDate}.pdf`,
        image:        { type: 'jpeg', quality: 0.98 },
        html2canvas:  { scale: 2, useCORS: true },
        jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }
      };
      
      const buttons = element.querySelectorAll('button');
      buttons.forEach(btn => btn.style.display = 'none');
      
      const pdfHeader = element.querySelector('.pdf-header');
      if (pdfHeader) pdfHeader.style.display = 'block';

      element.style.background = 'white';
      element.classList.add('pdf-export-mode');

      try {
        await html2pdf().set(opt).from(element).save();
      } finally {
        element.classList.remove('pdf-export-mode');
        element.style.background = '';
        if (pdfHeader) pdfHeader.style.display = 'none';
        buttons.forEach(btn => btn.style.display = '');
      }
      
      setToast('PDF exported successfully');
    } catch (err) {
      console.error(err);
      setToast('Error exporting PDF');
    } finally {
      setIsExporting(false);
    }
  };

  const exportToCSV = () => {
    if (!report) {
      setToast('No report data available to export');
      return;
    }

    let rows = [];
    if (report.itemBreakdown && Object.keys(report.itemBreakdown).length > 0) {
      rows = Object.entries(report.itemBreakdown).map(([name, info]) => ({
        Period: `${startDate} to ${endDate}`,
        ItemName: name,
        QuantitySold: info.qty || 0,
        Rate: info.rate || 0,
        TotalAmount: info.amount || 0,
      }));
    } else if (report.sales && report.sales.length > 0) {
      rows = report.sales.map((s) => ({
        Date: s.date,
        Operator: s.operatorName,
        Items: s.items ? s.items.map(i => `${i.name} (x${i.quantity || 1})`).join('; ') : '',
        TotalAmount: s.totalAmount || 0,
        Cash: s.cashAmount || 0,
        Digital: s.digitalAmount || 0,
        HP: s.hpAmount || 0,
        Debt: s.debtAmount || 0,
      }));
    }

    if (rows.length === 0) {
      setToast('No inventory sales records to export');
      return;
    }

    const ok = downloadCSV(`inventory-report-${startDate}-to-${endDate}.csv`, rows);
    if (ok) {
      setToast('CSV exported successfully');
    } else {
      setToast('Failed to export CSV: No records found');
    }
  };

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">Inventory Sales Report</h1>
        {report && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button 
              className="btn btn-sm btn-outline" 
              onClick={exportToCSV}
            >
              Export CSV
            </button>
            <button 
              className="btn btn-sm btn-outline" 
              onClick={exportToPDF} 
              disabled={isExporting}
            >
              {isExporting ? 'Exporting...' : 'Export PDF'}
            </button>
          </div>
        )}
      </div>

      {/* Date Filter */}
      <div className="card">
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
          <div className="form-group">
            <label className="form-label">Start Date</label>
            <input
              className="form-input"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              max={todayStr}
            />
          </div>
          <div className="form-group">
            <label className="form-label">End Date</label>
            <input
              className="form-input"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              max={todayStr}
            />
          </div>
        </div>
        <button
          className="btn btn-primary btn-block"
          onClick={() => fetchReport(startDate, endDate)}
          disabled={loading}
          style={{ marginTop: 4 }}
        >
          {loading ? 'Loading...' : 'Generate Report'}
        </button>
      </div>

      {/* Report Results */}
      {report && (
        <div id="report-content">
          <div className="pdf-header" style={{ display: 'none', marginBottom: 20 }}>
            <h2 style={{ fontSize: 22, margin: 0 }}>Inventory Sales Report</h2>
            <div style={{ color: '#666', fontSize: 14, marginTop: 4 }}>
              Period: {new Date(startDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} to {new Date(endDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
            </div>
            <div style={{ height: 1, background: '#eee', margin: '12px 0' }}></div>
          </div>

          {/* Grand Totals */}
          <div className="stats-grid">
            <div className="stat-card accent full-width">
              <div className="stat-value">₹{report.grandTotal.toLocaleString('en-IN')}</div>
              <div className="stat-label">Total Inventory Sales ({report.totalEntries} entries)</div>
            </div>
            <div className="stat-card">
              <div className="stat-value" style={{ fontSize: 18, color: 'var(--success)' }}>
                ₹{report.grandCash.toLocaleString('en-IN')}
              </div>
              <div className="stat-label">Cash</div>
            </div>
            <div className="stat-card">
              <div className="stat-value" style={{ fontSize: 18, color: 'var(--accent)' }}>
                ₹{report.grandDigital.toLocaleString('en-IN')}
              </div>
              <div className="stat-label">Digital</div>
            </div>
            <div className="stat-card">
              <div className="stat-value" style={{ fontSize: 18, color: 'var(--accent-alt, #007aff)' }}>
                ₹{report.grandHp?.toLocaleString('en-IN') || 0}
              </div>
              <div className="stat-label">HP</div>
            </div>
            {report.grandDebt > 0 && (
              <div className="stat-card">
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div>
                    <div className="stat-value" style={{ fontSize: 18, color: 'var(--danger)' }}>
                      ₹{report.grandDebt.toLocaleString('en-IN')}
                    </div>
                    <div className="stat-label">Total Debt</div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', borderTop: '1px solid var(--border-light)', paddingTop: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="stat-label" style={{ fontSize: 12 }}>Settled</span>
                      <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--success)' }}>
                        ₹{(report.grandDebt - report.grandUnsettledDebt).toLocaleString('en-IN')}
                      </span>
                    </div>
                    {report.grandUnsettledDebt > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="stat-label" style={{ fontSize: 12 }}>Unsettled</span>
                        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--warning)' }}>
                          ₹{report.grandUnsettledDebt.toLocaleString('en-IN')}
                        </span>
                      </div>
                    )}
                  </div>
                  {report.grandUnsettledDebt === 0 && report.grandDebt > 0 && (
                    <div style={{ marginTop: 2 }}>
                      <span className="badge badge-active" style={{ fontSize: 12, padding: '4px 8px' }}>All Settled ✓</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Item Breakdown */}
          {Object.keys(report.itemBreakdown).length > 0 && (
            <>
              <div className="section-title">Item-wise Details</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
                {Object.entries(report.itemBreakdown).map(([item, info]) => (
                  <div key={item} style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '12px 16px',
                    borderRadius: 8,
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border-light)',
                  }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 15, color: 'var(--text-primary)' }}>{item}</div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: 13, marginTop: 2 }}>
                        {info.qty} units <span style={{ color: 'var(--text-muted)' }}>@</span> ₹{info.rate}/unit
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 2 }}>Total Amount</div>
                      <span style={{ fontWeight: 700, color: 'var(--accent)', fontSize: 15 }}>
                        ₹{info.amount.toLocaleString('en-IN')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* Daily Breakdown -> Sale Entries */}
          <div className="section-title">Sales Entries</div>

          {report.sales.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-icon">📋</div>
              <div className="empty-state-text">No inventory sales in this period</div>
            </div>
          ) : (
            <div className="card" style={{ padding: 0, overflow: 'auto' }}>
              <table className="report-table">
                <thead>
                  <tr>
                    <th>Details</th>
                    <th className="text-right">Amount</th>
                    <th className="text-right">Payments & Debt</th>
                  </tr>
                </thead>
                <tbody>
                  {report.sales.map((sale) => (
                    <tr key={sale._id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{sale.operatorName}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                          {sale.items?.map(i => `${i.name} (${i.quantity})`).join(', ')}
                        </div>
                      </td>
                      <td className="text-right" style={{ fontWeight: 600 }}>
                        ₹{(sale.totalAmount || 0).toLocaleString('en-IN')}
                      </td>
                      <td className="text-right">
                        <div className="payment-badges" style={{ justifyContent: 'flex-end', marginTop: 0 }}>
                          {(sale.cashAmount > 0) && <span className="payment-badge cash" style={{ padding: '4px 8px', fontSize: 12 }}>💵 ₹{sale.cashAmount.toLocaleString('en-IN')}</span>}
                          {(sale.digitalAmount > 0) && <span className="payment-badge digital" style={{ padding: '4px 8px', fontSize: 12 }}>📱 ₹{sale.digitalAmount.toLocaleString('en-IN')}</span>}
                          {(sale.hpAmount > 0) && <span className="payment-badge hp" style={{ padding: '4px 8px', fontSize: 12 }}>⛽ ₹{sale.hpAmount.toLocaleString('en-IN')}</span>}
                          {(sale.debtAmount > 0) && <span className={`payment-badge ${sale.debtSettled ? 'cash' : 'debt'}`} style={{ padding: '4px 8px', fontSize: 12 }}>📝 ₹{sale.debtAmount.toLocaleString('en-IN')}</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td className="text-right" style={{ fontWeight: 700 }}>₹{report.grandTotal.toLocaleString('en-IN')}</td>
                    <td className="text-right">
                      <div className="payment-badges" style={{ justifyContent: 'flex-end', marginTop: 0 }}>
                        <span className="payment-badge cash" style={{ padding: '4px 8px', fontSize: 12 }}>💵 ₹{report.grandCash.toLocaleString('en-IN')}</span>
                        <span className="payment-badge digital" style={{ padding: '4px 8px', fontSize: 12 }}>📱 ₹{report.grandDigital.toLocaleString('en-IN')}</span>
                        <span className="payment-badge hp" style={{ padding: '4px 8px', fontSize: 12 }}>⛽ ₹{(report.grandHp || 0).toLocaleString('en-IN')}</span>
                        {report.grandDebt > 0 && <span className="payment-badge debt" style={{ padding: '4px 8px', fontSize: 12 }}>📝 ₹{report.grandDebt.toLocaleString('en-IN')}</span>}
                      </div>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Debt Details with Settle Buttons */}
          {report.debtSales.length > 0 && (
            <>
              <div className="section-title">Debt Details</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 16 }}>
                {report.debtSales.map((ds) => (
                  <div key={ds._id} style={{
                    padding: 12,
                    borderRadius: 8,
                    border: `1px solid ${ds.debtSettled ? 'rgba(64, 192, 87, 0.3)' : 'rgba(250, 82, 82, 0.3)'}`,
                    background: ds.debtSettled ? 'rgba(64, 192, 87, 0.05)' : 'rgba(250, 82, 82, 0.05)'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: ds.debtEntries?.length > 0 ? 12 : 0 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 14 }}>{ds.operatorName}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                          {ds.itemsStr} · Sale: ₹{ds.totalAmount?.toLocaleString('en-IN')}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontSize: 15, fontWeight: 700, color: ds.debtSettled ? 'var(--success)' : 'var(--danger)' }}>
                          Debt: ₹{ds.debtAmount.toLocaleString('en-IN')}
                        </div>
                        {ds.debtSettled ? (
                          <span className="badge badge-active" style={{ marginTop: 4 }}>Settled ✓</span>
                        ) : (
                          userRole !== 'viewer' && (
                            <button
                              className="btn btn-sm btn-outline"
                              style={{
                                marginTop: 4,
                                fontSize: 11,
                                padding: '3px 8px',
                                borderColor: 'var(--danger)',
                                color: 'var(--danger)',
                                background: 'white'
                              }}
                              onClick={() => handleSettle(ds._id)}
                            >
                              {ds.debtEntries && ds.debtEntries.length > 0 ? 'Settle All' : 'Mark Settled'}
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {ds.debtEntries && ds.debtEntries.length > 0 && (
                      <div style={{ fontSize: 13, borderTop: '1px dashed rgba(0,0,0,0.1)', paddingTop: 8 }}>
                        {ds.debtEntries.map((entry, idx) => (
                          <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, paddingBottom: 6 }}>
                            <span style={{ textDecoration: entry.settled ? 'line-through' : 'none', color: entry.settled ? 'var(--success)' : 'var(--text-primary)', fontWeight: 500 }}>
                              {entry.clientName}: ₹{entry.amount.toLocaleString('en-IN')}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              {!entry.settled && !ds.debtSettled && userRole !== 'viewer' && (
                                <button
                                  className="btn btn-sm btn-outline"
                                  style={{ fontSize: 11, padding: '2px 8px', background: 'white' }}
                                  onClick={() => handleSettleEntry(ds._id, idx)}
                                >
                                  Settle
                                </button>
                              )}
                              {entry.settled && (
                                <span style={{ fontSize: 11, color: 'var(--success)', fontWeight: 600 }}>✓</span>
                              )}
                            </div>
                          </div>
                        ))}
                        {!ds.debtSettled && ds.debtEntries && ds.debtEntries.length > 0 && (
                          <div style={{ fontSize: 12, fontWeight: 600, marginTop: 4, color: 'var(--danger)' }}>
                            Pending: ₹{ds.debtEntries.reduce((sum, e) => sum + (e.settled ? 0 : (e.amount || 0)), 0).toLocaleString('en-IN')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {toast && <Toast message={toast} onDone={() => setToast('')} />}
    </div>
  );
}

export default function InventoryReportPage() {
  return (
    <Suspense fallback={<div className="page"><div className="loading">Loading...</div></div>}>
      <InventoryReportContent />
    </Suspense>
  );
}
