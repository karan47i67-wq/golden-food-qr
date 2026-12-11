import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CakeSlice,
  CookingPot,
  CupSoda,
  Drumstick,
  Flame,
  HandPlatter,
  LayoutGrid,
  Pizza as PizzaIcon,
  Salad,
  Sandwich,
  Search,
  Soup,
  UtensilsCrossed,
  Wheat,
  X,
} from 'lucide-react';
import CheckoutModal from '../components/CheckoutModal.jsx';
import Confirmation from '../components/Confirmation.jsx';
import CravingStrip from '../components/CravingStrip.jsx';
import HeroHeader from '../components/HeroHeader.jsx';
import ItemCard from '../components/ItemCard.jsx';
import * as api from '../lib/api.js';
import { CATEGORIES } from '../lib/menu.js';
import { useCart, useMenu, useSettings } from '../lib/hooks.js';
import { LIMITS, RESTAURANT, isVeg, rupee } from '../lib/format.js';

const LAST_ORDER_KEY = 'gf_last_order_ts';

const CATEGORY_ICONS = {
  All: LayoutGrid,
  'Veg Starters': Salad,
  'Starters (Non-Veg)': Drumstick,
  Burger: Sandwich,
  Pizza: PizzaIcon,
  Sandwich: Sandwich,
  Pasta: UtensilsCrossed,
  Wraps: Sandwich,
  Noodles: Soup,
  Manchurian: CookingPot,
  Soup: Soup,
  'Momos & Dip': HandPlatter,
  'Chap & Breakfast': Wheat,
  'Veg Main Course': CookingPot,
  'Non-Veg Main Course': Flame,
  'Rice & Biryani': HandPlatter,
  'Roti & Naan': Wheat,
  'Salad & Dessert': CakeSlice,
  'Shakes & Drinks': CupSoda,
};

function CatIcon({ name, size = 16, className = '' }) {
  const Icon = CATEGORY_ICONS[name] || LayoutGrid;
  return <Icon size={size} strokeWidth={2.3} className={className} aria-hidden="true" />;
}

function cooldownLeft() {
  try {
    const ts = Number(localStorage.getItem(LAST_ORDER_KEY) || 0);
    if (!ts) return 0;
    const left = LIMITS.cooldownMs - (Date.now() - ts);
    return left > 0 ? left : 0;
  } catch {
    return 0;
  }
}

function openUpiLink(upiId, amount) {
  const id = upiId || RESTAURANT.defaultUpi;
  const link =
    'upi://pay?pa=' +
    encodeURIComponent(id) +
    '&pn=' +
    encodeURIComponent('Golden Food') +
    '&am=' +
    encodeURIComponent(String(amount)) +
    '&cu=INR';
  try {
    window.location.href = link;
  } catch (e) {
    console.warn('[upi] could not open link', e);
  }
}

