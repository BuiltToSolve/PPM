'use client';

import { useState, useEffect, useCallback } from 'react';
import Modal from '@/components/Modal';
import Toast from '@/components/Toast';
import { apiFetch } from '@/lib/apiClient';
import { downloadCSV } from '@/lib/exportCsv';
import { UserCheck, Plus, Search, DollarSign, Trash2, History, Pencil, GitMerge, Archive } from 'lucide-react';

export default function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showPayModal, setShowPayModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showDebtsModal, setShowDebtsModal] = useState(false);
  const [showPaymentsModal, setShowPaymentsModal] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [editingCustomer, setEditingCustomer] = useState(null);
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

  // Add / Edit Form State
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editVehicleNumber, setEditVehicleNumber] = useState('');

  // Payment Form State
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paymentNotes, setPaymentNotes] = useState('');
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [chequeNumber, setChequeNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [chequeDate, setChequeDate] = useState(todayStr);
  const [showPendingOnly, setShowPendingOnly] = useState(false);

  // Cheque Clear / Bounce State (Admin only)
  const [clearingPaymentId, setClearingPaymentId] = useState(null);
  const [clearedDateInput, setClearedDateInput] = useState(todayStr);
  const [bouncingPaymentId, setBouncingPaymentId] = useState(null);
  const [bounceReasonInput, setBounceReasonInput] = useState('');
  const [deletingPaymentId, setDeletingPaymentId] = useState(null);
  const [processingCheque, setProcessingCheque] = useState(false);

  // Merge Customers Modal State (Admin only)
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [mergeSearch, setMergeSearch] = useState('');
  const [mergeSelectedIds, setMergeSelectedIds] = useState([]);
  const [mergeTargetName, setMergeTargetName] = useState('');
  const [mergePhone, setMergePhone] = useState('');
  const [mergeVehicle, setMergeVehicle] = useState('');
  const [merging, setMerging] = useState(false);

  // Deactivated Customers Modal State
  const [showInactiveModal, setShowInactiveModal] = useState(false);
  const [inactiveCustomers, setInactiveCustomers] = useState([]);
  const [loadingInactive, setLoadingInactive] = useState(false);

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
    setShowAddModal(true);
  }

  function openEdit(cust) {
    setEditingCustomer(cust);
    setEditName(cust.name || '');
    setEditPhone(cust.phone || '');
    setEditVehicleNumber(cust.vehicleNumber || '');
    setShowEditModal(true);
  }

  function openPayment(cust) {
    setSelectedCustomer(cust);
    setPaymentAmount('');
    setPaymentMode('Cash');
    setPaymentNotes('');
    setChequeNumber('');
    setBankName('');
    setChequeDate(todayStr);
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
        }),
      });

      setToast('Customer registered successfully');
      setShowAddModal(false);
      fetchCustomers();
    } catch (err) {
      setToast(err.message || 'Error saving customer');
    }
  }

  async function handleEditCustomer(e) {
    e.preventDefault();
    if (!editingCustomer || !editName.trim()) {
      setToast('Customer name is required');
      return;
    }

    try {
      await apiFetch(`/api/customers/${editingCustomer._id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editName.trim(),
          phone: editPhone.trim(),
          vehicleNumber: editVehicleNumber.trim(),
        }),
      });

      setToast('Customer updated successfully');
      setShowEditModal(false);
      setEditingCustomer(null);
      fetchCustomers();
    } catch (err) {
      setToast(err.message || 'Error updating customer');
    }
  }

  async function handleRecordPayment(e) {
    e.preventDefault();
    if (!paymentAmount || parseFloat(paymentAmount) <= 0) {
      setToast('Please enter a valid payment amount');
      return;
    }

    try {
      const res = await apiFetch(`/api/customers/${selectedCustomer._id}`, {
        method: 'PUT',
        body: JSON.stringify({
          paymentAmount: parseFloat(paymentAmount),
          paymentMode,
          notes: paymentNotes,
          ...(paymentMode === 'Cheque'
            ? { chequeNumber, bankName, chequeDate }
            : {}),
        }),
      });

      if (res?.pendingChequeRecorded) {
        setToast(`Pending cheque of ₹${paymentAmount} recorded for ${selectedCustomer.name}`);
      } else {
        setToast(`Payment of ₹${paymentAmount} recorded for ${selectedCustomer.name}`);
      }
      setShowPayModal(false);
      fetchCustomers();
    } catch (err) {
      setToast(err.message || 'Error recording payment');
    }
  }

  async function handleChequeAction(paymentId, action) {
    if (!paymentsCustomer) return;
    setProcessingCheque(true);
    try {
      const res = await apiFetch(`/api/customers/${paymentsCustomer._id}/payments/${paymentId}`, {
        method: 'PATCH',
        body: JSON.stringify(
          action === 'clear'
            ? { action: 'clear', clearedDate: clearedDateInput }
            : { action: 'bounce', bounceReason: bounceReasonInput }
        ),
      });

      setToast(action === 'clear' ? 'Cheque marked as cleared and balance updated' : 'Cheque marked as bounced');
      setClearingPaymentId(null);
      setBouncingPaymentId(null);
      setBounceReasonInput('');

      // Refresh customer list and modal data
      const [updatedCustomers, updatedPayments] = await Promise.all([
        apiFetch('/api/customers'),
        apiFetch(`/api/customers/${paymentsCustomer._id}/payments`),
      ]);
      setCustomers(updatedCustomers);
      setPaymentsList(Array.isArray(updatedPayments) ? updatedPayments : []);
      if (res?.customer) {
        setPaymentsCustomer((prev) => (prev ? { ...prev, ...res.customer } : prev));
      }
    } catch (err) {
      setToast(err.message || 'Error updating cheque status');
    } finally {
      setProcessingCheque(false);
    }
  }

  async function handleDeletePayment(paymentId) {
    if (!paymentsCustomer) return;
    setProcessingCheque(true);
    try {
      const res = await apiFetch(`/api/customers/${paymentsCustomer._id}/payments/${paymentId}`, {
        method: 'DELETE',
      });
      setToast(
        res?.balanceReversed
          ? 'Payment deleted and customer balance updated'
          : 'Payment entry deleted (balance unchanged)'
      );
      setDeletingPaymentId(null);

      const [updatedCustomers, updatedPayments] = await Promise.all([
        apiFetch('/api/customers'),
        apiFetch(`/api/customers/${paymentsCustomer._id}/payments`),
      ]);
      setCustomers(updatedCustomers);
      setPaymentsList(Array.isArray(updatedPayments) ? updatedPayments : []);
      if (res?.customer) {
        setPaymentsCustomer((prev) => (prev ? { ...prev, ...res.customer } : prev));
      }
    } catch (err) {
      setToast(err.message || 'Error deleting payment');
    } finally {
      setProcessingCheque(false);
    }
  }

  function openMergeModal() {
    setMergeSearch('');
    setMergeSelectedIds([]);
    setMergeTargetName('');
    setMergePhone('');
    setMergeVehicle('');
    setShowMergeModal(true);
  }

  function toggleMergeId(id) {
    setMergeSelectedIds((prev) => (
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    ));
  }

  async function handleMergeCustomers(e) {
    e.preventDefault();
    if (mergeSelectedIds.length < 2) {
      setToast('Select at least 2 customers to merge');
      return;
    }
    if (!mergeTargetName.trim()) {
      setToast('Enter a target customer name');
      return;
    }
    setMerging(true);
    try {
      const res = await apiFetch('/api/customers/merge', {
        method: 'POST',
        body: JSON.stringify({
          sourceCustomerIds: mergeSelectedIds,
          targetName: mergeTargetName.trim(),
          phone: mergePhone.trim(),
          vehicleNumber: mergeVehicle.trim(),
        }),
      });
      setToast(`Merged ${mergeSelectedIds.length} customers into "${res.customer?.name || mergeTargetName.trim()}"`);
      setShowMergeModal(false);
      fetchCustomers();
    } catch (err) {
      setToast(err.message || 'Error merging customers');
    } finally {
      setMerging(false);
    }
  }

  async function openInactiveCustomers() {
    setInactiveCustomers([]);
    setLoadingInactive(true);
    setShowInactiveModal(true);
    try {
      const data = await apiFetch('/api/customers?status=inactive');
      setInactiveCustomers(Array.isArray(data) ? data : []);
    } catch (err) {
      setToast(err.message || 'Error loading deactivated customers');
    } finally {
      setLoadingInactive(false);
    }
  }

  function promptDeleteCustomer(cust) {
    if ((cust.currentBalance || 0) !== 0) {
      setToast(`Cannot delete "${cust.name}": Account balance must be cleared to ₹0 first.`);
      return;
    }
    if ((cust.pendingChequeCount || 0) > 0) {
      setToast(`Cannot delete "${cust.name}": ${cust.pendingChequeCount} pending cheque(s) must be cleared or bounced first.`);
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
    if (showPendingOnly && !(c.pendingChequeCount > 0)) return false;
    const q = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(q) ||
      (c.phone && c.phone.includes(q)) ||
      (c.vehicleNumber && c.vehicleNumber.toLowerCase().includes(q))
    );
  });

  const totalOutstanding = customers.reduce((sum, c) => sum + (c.currentBalance || 0), 0);
  const totalPendingChequeAmount = customers.reduce((sum, c) => sum + (c.pendingChequeAmount || 0), 0);
  const totalPendingChequeCount = customers.reduce((sum, c) => sum + (c.pendingChequeCount || 0), 0);

  const exportToCSV = () => {
    if (!filteredCustomers || filteredCustomers.length === 0) {
      setToast('No customer accounts to export');
      return;
    }
    const rows = filteredCustomers.map((c) => ({
      CustomerName: c.name,
      Phone: c.phone || '',
      VehicleNumber: c.vehicleNumber || '',
      CurrentBalance: c.currentBalance || 0,
      Status: (c.currentBalance || 0) > 0 ? 'Balance Due' : (c.currentBalance || 0) < 0 ? 'Advance Credit' : 'Cleared',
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
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-sm btn-outline" onClick={openInactiveCustomers}>
            <Archive size={14} /> Deactivated
          </button>
          {userRole === 'admin' && customers.length >= 2 && (
            <button className="btn btn-sm btn-outline" onClick={openMergeModal}>
              <GitMerge size={14} /> Merge
            </button>
          )}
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

        <div className="form-group" style={{ marginBottom: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {totalPendingChequeCount > 0 && (
            <button
              type="button"
              onClick={() => setShowPendingOnly((v) => !v)}
              className="stat-card"
              style={{
                width: '100%',
                textAlign: 'left',
                cursor: 'pointer',
                padding: '10px 14px',
                borderColor: showPendingOnly ? 'var(--warning)' : 'rgba(245, 159, 0, 0.45)',
                background: showPendingOnly ? 'rgba(245, 159, 0, 0.14)' : 'rgba(245, 159, 0, 0.06)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--warning)' }}>
                  Pending Cheques ({totalPendingChequeCount})
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                  {showPendingOnly ? 'Showing pending only · Click to show all' : 'Click to filter customers with pending cheques'}
                </div>
              </div>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--warning)' }}>
                ₹{totalPendingChequeAmount.toLocaleString('en-IN')}
              </div>
            </button>
          )}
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
              </div>
              <div style={{ textAlign: 'right' }}>
                <div
                  style={{
                    fontSize: 18,
                    fontWeight: 700,
                    color: (cust.currentBalance || 0) > 0 ? 'var(--danger)' : 'var(--success)',
                  }}
                >
                  ₹{Math.abs(cust.currentBalance || 0).toLocaleString('en-IN')}
                </div>
                <div style={{ fontSize: 11, color: (cust.currentBalance || 0) < 0 ? 'var(--success)' : 'var(--text-muted)', marginBottom: 6, fontWeight: (cust.currentBalance || 0) < 0 ? 600 : 400 }}>
                  {(cust.currentBalance || 0) > 0
                    ? 'Balance Due'
                    : (cust.currentBalance || 0) < 0
                    ? 'Advance Credit'
                    : 'Cleared'}
                </div>
                {(cust.pendingChequeCount || 0) > 0 && (() => {
                  const eff = Math.round(((cust.currentBalance || 0) - (cust.pendingChequeAmount || 0)) * 100) / 100;
                  return (
                    <div
                      style={{
                        fontSize: 11,
                        marginBottom: 6,
                        padding: '3px 8px',
                        borderRadius: 6,
                        background: 'rgba(245, 159, 0, 0.1)',
                        border: '1px solid rgba(245, 159, 0, 0.35)',
                        color: 'var(--warning)',
                        display: 'inline-block',
                        fontWeight: 600,
                      }}
                    >
                      Pending Cheque: ₹{(cust.pendingChequeAmount || 0).toLocaleString('en-IN')} ({cust.pendingChequeCount})
                      <div style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>
                        If cleared: ₹{Math.abs(eff).toLocaleString('en-IN')} {eff > 0 ? 'due' : eff < 0 ? 'advance' : 'settled'}
                      </div>
                    </div>
                  );
                })()}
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
                      }}
                      title={`Edit ${cust.name}`}
                      onClick={() => openEdit(cust)}
                    >
                      <Pencil size={14} />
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
                        color: (cust.currentBalance || 0) !== 0 || (cust.pendingChequeCount || 0) > 0 ? 'var(--text-muted)' : 'var(--danger)',
                        borderColor: (cust.currentBalance || 0) !== 0 || (cust.pendingChequeCount || 0) > 0 ? 'var(--border)' : 'rgba(250, 82, 82, 0.4)',
                        background: 'transparent',
                        cursor: (cust.currentBalance || 0) !== 0 || (cust.pendingChequeCount || 0) > 0 ? 'not-allowed' : 'pointer',
                        opacity: (cust.currentBalance || 0) !== 0 || (cust.pendingChequeCount || 0) > 0 ? 0.45 : 1,
                      }}
                      title={
                        (cust.currentBalance || 0) !== 0
                          ? `Cannot delete: Balance of ₹${Math.abs(cust.currentBalance).toLocaleString('en-IN')} must be cleared to ₹0`
                          : (cust.pendingChequeCount || 0) > 0
                          ? `Cannot delete: ${cust.pendingChequeCount} pending cheque(s) must be processed first`
                          : `Delete ${cust.name}`
                      }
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
          <button type="submit" className="btn btn-primary btn-block" style={{ marginTop: 16 }}>
            Save Customer
          </button>
        </form>
      </Modal>

      {/* Edit Customer Modal (Admin) */}
      <Modal isOpen={showEditModal} onClose={() => setShowEditModal(false)} title="Edit Customer">
        <form onSubmit={handleEditCustomer}>
          <div className="form-group">
            <label className="form-label">Customer / Fleet Name *</label>
            <input
              className="form-input"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="e.g. Sharma Transport"
              required
            />
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
              Renaming will also update the display name on linked debt and payment records.
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Phone</label>
              <input
                className="form-input"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                placeholder="+91..."
              />
            </div>
            <div className="form-group">
              <label className="form-label">Vehicle No.</label>
              <input
                className="form-input"
                value={editVehicleNumber}
                onChange={(e) => setEditVehicleNumber(e.target.value)}
                placeholder="RJ14-GB-1234"
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary btn-block" style={{ marginTop: 16 }}>
            Update Customer
          </button>
        </form>
      </Modal>

      {/* Receive Payment Modal */}
      <Modal isOpen={showPayModal} onClose={() => setShowPayModal(false)} title={`Receive Payment / Advance - ${selectedCustomer?.name}`}>
        <form onSubmit={handleRecordPayment}>
          <div style={{ padding: 12, background: 'var(--bg-input)', borderRadius: 6, marginBottom: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              {(selectedCustomer?.currentBalance || 0) < 0 ? 'Current Advance Credit:' : 'Current Outstanding:'}
            </div>
            <div style={{ fontSize: 20, fontWeight: 700, color: (selectedCustomer?.currentBalance || 0) > 0 ? 'var(--danger)' : 'var(--success)' }}>
              ₹{Math.abs(selectedCustomer?.currentBalance || 0).toLocaleString('en-IN')}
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

          {paymentMode === 'Cheque' && (
            <div style={{ padding: 10, borderRadius: 8, background: 'rgba(245, 159, 0, 0.08)', border: '1px solid rgba(245, 159, 0, 0.35)', marginBottom: 12 }}>
              <div className="form-row">
                <div className="form-group" style={{ marginBottom: 8 }}>
                  <label className="form-label">Cheque Number</label>
                  <input
                    className="form-input"
                    value={chequeNumber}
                    onChange={(e) => setChequeNumber(e.target.value)}
                    placeholder="e.g. 000606"
                  />
                </div>
                <div className="form-group" style={{ marginBottom: 8 }}>
                  <label className="form-label">Cheque Date</label>
                  <input
                    className="form-input"
                    type="date"
                    value={chequeDate}
                    onChange={(e) => setChequeDate(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 6 }}>
                <label className="form-label">Bank Name (Optional)</label>
                <input
                  className="form-input"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. SBI / HDFC"
                />
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                Balance will only reduce once an Admin marks this cheque as <strong>Cleared</strong>.
              </div>
            </div>
          )}

          <div className="form-group">
            <label className="form-label">Notes / Reference No.</label>
            <input
              className="form-input"
              value={paymentNotes}
              onChange={(e) => setPaymentNotes(e.target.value)}
              placeholder="e.g. UTR / Slip #1234"
            />
          </div>

          <button type="submit" className={`btn btn-block ${paymentMode === 'Cheque' ? 'btn-primary' : 'btn-success'}`} style={{ marginTop: 16 }}>
            {paymentMode === 'Cheque' ? 'Record Pending Cheque' : 'Confirm & Reduce Balance'}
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
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Total Cleared Received</div>
              <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--success)' }}>
                ₹{paymentsList.filter((p) => (p.status || 'cleared') === 'cleared').reduce((sum, p) => sum + (Number(p.amount) || 0), 0).toLocaleString('en-IN')}
                <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)', marginLeft: 6 }}>
                  ({paymentsList.length} {paymentsList.length === 1 ? 'record' : 'records'})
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
              {paymentsList.map((p) => {
                const status = p.status || 'cleared';
                const isPending = status === 'pending';
                const isBounced = status === 'bounced';
                const borderCol = isPending ? 'rgba(245, 159, 0, 0.35)' : isBounced ? 'rgba(250, 82, 82, 0.35)' : 'rgba(64, 192, 87, 0.25)';
                const bgCol = isPending ? 'rgba(245, 159, 0, 0.06)' : isBounced ? 'rgba(250, 82, 82, 0.05)' : 'rgba(64, 192, 87, 0.05)';
                const amtCol = isPending ? 'var(--warning)' : isBounced ? 'var(--danger)' : 'var(--success)';

                return (
                <div
                  key={p._id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: `1px solid ${borderCol}`,
                    background: bgCol,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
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
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            padding: '1px 6px',
                            borderRadius: 999,
                            textTransform: 'uppercase',
                            color: amtCol,
                            border: `1px solid ${borderCol}`,
                            background: 'white',
                          }}
                        >
                          {status}
                        </span>
                      </div>
                      {p.paymentMode === 'Cheque' && (
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                          {p.chequeNumber ? `Cheque #${p.chequeNumber}` : 'Cheque'}
                          {p.bankName ? ` · ${p.bankName}` : ''}
                          {p.chequeDate ? ` · Date: ${p.chequeDate}` : ''}
                          {p.clearedDate ? ` · Cleared: ${p.clearedDate}` : ''}
                        </div>
                      )}
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2, wordBreak: 'break-word' }}>
                        {p.notes || 'Khata payment'}
                        {p.recordedBy ? ` · By: ${p.recordedBy}` : ''}
                      </div>
                      {isBounced && p.bounceReason && (
                        <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 2 }}>
                          Bounce reason: {p.bounceReason}
                        </div>
                      )}
                      {status === 'cleared' && p.previousBalance !== null && p.previousBalance !== undefined && (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                          Balance: ₹{(Number(p.previousBalance) || 0).toLocaleString('en-IN')} → ₹{(Number(p.newBalance) || 0).toLocaleString('en-IN')}
                        </div>
                      )}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 15, color: amtCol, flexShrink: 0, textDecoration: isBounced ? 'line-through' : 'none' }}>
                      {isBounced ? '' : '+'}₹{(Number(p.amount) || 0).toLocaleString('en-IN')}
                    </div>
                  </div>

                  {(isPending || userRole === 'admin') && (
                    <div style={{ borderTop: '1px dashed rgba(0,0,0,0.1)', paddingTop: 8 }}>
                      {deletingPaymentId === p._id && userRole === 'admin' ? (() => {
                        const curBal = Number(paymentsCustomer?.currentBalance) || 0;
                        const nextBal = status === 'cleared'
                          ? Math.round((curBal + (Number(p.amount) || 0)) * 100) / 100
                          : curBal;
                        return (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                            <span style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600 }}>
                              {status === 'cleared'
                                ? `Delete? Balance: ₹${curBal.toLocaleString('en-IN')} → ₹${nextBal.toLocaleString('en-IN')}`
                                : `Delete this ${status} entry? (Balance unchanged)`}
                            </span>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{ fontSize: 11, padding: '3px 10px', background: 'var(--danger)', color: 'white' }}
                                disabled={processingCheque}
                                onClick={() => handleDeletePayment(p._id)}
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                style={{ fontSize: 11, padding: '3px 8px' }}
                                onClick={() => setDeletingPaymentId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        );
                      })() : clearingPaymentId === p._id && userRole === 'admin' ? (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <input
                            type="date"
                            className="form-input"
                            style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}
                            value={clearedDateInput}
                            onChange={(e) => setClearedDateInput(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn btn-sm btn-success"
                            style={{ fontSize: 11, padding: '4px 10px' }}
                            disabled={processingCheque}
                            onClick={() => handleChequeAction(p._id, 'clear')}
                          >
                            Confirm Clear
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            style={{ fontSize: 11, padding: '4px 8px' }}
                            onClick={() => setClearingPaymentId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : bouncingPaymentId === p._id && userRole === 'admin' ? (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          <input
                            type="text"
                            className="form-input"
                            style={{ flex: 1, minWidth: 140, padding: '4px 8px', fontSize: 12 }}
                            placeholder="Bounce reason (optional)"
                            value={bounceReasonInput}
                            onChange={(e) => setBounceReasonInput(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ fontSize: 11, padding: '4px 10px', background: 'var(--danger)', color: 'white' }}
                            disabled={processingCheque}
                            onClick={() => handleChequeAction(p._id, 'bounce')}
                          >
                            Confirm Bounce
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline"
                            style={{ fontSize: 11, padding: '4px 8px' }}
                            onClick={() => { setBouncingPaymentId(null); setBounceReasonInput(''); }}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'space-between' }}>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {isPending && userRole === 'admin' && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-success"
                                  style={{ fontSize: 11, padding: '3px 10px' }}
                                  onClick={() => {
                                    setClearingPaymentId(p._id);
                                    setClearedDateInput(todayStr);
                                    setBouncingPaymentId(null);
                                    setDeletingPaymentId(null);
                                  }}
                                >
                                  Mark Cleared
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  style={{ fontSize: 11, padding: '3px 10px', borderColor: 'var(--danger)', color: 'var(--danger)' }}
                                  onClick={() => {
                                    setBouncingPaymentId(p._id);
                                    setBounceReasonInput('');
                                    setClearingPaymentId(null);
                                    setDeletingPaymentId(null);
                                  }}
                                >
                                  Mark Bounced
                                </button>
                              </>
                            )}
                          </div>
                          {userRole === 'admin' && (
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              style={{ fontSize: 11, padding: '3px 8px', color: 'var(--danger)', borderColor: 'rgba(250, 82, 82, 0.35)' }}
                              title="Delete payment entry"
                              onClick={() => {
                                setDeletingPaymentId(p._id);
                                setClearingPaymentId(null);
                                setBouncingPaymentId(null);
                              }}
                            >
                              <Trash2 size={12} /> Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                );
              })}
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

      {/* Merge Customers Modal (Admin) */}
      <Modal
        isOpen={showMergeModal}
        onClose={() => { if (!merging) setShowMergeModal(false); }}
        title="Merge Multiple Customers"
      >
        <form onSubmit={handleMergeCustomers}>
          <div className="form-group">
            <input
              className="form-input"
              placeholder="Search customers to select..."
              value={mergeSearch}
              onChange={(e) => setMergeSearch(e.target.value)}
            />
          </div>

          <div style={{ maxHeight: '30vh', overflowY: 'auto', border: '1px solid var(--border-light)', borderRadius: 8, padding: 6, marginBottom: 12 }}>
            {customers
              .filter((c) => c.name.toLowerCase().includes(mergeSearch.toLowerCase()))
              .map((c) => {
                const checked = mergeSelectedIds.includes(c._id);
                return (
                  <label
                    key={c._id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '6px 8px',
                      borderRadius: 6,
                      cursor: 'pointer',
                      background: checked ? 'rgba(34, 139, 230, 0.08)' : 'transparent',
                      fontSize: 13,
                    }}
                  >
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input type="checkbox" checked={checked} onChange={() => toggleMergeId(c._id)} />
                      <strong>{c.name}</strong>
                    </span>
                    <span style={{ fontSize: 12, color: (c.currentBalance || 0) > 0 ? 'var(--danger)' : 'var(--success)' }}>
                      ₹{(c.currentBalance || 0).toLocaleString('en-IN')}
                      {(c.pendingChequeCount || 0) > 0 ? ` · ${c.pendingChequeCount} chq` : ''}
                    </span>
                  </label>
                );
              })}
          </div>

          {mergeSelectedIds.length > 0 && (() => {
            const selected = customers.filter((c) => mergeSelectedIds.includes(c._id));
            const sumBal = Math.round(selected.reduce((s, c) => s + (Number(c.currentBalance) || 0), 0) * 100) / 100;
            const sumPending = Math.round(selected.reduce((s, c) => s + (Number(c.pendingChequeAmount) || 0), 0) * 100) / 100;
            const countPending = selected.reduce((s, c) => s + (Number(c.pendingChequeCount) || 0), 0);
            return (
              <div style={{ padding: 10, borderRadius: 8, background: 'var(--bg-input)', fontSize: 12, marginBottom: 12 }}>
                Selected <strong>{selected.length}</strong> customers · Combined Balance:{' '}
                <strong style={{ color: sumBal > 0 ? 'var(--danger)' : 'var(--success)' }}>
                  ₹{sumBal.toLocaleString('en-IN')}
                </strong>
                {countPending > 0 && (
                  <span> · Pending Cheques: <strong>{countPending} (₹{sumPending.toLocaleString('en-IN')})</strong></span>
                )}
              </div>
            );
          })()}

          <div className="form-group">
            <label className="form-label">New Canonical Name *</label>
            <input
              className="form-input"
              value={mergeTargetName}
              onChange={(e) => setMergeTargetName(e.target.value)}
              placeholder="e.g. MJF Bus 9097 CNG Manduadih"
              required
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label className="form-label">Phone (Optional)</label>
              <input
                className="form-input"
                value={mergePhone}
                onChange={(e) => setMergePhone(e.target.value)}
                placeholder="Keep existing if blank"
              />
            </div>
            <div className="form-group">
              <label className="form-label">Vehicle No. (Optional)</label>
              <input
                className="form-input"
                value={mergeVehicle}
                onChange={(e) => setMergeVehicle(e.target.value)}
                placeholder="Keep existing if blank"
              />
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-block"
            style={{ marginTop: 8 }}
            disabled={merging || mergeSelectedIds.length < 2 || !mergeTargetName.trim()}
          >
            {merging ? 'Merging...' : `Merge ${mergeSelectedIds.length} Customers`}
          </button>
        </form>
      </Modal>

      {/* Deactivated Customers Modal */}
      <Modal
        isOpen={showInactiveModal}
        onClose={() => setShowInactiveModal(false)}
        title={`Deactivated Customers (${inactiveCustomers.length})`}
      >
        {loadingInactive ? (
          <div style={{ textAlign: 'center', padding: 24, color: 'var(--text-muted)' }}>Loading deactivated customers...</div>
        ) : inactiveCustomers.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 20, color: 'var(--text-secondary)', fontSize: 13 }}>
            No deactivated customers found.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: '55vh', overflowY: 'auto' }}>
            {inactiveCustomers.map((c) => (
              <div
                key={c._id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-input)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{c.name}</div>
                  {c.mergedIntoName ? (
                    <div style={{ fontSize: 12, color: 'var(--accent)', marginTop: 2 }}>
                      Merged into: <strong>{c.mergedIntoName}</strong>
                    </div>
                  ) : (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                      Deactivated
                    </div>
                  )}
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: (c.currentBalance || 0) > 0 ? 'var(--danger)' : 'var(--success)' }}>
                    ₹{Math.abs(c.currentBalance || 0).toLocaleString('en-IN')}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                    {(c.currentBalance || 0) > 0 ? 'Due' : (c.currentBalance || 0) < 0 ? 'Advance' : 'Cleared'}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {toast && <Toast message={toast} onDone={() => setToast('')} />}
    </div>
  );
}
