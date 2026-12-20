'use client';

import { useState, useEffect, useCallback } from 'react';
import Modal from '@/components/Modal';
import Toast from '@/components/Toast';
import { apiFetch } from '@/lib/apiClient';
import { downloadCSV } from '@/lib/exportCsv';
import { UserCheck, Plus, Search, DollarSign, Trash2, History } from 'lucide-react';

export default function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showDebtsModal, setShowDebtsModal] = useState(false);
  const [showPaymentsModal, setShowPaymentsModal] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerToDelete, setCustomerToDelete] = useState(null);
  const [debtCustomer, setDebtCustomer] = useState(null);
  const [pendingDebts, setPendingDebts] = useState([]);
  const [loadingDebts, setLoadingDebts] = useState(false);
  const [paymentsCustomer, setPaymentsCustomer] = useState(null);
  const [paymentsList, setPaymentsList] = useState([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState('');
  const [userRole, setUserRole] = useState('admin');

  // Add Form State
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [creditLimit, setCreditLimit] = useState('50000');

  // Payment Form State
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paymentNotes, setPaymentNotes] = useState('');

  const fetchCustomers = useCallback(async () => {
    try {
      const data = await apiFetch('/api/customers');
      setCustomers(data);
    } catch (err) {
      console.error('Failed to load customers', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    async function load() {
      try {
        const [data, auth] = await Promise.all([
          apiFetch('/api/customers'),
          apiFetch('/api/auth/me').catch(() => null),
        ]);
        if (!ignore) {
          setCustomers(data);
          if (auth?.role) setUserRole(auth.role);
        }
      } catch (err) {
        console.error('Failed to load customers', err);
      } finally {
        if (!ignore) setLoading(false);
      }
    }
    load();
    return () => {
      ignore = true;
    };
  }, []);

  function openAdd() {
    setName('');
    setPhone('');
    setVehicleNumber('');
    setCreditLimit('50000');
    setShowAddModal(true);
  }

  function openPayment(cust) {
    setSelectedCustomer(cust);
    setPaymentAmount('');
    setPaymentMode('Cash');
    setPaymentNotes('');
    setShowPayModal(true);
  }

  async function openCustomerPayments(cust) {
    setPaymentsCustomer(cust);
    setPaymentsList([]);
    setLoadingPayments(true);
    setShowPaymentsModal(true);
    try {
      const data = await apiFetch(`/api/customers/${cust._id}/payments`);
      setPaymentsList(Array.isArray(data) ? data : []);
    } catch (err) {
      setToast(err.message || 'Error loading payment history');
    } finally {
      setLoadingPayments(false);
    }
  }

  async function openCustomerDebts(cust) {
    setDebtCustomer(cust);
    setPendingDebts([]);
    setLoadingDebts(true);
    setShowDebtsModal(true);
    try {
      const sales = await apiFetch(
        `/api/debts?status=unsettled&clientName=${encodeURIComponent(cust.name)}`
      );
      const targetName = cust.name.trim().toLowerCase();
      const entries = [];
      (Array.isArray(sales) ? sales : []).forEach((sale) => {
        if (sale.debtSettled || !Array.isArray(sale.debtEntries)) return;
        sale.debtEntries.forEach((entry, idx) => {
          if (!entry.settled && entry.clientName?.trim().toLowerCase() === targetName) {
            entries.push({
              saleId: sale._id,
              entryIndex: idx,
              date: sale.date,
              operatorName: sale.operatorName,
              saleType: sale.saleType || 'fuel',
              pumpNumber: sale.pumpNumber,
              fuelSummary: sale.saleType === 'inventory'
                ? (sale.items || []).map((i) => i.name).join(', ')
                : (sale.fuels ? sale.fuels.map((f) => f.fuelType).join(', ') : (sale.fuelType || 'Fuel')),
              amount: Number(entry.amount) || 0,
            });
          }
        });
      });
      setPendingDebts(entries);
    } catch (err) {
      setToast(err.message || 'Error loading pending debts');
    } finally {
      setLoadingDebts(false);
    }
  }

  async function handleAddCustomer(e) {
    e.preventDefault();
    if (!name.trim()) return;

    try {
      await apiFetch('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          vehicleNumber: vehicleNumber.trim(),
          creditLimit: parseFloat(creditLimit) || 0,
        }),
      });

      setToast('Customer registered successfully');
      setShowAddModal(false);
      fetchCustomers();
    } catch (err) {
      setToast(err.message || 'Error saving customer');
    }
  }

  async function handleRecordPayment(e) {
    e.preventDefault();
    if (!paymentAmount || parseFloat(paymentAmount) <= 0) {
      setToast('Please enter a valid payment amount');
      return;
    }

    try {
      await apiFetch(`/api/customers/${selectedCustomer._id}`, {
        method: 'PUT',
        body: JSON.stringify({
          paymentAmount: parseFloat(paymentAmount),
          paymentMode,
          notes: paymentNotes,
        }),
      });

      setToast(`Payment of ₹${paymentAmount} recorded for ${selectedCustomer.name}`);
      setShowPayModal(false);
      fetchCustomers();
    } catch (err) {
      setToast(err.message || 'Error recording payment');
    }
  }

  function promptDeleteCustomer(cust) {
    if ((cust.currentBalance || 0) > 0) {
      setToast(`Cannot delete "${cust.name}": Balance due is ₹${cust.currentBalance.toLocaleString('en-IN')}. All dues must be cleared to ₹0 first.`);
      return;
    }
    setCustomerToDelete(cust);
    setShowDeleteModal(true);
  }

  async function handleDeleteCustomer() {
    if (!customerToDelete) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/customers/${customerToDelete._id}`, {
        method: 'DELETE',
      });
      setToast(`Customer "${customerToDelete.name}" deleted successfully`);
      setShowDeleteModal(false);
      setCustomerToDelete(null);
      fetchCustomers();
    } catch (err) {
      setToast(err.message || 'Error deleting customer');
    } finally {
      setDeleting(false);
    }
  }

  const filteredCustomers = customers.filter((c) => {
    const q = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      (c.phone && c.phone.includes(q)) ||
      (c.vehicleNumber && c.vehicleNumber.toLowerCase().includes(q))
    );
  });

  const totalOutstanding = customers.reduce((sum, c) => sum + (c.currentBalance || 0), 0);

  const exportToCSV = () => {
    if (!filteredCustomers || filteredCustomers.length === 0) {
      setToast('No customer accounts to export');
      return;
    }
    const rows = filteredCustomers.map((c) => ({
      CustomerName: c.name,
      Phone: c.phone || '',
      VehicleNumber: c.vehicleNumber || '',
      CreditLimit: c.creditLimit || 0,
      CurrentBalance: c.currentBalance || 0,
      Status: (c.currentBalance || 0) > 0 ? 'Balance Due' : 'Cleared',
    }));
    const ok = downloadCSV(`customer-khata-${new Date().toLocaleDateString('en-CA')}.csv`, rows);
    if (ok) {
      setToast('Customer accounts exported to CSV successfully');
    } else {
      setToast('Failed to export CSV: No records found');
    }
  };

  if (loading) {
    return (
      <div className="page">
        <div className="loading">Loading customer khata ledger...</div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 className="page-title">Customer Khata</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          {filteredCustomers.length > 0 && (
            <button className="btn btn-sm btn-outline" onClick={exportToCSV}>
              Export CSV
            </button>
          )}
          {userRole !== 'viewer' && (
            <button className="btn btn-primary btn-sm" onClick={openAdd}>
              <Plus size={16} /> New Account
            </button>
          )}
        </div>
      </div>

      {/* Summary Stat Card & Search Filter */}
      <div className="desktop-toolbar">
        <div className="stat-card accent full-width" style={{ marginBottom: 16 }}>
          <div className="stat-value">₹{totalOutstanding.toLocaleString('en-IN')}</div>
          <div className="stat-label">Total Outstanding Customer Credit</div>
        </div>

        <div className="form-group" style={{ marginBottom: 16, display: 'flex', alignItems: 'center' }}>
          <div style={{ position: 'relative', width: '100%' }}>
            <input
              className="form-input"
              style={{ paddingLeft: 34 }}
              placeholder="Search by name, phone, or vehicle number..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Search size={16} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--text-muted)' }} />
          </div>
        </div>
      </div>

      {/* Customer List */}
      {filteredCustomers.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon"><UserCheck size={32} /></div>
          <div className="empty-state-text">No credit customers found.</div>
        </div>
      ) : (
        <div className="desktop-grid-3">
        {filteredCustomers.map((cust) => (
          <div key={cust._id} className="card" style={{ marginBottom: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <button
                  type="button"
                  onClick={() => openCustomerDebts(cust)}
                  title="Click to view pending debts"
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontWeight: 700,
                    fontSize: 16,
                    color: 'var(--accent)',
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontFamily: 'inherit',
                    textDecoration: 'underline',
                    textDecorationColor: 'rgba(34, 139, 230, 0.35)',
                    textUnderlineOffset: 3,
                  }}
                >
                  {cust.name}
                </button>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {cust.phone && `📞 ${cust.phone}`}
                  {cust.vehicleNumber && ` | 🚗 ${cust.vehicleNumber}`}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  Credit Limit: ₹{(cust.creditLimit || 0).toLocaleString('en-IN')}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div
                  style={{
                    fontSize: 18,
                    fontWeight: 700,
                    color: (cust.currentBalance || 0) > 0 ? 'var(--danger)' : 'var(--success)',
                  }}
                >
                  ₹{(cust.currentBalance || 0).toLocaleString('en-IN')}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>
                  {(cust.currentBalance || 0) > 0 ? 'Balance Due' : 'Cleared'}
                </div>
                <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    className="btn btn-sm btn-outline"
                    style={{ fontSize: 12, padding: '4px 10px' }}
                    onClick={() => openCustomerPayments(cust)}
                    title={`View payments received from ${cust.name}`}
                  >
                    <History size={14} /> Payments
                  </button>
                  {userRole !== 'viewer' && (
                    <button
                      className="btn btn-sm btn-outline"
                      style={{ fontSize: 12, padding: '4px 10px' }}
                      onClick={() => openPayment(cust)}
                    >
                      <DollarSign size={14} /> Receive Payment
                    </button>
                  )}
                  {userRole === 'admin' && (
                    <button
                      className="btn btn-sm btn-outline"
                      style={{
                        padding: '5px 8px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: (cust.currentBalance || 0) > 0 ? 'var(--text-muted)' : 'var(--danger)',
                        borderColor: (cust.currentBalance || 0) > 0 ? 'var(--border)' : 'rgba(250, 82, 82, 0.4)',
                        background: 'transparent',
                        cursor: (cust.currentBalance || 0) > 0 ? 'not-allowed' : 'pointer',
                        opacity: (cust.currentBalance || 0) > 0 ? 0.45 : 1,
                      }}
                      title={(cust.currentBalance || 0) > 0 ? `Cannot delete: Balance of ₹${cust.currentBalance.toLocaleString('en-IN')} pending` : `Delete ${cust.name}`}
                      onClick={() => promptDeleteCustomer(cust)}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        ))}
        </div>
      )}

      {/* Add Customer Modal */}
      <Modal isOpen={showAddModal} onClose={() => setShowAddModal(false)} title="Register Credit Customer">
        <form onSubmit={handleAddCustomer}>
          <div className="form-group">
            <label className="form-label">Customer / Fleet Name *</label>
            <input
              className="form-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Sharma Transport"
              required
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Phone</label>
              <input
                className="form-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91..."
              />
            </div>
            <div className="form-group">
              <label className="form-label">Vehicle No.</label>
              <input
                className="form-input"
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                placeholder="RJ14-GB-1234"
              />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Credit Limit (₹)</label>
            <input
              className="form-input"
              type="number"
              value={creditLimit}
              onChange={(e) => setCreditLimit(e.target.value)}
              placeholder="50000"
            />
          </div>
          <button type="submit" className="btn btn-primary btn-block" style={{ marginTop: 16 }}>
            Save Customer
          </button>
        </form>
      </Modal>

      {/* Receive Payment Modal */}
      <Modal isOpen={showPayModal} onClose={() => setShowPayModal(false)} title={`Receive Payment - ${selectedCustomer?.name}`}>
        <form onSubmit={handleRecordPayment}>
          <div style={{ padding: 12, background: 'var(--bg-input)', borderRadius: 6, marginBottom: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Current Outstanding:</div>
            <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--danger)' }}>
              ₹{(selectedCustomer?.currentBalance || 0).toLocaleString('en-IN')}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Amount Received (₹) *</label>
            <input
              className="form-input"
              type="number"
              step="0.01"
              value={paymentAmount}
              onChange={(e) => setPaymentAmount(e.target.value)}
              placeholder="0.00"
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label">Payment Mode</label>
            <select className="form-input" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
              <option value="Cash">Cash</option>
              <option value="UPI / Online">UPI / Online Transfer</option>
              <option value="Bank Transfer (NEFT/RTGS)">Bank Transfer (NEFT/RTGS)</option>
              <option value="Cheque">Cheque</option>
            </select>
          </div>

          <div className="form-group">
            <label className="form-label">Notes / Reference No.</label>
            <input
              className="form-input"
              value={paymentNotes}
              onChange={(e) => setPaymentNotes(e.target.value)}
              placeholder="e.g. UTR / Slip #1234"
            />
          </div>

          <button type="submit" className="btn btn-success btn-block" style={{ marginTop: 16 }}>
            Confirm & Reduce Balance
          </button>
        </form>
      </Modal>

      {/* Customer Payments History Modal */}
      <Modal
        isOpen={showPaymentsModal}
        onClose={() => setShowPaymentsModal(false)}
        title={`Payments Received — ${paymentsCustomer?.name || ''}`}
      >
        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              padding: 12,
              background: 'var(--bg-input)',
              borderRadius: 8,
              marginBottom: 14,
            }}
          >
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Total Received</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--success)' }}>
                ₹{paymentsList.reduce((sum, p) => sum + (Number(p.amount) || 0), 0).toLocaleString('en-IN')}
                <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginLeft: 6 }}>
                  ({paymentsList.length} {paymentsList.length === 1 ? 'payment' : 'payments'})
                </span>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Balance Due</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: (paymentsCustomer?.currentBalance || 0) > 0 ? 'var(--danger)' : 'var(--success)' }}>
                ₹{(paymentsCustomer?.currentBalance || 0).toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {loadingPayments ? (
            <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)', fontSize: 14 }}>
              Loading payments...
            </div>
          ) : paymentsList.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '20px 12px', color: 'var(--text-secondary)', fontSize: 13 }}>
              No payments recorded yet for <strong>{paymentsCustomer?.name}</strong>.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '50vh', overflowY: 'auto', marginBottom: 16 }}>
              {paymentsList.map((p) => (
                <div
                  key={p._id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid rgba(64, 192, 87, 0.25)',
                    background: 'rgba(64, 192, 87, 0.05)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span>
                        {p.createdAt
                          ? new Date(p.createdAt).toLocaleString('en-IN', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : p.date || '—'}
                      </span>
                      <span className="badge badge-active" style={{ fontSize: 10, padding: '1px 6px' }}>
                        {p.paymentMode || 'Cash'}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3, wordBreak: 'break-word' }}>
                      {p.notes || 'Khata payment'}
                      {p.recordedBy ? ` · By: ${p.recordedBy}` : ''}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      Balance: ₹{(Number(p.previousBalance) || 0).toLocaleString('en-IN')} → ₹{(Number(p.newBalance) || 0).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--success)', flexShrink: 0 }}>
                    +₹{(Number(p.amount) || 0).toLocaleString('en-IN')}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setShowPaymentsModal(false)}
            >
              Close
            </button>
            {userRole !== 'viewer' && paymentsCustomer && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const c = paymentsCustomer;
                  setShowPaymentsModal(false);
                  openPayment(c);
                }}
              >
                <DollarSign size={14} /> Receive Payment
              </button>
            )}
          </div>
        </div>
      </Modal>

      {/* Customer Pending Debts Modal */}
      <Modal
        isOpen={showDebtsModal}
        onClose={() => setShowDebtsModal(false)}
        title={`Pending Debts — ${debtCustomer?.name || ''}`}
      >
        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              padding: 12,
              background: 'var(--bg-input)',
              borderRadius: 8,
              marginBottom: 14,
            }}
          >
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Pending Debt Slips</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: pendingDebts.length > 0 ? 'var(--danger)' : 'var(--success)' }}>
                ₹{pendingDebts.reduce((sum, d) => sum + d.amount, 0).toLocaleString('en-IN')}
                <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginLeft: 6 }}>
                  ({pendingDebts.length} {pendingDebts.length === 1 ? 'entry' : 'entries'})
                </span>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Khata Balance</div>
              <div style={{ fontSize: 16, fontWeight: 700, color: (debtCustomer?.currentBalance || 0) > 0 ? 'var(--danger)' : 'var(--success)' }}>
                ₹{(debtCustomer?.currentBalance || 0).toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {loadingDebts ? (
            <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)', fontSize: 14 }}>
              Loading pending debts...
            </div>
          ) : pendingDebts.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '20px 12px', color: 'var(--text-secondary)', fontSize: 13 }}>
              No unsettled debt slips found for <strong>{debtCustomer?.name}</strong>.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '50vh', overflowY: 'auto', marginBottom: 16 }}>
              {pendingDebts.map((item) => (
                <div
                  key={`${item.saleId}-${item.entryIndex}`}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid rgba(250, 82, 82, 0.25)',
                    background: 'rgba(250, 82, 82, 0.04)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-primary)' }}>
                      {new Date(item.date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                      {' · '}
                      {item.saleType === 'inventory'
                        ? '📦 Inventory'
                        : item.pumpNumber === 5 ? 'CNG' : `Pump ${item.pumpNumber}`}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {item.fuelSummary}{item.operatorName ? ` · Op: ${item.operatorName}` : ''}
                    </div>
                  </div>
                  <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--danger)', flexShrink: 0 }}>
                    ₹{item.amount.toLocaleString('en-IN')}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 12 }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setShowDebtsModal(false)}
            >
              Close
            </button>
            {userRole !== 'viewer' && debtCustomer && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  const c = debtCustomer;
                  setShowDebtsModal(false);
                  openPayment(c);
                }}
              >
                <DollarSign size={14} /> Receive Payment
              </button>
            )}
          </div>
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={showDeleteModal}
        onClose={() => { if (!deleting) setShowDeleteModal(false); }}
        title="Confirm Delete Customer"
      >
        <div style={{ padding: '8px 0' }}>
          <p style={{ fontSize: 14, marginBottom: 12, lineHeight: 1.5 }}>
            Are you sure you want to delete customer <strong>{customerToDelete?.name}</strong>?
          </p>
          <div style={{
            background: 'rgba(64, 192, 87, 0.08)',
            border: '1px solid rgba(64, 192, 87, 0.3)',
            borderRadius: 6,
            padding: '10px 12px',
            marginBottom: 14,
            fontSize: 13,
            color: 'var(--success)',
            fontWeight: 500,
          }}>
            ✓ Outstanding Balance: <strong>₹0.00</strong> (Fully Cleared)
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 20, lineHeight: 1.5 }}>
            Deleting will remove this customer from the active Customer Khata ledger. All historical sales, debt records, and receipts associated with this customer will remain safely preserved in the database.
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
              style={{
                background: 'var(--danger)',
                color: 'white',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
              onClick={handleDeleteCustomer}
              disabled={deleting}
            >
              <Trash2 size={15} />
              {deleting ? 'Deleting...' : 'Delete Customer'}
            </button>
          </div>
        </div>
      </Modal>

      {toast && <Toast message={toast} onDone={() => setToast('')} />}
    </div>
  );
}
