import { verifyOrderPayment } from "../lib/api.js";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRPoster from '../components/QRPoster.jsx';
import * as api from '../lib/api.js';
import { CATEGORIES } from '../lib/menu.js';
import { useActiveOrders, useMenu, useSettings } from '../lib/hooks.js';
import { RESTAURANT, rupee, slugify } from '../lib/format.js';

const AUTH_KEY = 'gf_staff_auth';

/* ------------------------------ sound ------------------------------ */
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
    } catch {
      /* ignore */
    }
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

/* ------------------------------ PIN gate ------------------------------ */
function PinGate({ onUnlock, expectedPin, showHint }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');

  const submit = (e) => {
    e.preventDefault();
    if (pin === String(expectedPin)) {
      onUnlock();
    } else {
      setErr('Incorrect PIN. Try again.');
      setPin('');
    }
  };

  return (
    <div className="gate">
      <form className="gate-card" onSubmit={submit}>
        <div className="gate-emoji" aria-hidden="true">
          🔐
        </div>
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
          autoFocus
        />
        {err && <p className="error-note">{err}</p>}
        <button type="submit" className="btn btn-gold w-full">
          Unlock
        </button>
        {showHint && <p className="gate-hint">Default PIN: 5911 (change it in Settings)</p>}
      </form>
    </div>
  );
}

/* --------------------------- live order card --------------------------- */
function timeAgo(iso) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return s + 's ago';
  const m = Math.floor(s / 60);
  return m + ' min ago';
}

function OrderCard({ order, isNew, onReady, onComplete }) {
  const isReady = order.status === 'READY';
  const isUpi = order.payment_mode === 'UPI';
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
          {isUpi ? '📲 UPI APP PAY – CHECK SOUNDBOX' : '💵 PAY AT COUNTER'}
        </span>
      </div>

      <div className="oc-name">{order.customer_name}</div>

      <ul className="oc-items">
        {(order.items || []).map((c) => (
          <li key={c.id}>
            <span>
              {c.qty} × {c.name}
            </span>
            <span>{rupee(c.qty * c.price)}</span>
          </li>
        ))}
      </ul>

      <div className="oc-total">
        <span>Total</span>
        <strong>{rupee(order.total)}</strong>
      </div>

      {(() => {
        const m = (order.customer_name || "").match(/(\d{10})/);
        return m ? (
          <a href={`tel:${m[1]}`} className="btn" style={{display:"block",textAlign:"center",marginBottom:"8px",background:"#222",color:"#F5C542",border:"1px solid #F5C542",textDecoration:"none"}}>
            📞 Call {m[1]}
          </a>
        ) : null;
      })()}
      {isUpi && (
          <div style={{ marginBottom: "8px" }}>
            {order.payment_verified ? (
              <div style={{ padding: "6px 10px", borderRadius: "8px", background: "#123b22", color: "#4ade80", border: "1px solid #4ade80", fontWeight: 700, textAlign: "center", fontSize: "13px" }}>
                ✓ UPI Payment Verified
              </div>
            ) : (
              <button
                type="button"
                className="btn"
                style={{ width: "100%", background: "#3b2e12", color: "#F5C542", border: "1px solid #F5C542", fontWeight: 700 }}
                onClick={async () => {
                  if (window.confirm("Confirm payment received on Soundbox / UPI App?")) {
                    await verifyOrderPayment(order.id);
                    if (typeof refresh === "function") refresh();
                  }
                }}
              >
                ₹ Verify UPI Payment Received
              </button>
            )}
          </div>
        )}
        <div className="oc-actions">
        <button type="button" className="btn btn-ready" onClick={onReady} disabled={isReady}>
          {isReady ? '✓ Ready' : '✓ Mark Ready'}
        </button>
        <button type="button" className="btn btn-complete" onClick={onComplete}>
          Complete
        </button>
        <button type="button" className="btn" style={{background:"#3b1212",color:"#ff6b6b",border:"1px solid #ff6b6b"}} onClick={() => { if(window.confirm("Reject & remove this fake/cancelled order?")) onComplete(); }}>
          ✕ Reject
        </button>
      </div>
    </div>
  );
}

