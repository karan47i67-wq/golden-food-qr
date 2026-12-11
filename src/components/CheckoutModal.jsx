import React, { useEffect, useState } from 'react';
import { LIMITS, RESTAURANT, rupee } from '../lib/format.js';

const NAME_KEY = 'gf_name';
const PHONE_KEY = 'gf_phone';

export default function CheckoutModal({ open, onClose, cart, total, count, onSubmit, serverError }) {
  const [phone, setPhone] = useState(() => {
    try {
      return localStorage.getItem(PHONE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [name, setName] = useState(() => {
    try {
      return localStorage.getItem(NAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const [orderType, setOrderType] = useState('EAT_HERE');
  const [submitting, setSubmitting] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setSubmitting(null);
      setError('');
    }
  }, [open]);

  useEffect(() => {
    try {
      localStorage.setItem(NAME_KEY, name);
      localStorage.setItem(PHONE_KEY, phone);
    } catch {}
  }, [name, phone]);

  useEffect(() => {
    if (serverError) setError(serverError);
  }, [serverError]);

  if (!open) return null;

  const overLimit = count > LIMITS.maxItems || total > LIMITS.maxTotal;

  const submit = async (mode) => {
    if (submitting) return;
    const trimmed = name.trim();
    const cleanPhone = phone.replace(/\D/g, '');
    if (!trimmed || trimmed.length < 2) {
      setError('Please enter your name (at least 2 letters).');
      return;
    }
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (overLimit) {
      setError(
        `Order limit is ${LIMITS.maxItems} items or ${rupee(LIMITS.maxTotal)}. For bulk/party orders, visit counter or call ${RESTAURANT.phoneDisplay}.`
      );
      return;
    }
    setError('');
    setSubmitting(mode);
    try {
      const ok = await onSubmit({
        customer_name: `${trimmed} (${cleanPhone})`,
        order_type: orderType,
        payment_mode: mode,
      });
      if (!ok) setSubmitting(null);
    } catch (e) {
      console.error(e);
      setSubmitting(null);
      setError(e?.message || 'Could not place order. Please try again or call ' + RESTAURANT.phoneDisplay + '.');
    }
  };

  return (
    <div
      className="sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm your order"
      onClick={() => !submitting && onClose()}
    >
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" aria-hidden="true" />

        <div className="sheet-head">
          <h2>Confirm Order</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" disabled={!!submitting}>
            ✕
          </button>
        </div>

        <div className="sheet-body">
          <label className="field">
            <span className="field-label">Your Name *</span>
            <input
              className="text-input"
              type="text"
              inputMode="text"
              autoComplete="name"
              placeholder="e.g. Harpreet"
              value={name}
              maxLength={40}
              onChange={(e) => setName(e.target.value)}
              disabled={!!submitting}
            />
          </label>

          <label className="field">
            <span className="field-label">Mobile Number (10 Digits) *</span>
            <input
              className="text-input"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              placeholder="e.g. 9876543210"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
              disabled={!!submitting}
            />
          </label>

          <div className="field">
            <span className="field-label">Order Type</span>
            <div className={`pill-toggle ${orderType === 'PACK' ? 'right' : 'left'}`}>
              <span className="pill-knob" aria-hidden="true" />
              <button
                type="button"
                className={`pill-opt ${orderType === 'EAT_HERE' ? 'active' : ''}`}
                onClick={() => setOrderType('EAT_HERE')}
                disabled={!!submitting}
              >
                🍽️ Eat Here
              </button>
              <button
                type="button"
                className={`pill-opt ${orderType === 'PACK' ? 'active' : ''}`}
                onClick={() => setOrderType('PACK')}
                disabled={!!submitting}
              >
                🥡 Pack
              </button>
            </div>
          </div>

          <div className="order-summary">
            <div className="summary-head">
              <span>
                {count} item{count !== 1 ? 's' : ''}
              </span>
              <span className="summary-total">{rupee(total)}</span>
            </div>
            <ul className="summary-list">
              {cart.map((c) => (
                <li key={c.id}>
                  <span className="sum-name">
                    {c.qty} × {c.name}
                  </span>
                  <span className="sum-price">{rupee(c.qty * c.price)}</span>
                </li>
              ))}
            </ul>
          </div>

          <div
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              background: 'rgba(245, 197, 66, 0.12)',
              border: '1px solid #F5C542',
              color: '#F5C542',
              fontSize: '12px',
              textAlign: 'center',
              fontWeight: 600,
            }}
          >
            ℹ️ Both Cash &amp; UPI payments are accepted at the counter only.
          </div>

          {overLimit && (
            <p className="limit-note">
              Max {LIMITS.maxItems} items or {rupee(LIMITS.maxTotal)} per order. For bulk/party orders, please visit counter
              or call {RESTAURANT.phoneDisplay}.
            </p>
          )}

          {error && <p className="error-note">{error}</p>}
        </div>

        <div className="sheet-foot">
          <button
            type="button"
            className="btn btn-counter"
            onClick={() => submit('COUNTER')}
            disabled={!!submitting || overLimit}
          >
            {submitting === 'COUNTER' ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <>
                💵 Pay Cash at Counter <span className="btn-sub">{rupee(total)}</span>
              </>
            )}
          </button>

          <button
            type="button"
            className="btn btn-upi"
            onClick={() => submit('UPI')}
            disabled={!!submitting || overLimit}
          >
            {submitting === 'UPI' ? (
              <span className="spinner" aria-hidden="true" />
            ) : (
              <>
                📲 Pay UPI at Counter <span className="btn-sub">(Scan QR at Counter · {rupee(total)})</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
