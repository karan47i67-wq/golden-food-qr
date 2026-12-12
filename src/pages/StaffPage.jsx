import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRPoster from '../components/QRPoster.jsx';
import * as api from '../lib/api.js';
import { CATEGORIES } from '../lib/menu.js';
import { useActiveOrders, useMenu, useSettings } from '../lib/hooks.js';
import { RESTAURANT, rupee, slugify } from '../lib/format.js';

const AUTH_KEY = 'gf_staff_auth';
const LOCKOUT_KEY = 'gf_pin_lockout';

function useBell() {
  const ctxRef = useRef(null);

  const ensure = () => {
    if (!ctxRef.current) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctxRef.current = new AC();
    }
    return ctxRef.current;
  };

  const ring = async () => {
    const ctx = ensure();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') await ctx.resume();
    } catch {}
    const now = ctx.currentTime;
    [880, 1320].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = now + i * 0.18;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.35, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.55);
    });
  };

  return ring;
}

function PinGate({ onUnlock }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [checking, setChecking] = useState(false);
  const [fails, setFails] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(() => {
    try {
      return Number(sessionStorage.getItem(LOCKOUT_KEY) || 0);
    } catch {
      return 0;
    }
  });
  const [nowTs, setNowTs] = useState(() => Date.now());

  useEffect(() => {
    if (lockedUntil <= Date.now()) return undefined;
    const iv = setInterval(() => setNowTs(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [lockedUntil]);

  const secondsLeft = Math.max(0, Math.ceil((lockedUntil - nowTs) / 1000));

  const submit = async (e) => {
    e.preventDefault();
    if (checking || secondsLeft > 0) return;
    setChecking(true);
    setErr('');
    try {
      const ok = await api.verifyStaffPin(pin);
      if (ok) {
        setFails(0);
        try { sessionStorage.removeItem(LOCKOUT_KEY); } catch {}
        onUnlock();
      } else {
        const nextFails = fails + 1;
        setFails(nextFails);
        setPin('');
        if (nextFails >= 5) {
          const until = Date.now() + 60000;
          setLockedUntil(until);
          setNowTs(Date.now());
          try { sessionStorage.setItem(LOCKOUT_KEY, String(until)); } catch {}
          setErr('Too many wrong attempts. Locked for 60 seconds.');
        } else {
          setErr(`Incorrect PIN (${5 - nextFails} attempts left).`);
        }
      }
    } catch (error) {
      setErr(error?.message || 'Connection error. Try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="gate">
      <form className="gate-card" onSubmit={submit}>
        <div className="gate-emoji" aria-hidden="true">🔐</div>
        <h2>Staff Panel</h2>
        <p className="gate-sub">{RESTAURANT.name}</p>
        <input
          className="pin-input"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          placeholder="Enter staff PIN"
          value={pin}
          maxLength={8}
          onChange={(e) => {
            setPin(e.target.value);
            setErr('');
          }}
          disabled={checking || secondsLeft > 0}
          autoFocus
        />
        {err && <p className="error-note">{err}</p>}
        <button type="submit" className="btn btn-gold w-full" disabled={checking || secondsLeft > 0}>
          {secondsLeft > 0 ? `Locked (${secondsLeft}s)` : checking ? 'Checking...' : 'Unlock'}
        </button>
      </form>
    </div>
  );
}

function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return s + 's ago';
  const m = Math.floor(s / 60);
  return m + ' min ago';
}
function OrderCard({ order, isNew, onReady, onComplete, onReject, onVerifyPayment }) {
  const isReady = order.status === 'READY';
  const isUpi = order.payment_mode === 'UPI';
  const isPaid = Boolean(order.payment_verified);
  const [busy, setBusy] = useState(false);

  const phoneMatch = (order.customer_name || '').match(/(\d{10})/);

  const printSlip = () => {
    const win = window.open('', '_blank', 'width=320,height=520');
    if (!win) return;
    const rows = (order.items || [])
      .map((c) => `<tr><td>${c.qty}x ${c.name}</td><td style="text-align:right">₹${c.qty * c.price}</td></tr>`)
      .join('');
    win.document.write(`
      <html><body style="font-family:monospace;padding:12px;width:260px">
        <h3 style="text-align:center;margin:0">GOLDEN FOOD</h3>
        <p style="text-align:center;margin:4px 0">Rurka Kalan · 83607-70566</p>
        <hr/>
        <h2 style="text-align:center;margin:6px 0">TOKEN #${order.token_number}</h2>
        <p style="margin:2px 0"><b>Type:</b> ${order.order_type === 'PACK' ? 'PACK' : 'EAT HERE'}</p>
        <p style="margin:2px 0"><b>Pay:</b> ${order.payment_mode} (${isPaid ? 'PAID' : 'UNPAID'})</p>
        <p style="margin:2px 0"><b>Customer:</b> ${order.customer_name}</p>
        <hr/>
        <table style="width:100%;font-size:13px">${rows}</table>
        <hr/>
        <h3 style="text-align:right;margin:6px 0">TOTAL: ₹${order.total}</h3>
        <script>window.print();setTimeout(()=>window.close(),500);</script>
      </body></html>
    `);
    win.document.close();
  };

  return (
    <div className={`order-card ${isNew ? 'is-new' : ''} ${isReady ? 'is-ready' : ''}`}>
      {isNew && <span className="oc-new-flag">NEW</span>}
      <div className="oc-head">
        <div className="oc-token">TOKEN #{order.token_number}</div>
        <div className="oc-time">{timeAgo(order.created_at)}</div>
      </div>

      <div className="oc-badges">
        <span className="badge badge-type">{order.order_type === 'PACK' ? '🥡 PACK' : '🍽️ EAT HERE'}</span>
        <span className={`badge ${isUpi ? 'badge-upi' : 'badge-counter'}`}>
          {isPaid
            ? isUpi
              ? '✅ UPI PAID (VERIFIED)'
              : '✅ CASH PAID (VERIFIED)'
            : isUpi
            ? '📲 PAY UPI AT COUNTER'
            : '💵 PAY CASH AT COUNTER'}
        </span>
      </div>

      {!isPaid && (
        <div
          style={{
            margin: '8px 0',
            padding: '8px 10px',
            borderRadius: '8px',
            background: '#3b1212',
            border: '1.5px solid #ff6b6b',
            color: '#ffd166',
            fontWeight: 800,
            fontSize: '12px',
            textAlign: 'center',
          }}
        >
          ⚠️ NOTE: PEHLA COUNTER TE PAYMENT CHECK KARO ({isUpi ? 'UPI SOUNDBOX' : 'CASH'}) — FER ORDER READY KARO!
        </div>
      )}

      <div className="oc-name">{order.customer_name}</div>

      <ul className="oc-items">
        {(order.items || []).map((c) => (
          <li key={c.id}>
            <span>{c.qty} × {c.name}</span>
            <span>{rupee(c.qty * c.price)}</span>
          </li>
        ))}
      </ul>

      <div className="oc-total">
        <span>Total</span>
        <strong>{rupee(order.total)}</strong>
      </div>

      {phoneMatch && (
        <a
          href={`tel:${phoneMatch[1]}`}
          className="btn"
          style={{
            display: 'block',
            textAlign: 'center',
            marginBottom: '8px',
            background: '#222',
            color: '#F5C542',
            border: '1px solid #F5C542',
            textDecoration: 'none',
          }}
        >
          📞 Call {phoneMatch[1]}
        </a>
      )}

      <div style={{ marginBottom: '8px' }}>
        {isPaid ? (
          <div
            style={{
              padding: '6px 10px',
              borderRadius: '8px',
              background: '#123b22',
              color: '#4ade80',
              border: '1px solid #4ade80',
              fontWeight: 700,
              textAlign: 'center',
              fontSize: '13px',
            }}
          >
            ✓ {isUpi ? 'UPI' : 'Cash'} Payment Verified
          </div>
        ) : (
          <button
            type="button"
            className="btn"
            disabled={busy}
            style={{
              width: '100%',
              background: '#3b2e12',
              color: '#F5C542',
              border: '1px solid #F5C542',
              fontWeight: 700,
            }}
            onClick={async () => {
              if (window.confirm(`Confirm ${isUpi ? 'UPI' : 'Cash'} payment received at counter?`)) {
                setBusy(true);
                try {
                  await onVerifyPayment(order.id);
                } finally {
                  setBusy(false);
                }
              }
            }}
          >
            {busy ? 'Verifying...' : `₹ Verify ${isUpi ? 'UPI' : 'Cash'} Payment Received`}
          </button>
        )}
      </div>

      <div className="oc-actions">
        <button
          type="button"
          className="btn btn-ready"
          onClick={onReady}
          disabled={isReady || busy || !isPaid}
          title={!isPaid ? 'Verify payment first' : ''}
        >
          {isReady ? '✓ Ready' : '✓ Mark Ready'}
        </button>
        <button
          type="button"
          className="btn btn-complete"
          onClick={onComplete}
          disabled={busy || !isPaid}
          title={!isPaid ? 'Verify payment first' : ''}
        >
          Complete
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          style={{ background: '#3b1212', color: '#ff6b6b', border: '1px solid #ff6b6b' }}
          onClick={() => {
            if (window.confirm('Reject & cancel this order?')) onReject();
          }}
        >
          ✕ Reject
        </button>
        <button type="button" className="btn btn-ghost" onClick={printSlip}>
          🖨️ Print
        </button>
      </div>
    </div>
  );
}
function MenuRow({ item, onSavePrice, onToggleStock }) {
  const [price, setPrice] = useState(String(item.price));

  useEffect(() => {
    setPrice(String(item.price));
  }, [item.price]);

  const commit = () => {
    const v = Number(price);
    if (Number.isFinite(v) && v >= 0 && v !== Number(item.price)) onSavePrice(item, v);
    else setPrice(String(item.price));
  };

  const inStock = item.is_available !== false;

  return (
    <li className="mg-row">
      <div className="mg-info">
        <span className="mg-name">{item.name}</span>
        <span className="mg-cat">{item.category}</span>
      </div>
      <div className="mg-price">
        <span className="mg-rupee">₹</span>
        <input
          className="mg-price-input"
          type="number"
          min="0"
          inputMode="numeric"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
      </div>
      <button type="button" className={`stock-toggle ${inStock ? 'on' : 'off'}`} onClick={() => onToggleStock(item)}>
        {inStock ? 'IN STOCK' : 'OUT'}
      </button>
    </li>
  );
}

export default function StaffPage() {
  const [authed, setAuthed] = useState(() => {
    try {
      return sessionStorage.getItem(AUTH_KEY) === '1' && Boolean(api.getStoredPin());
    } catch {
      return false;
    }
  });
  const [tab, setTab] = useState('orders');
  const [soundOn, setSoundOn] = useState(false);
  const [flash, setFlash] = useState([]);
  const [toast, setToast] = useState('');
  const [wakeState, setWakeState] = useState('off');

  const { settings, setSettings } = useSettings();
  const { items, setItems } = useMenu();
  const { orders, setOrders, syncError, refreshOrders } = useActiveOrders(authed);

  const ring = useBell();
  const seenIds = useRef(new Set());
  const primed = useRef(false);
  const [summary, setSummary] = useState({ totalSale: 0, upiSale: 0, counterSale: 0, totalOrders: 0, completedCount: 0 });

  useEffect(() => {
    if (!authed) return;
    api.getTodaySummary().then(setSummary).catch(() => {});
  }, [authed, orders]);

  const shopOpen = settings?.shop_open !== false;
  const upiId = settings?.upi_id || RESTAURANT.defaultUpi;

  useEffect(() => {
    if (!authed || !('wakeLock' in navigator)) {
      setWakeState('off');
      return undefined;
    }
    let sentinel = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        sentinel = await navigator.wakeLock.request('screen');
        if (!cancelled) setWakeState('on');
        sentinel.addEventListener('release', () => setWakeState('off'));
      } catch {
        setWakeState('off');
      }
    };

    const onVisible = () => {
      if (document.visibilityState === 'visible') acquire();
    };

    acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      try {
        sentinel && sentinel.release();
      } catch {}
    };
  }, [authed]);

  useEffect(() => {
    if (!authed) return;
    const ids = orders.map((o) => o.id);
    if (!primed.current) {
      ids.forEach((id) => seenIds.current.add(id));
      primed.current = true;
      return;
    }
    const fresh = orders.filter((o) => !seenIds.current.has(o.id));
    ids.forEach((id) => seenIds.current.add(id));
    if (fresh.length) {
      setFlash(fresh.map((o) => o.id));
      if (soundOn) ring();
      setTimeout(() => setFlash([]), 6000);
    }
  }, [orders, authed, soundOn, ring]);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const unlock = () => {
    try {
      sessionStorage.setItem(AUTH_KEY, '1');
    } catch {}
    setAuthed(true);
  };

  const lock = () => {
    try {
      sessionStorage.removeItem(AUTH_KEY);
    } catch {}
    api.setStoredPin('');
    setAuthed(false);
  };

  const enableSound = async () => {
    await ring();
    setSoundOn(true);
  };

  if (!authed) {
    return <PinGate onUnlock={unlock} />;
  }

  const markReady = async (id) => {
    try {
      await api.updateOrderStatus(id, 'READY');
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: 'READY' } : o)));
      setToast('Marked as Ready');
    } catch (e) {
      setToast(e?.message || 'Failed to update status');
    }
  };

  const complete = async (id) => {
    try {
      await api.updateOrderStatus(id, 'COMPLETED');
      setOrders((prev) => prev.filter((o) => o.id !== id));
      setToast('Order Completed');
    } catch (e) {
      setToast(e?.message || 'Failed to complete order');
    }
  };

  const reject = async (id) => {
    try {
      await api.updateOrderStatus(id, 'CANCELLED');
      setOrders((prev) => prev.filter((o) => o.id !== id));
      setToast('Order Cancelled');
    } catch (e) {
      setToast(e?.message || 'Failed to cancel order');
    }
  };

  const verifyPayment = async (id) => {
    try {
      await api.verifyOrderPayment(id);
      setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, payment_verified: true } : o)));
      refreshOrders();
      setToast('Payment Verified');
    } catch (e) {
      setToast(e?.message || 'Failed to verify payment');
    }
  };

  const toggleShop = async () => {
    const next = !shopOpen;
    try {
      await api.updateSettings({ shop_open: next });
      setSettings((s) => ({ ...s, shop_open: next }));
      setToast(next ? 'Shop is now OPEN — ordering enabled' : 'Shop is now CLOSED — ordering disabled');
    } catch (e) {
      setToast(e?.message || 'Failed to change shop status');
    }
  };
  return (
    <div className="page staff-page">
      <header className="staff-header">
        <div className="sh-left">
          <div className="brand-logo small" aria-hidden="true">🍽️</div>
          <div>
            <h1 className="sh-title">Staff Panel</h1>
            <p className="sh-sub">{RESTAURANT.name}</p>
          </div>
        </div>
        <div className="sh-right">
          <button type="button" className="btn btn-ghost btn-sm" onClick={refreshOrders} title="Refresh orders">
            🔄 Refresh
          </button>
          {!soundOn ? (
            <button type="button" className="btn btn-gold btn-sm" onClick={enableSound}>
              🔔 Enable Sound
            </button>
          ) : (
            <span className="chip chip-ok">🔔 Sound On</span>
          )}
          <span className={`chip ${wakeState === 'on' ? 'chip-ok' : 'chip-warn'}`}>
            {wakeState === 'on' ? '💡 Awake' : '💤 Sleep'}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={lock}>
            🔒 Lock
          </button>
        </div>
      </header>

      {api.backendMode === 'local' && (
        <div className="mode-banner">
          Offline mode — orders are saved on this device only.
        </div>
      )}

      {syncError && <div className="mode-banner">{syncError}</div>}

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', margin: '12px 16px 0' }}>
        <div style={{ background: '#1c1915', border: '1px solid #3a3122', borderRadius: '12px', padding: '12px' }}>
          <div style={{ fontSize: '11px', opacity: 0.75 }}>TODAY&apos;S VERIFIED SALE</div>
          <div style={{ fontSize: '20px', fontWeight: 800, color: '#F5C542' }}>{rupee(summary.totalSale)}</div>
          <div style={{ fontSize: '11px', opacity: 0.7 }}>
            {summary.completedCount} done · {summary.pendingPaymentCount || 0} unpaid
          </div>
        </div>
        <div style={{ background: '#1c1915', border: '1px solid #3a3122', borderRadius: '12px', padding: '12px' }}>
          <div style={{ fontSize: '11px', opacity: 0.75 }}>UPI vs CASH (VERIFIED)</div>
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#4ade80', marginTop: '4px' }}>📲 UPI: {rupee(summary.upiSale)}</div>
          <div style={{ fontSize: '14px', fontWeight: 700, color: '#60a5fa' }}>💵 Cash: {rupee(summary.counterSale)}</div>
        </div>
      </section>

      <nav className="staff-tabs">
        <button type="button" className={`staff-tab ${tab === 'orders' ? 'active' : ''}`} onClick={() => setTab('orders')}>
          Live Orders <span className="tab-count">{orders.length}</span>
        </button>
        <button type="button" className={`staff-tab ${tab === 'pos' ? 'active' : ''}`} onClick={() => setTab('pos')}>
          + Counter Order
        </button>
        <button type="button" className={`staff-tab ${tab === 'manage' ? 'active' : ''}`} onClick={() => setTab('manage')}>
          Menu &amp; Shop
        </button>
        <button type="button" className={`staff-tab ${tab === 'qr' ? 'active' : ''}`} onClick={() => setTab('qr')}>
          Print QR Poster
        </button>
        <button type="button" className={`staff-tab ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
          📜 History
        </button>
      </nav>

      {tab === 'orders' && (
        <main className="orders-wrap">
          {orders.length === 0 ? (
            <div className="empty-state">
              <div className="empty-emoji" aria-hidden="true">🧾</div>
              <p>No active orders yet.</p>
              <span className="muted">New orders will pop up here instantly with a bell sound.</span>
            </div>
          ) : (
            <div className="orders-grid">
              {orders.map((o) => (
                <OrderCard
                  key={o.id}
                  order={o}
                  isNew={flash.includes(o.id)}
                  onReady={() => markReady(o.id)}
                  onComplete={() => complete(o.id)}
                  onReject={() => reject(o.id)}
                  onVerifyPayment={verifyPayment}
                />
              ))}
            </div>
          )}
        </main>
      )}

      {tab === 'pos' && (
        <CounterOrderPOS
          items={items}
          setToast={setToast}
          onCreated={() => {
            refreshOrders();
            setTab('orders');
          }}
        />
      )}

      {tab === 'manage' && (
        <MenuManager
          setSettings={setSettings}
          items={items}
          setItems={setItems}
          shopOpen={shopOpen}
          upiId={upiId}
          toggleShop={toggleShop}
          setToast={setToast}
        />
      )}

      {tab === 'qr' && <QRPoster />}

      {tab === 'history' && <OrderHistoryTab setToast={setToast} onDeleted={refreshOrders} />}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
function CounterOrderPOS({ items, onCreated, setToast }) {
  const [q, setQ] = useState('');
  const [cart, setCart] = useState([]);
  const [custName, setCustName] = useState('Walk-in Customer');
  const [orderType, setOrderType] = useState('EAT_HERE');
  const [payMode, setPayMode] = useState('COUNTER');
  const [submitting, setSubmitting] = useState(false);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items
      .filter((it) => it.is_available !== false)
      .filter((it) => (!s ? true : it.name.toLowerCase().includes(s) || (it.category || '').toLowerCase().includes(s)))
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }, [items, q]);

  const addItem = (it) => {
    setCart((prev) => {
      const found = prev.find((c) => c.id === it.id);
      if (found) return prev.map((c) => (c.id === it.id ? { ...c, qty: c.qty + 1 } : c));
      return [...prev, { id: it.id, name: it.name, price: Number(it.price) || 0, qty: 1 }];
    });
  };

  const changeQty = (id, delta) => {
    setCart((prev) =>
      prev
        .map((c) => (c.id === id ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    );
  };

  const total = cart.reduce((sum, c) => sum + c.qty * c.price, 0);

  const placeCounterOrder = async (e) => {
    e.preventDefault();
    if (submitting || cart.length === 0) return;
    const cleanName = custName.trim() || 'Walk-in Customer';
    setSubmitting(true);
    try {
      const order = await api.createOrder({
        customer_name: cleanName,
        order_type: orderType,
        payment_mode: payMode,
        items: cart,
        total,
      });
      // Walk-in POS orders are paid at counter — mark verified immediately
      try {
        await api.verifyOrderPayment(order.id);
      } catch {}
      setCart([]);
      setCustName('Walk-in Customer');
      setToast(`Token #${order.token_number} Created & Paid!`);
      onCreated();
    } catch (err) {
      setToast(err?.message || 'Failed to create counter order');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="manage-wrap">
      <section className="panel">
        <h3 className="panel-title">🧾 Quick Counter Order (Staff POS)</h3>
        <div className="mini-search" style={{ marginTop: '8px' }}>
          <span aria-hidden="true">🔍</span>
          <input
            type="search"
            placeholder="Search item to add..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            autoComplete="off"
          />
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
            gap: '8px',
            maxHeight: '260px',
            overflowY: 'auto',
            marginTop: '12px',
          }}
        >
          {filtered.map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={() => addItem(it)}
              style={{
                background: '#221d17',
                border: '1px solid #3a3122',
                borderRadius: '10px',
                padding: '10px',
                textAlign: 'left',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: '13px' }}>{it.name}</div>
              <div style={{ color: '#F5C542', fontWeight: 800, fontSize: '13px', marginTop: '4px' }}>
                + {rupee(it.price)}
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <h3 className="panel-title">Selected Items ({cart.reduce((s, c) => s + c.qty, 0)})</h3>
        {cart.length === 0 ? (
          <p className="panel-sub">Tap items above to build customer order.</p>
        ) : (
          <form onSubmit={placeCounterOrder}>
            <ul className="mg-list" style={{ marginBottom: '12px' }}>
              {cart.map((c) => (
                <li key={c.id} className="mg-row">
                  <div className="mg-info">
                    <span className="mg-name">{c.name}</span>
                    <span className="mg-cat">{rupee(c.price)} each</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => changeQty(c.id, -1)}>
                      −
                    </button>
                    <strong>{c.qty}</strong>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => changeQty(c.id, 1)}>
                      +
                    </button>
                    <strong style={{ minWidth: '55px', textAlign: 'right' }}>{rupee(c.qty * c.price)}</strong>
                  </div>
                </li>
              ))}
            </ul>

            <label className="field">
              <span className="field-label">Customer Name / Table No.</span>
              <input
                className="text-input"
                type="text"
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
                placeholder="Walk-in Customer / Table 4"
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '10px' }}>
              <button
                type="button"
                className={`btn ${orderType === 'EAT_HERE' ? 'btn-gold' : 'btn-ghost'}`}
                onClick={() => setOrderType('EAT_HERE')}
              >
                🍽️ Eat Here
              </button>
              <button
                type="button"
                className={`btn ${orderType === 'PACK' ? 'btn-gold' : 'btn-ghost'}`}
                onClick={() => setOrderType('PACK')}
              >
                🥡 Pack
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', marginBottom: '12px' }}>
              <button
                type="button"
                className={`btn ${payMode === 'COUNTER' ? 'btn-gold' : 'btn-ghost'}`}
                onClick={() => setPayMode('COUNTER')}
              >
                💵 Cash Received
              </button>
              <button
                type="button"
                className={`btn ${payMode === 'UPI' ? 'btn-gold' : 'btn-ghost'}`}
                onClick={() => setPayMode('UPI')}
              >
                📲 UPI Received
              </button>
            </div>

            <button type="submit" className="btn btn-gold w-full" disabled={submitting}>
              {submitting ? 'Creating Order...' : `✓ Generate Token & Send to Kitchen (${rupee(total)})`}
            </button>
          </form>
        )}
      </section>
    </main>
  );
}
function formatIST(iso) {
  const dt = new Date(iso);
  if (!Number.isFinite(dt.getTime())) return '';
  return dt.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function OrderHistoryTab({ setToast, onDeleted }) {
  const [dateFilter, setDateFilter] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async (d) => {
    setLoading(true);
    try {
      const data = await api.getOrderHistory(d);
      setRows(data);
    } catch (e) {
      setToast(e?.message || 'Failed to load history');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(dateFilter);
  }, [dateFilter]);

  const handleDelete = async (id, token) => {
    if (!window.confirm(`Are you sure you want to delete Token #${token} permanently?`)) return;
    try {
      await api.deleteOrderHistory(id);
      setRows((prev) => prev.filter((r) => r.id !== id));
      setToast(`Token #${token} deleted`);
      if (onDeleted) onDeleted();
    } catch (e) {
      setToast(e?.message || 'Failed to delete');
    }
  };

  const handleClearAll = async () => {
    const label = dateFilter ? `all orders for ${dateFilter}` : 'ALL order history permanently';
    if (!window.confirm(`⚠️ Are you sure you want to delete ${label}? This cannot be undone!`)) return;
    if (!window.confirm('Final Confirmation: Delete permanently?')) return;
    try {
      await api.clearOrderHistory(dateFilter);
      setRows([]);
      setToast(dateFilter ? `History cleared for ${dateFilter}` : 'All history cleared');
      if (onDeleted) onDeleted();
    } catch (e) {
      setToast(e?.message || 'Failed to clear history');
    }
  };

  const downloadCsv = () => {
    const header = 'Date,Time(IST),Token,Customer,Type,Payment,Verified,Status,Total(INR),Items\n';
    const lines = rows.map((r) => {
      const timeStr = formatIST(r.created_at);
      const itemStr = (r.items || []).map((i) => `${i.qty}x ${i.name}`).join(' | ');
      return [
        r.order_date || '',
        `"${timeStr}"`,
        r.token_number || '',
        `"${(r.customer_name || '').replace(/"/g, '""')}"`,
        r.order_type || '',
        r.payment_mode || '',
        r.payment_verified ? 'YES' : 'NO',
        r.status || '',
        r.total || 0,
        `"${itemStr.replace(/"/g, '""')}"`,
      ].join(',');
    });
    const blob = new Blob([header + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `golden-food-history-${dateFilter || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const validRows = rows.filter((r) => r.status !== 'CANCELLED' && r.payment_verified);
  const sumTotal = validRows.reduce((s, r) => s + (Number(r.total) || 0), 0);

  return (
    <main className="manage-wrap">
      <section className="panel">
        <div className="panel-row" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div>
            <h3 className="panel-title">📜 Order &amp; Earning History</h3>
            <p className="panel-sub">
              {validRows.length} paid orders · Total: <strong>{rupee(sumTotal)}</strong>
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <input
              type="date"
              className="text-input"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
            {dateFilter && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDateFilter('')}>
                All Dates
              </button>
            )}
            <button type="button" className="btn btn-gold btn-sm" onClick={downloadCsv} disabled={rows.length === 0}>
              ⬇ Excel/CSV
            </button>
            <button
              type="button"
              className="btn btn-sm"
              disabled={rows.length === 0}
              style={{ background: '#3b1212', color: '#ff6b6b', border: '1px solid #ff6b6b' }}
              onClick={handleClearAll}
            >
              🗑️ Clear All
            </button>
          </div>
        </div>

        {loading ? (
          <p className="panel-sub" style={{ marginTop: '12px' }}>Loading history...</p>
        ) : rows.length === 0 ? (
          <p className="panel-sub" style={{ marginTop: '12px' }}>No orders found for selected date.</p>
        ) : (
          <ul className="mg-list" style={{ marginTop: '12px' }}>
            {rows.map((r) => (
              <li key={r.id} className="mg-row" style={{ alignItems: 'flex-start', gap: '10px' }}>
                <div className="mg-info">
                  <span className="mg-name">
                    #{r.token_number} · {r.customer_name} ({rupee(r.total)})
                  </span>
                  <span className="mg-cat">
                    📅 {r.order_date} · 🕒 {formatIST(r.created_at)} IST · {r.payment_mode} ({r.payment_verified ? 'PAID' : 'UNPAID'}) · {r.status}
                  </span>
                  <span className="mg-cat" style={{ opacity: 0.85 }}>
                    {(r.items || []).map((i) => `${i.qty}× ${i.name}`).join(', ')}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ background: '#3b1212', color: '#ff6b6b', border: '1px solid #ff6b6b' }}
                  onClick={() => handleDelete(r.id, r.token_number)}
                >
                  🗑️ Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
function MenuManager({ setSettings, items, setItems, shopOpen, upiId, toggleShop, setToast }) {
  const [q, setQ] = useState('');
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newCat, setNewCat] = useState(CATEGORIES[0]);
  const [newPin, setNewPin] = useState('');
  const [upi, setUpi] = useState(upiId);

  useEffect(() => {
    if (upiId) setUpi(upiId);
  }, [upiId]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items
      .filter((it) => (!s ? true : it.name.toLowerCase().includes(s) || (it.category || '').toLowerCase().includes(s)))
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }, [items, q]);

  const savePrice = async (item, price) => {
    const next = { ...item, price };
    try {
      await api.upsertMenuItem(next);
      setItems((prev) => prev.map((x) => (x.id === item.id ? next : x)));
      setToast('Price updated');
    } catch (e) {
      setToast(e?.message || 'Failed to save price');
    }
  };

  const toggleStock = async (item) => {
    const next = { ...item, is_available: item.is_available === false };
    try {
      await api.upsertMenuItem(next);
      setItems((prev) => prev.map((x) => (x.id === item.id ? next : x)));
      setToast(next.is_available ? 'Marked In Stock' : 'Marked Out of Stock');
    } catch (e) {
      setToast(e?.message || 'Failed to update stock');
    }
  };

  const addItem = async (e) => {
    e.preventDefault();
    const name = newName.trim();
    const price = Number(newPrice);
    if (!name || !Number.isFinite(price) || price < 0) {
      setToast('Enter a valid name and price.');
      return;
    }
    const id = slugify(name);
    const item = { id, name, price, category: newCat, is_available: true, sort_order: items.length };
    try {
      await api.upsertMenuItem(item);
      setItems((prev) => {
        const exists = prev.some((x) => x.id === id);
        return exists ? prev.map((x) => (x.id === id ? item : x)) : [...prev, item];
      });
      setNewName('');
      setNewPrice('');
      setToast('Item added to the menu');
    } catch (e) {
      setToast(e?.message || 'Failed to add item');
    }
  };

  const saveSettings = async () => {
    const cleanUpi = String(upi || '').trim() || RESTAURANT.defaultUpi;
    const cleanNewPin = String(newPin || '').trim();
    if (cleanNewPin && (cleanNewPin.length < 4 || cleanNewPin.length > 8)) {
      setToast('New PIN must be 4 to 8 digits.');
      return;
    }
    try {
      await api.updateSettings({
        upi_id: cleanUpi,
        ...(cleanNewPin ? { staff_pin: cleanNewPin } : {}),
      });
      setSettings((s) => ({ ...s, upi_id: cleanUpi }));
      setNewPin('');
      setToast('Settings saved securely');
    } catch (e) {
      setToast(e?.message || 'Failed to save settings');
    }
  };

  return (
    <main className="manage-wrap">
      <section className="panel">
        <div className="panel-row">
          <div>
            <h3 className="panel-title">Shop Status</h3>
            <p className="panel-sub">
              {shopOpen ? 'Ordering is enabled on the customer page.' : 'Customer ordering is disabled.'}
            </p>
          </div>
          <button type="button" className={`switch ${shopOpen ? 'on' : 'off'}`} onClick={toggleShop} aria-pressed={shopOpen}>
            <span className="switch-knob" />
            <span className="switch-label">{shopOpen ? 'OPEN' : 'CLOSED'}</span>
          </button>
        </div>
      </section>

      <section className="panel">
        <h3 className="panel-title">Add New Item</h3>
        <form className="add-form" onSubmit={addItem}>
          <input className="text-input" type="text" placeholder="Item name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <input className="text-input small" type="number" min="0" placeholder="Price ₹" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} />
          <select className="text-input" value={newCat} onChange={(e) => setNewCat(e.target.value)}>
            {CATEGORIES.map((c) => (<option key={c} value={c}>{c}</option>))}
          </select>
          <button type="submit" className="btn btn-gold">+ Add Item</button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-row">
          <h3 className="panel-title">Menu Items ({filtered.length})</h3>
          <div className="mini-search">
            <span aria-hidden="true">🔍</span>
            <input type="search" placeholder="Search items…" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
          </div>
        </div>
        <ul className="mg-list">
          {filtered.map((it) => (<MenuRow key={it.id} item={it} onSavePrice={savePrice} onToggleStock={toggleStock} />))}
          {filtered.length === 0 && <li className="mg-empty">No items match your search.</li>}
        </ul>
      </section>

      <section className="panel">
        <h3 className="panel-title">Settings</h3>
        <label className="field">
          <span className="field-label">Change Staff PIN (leave blank to keep current)</span>
          <input className="text-input" type="password" inputMode="numeric" placeholder="New 4–8 digit PIN" value={newPin} maxLength={8} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))} />
        </label>
        <label className="field">
          <span className="field-label">Restaurant UPI ID</span>
          <input className="text-input" type="text" value={upi} onChange={(e) => setUpi(e.target.value)} />
        </label>
        <button type="button" className="btn btn-gold w-full" onClick={saveSettings}>Save Settings</button>
      </section>
    </main>
  );
}