/* --------------------------- menu manager row --------------------------- */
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

/* ------------------------------ main panel ------------------------------ */
export default function StaffPage() {
  const [authed, setAuthed] = useState(() => {
    try {
      return sessionStorage.getItem(AUTH_KEY) === '1';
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
  const [orders, setOrders] = useActiveOrders(authed);

  const ring = useBell();
  const seenIds = useRef(new Set());
  const primed = useRef(false);

  const staffPin = settings?.staff_pin || '5911';
  const shopOpen = settings?.shop_open !== false;
  const upiId = settings?.upi_id || RESTAURANT.defaultUpi;

  /* ---- screen wake lock (keeps the counter device awake) ---- */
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
      } catch (e) {
        console.warn('[wakeLock]', e?.message || e);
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
      } catch {
        /* ignore */
      }
    };
  }, [authed]);

  /* ---- new-order detection + bell ---- */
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
    const t = setTimeout(() => setToast(''), 3000);
    return () => clearTimeout(t);
  }, [toast]);

  const unlock = () => {
    try {
      sessionStorage.setItem(AUTH_KEY, '1');
    } catch {
      /* ignore */
    }
    setAuthed(true);
  };

  const lock = () => {
    try {
      sessionStorage.removeItem(AUTH_KEY);
    } catch {
      /* ignore */
    }
    setAuthed(false);
  };

  const enableSound = async () => {
    await ring();
    setSoundOn(true);
  };

  if (!authed) {
    return <PinGate onUnlock={unlock} expectedPin={staffPin} showHint={api.backendMode === 'local'} />;
  }

  const markReady = async (id) => {
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: 'READY' } : o)));
    await api.updateOrderStatus(id, 'READY');
  };

  const complete = async (id) => {
    setOrders((prev) => prev.filter((o) => o.id !== id));
    await api.updateOrderStatus(id, 'COMPLETED');
  };

  const toggleShop = async () => {
    const next = !shopOpen;
    setSettings((s) => ({ ...s, shop_open: next }));
    await api.updateSettings({ shop_open: next });
    setToast(next ? 'Shop is now OPEN — ordering enabled' : 'Shop is now CLOSED — ordering disabled');
  };

  return (
    <div className="page staff-page">
      <header className="staff-header">
        <div className="sh-left">
          <div className="brand-logo small" aria-hidden="true">
            🍽️
          </div>
          <div>
            <h1 className="sh-title">Staff Panel</h1>
            <p className="sh-sub">{RESTAURANT.name}</p>
          </div>
        </div>
        <div className="sh-right">
          {!soundOn ? (
            <button type="button" className="btn btn-gold btn-sm" onClick={enableSound}>
              🔔 Enable Sound
            </button>
          ) : (
            <span className="chip chip-ok">🔔 Sound On</span>
          )}
          <span className={`chip ${wakeState === 'on' ? 'chip-ok' : 'chip-warn'}`}>
            {wakeState === 'on' ? '💡 Awake' : '🔒 Lock'}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={lock}>
            Lock
          </button>
        </div>
      </header>

      {api.backendMode === 'local' && (
        <div className="mode-banner">
          Offline mode — orders are saved on this device only. Add Supabase keys in <code>.env</code> for live multi-device
          sync.
        </div>
      )}

      <nav className="staff-tabs">
        <button type="button" className={`staff-tab ${tab === 'orders' ? 'active' : ''}`} onClick={() => setTab('orders')}>
          Live Orders <span className="tab-count">{orders.length}</span>
        </button>
        <button type="button" className={`staff-tab ${tab === 'manage' ? 'active' : ''}`} onClick={() => setTab('manage')}>
          Menu &amp; Shop
        </button>
        <button type="button" className={`staff-tab ${tab === 'qr' ? 'active' : ''}`} onClick={() => setTab('qr')}>
          Print QR Poster
        </button>
      </nav>

      {tab === 'orders' && (
        <main className="orders-wrap">
          {orders.length === 0 ? (
            <div className="empty-state">
              <div className="empty-emoji" aria-hidden="true">
                🧾
              </div>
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
                />
              ))}
            </div>
          )}
        </main>
      )}

      {tab === 'manage' && (
        <MenuManager
          settings={settings}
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

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

/* --------------------------- menu manager tab --------------------------- */
function MenuManager({ settings, setSettings, items, setItems, shopOpen, upiId, toggleShop, setToast }) {
  const [q, setQ] = useState('');
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newCat, setNewCat] = useState(CATEGORIES[0]);
  const [pin, setPin] = useState(settings?.staff_pin || '5911');
  const [upi, setUpi] = useState(upiId);

  useEffect(() => {
    if (settings?.staff_pin) setPin(settings.staff_pin);
    if (settings?.upi_id) setUpi(settings.upi_id);
  }, [settings?.staff_pin, settings?.upi_id]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items
      .filter((it) => (!s ? true : it.name.toLowerCase().includes(s) || (it.category || '').toLowerCase().includes(s)))
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }, [items, q]);

  const savePrice = async (item, price) => {
    const next = { ...item, price };
    setItems((prev) => prev.map((x) => (x.id === item.id ? next : x)));
    await api.upsertMenuItem(next);
  };

  const toggleStock = async (item) => {
    const next = { ...item, is_available: item.is_available === false };
    setItems((prev) => prev.map((x) => (x.id === item.id ? next : x)));
    await api.upsertMenuItem(next);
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
    setItems((prev) => {
      const exists = prev.some((x) => x.id === id);
      return exists ? prev.map((x) => (x.id === id ? item : x)) : [...prev, item];
    });
    await api.upsertMenuItem(item);
    setNewName('');
    setNewPrice('');
    setToast('Item added to the menu');
  };

  const saveSettings = async () => {
    const cleanPin = String(pin || '').trim() || '5911';
    const cleanUpi = String(upi || '').trim() || RESTAURANT.defaultUpi;
    setSettings((s) => ({ ...s, staff_pin: cleanPin, upi_id: cleanUpi }));
    await api.updateSettings({ staff_pin: cleanPin, upi_id: cleanUpi });
    setToast('Settings saved');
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
          <input
            className="text-input"
            type="text"
            placeholder="Item name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <input
            className="text-input small"
            type="number"
            min="0"
            placeholder="Price ₹"
            value={newPrice}
            onChange={(e) => setNewPrice(e.target.value)}
          />
          <select className="text-input" value={newCat} onChange={(e) => setNewCat(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-gold">
            + Add Item
          </button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-row">
          <h3 className="panel-title">Menu Items ({filtered.length})</h3>
          <div className="mini-search">
            <span aria-hidden="true">🔍</span>
            <input
              type="search"
              placeholder="Search items…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoComplete="off"
            />
          </div>
        </div>

        <ul className="mg-list">
          {filtered.map((it) => (
            <MenuRow key={it.id} item={it} onSavePrice={savePrice} onToggleStock={toggleStock} />
          ))}
          {filtered.length === 0 && <li className="mg-empty">No items match your search.</li>}
        </ul>
      </section>

      <section className="panel">
        <h3 className="panel-title">Settings</h3>
        <label className="field">
          <span className="field-label">Staff PIN</span>
          <input
            className="text-input"
            type="text"
            inputMode="numeric"
            value={pin}
            maxLength={8}
            onChange={(e) => setPin(e.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Restaurant UPI ID</span>
          <input className="text-input" type="text" value={upi} onChange={(e) => setUpi(e.target.value)} />
        </label>
        <button type="button" className="btn btn-gold w-full" onClick={saveSettings}>
          Save Settings
        </button>
      </section>
    </main>
  );
}
