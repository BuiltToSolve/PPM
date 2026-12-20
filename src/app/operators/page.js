'use client';

import { useState, useEffect, useCallback } from 'react';
import Modal from '@/components/Modal';
import Toast from '@/components/Toast';
import { apiFetch } from '@/lib/apiClient';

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
  const [toast, setToast] = useState('');
  const [userRole, setUserRole] = useState('admin');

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
    setShowModal(true);
  }

  function openEdit(op) {
    setEditingOp(op);
    setName(op.name);
    setPhone(op.phone || '');
    setShowModal(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!name.trim()) return;

    try {
      if (editingOp) {
        await apiFetch(`/api/operators/${editingOp._id}`, {
          method: 'PUT',
          body: JSON.stringify({ name, phone }),
        });
        setToast('Operator updated');
      } else {
        await apiFetch('/api/operators', {
          method: 'POST',
          body: JSON.stringify({ name, phone }),
        });
        setToast('Operator added');
      }
      setShowModal(false);
      fetchOperators();
    } catch (err) {
      setToast(err.message || 'Error saving operator');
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

      {operators.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">👷</div>
          <div className="empty-state-text">No operators added yet</div>
        </div>
      ) : (
        <div className="desktop-grid-3">
        {operators.map((op) => (
          <div key={op._id} className="list-item">
            <div className="list-item-info">
              <div className="list-item-name">{op.name}</div>
              <div className="list-item-sub">
                {op.phone || 'No phone'}
                <span style={{ margin: '0 8px' }}>·</span>
                <span className={`badge ${op.active ? 'badge-active' : 'badge-inactive'}`}>
                  {op.active ? 'Active' : 'Inactive'}
                </span>
              </div>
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
                  <button
                    className="btn-icon danger"
                    onClick={() => promptDelete(op)}
                    title="Delete"
                  >
                    🗑️
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
        </div>
      )}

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
          <button type="submit" className="btn btn-primary btn-block">
            {editingOp ? 'Update' : 'Add Operator'}
          </button>
        </form>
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
              style={{
                background: 'var(--danger)',
                color: 'white',
              }}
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
