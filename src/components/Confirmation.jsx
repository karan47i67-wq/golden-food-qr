import React, { useEffect, useState } from 'react';
import Confetti from './Confetti.jsx';
import * as api from '../lib/api.js';
import { RESTAURANT, rupee } from '../lib/format.js';

const STEPS = [
  { key: 'SENT', label: 'Order Sent', icon: '✓' },
  { key: 'KITCHEN', label: 'Preparing in Kitchen', icon: '🍳' },
  { key: 'READY', label: 'Ready to Serve!', icon: '🔔' },
];

function activeStep(status, isUnverifiedUpi) {
  const s = (status || '').toUpperCase();
  if (s === 'READY' || s === 'COMPLETED') return 2;
  if (isUnverifiedUpi) return 0;
  return 1;
}

function buildUpiUrl(upiId, amount, token) {
  const id = (upiId || RESTAURANT.defaultUpi).trim();
  const note = `Golden Food Token #${token || ''}`;
  return (
    'upi://pay?pa=' +
    encodeURIComponent(id) +
    '&pn=' +
    encodeURIComponent('Golden Food') +
    '&am=' +
    encodeURIComponent(String(amount)) +
    '&tn=' +
    encodeURIComponent(note) +
    '&cu=INR'
  );
}

export default function Confirmation({ order, upiId, onNewOrder }) {
  const [liveOrder, setLiveOrder] = useState(order);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setLiveOrder(order);
  }, [order]);

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const fresh = await api.getOrder(order.id);
        if (!stopped && fresh) {
          setLiveOrder(fresh);
        }
      } catch {
        // keep last known status
      }
    };
    tick();
    const iv = setInterval(tick, 3000);
    return () => {
      stopped = true;
      clearInterval(iv);
    };
  }, [order.id]);

  const status = (liveOrder?.status || 'PREPARING').toUpperCase();
  const isCancelled = status === 'CANCELLED';
  const isUnverifiedUpi =
    !isCancelled &&
    liveOrder?.payment_mode === 'UPI' &&
    !liveOrder?.payment_verified &&
    status !== 'READY' &&
    status !== 'COMPLETED';

  const idx = activeStep(status, isUnverifiedUpi);
  const progress = (idx / (STEPS.length - 1)) * 100;
  const activeUpiId = (upiId || RESTAURANT.defaultUpi).trim();
  const upiLink = buildUpiUrl(activeUpiId, liveOrder.total, liveOrder.token_number);

  const copyUpi = async () => {
    try {
      await navigator.clipboard.writeText(activeUpiId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // fallback
    }
  };
  return (
    <div className="confirm-screen">
      {!isCancelled && <Confetti active duration={2800} />}

      <div className="token-wrap">
        <div className="token-card">
          <div className="token-shine" aria-hidden="true" />
          <div className="check-ring" aria-hidden="true">
            <svg viewBox="0 0 52 52">
              <circle className="check-ring-bg" cx="26" cy="26" r="23" />
              <circle className="check-ring-line" cx="26" cy="26" r="23" />
              <path className="check-ring-mark" d={isCancelled ? 'M17 17 L35 35 M35 17 L17 35' : 'M14 27 l8 8 l16 -17'} />
            </svg>
          </div>
          <p className="token-label">{isCancelled ? 'Order Cancelled' : 'Your Token Number'}</p>
          <div className="token-big">
            <span className="token-hash">#</span>
            {liveOrder.token_number}
          </div>
          <div className="eta-pill">
            {isCancelled ? '❌ Cancelled by counter' : '⏱ Ready in 15–20 mins'}
          </div>
        </div>
      </div>

      <div className="confirm-panel">
        {isUnverifiedUpi && (
          <div
            style={{
              padding: '14px',
              marginBottom: '14px',
              borderRadius: '14px',
              background: 'rgba(245, 197, 66, 0.12)',
              border: '1.5px solid #F5C542',
              textAlign: 'center',
            }}
          >
            <div style={{ fontWeight: 800, color: '#F5C542', fontSize: '15px', marginBottom: '6px' }}>
              📲 Complete UPI Payment of {rupee(liveOrder.total)}
            </div>
            <p style={{ fontSize: '13px', opacity: 0.9, marginBottom: '10px' }}>
              Tap below to pay via GPay / PhonePe / Paytm. Kitchen will start preparing as soon as staff verifies payment.
            </p>
            <a
              href={upiLink}
              className="btn btn-gold w-full"
              style={{ display: 'block', textDecoration: 'none', marginBottom: '8px' }}
            >
              💸 Open UPI App &amp; Pay {rupee(liveOrder.total)}
            </a>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontSize: '12px' }}>
              <span>UPI ID: <strong>{activeUpiId}</strong></span>
              <button
                type="button"
                onClick={copyUpi}
                style={{
                  background: '#222',
                  color: '#F5C542',
                  border: '1px solid #F5C542',
                  borderRadius: '6px',
                  padding: '3px 8px',
                  fontSize: '11px',
                  cursor: 'pointer',
                }}
              >
                {copied ? '✓ Copied' : 'Copy UPI'}
              </button>
            </div>
          </div>
        )}

        {!isCancelled && (
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${progress}%` }} />
            {STEPS.map((s, i) => (
              <div
                key={s.key}
                className={`progress-step ${i <= idx ? 'done' : ''} ${
                  i === idx ? 'current' : ''
                }`}
              >
                <span className="ps-dot">
                  {i < idx ? '✓' : <span className="ps-ico">{s.icon}</span>}
                </span>
                <span className="ps-label">{s.label}</span>
              </div>
            ))}
          </div>
        )}

        <p className="track-hint">
          {isCancelled
            ? '❌ This order was cancelled by the restaurant. Please contact the counter if you need help.'
            : status === 'READY'
            ? '🔔 Your order is ready — please collect it at the counter.'
            : status === 'COMPLETED'
            ? '✅ Order completed. Thank you, enjoy your meal!'
            : isUnverifiedUpi
            ? '⏳ Waiting for staff to verify your UPI payment on Soundbox...'
            : '🍳 We are preparing your order fresh. Please take a seat!'}
        </p>

        <div className="confirm-summary">
          <div className="cs-row">
            <span>Name</span>
            <strong>{liveOrder.customer_name}</strong>
          </div>
          <div className="cs-row">
            <span>Type</span>
            <strong>
              {liveOrder.order_type === 'PACK'
                ? '🥡 Pack / Takeaway'
                : '🍽️ Eat Here'}
            </strong>
          </div>
          <div className="cs-row">
            <span>Payment</span>
            <strong>
              {liveOrder.payment_mode === 'UPI'
                ? liveOrder.payment_verified
                  ? '✅ UPI Paid (Verified)'
                  : '⏳ UPI App (Pending Verification)'
                : '💵 Pay at Counter (Cash / UPI)'}
            </strong>
          </div>
          <ul className="summary-list">
            {(liveOrder.items || []).map((c) => (
              <li key={c.id}>
                <span className="sum-name">
                  {c.qty} × {c.name}
                </span>
                <span className="sum-price">{rupee(c.qty * c.price)}</span>
              </li>
            ))}
          </ul>
          <div className="cs-total">
            <span>Total</span>
            <strong>{rupee(liveOrder.total)}</strong>
          </div>
        </div>

        <a className="btn btn-gold w-full" href={`tel:${RESTAURANT.phoneTel}`}>
          📞 Need help? Call {RESTAURANT.phoneDisplay}
        </a>
        {onNewOrder && (
          <button type="button" className="btn btn-ghost w-full" onClick={onNewOrder}>
            + Place another order
          </button>
        )}
      </div>
    </div>
  );
}
