'use client';

import { useState, useEffect, useCallback } from 'react';
import Modal from '@/components/Modal';
import Toast from '@/components/Toast';
import { apiFetch } from '@/lib/apiClient';
import { getDaysInMonth, calculateSalaryBreakdown } from '@/lib/operatorFinance';

const PAYMENT_MODES = ['Cash', 'UPI / Online', 'Bank Transfer (NEFT/RTGS)', 'Cheque'];

export default function OperatorsPage() {
  const [operators, setOperators] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingOp, setEditingOp] = useState(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [opToDelete, setOpToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [monthlySalary, setMonthlySalary] = useState('');
  const [toast, setToast] = useState('');
  const [userRole, setUserRole] = useState('admin');

  // Advance / Repayment Modal
  const [showAdvanceModal, setShowAdvanceModal] = useState(false);
  const [advanceOp, setAdvanceOp] = useState(null);
  const [advanceType, setAdvanceType] = useState('advance_given');
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [advanceMode, setAdvanceMode] = useState('Cash');
  const [advanceDate, setAdvanceDate] = useState('');
  const [advanceNotes, setAdvanceNotes] = useState('');

  // Salary Modal
  const [showSalaryModal, setShowSalaryModal] = useState(false);
  const [salaryOp, setSalaryOp] = useState(null);
  const [salaryMonth, setSalaryMonth] = useState('');
  const [salaryBase, setSalaryBase] = useState('');
  const [salaryWorkingDays, setSalaryWorkingDays] = useState('');
  const [salaryBonus, setSalaryBonus] = useState('0');
  const [salaryAdvDeduct, setSalaryAdvDeduct] = useState('0');
  const [salaryShortageDeduct, setSalaryShortageDeduct] = useState('0');
  const [salaryMode, setSalaryMode] = useState('Cash');
  const [salaryDate, setSalaryDate] = useState('');
  const [salaryNotes, setSalaryNotes] = useState('');
  const [salaryRecordExpense, setSalaryRecordExpense] = useState(true);

  // Ledger Modal
  const [showLedgerModal, setShowLedgerModal] = useState(false);
  const [ledgerData, setLedgerData] = useState(null);
  const [loadingLedger, setLoadingLedger] = useState(false);

  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const currentMonthStr = todayStr.slice(0, 7);

  const fetchOperators = useCallback(async () => {
    try {
      const json = await apiFetch('/api/operators');
      setOperators(json);
    } catch (err) {
      console.error('Failed to load operators', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    async function init() {
      try {
        const [json, auth] = await Promise.all([
          apiFetch('/api/operators'),
          apiFetch('/api/auth/me').catch(() => null),
        ]);
        if (!ignore) {
          setOperators(json);
          if (auth?.role) setUserRole(auth.role);
        }
      } catch (err) {
        console.error('Failed to load operators', err);
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    init();
    return () => {
      ignore = true;
    };
  }, []);

  function openAdd() {
    setEditingOp(null);
    setName('');
    setPhone('');
    setMonthlySalary('');
    setShowModal(true);
  }

  function openEdit(op) {
    setEditingOp(op);
    setName(op.name);
    setPhone(op.phone || '');
    setMonthlySalary(op.monthlySalary ? String(op.monthlySalary) : '');
    setShowModal(true);
  }

  function openAdvance(op, type) {
    setAdvanceOp(op);
    setAdvanceType(type);
    setAdvanceAmount('');
    setAdvanceMode('Cash');
    setAdvanceDate(todayStr);
    setAdvanceNotes('');
    setShowAdvanceModal(true);
  }

  function openSalary(op) {
    const days = getDaysInMonth(currentMonthStr);
    setSalaryOp(op);
    setSalaryMonth(currentMonthStr);
    setSalaryBase(String(op.monthlySalary || 0));
    setSalaryWorkingDays(String(days));
    setSalaryBonus('0');
    const pendingAdv = Math.max(0, Number(op.advanceBalance) || 0);
    setSalaryAdvDeduct(String(pendingAdv));
    setSalaryShortageDeduct('0');
    setSalaryMode('Cash');
    setSalaryDate(todayStr);
    setSalaryNotes('');
    setSalaryRecordExpense(true);
    setShowSalaryModal(true);
  }

  async function openLedger(op) {
    setLedgerData({ operator: op, ledger: [], salaries: [] });
    setLoadingLedger(true);
    setShowLedgerModal(true);
    try {
      const data = await apiFetch(`/api/operators/${op._id}/ledger`);
      setLedgerData(data);
    } catch (err) {
      setToast(err.message || 'Error loading ledger');
    } finally {
      setLoadingLedger(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!name.trim()) return;

    const payload = { name, phone };
    if (userRole === 'admin') {
      payload.monthlySalary = parseFloat(monthlySalary) || 0;
    }

    try {
      if (editingOp) {
        await apiFetch(`/api/operators/${editingOp._id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setToast('Operator updated');
      } else {
        await apiFetch('/api/operators', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setToast('Operator added');
      }
      setShowModal(false);
      fetchOperators();
    } catch (err) {
      setToast(err.message || 'Error saving operator');
    }
  }

  async function handleSaveAdvance(e) {
    e.preventDefault();
    if (!advanceOp || !advanceAmount || parseFloat(advanceAmount) <= 0) {
      setToast('Please enter a valid amount');
      return;
    }
    try {
      await apiFetch(`/api/operators/${advanceOp._id}/advances`, {
        method: 'POST',
        body: JSON.stringify({
          type: advanceType,
          amount: parseFloat(advanceAmount),
          paymentMode: advanceMode,
          date: advanceDate,
          notes: advanceNotes,
        }),
      });
      setToast(
        advanceType === 'advance_given'
          ? `Advance of ₹${advanceAmount} recorded for ${advanceOp.name}`
          : `Repayment of ₹${advanceAmount} received from ${advanceOp.name}`
      );
      setShowAdvanceModal(false);
      fetchOperators();
    } catch (err) {
      setToast(err.message || 'Error saving entry');
    }
  }

  async function handlePaySalary(e) {
    e.preventDefault();
    if (!salaryOp) return;
    try {
      const res = await apiFetch(`/api/operators/${salaryOp._id}/salaries`, {
        method: 'POST',
        body: JSON.stringify({
          month: salaryMonth,
          baseSalary: parseFloat(salaryBase) || 0,
          workingDays: parseFloat(salaryWorkingDays) || getDaysInMonth(salaryMonth),
          totalDaysInMonth: getDaysInMonth(salaryMonth),
          bonus: parseFloat(salaryBonus) || 0,
          advanceDeducted: parseFloat(salaryAdvDeduct) || 0,
          shortageDeducted: parseFloat(salaryShortageDeduct) || 0,
          paymentMode: salaryMode,
          paymentDate: salaryDate,
          notes: salaryNotes,
          recordExpense: salaryRecordExpense,
        }),
      });
      setToast(`Salary paid (₹${res.salary.netPaid.toLocaleString('en-IN')}) to ${salaryOp.name}`);
      setShowSalaryModal(false);
      fetchOperators();
    } catch (err) {
      setToast(err.message || 'Error paying salary');
    }
  }

  async function toggleActive(op) {
    try {
      await apiFetch(`/api/operators/${op._id}`, {
        method: 'PUT',
        body: JSON.stringify({ active: !op.active }),
      });
      setToast(op.active ? 'Operator deactivated' : 'Operator activated');
      fetchOperators();
    } catch (err) {
      setToast(err.message || 'Error updating operator');
    }
  }

  function promptDelete(op) {
    setOpToDelete(op);
    setShowDeleteModal(true);
  }

  async function handleDelete() {
    if (!opToDelete) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/operators/${opToDelete._id}`, {
        method: 'DELETE',
      });
      setToast(`Operator "${opToDelete.name}" deleted`);
      setShowDeleteModal(false);
      setOpToDelete(null);
      fetchOperators();
    } catch (err) {
      setToast(err.message || 'Error deleting operator');
    } finally {
      setDeleting(false);
    }
  }

  const activeOperators = operators.filter((o) => o.active);
  const totalMonthlyPayroll = activeOperators.reduce((sum, o) => sum + (Number(o.monthlySalary) || 0), 0);
  const totalPendingAdvances = operators.reduce((sum, o) => sum + Math.max(0, Number(o.advanceBalance) || 0), 0);

  const salaryPreview = calculateSalaryBreakdown({
    month: salaryMonth || currentMonthStr,
    baseSalary: salaryBase,
    workingDays: salaryWorkingDays,
    totalDaysInMonth: getDaysInMonth(salaryMonth || currentMonthStr),
    bonus: salaryBonus,
    advanceDeducted: salaryAdvDeduct,
    shortageDeducted: salaryShortageDeduct,
  });

  if (loading) {
    return (
      <div className="page">
        <div className="loading">Loading operators...</div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1 className="page-title">Operators</h1>
        {userRole !== 'viewer' && (
          <button className="btn btn-primary btn-sm" onClick={openAdd}>+ Add</button>
        )}
      </div>

      {operators.length > 0 && (
        <div className="stats-grid" style={{ marginBottom: 16 }}>
          <div className="stat-card" style={{ textAlign: 'center' }}>
            <div className="stat-value" style={{ color: 'var(--accent)' }}>
              ₹{totalMonthlyPayroll.toLocaleString('en-IN')}
            </div>
            <div className="stat-label">Active Monthly Payroll ({activeOperators.length})</div>
          </div>
          <div className="stat-card" style={{ textAlign: 'center' }}>
            <div className="stat-value" style={{ color: totalPendingAdvances > 0 ? 'var(--danger)' : 'var(--success)' }}>
              ₹{totalPendingAdvances.toLocaleString('en-IN')}
            </div>
            <div className="stat-label">Pending Advances Due</div>
          </div>
        </div>
      )}

      {operators.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">👷</div>
          <div className="empty-state-text">No operators added yet</div>
        </div>
      ) : (
        <div className="desktop-grid-3">
          {operators.map((op) => {
            const advBal = Number(op.advanceBalance) || 0;
            const salary = Number(op.monthlySalary) || 0;
            return (
              <div key={op._id} className="card" style={{ marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <div className="list-item-name" style={{ fontSize: 16, fontWeight: 700 }}>{op.name}</div>
                    <div className="list-item-sub">
                      {op.phone || 'No phone'}
                      <span style={{ margin: '0 6px' }}>·</span>
                      <span className={`badge ${op.active ? 'badge-active' : 'badge-inactive'}`}>
                        {op.active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 16, fontWeight: 700, color: advBal > 0 ? 'var(--danger)' : 'var(--success)' }}>
                      ₹{Math.abs(advBal).toLocaleString('en-IN')}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {advBal > 0 ? 'Advance Due' : advBal < 0 ? 'Credit Balance' : 'Cleared'}
                    </div>
                  </div>
                </div>

                <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', padding: '6px 10px', background: 'var(--bg-input)', borderRadius: 6 }}>
                  <span>Monthly Salary</span>
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {salary > 0 ? `₹${salary.toLocaleString('en-IN')}` : 'Not set'}
                  </strong>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <button className="btn btn-sm btn-outline" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => openLedger(op)}>
                      Ledger
                    </button>
                    {userRole !== 'viewer' && (
                      <>
                        <button className="btn btn-sm btn-outline" style={{ fontSize: 12, padding: '4px 8px' }} onClick={() => openAdvance(op, 'advance_given')}>
                          Give Advance
                        </button>
                        <button className="btn btn-sm btn-outline" style={{ fontSize: 12, padding: '4px 8px', color: 'var(--success)', borderColor: 'rgba(64,192,87,0.4)' }} onClick={() => openAdvance(op, 'repayment_received')}>
                          Repay
                        </button>
                      </>
                    )}
                    {userRole === 'admin' && (
                      <button className="btn btn-sm btn-primary" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => openSalary(op)}>
                        Pay Salary
                      </button>
                    )}
                  </div>
                  {userRole !== 'viewer' && (
                    <div className="list-item-actions">
                      <button className="btn-icon" onClick={() => openEdit(op)} title="Edit">✏️</button>
                      <button
                        className={`btn-icon ${op.active ? 'danger' : ''}`}
                        onClick={() => toggleActive(op)}
                        title={op.active ? 'Deactivate' : 'Activate'}
                      >
                        {op.active ? '🚫' : '✅'}
                      </button>
                      {userRole === 'admin' && (
                        <button className="btn-icon danger" onClick={() => promptDelete(op)} title="Delete">
                          🗑️
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Operator Modal */}
      <Modal isOpen={showModal} onClose={() => setShowModal(false)} title={editingOp ? 'Edit Operator' : 'Add Operator'}>
        <form onSubmit={handleSave}>
          <div className="form-group">
            <label className="form-label">Name *</label>
            <input
              className="form-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Operator name"
              autoFocus
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label">Phone</label>
            <input
              className="form-input"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Phone number"
            />
          </div>
          {userRole === 'admin' && (
            <div className="form-group">
              <label className="form-label">Monthly Salary (₹)</label>
              <input
                className="form-input"
                type="number"
                step="0.01"
                min="0"
                value={monthlySalary}
                onChange={(e) => setMonthlySalary(e.target.value)}
                placeholder="e.g. 12000"
              />
            </div>
          )}
          <button type="submit" className="btn btn-primary btn-block">
            {editingOp ? 'Update' : 'Add Operator'}
          </button>
        </form>
      </Modal>

      {/* Give Advance / Receive Repayment Modal */}
      <Modal
        isOpen={showAdvanceModal}
        onClose={() => setShowAdvanceModal(false)}
        title={advanceType === 'advance_given' ? `Give Advance — ${advanceOp?.name}` : `Receive Repayment — ${advanceOp?.name}`}
      >
        <form onSubmit={handleSaveAdvance}>
          <div style={{ padding: 12, background: 'var(--bg-input)', borderRadius: 6, marginBottom: 14 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Current Advance Balance</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: (advanceOp?.advanceBalance || 0) > 0 ? 'var(--danger)' : 'var(--success)' }}>
              ₹{Math.abs(advanceOp?.advanceBalance || 0).toLocaleString('en-IN')}
              <span style={{ fontSize: 12, fontWeight: 500, marginLeft: 6, color: 'var(--text-muted)' }}>
                {(advanceOp?.advanceBalance || 0) > 0 ? '(Due)' : (advanceOp?.advanceBalance || 0) < 0 ? '(Credit)' : '(Cleared)'}
              </span>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Amount (₹) *</label>
              <input
                className="form-input"
                type="number"
                step="0.01"
                min="0.01"
                value={advanceAmount}
                onChange={(e) => setAdvanceAmount(e.target.value)}
                placeholder="0.00"
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Date</label>
              <input
                className="form-input"
                type="date"
                value={advanceDate}
                onChange={(e) => setAdvanceDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Payment Mode</label>
            <select className="form-input" value={advanceMode} onChange={(e) => setAdvanceMode(e.target.value)}>
              {PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">Notes</label>
            <input
              className="form-input"
              value={advanceNotes}
              onChange={(e) => setAdvanceNotes(e.target.value)}
              placeholder={advanceType === 'advance_given' ? 'e.g. Mid-month cash advance' : 'e.g. Returned in cash'}
            />
          </div>

          <button
            type="submit"
            className={`btn btn-block ${advanceType === 'advance_given' ? 'btn-primary' : 'btn-success'}`}
            style={{ marginTop: 12 }}
          >
            {advanceType === 'advance_given' ? 'Confirm Advance Given' : 'Confirm Repayment Received'}
          </button>
        </form>
      </Modal>

      {/* Pay Salary Modal (Admin) */}
      <Modal
        isOpen={showSalaryModal}
        onClose={() => setShowSalaryModal(false)}
        title={`Pay Salary — ${salaryOp?.name}`}
      >
        <form onSubmit={handlePaySalary}>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Salary Month *</label>
              <input
                className="form-input"
                type="month"
                value={salaryMonth}
                onChange={(e) => {
                  setSalaryMonth(e.target.value);
                  setSalaryWorkingDays(String(getDaysInMonth(e.target.value)));
                }}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Payment Date</label>
              <input
                className="form-input"
                type="date"
                value={salaryDate}
                onChange={(e) => setSalaryDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Base Salary (₹)</label>
              <input
                className="form-input"
                type="number"
                step="0.01"
                min="0"
                value={salaryBase}
                onChange={(e) => setSalaryBase(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Working Days (of {getDaysInMonth(salaryMonth || currentMonthStr)})</label>
              <input
                className="form-input"
                type="number"
                step="0.5"
                min="0.5"
                max={getDaysInMonth(salaryMonth || currentMonthStr)}
                value={salaryWorkingDays}
                onChange={(e) => setSalaryWorkingDays(e.target.value)}
              />
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Bonus / Overtime (₹)</label>
              <input
                className="form-input"
                type="number"
                step="0.01"
                min="0"
                value={salaryBonus}
                onChange={(e) => setSalaryBonus(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label">Shortage Deducted (₹)</label>
              <input
                className="form-input"
                type="number"
                step="0.01"
                min="0"
                value={salaryShortageDeduct}
                onChange={(e) => setSalaryShortageDeduct(e.target.value)}
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">
              Advance Adjusted (₹) — Pending: ₹{Math.max(0, Number(salaryOp?.advanceBalance) || 0).toLocaleString('en-IN')}
            </label>
            <input
              className="form-input"
              type="number"
              step="0.01"
              min="0"
              value={salaryAdvDeduct}
              onChange={(e) => setSalaryAdvDeduct(e.target.value)}
            />
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
              Editable: deduct a partial amount now and carry the remaining balance to next month.
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Payment Mode</label>
            <select className="form-input" value={salaryMode} onChange={(e) => setSalaryMode(e.target.value)}>
              {PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">Notes</label>
            <input
              className="form-input"
              value={salaryNotes}
              onChange={(e) => setSalaryNotes(e.target.value)}
              placeholder="Optional notes"
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 12, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={salaryRecordExpense}
              onChange={(e) => setSalaryRecordExpense(e.target.checked)}
            />
            Log net salary paid in Expenses (for Profit & Loss)
          </label>

          <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-input)', marginBottom: 14, fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <span>Earned Salary</span>
              <strong>₹{salaryPreview.earnedSalary.toLocaleString('en-IN')}</strong>
            </div>
            {salaryPreview.bonus > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, color: 'var(--success)' }}>
                <span>+ Bonus</span>
                <strong>₹{salaryPreview.bonus.toLocaleString('en-IN')}</strong>
              </div>
            )}
            {salaryPreview.advanceDeducted > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, color: 'var(--danger)' }}>
                <span>- Advance Adjusted</span>
                <strong>₹{salaryPreview.advanceDeducted.toLocaleString('en-IN')}</strong>
              </div>
            )}
            {salaryPreview.shortageDeducted > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, color: 'var(--danger)' }}>
                <span>- Shortage Deducted</span>
                <strong>₹{salaryPreview.shortageDeducted.toLocaleString('en-IN')}</strong>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6, borderTop: '1px dashed var(--border)', fontSize: 15 }}>
              <strong>Net Payable</strong>
              <strong style={{ color: salaryPreview.netPaid < 0 ? 'var(--danger)' : 'var(--accent)' }}>
                ₹{salaryPreview.netPaid.toLocaleString('en-IN')}
              </strong>
            </div>
          </div>

          <button type="submit" className="btn btn-primary btn-block" disabled={salaryPreview.netPaid < 0}>
            Confirm Salary Payment
          </button>
        </form>
      </Modal>

      {/* Operator Ledger & Salary History Modal */}
      <Modal
        isOpen={showLedgerModal}
        onClose={() => setShowLedgerModal(false)}
        title={`Ledger & Salaries — ${ledgerData?.operator?.name || ''}`}
      >
        {loadingLedger ? (
          <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>Loading ledger...</div>
        ) : (
          <div>
            <div style={{ padding: 12, background: 'var(--bg-input)', borderRadius: 8, marginBottom: 14, display: 'flex', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Monthly Salary</div>
                <div style={{ fontSize: 16, fontWeight: 700 }}>
                  ₹{(Number(ledgerData?.operator?.monthlySalary) || 0).toLocaleString('en-IN')}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Advance Balance</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: (ledgerData?.operator?.advanceBalance || 0) > 0 ? 'var(--danger)' : 'var(--success)' }}>
                  ₹{Math.abs(ledgerData?.operator?.advanceBalance || 0).toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Advance / Repayment Ledger</div>
            {(ledgerData?.ledger || []).length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 16 }}>No advance transactions yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '28vh', overflowY: 'auto', marginBottom: 16 }}>
                {ledgerData.ledger.map((item) => {
                  const isDebit = item.direction === 'debit';
                  return (
                    <div
                      key={item._id}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 6,
                        border: `1px solid ${isDebit ? 'rgba(250,82,82,0.25)' : 'rgba(64,192,87,0.25)'}`,
                        background: isDebit ? 'rgba(250,82,82,0.04)' : 'rgba(64,192,87,0.05)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: 13,
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          {item.date} · {item.type.replace(/_/g, ' ')}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                          {item.notes} ({item.paymentMode})
                        </div>
                      </div>
                      <strong style={{ color: isDebit ? 'var(--danger)' : 'var(--success)' }}>
                        {isDebit ? '+' : '-'}₹{(Number(item.amount) || 0).toLocaleString('en-IN')}
                      </strong>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Salary Payments</div>
            {(ledgerData?.salaries || []).length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No salary payments recorded yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '24vh', overflowY: 'auto' }}>
                {ledgerData.salaries.map((sal) => (
                  <div
                    key={sal._id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 6,
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-input)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 13,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600 }}>{sal.month} ({sal.workingDays}/{sal.totalDaysInMonth} days)</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                        Paid {sal.paymentDate} · {sal.paymentMode}
                        {sal.advanceDeducted > 0 ? ` · Adv adj: ₹${sal.advanceDeducted}` : ''}
                      </div>
                    </div>
                    <strong style={{ color: 'var(--accent)' }}>
                      ₹{(Number(sal.netPaid) || 0).toLocaleString('en-IN')}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        isOpen={showDeleteModal}
        onClose={() => { if (!deleting) setShowDeleteModal(false); }}
        title="Confirm Delete Operator"
      >
        <div style={{ padding: '8px 0' }}>
          <p style={{ fontSize: 14, marginBottom: 12, lineHeight: 1.5 }}>
            Are you sure you want to delete operator <strong>{opToDelete?.name}</strong>?
          </p>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 20, lineHeight: 1.5 }}>
            Deleting will remove this operator from the Operators list. All historical daily sales, debt records, and reports associated with this operator will remain safely preserved.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setShowDeleteModal(false)}
              disabled={deleting}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn"
              style={{ background: 'var(--danger)', color: 'white' }}
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting ? 'Deleting...' : 'Delete Operator'}
            </button>
          </div>
        </div>
      </Modal>

      {toast && <Toast message={toast} onDone={() => setToast('')} />}
    </div>
  );
}
