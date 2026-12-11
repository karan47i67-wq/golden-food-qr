// Unified data API.
//
// If Supabase is configured it is used for everything (real-time, multi-device).
// Every call is wrapped: if Supabase is unreachable or errors, we transparently
// fall back to the offline localStorage backend so the UI never breaks.

import { supabase, isSupabaseConfigured } from './supabaseClient.js';
import * as local from './local.js';
import { buildSeedMenu } from './menu.js';

export const backendMode = isSupabaseConfigured ? 'supabase' : 'local';
export const isOnline = isSupabaseConfigured;

function todayISO() {
  const d = new Date();
  return (
    d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  );
}

function warn(label, err) {
  // Never throw to the UI; log for the developer only.
  console.warn('[api] ' + label + ' -> offline fallback', err && (err.message || err));
}

/* ------------------------------ settings ------------------------------ */
export function getSettingsCached() {
  return local.getSettings();
}

function normalizeSettings(row) {
  if (!row) return null;
  return {
    shop_open: row.shop_open !== false,
    staff_pin: String(row.staff_pin || local.DEFAULT_SETTINGS.staff_pin),
    upi_id: String(row.upi_id || local.DEFAULT_SETTINGS.upi_id),
  };
}

export async function getSettings() {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.from('store_settings').select('*').eq('id', 1).maybeSingle();
      if (error) throw error;
      if (data) return normalizeSettings(data);
    } catch (e) {
      warn('getSettings', e);
    }
  }
  return local.getSettings();
}

export async function updateSettings(patch) {
  const merged = { ...local.getSettings(), ...patch };
  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase
        .from('store_settings')
        .upsert({ id: 1, shop_open: merged.shop_open, staff_pin: merged.staff_pin, upi_id: merged.upi_id });
      if (error) throw error;
    } catch (e) {
      warn('updateSettings', e);
    }
  }
  return local.updateSettings(patch);
}

/* -------------------------------- menu -------------------------------- */
export async function getMenu() {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.from('menu_items').select('*').order('sort_order', { ascending: true });
      if (error) throw error;
      if (Array.isArray(data) && data.length) return data;

      // First run against an empty table: auto-seed the full menu.
      const seed = buildSeedMenu();
      const { error: seedErr } = await supabase.from('menu_items').upsert(seed);
      if (seedErr) throw seedErr;
      const { data: seeded, error: reErr } = await supabase
        .from('menu_items')
        .select('*')
        .order('sort_order', { ascending: true });
      if (reErr) throw reErr;
      if (Array.isArray(seeded) && seeded.length) return seeded;
    } catch (e) {
      warn('getMenu', e);
    }
  }
  return local.getMenu();
}

export async function upsertMenuItem(item) {
  const row = {
    id: item.id,
    name: item.name,
    price: Number(item.price) || 0,
    category: item.category,
    is_available: item.is_available !== false,
    sort_order: Number.isFinite(item.sort_order) ? item.sort_order : 9999,
  };
  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase.from('menu_items').upsert(row);
      if (error) throw error;
      return row;
    } catch (e) {
      warn('upsertMenuItem', e);
    }
  }
  return local.upsertMenuItem(row);
}

export async function deleteMenuItem(id) {
  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase.from('menu_items').delete().eq('id', id);
      if (error) throw error;
      return;
    } catch (e) {
      warn('deleteMenuItem', e);
    }
  }
  local.deleteMenuItem(id);
}

/* ------------------------------- orders ------------------------------- */
export async function createOrder(payload) {
  const row = {
    customer_name: payload.customer_name,
    order_type: payload.order_type, // 'EAT_HERE' | 'PACK'
    payment_mode: payload.payment_mode, // 'COUNTER' | 'UPI'
    items: payload.items,
    total: Number(payload.total) || 0,
    status: 'PREPARING',
  };
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .insert({ ...row, order_date: todayISO() })
        .select()
        .single();
      if (error) throw error;
      if (data) return data;
    } catch (e) {
      warn('createOrder', e);
    }
  }
  return local.createOrder(row);
}

function isActive(o) {
  return o && (o.status === 'PREPARING' || o.status === 'READY');
}

export async function getActiveOrders() {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .in('status', ['PREPARING', 'READY'])
        .order('token_number', { ascending: true });
      if (error) throw error;
      if (Array.isArray(data)) return data.sort((a, b) => (a.token_number || 0) - (b.token_number || 0));
    } catch (e) {
      warn('getActiveOrders', e);
    }
  }
  return local.getActiveOrders().sort((a, b) => (a.token_number || 0) - (b.token_number || 0));
}

export async function getOrder(id) {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      if (data) return data;
    } catch (e) {
      warn('getOrder', e);
    }
  }
  return local.getOrder(id);
}

export async function updateOrderStatus(id, status) {
  if (isSupabaseConfigured && supabase) {
    try {
      const { error } = await supabase
        .from('orders')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
      return;
    } catch (e) {
      warn('updateOrderStatus', e);
    }
  }
  local.updateOrderStatus(id, status);
}

/* ---------------------------- subscriptions ---------------------------- */
// Realtime push + a silent 5s polling fallback so orders are never missed.
export function subscribeOrders(onChange) {
  let stopped = false;
  const emit = async () => {
    if (stopped) return;
    try {
      const orders = await getActiveOrders();
      if (!stopped) onChange(orders.filter(isActive));
    } catch {
      /* ignore */
    }
  };

  emit();

  let unsub = () => {};
  if (isSupabaseConfigured && supabase) {
    try {
      const ch = supabase
        .channel('gf-orders')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => emit())
        .subscribe();
      unsub = () => {
        try {
          supabase.removeChannel(ch);
        } catch {
          /* ignore */
        }
      };
    } catch (e) {
      warn('subscribeOrders', e);
    }
  } else {
    unsub = local.subscribeOrders(() => emit());
  }

  const iv = setInterval(emit, 5000);

  return () => {
    stopped = true;
    clearInterval(iv);
    unsub();
  };
}

export function subscribeSettings(onChange) {
  let stopped = false;
  const emit = async () => {
    if (stopped) return;
    try {
      const s = await getSettings();
      if (!stopped) onChange(s);
    } catch {
      /* ignore */
    }
  };

  let unsub = () => {};
  if (isSupabaseConfigured && supabase) {
    try {
      const ch = supabase
        .channel('gf-settings')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings' }, () => emit())
        .subscribe();
      unsub = () => {
        try {
          supabase.removeChannel(ch);
        } catch {
          /* ignore */
        }
      };
    } catch (e) {
      warn('subscribeSettings', e);
    }
  } else {
    unsub = local.subscribeSettings(() => emit());
  }

  const iv = setInterval(emit, 15000);

  return () => {
    stopped = true;
    clearInterval(iv);
    unsub();
  };
}


function getStoredPin() {
  try { return sessionStorage.getItem("gf_staff_pin") || localStorage.getItem("gf_staff_pin") || ""; } catch { return ""; }
}

export async function verifyOrderPayment(id) {
  if (isSupabaseConfigured && supabase) {
    const pin = getStoredPin();
    if (pin) {
      const { error } = await supabase.rpc("staff_verify_payment", { p_pin: pin, p_order_id: id });
      if (!error) return true;
    }
    const { error } = await supabase.from("orders").update({ payment_verified: true, status: "PREPARING" }).eq("id", id);
    if (error) warn("verifyOrderPayment", error);
  }
  return true;
}
