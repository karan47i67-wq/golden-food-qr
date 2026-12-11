import React, { useEffect, useState } from 'react';
import Confetti from './Confetti.jsx';
import * as api from '../lib/api.js';
import { RESTAURANT, rupee } from '../lib/format.js';

const STEPS = [
  { key: 'SENT', label: 'Order Sent', icon: '✓' },
  { key: 'KITCHEN', label: 'Preparing in Kitchen', icon: '👨‍🍳' },
  { key: 'READY', label: 'Ready to Serve!', icon: '🔔' },
];

function activeStep(status) {
  if (status === 'READY' || status === 'COMPLETED') return 2;
  return 1; // PREPARING -> kitchen is the active step (order already sent)
}

export default function Confirmation({ order, onNewOrder }) {
  const [status, setStatus] = useState(order.status || 'PREPARING');

  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const fresh = await api.getOrder(order.id);
        if (!stopped && fresh && fresh.status) setStatus(fresh.status);
      } catch {
        /* keep last known status */
      }
    };
    tick();
    const iv = setInterval(tick, 4000);
    return () => {
      stopped = true;
      clearInterval(iv);
    };
  }, [order.id]);

  const idx = activeStep(status);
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
              <path className="check-mark" d="M14 27 l8 8 l16 -17" />
            </svg>
          </div>

          <p className="token-label">Your Token Number</p>
          <div className="token-big">
            <span className="token-hash">#</span>
            {order.token_number}
          </div>
          <span className="token-ready-badge">⏱ Ready in 15–20 mins</span>
        </div>
      </div>

      <div className="confirm-panel">
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${progress}%` }} />
          {STEPS.map((s, i) => (
            <div key={s.key} className={`progress-step ${i <= idx ? 'done' : ''} ${i === idx ? 'current' : ''}`}>
              <span className="ps-dot">{i < idx ? '✓' : <span className="ps-ico">{s.icon}</span>}</span>
              <span className="ps-label">{s.label}</span>
            </div>
          ))}
        </div>

        <p className="track-hint">
          {status === 'READY'
            ? '🔔 Your order is ready — please collect it at the counter.'
            : status === 'COMPLETED'
              ? '✅ Order completed. Thank you, enjoy your meal!'
              : '👨‍🍳 We are preparing your order fresh. Please take a seat!'}
        </p>

        <div className="confirm-summary">
          <div className="cs-row">
            <span>Name</span>
            <strong>{order.customer_name}</strong>
          </div>
          <div className="cs-row">
            <span>Type</span>
            <strong>{order.order_type === 'PACK' ? '🥡 Pack / Takeaway' : '🍽️ Eat Here'}</strong>
          </div>
          <div className="cs-row">
            <span>Payment</span>
            <strong>{order.payment_mode === 'UPI' ? '📲 UPI App' : '💵 Pay at Counter (Cash / UPI)'}</strong>
          </div>
          <ul className="summary-list">
            {(order.items || []).map((c) => (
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
            <strong>{rupee(order.total)}</strong>
          </div>
        </div>

        <a className="btn btn-gold w-full" href={`tel:${RESTAURANT.phoneTel}`}>
          📞 Need help? Call {RESTAURANT.phoneDisplay}
        </a>
        <button type="button" className="btn btn-ghost w-full" onClick={onNewOrder}>
          + Place another order
        </button>
      </div>
    </div>
  );
}