export default function CustomerPage() {
  const { items } = useMenu();
  const { settings } = useSettings();
  const { cart, count, total, qtyOf, add, remove, clear } = useCart();

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [pureVeg, setPureVeg] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [placedOrder, setPlacedOrder] = useState(null);
  const [toast, setToast] = useState('');
  const [plus, setPlus] = useState(null);
  const [cartBump, setCartBump] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [cool, setCool] = useState(() => cooldownLeft());
  const [showTop, setShowTop] = useState(false);

  const bumpTimer = useRef(null);
  const pillsRef = useRef(null);

  const shopOpen = settings?.shop_open !== false;
  const upiId = settings?.upi_id || RESTAURANT.defaultUpi;

  useEffect(() => {
    const iv = setInterval(() => setCool(cooldownLeft()), 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!plus) return undefined;
    const t = setTimeout(() => setPlus(null), 1400);
    return () => clearTimeout(t);
  }, [plus]);

  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 360);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // keep the active pill in view when the category changes
  useEffect(() => {
    const el = pillsRef.current?.querySelector('.pill.active');
    if (el && el.scrollIntoView) el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [category]);

  const searchActive = query.trim().length > 0;

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((it) => it.is_available !== false)
      .filter((it) => (!pureVeg ? true : isVeg(it)))
      .filter((it) => (searchActive ? true : category === 'All' || it.category === category))
      .filter((it) => (!q ? true : it.name.toLowerCase().includes(q) || (it.category || '').toLowerCase().includes(q)))
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  }, [items, category, query, searchActive, pureVeg]);

  const groups = useMemo(() => {
    if (category !== 'All' || searchActive) return [{ title: null, items: visibleItems }];
    const map = new Map();
    visibleItems.forEach((it) => {
      const key = it.category || 'Menu';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(it);
    });
    return Array.from(map.entries()).map(([title, list]) => ({ title, items: list }));
  }, [visibleItems, category, searchActive]);

  const handleAdd = (item) => {
    if (!shopOpen) {
      setToast('Shop is closed right now. Please call ' + RESTAURANT.phoneDisplay + '.');
      return { ok: false };
    }
    const res = add(item);
    if (!res.ok) {
      setToast(
        `Max ${LIMITS.maxItems} items or ${rupee(LIMITS.maxTotal)} per order. Bulk/party? Call ${RESTAURANT.phoneDisplay}.`
      );
      return res;
    }
    setPlus({ name: item.name, key: Date.now() });
    setCartBump(true);
    clearTimeout(bumpTimer.current);
    bumpTimer.current = setTimeout(() => setCartBump(false), 420);
    return res;
  };

  const handleOrderNow = () => {
    if (count === 0) return;
    if (!shopOpen) {
      setToast('Shop is closed right now. Please call ' + RESTAURANT.phoneDisplay + '.');
      return;
    }
    if (cool > 0) {
      setToast(`Please wait ${Math.ceil(cool / 1000)}s before placing another order.`);
      return;
    }
    setSubmitError('');
    setCheckoutOpen(true);
  };

  const handleSubmit = async (payload) => {
    setSubmitError('');
    // Open the UPI app inside the user gesture (before any await) so mobile
    // browsers don't block the deep link.
    if (payload.payment_mode === 'UPI') {
      openUpiLink(upiId, total);
    }
    try {
      const order = await api.createOrder({ ...payload, items: cart, total });
      try {
        localStorage.setItem(LAST_ORDER_KEY, String(Date.now()));
      } catch {
        /* ignore */
      }
      setCool(LIMITS.cooldownMs);
      clear();
      setCheckoutOpen(false);
      setPlacedOrder(order);
      return true;
    } catch (e) {
      console.error('[order] failed', e);
      setSubmitError('Could not place order. Please try again or call ' + RESTAURANT.phoneDisplay + '.');
      return false;
    }
  };

  if (placedOrder) {
    return (
      <div className="page customer-page">
        {placedOrder.payment_mode === "UPI" && !placedOrder.payment_verified && (
          <div style={{ margin: "12px 16px 0", padding: "12px 14px", borderRadius: "12px", background: "#3b2e12", border: "1px solid #F5C542", color: "#F5C542", textAlign: "center", fontWeight: 700, fontSize: "14px" }}>
            ⏳ Waiting for UPI Payment Verification — Please complete payment on your UPI app or show receipt at the counter. Order will prepare once verified.
          </div>
        )}
        <Confirmation
          order={placedOrder}
          onNewOrder={() => {
            setPlacedOrder(null);
            if (cooldownLeft() > 0) setToast('You can place another order in a moment.');
          }}
        />
      </div>
    );
  }

  const cartPreview = cart.slice(0, 4);

  return (
    <div className="page customer-page">
      <HeroHeader shopOpen={shopOpen} />

      {!shopOpen && (
        <div className="closed-banner">
          We are currently <strong>closed</strong>. Please call{' '}
          <a href={`tel:${RESTAURANT.phoneTel}`}>{RESTAURANT.phoneDisplay}</a> or order at the counter.
        </div>
      )}

      <div className="filter-bar">
        <div className="filter-top">
          <div className="search-box">
            <span className="search-icon" aria-hidden="true">
              <Search size={17} strokeWidth={2.4} />
            </span>
            <input
              className="search-input"
              type="search"
              placeholder="Search Paneer, Momos, Butter Chicken…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
            />
            {query && (
              <button type="button" className="search-clear" onClick={() => setQuery('')} aria-label="Clear search">
                <X size={14} strokeWidth={3} />
              </button>
            )}
          </div>

          <button
            type="button"
            className={`veg-switch ${pureVeg ? 'on' : ''}`}
            role="switch"
            aria-checked={pureVeg}
            onClick={() => setPureVeg((v) => !v)}
          >
            <span className="veg-track" aria-hidden="true">
              <span className="veg-knob" />
            </span>
            <span className="veg-label">Pure Veg</span>
          </button>
        </div>

        <nav className="pills" ref={pillsRef} aria-label="Categories">
          {['All', ...CATEGORIES].map((c) => (
            <button
              key={c}
              type="button"
              className={`pill ${category === c && !searchActive ? 'active' : ''}`}
              onClick={() => {
                setCategory(c);
                setQuery('');
              }}
            >
              <span className="pill-ico" aria-hidden="true">
                <CatIcon name={c} size={16} />
              </span>
              <span className="pill-txt">{c}</span>
            </button>
          ))}
        </nav>
      </div>

      <main className="menu-list">
        {!searchActive && (
          <CravingStrip items={items} qtyOf={qtyOf} onQuickAdd={handleAdd} onRemove={remove} disabled={!shopOpen} />
        )}

        {searchActive && (
          <p className="result-note">
            {visibleItems.length} result{visibleItems.length !== 1 ? 's' : ''} for “{query}”
          </p>
        )}

        {visibleItems.length === 0 ? (
          <div className="empty-state">
            <div className="empty-emoji" aria-hidden="true">
              <UtensilsCrossed size={44} strokeWidth={1.8} />
            </div>
            <p>No items found here.</p>
            {(searchActive || category !== 'All' || pureVeg) && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setQuery('');
                  setCategory('All');
                  setPureVeg(false);
                }}
              >
                Show full menu
              </button>
            )}
          </div>
        ) : (
          groups.map((g) => (
            <section key={g.title || 'all'} className="menu-group">
              {g.title && (
                <h2 className="group-title">
                  <span className="group-ico" aria-hidden="true">
                    <CatIcon name={g.title} size={20} />
                  </span>
                  {g.title}
                  <span className="group-count">{g.items.length}</span>
                </h2>
              )}
              <ul className="items">
                {g.items.map((it) => (
                  <ItemCard
                    key={it.id}
                    item={it}
                    qty={qtyOf(it.id)}
                    onAdd={handleAdd}
                    onRemove={remove}
                    disabled={!shopOpen}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </main>

      <footer className="page-foot">
        {RESTAURANT.name} • {RESTAURANT.addressLine} • {RESTAURANT.phoneDisplay}
      </footer>

      {plus && (
        <div className="plus-toast" key={plus.key} role="status">
          <span className="plus-tick" aria-hidden="true">
            ✓
          </span>
          +1 Added · <b>{plus.name}</b>
        </div>
      )}

      {count > 0 && (
        <div className={`cart-bar ${cartBump ? 'bump' : ''}`}>
          <div className="cart-left">
            <div className="cart-thumbs" aria-hidden="true">
              {cartPreview.map((c) => (
                <span key={c.id} className="cart-thumb" />
              ))}
            </div>
            <div className="cart-info">
              <span className="cart-count">
                {count} item{count !== 1 ? 's' : ''}
              </span>
              <span className="cart-total">{rupee(total)}</span>
            </div>
          </div>
          <button type="button" className="order-btn" onClick={handleOrderNow} disabled={!shopOpen || cool > 0}>
            {cool > 0 ? `Wait ${Math.ceil(cool / 1000)}s` : 'Order Fatafat →'}
          </button>
        </div>
      )}

      {showTop && (
        <button
          type="button"
          className="to-top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Back to top"
        >
          ↑
        </button>
      )}

      <CheckoutModal
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        cart={cart}
        total={total}
        count={count}
        onSubmit={handleSubmit}
        serverError={submitError}
      />

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
