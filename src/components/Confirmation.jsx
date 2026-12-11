import React, { useEffect, useState } from 'react';
import Confetti from './Confetti.jsx';
import * as api from '../lib/api.js';

const STEPS = [
  { key: 'SENT', label: 'Order Sent', icon: '✓' },
  { key: 'KITCHEN', label: 'Preparing in Kitchen', icon: '🍳' },
  { key: 'READY', label: 'Ready to Serve!', icon: '🔔' },
];

function activeStep(status, isUnverifiedUpi) {
  const s = (status || '').toUpperCase();
  if (s === 'READY' || s === 'COMPLETED') return 2;
  if (isUnverifiedUpi) return 0; // UPI payment not verified yet -> stay on Step 1 (Order Sent)
  return 1; // PREPARING -> kitchen is the active step
}

export default function Confirmation({ order, onNewOrder }) {
  const [liveOrder, setLiveOrder] = useState(order);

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
        /* keep last known status */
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
  const isUnverifiedUpi =
    liveOrder?.payment_mode === 'UPI' &&
    !liveOrder?.payment_verified &&
    status !== 'READY' &&
    status !== 'COMPLETED';

  const idx = activeStep(status, isUnverifiedUpi);
  const progress = (idx / (STEPS.length - 1)) * 100;

  return (
    <div className="confirm-screen">
      <Confetti active duration={2800} />

      <div className="token-wrap">
        <div className="token-card">
          <div className="token-shine" aria-hidden="true" />
          <div className="check-ring" aria-hidden="true">
            <svg viewBox="0 0 52 52">
              <circle className="check-ring-bg" cx="26" cy="26" r="23" />
              <circle className="check-ring-line" cx="26" cy="26" r="23" />
              <path className="check-ring-mark" d="M14 27 l8 8 l16 -17" />
            </svg>
          </div>
          <p className="token-label">Your Token Number</p>
          <div className="token-big">
            <span className="token-hash">#</span>
            {liveOrder.token_number}
          </div>
        </div>
      </div>

      <div className="progress-track">
        <div className="progress-bar">
          <div className="progress-fill" style={{ width: `${progress}%` }} />
        </div>
        <div className="progress-steps">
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
      </div>

      <p className="track-hint">
        {status === 'READY'
          ? '🔔 Your order is ready — please collect it at the counter.'
          : status === 'COMPLETED'
          ? '✅ Order completed. Thank you, enjoy your meal!'
          : isUnverifiedUpi
          ? '⏳ Order received! Waiting for UPI payment verification before kitchen starts.'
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
      </div>

      {onNewOrder && (
        <button type="button" className="btn-secondary" onClick={onNewOrder}>
          + Place Another Order
        </button>
      )}
    </div>
  );
}
