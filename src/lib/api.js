import { supabase, isSupabaseConfigured } from './supabaseClient.js';
import * as local from './local.js';
import { buildSeedMenu } from './menu.js';

export const backendMode = isSupabaseConfigured ? 'supabase' : 'local';
export const isOnline = isSupabaseConfigured;

const PIN_KEY = 'gf_staff_pin';

export function getStoredPin() {
  try {
    return sessionStorage.getItem(PIN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredPin(pin) {
  try {
    if (pin) sessionStorage.setItem(PIN_KEY, String(pin).trim());
    else sessionStorage.removeItem(PIN_KEY);
  } catch {}
}

function warn(label, err) {
  console.warn('[api] ' + label, err && (err.message || err));
}

export function getSettingsCached() {
  const cached = local.getSettings();
  return {
    shop_open: cached.shop_open !== false,
    upi_id: String(cached.upi_id || local.DEFAULT_SETTINGS.upi_id),
  };
}

function normalizeSettings(row) {
  if (!row) return null;
  return {
    shop_open: row.shop_open !== false,
    upi_id: String(row.upi_id || local.DEFAULT_SETTINGS.upi_id),
  };
}

export async function getSettings() {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('public_store_settings')
        .select('id, shop_open, upi_id')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;
      if (data) {
        const norm = normalizeSettings(data);
        local.updateSettings(norm);
        return norm;
      }
    } catch (e) {
      warn('getSettings', e);
    }
  }
  return getSettingsCached();
}

export async function verifyStaffPin(pin) {
  const clean = String(pin || '').trim();
  if (!clean) return false;
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.rpc('check_staff_pin', { p_pin: clean });
    if (error) {
      warn('verifyStaffPin', error);
      throw new Error('Could not verify PIN. Check internet connection.');
    }
    if (data === true) {
      setStoredPin(clean);
      return true;
    }
    return false;
  }
  const ok = clean === String(local.getSettings().staff_pin);
  if (ok) setStoredPin(clean);
  return ok;
}

export async function updateSettings(patch) {
  if (isSupabaseConfigured && supabase) {
    const pin = getStoredPin();
    const { error } = await supabase.rpc('staff_update_settings', {
      p_pin: pin,
      p_shop_open: typeof patch.shop_open === 'boolean' ? patch.shop_open : null,
      p_upi_id: patch.upi_id !== undefined ? String(patch.upi_id) : null,
      p_new_pin: patch.staff_pin !== undefined ? String(patch.staff_pin) : null,
    });
    if (error) {
      warn('updateSettings', error);
      throw new Error(error.message?.includes('INVALID_PIN') ? 'Invalid Staff PIN. Lock and unlock again.' : 'Failed to update settings.');
    }
    if (patch.staff_pin) setStoredPin(patch.staff_pin);
    const publicPatch = {};
    if (typeof patch.shop_open === 'boolean') publicPatch.shop_open = patch.shop_open;
    if (patch.upi_id !== undefined) publicPatch.upi_id = patch.upi_id;
    return local.updateSettings(publicPatch);
  }
  return local.updateSettings(patch);
}

export async function getMenu() {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('menu_items')
        .select('*')
        .order('sort_order', { ascending: true });
      if (error) throw error;

      const seed = buildSeedMenu();
      // If DB has fewer items than default menu, merge missing items without overwriting edited prices
      if (!Array.isArray(data) || data.length < seed.length) {
        await supabase
          .from('menu_items')
          .upsert(seed, { onConflict: 'id', ignoreDuplicates: true });
        const { data: merged } = await supabase
          .from('menu_items')
          .select('*')
          .order('sort_order', { ascending: true });
        if (Array.isArray(merged) && merged.length) return merged;
      }

      if (Array.isArray(data) && data.length) return data;
    } catch (e) {
      warn('getMenu', e);
    }
  }
  return local.getMenu();
}


export async function upsertMenuItem(item) {
  const row = {
    id: item.id,
    name: String(item.name || '').trim(),
    price: Math.max(0, Number(item.price) || 0),
    category: item.category,
    is_available: item.is_available !== false,
    sort_order: Number.isFinite(item.sort_order) ? item.sort_order : 9999,
  };
  if (isSupabaseConfigured && supabase) {
    const pin = getStoredPin();
    const { error } = await supabase.rpc('staff_upsert_menu_item', {
      p_pin: pin,
      p_id: row.id,
      p_name: row.name,
      p_price: row.price,
      p_category: row.category,
      p_is_available: row.is_available,
      p_sort_order: row.sort_order,
    });
    if (error) {
      warn('upsertMenuItem', error);
      throw new Error(error.message?.includes('INVALID_PIN') ? 'Session expired. Lock & unlock Staff Panel.' : 'Failed to save menu item.');
    }
    return row;
  }
  return local.upsertMenuItem(row);
}
export async function createOrder(payload) {
  const cleanItems = (payload.items || []).map((c) => ({
    id: c.id,
    name: c.name,
    price: Number(c.price) || 0,
    qty: Number(c.qty) || 1,
  }));

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.rpc('create_order_secure', {
      p_customer_name: payload.customer_name,
      p_order_type: payload.order_type,
      p_payment_mode: payload.payment_mode,
      p_items: cleanItems,
    });
    if (error) {
      warn('createOrder', error);
      if (error.message?.includes('SHOP_CLOSED')) throw new Error('Shop is currently closed. Ordering is disabled.');
      if (error.message?.includes('ITEM_UNAVAILABLE')) throw new Error('One or more items just went out of stock. Please refresh menu.');
      if (error.message?.includes('ORDER_LIMIT_EXCEEDED')) throw new Error('Order limit exceeded (max 20 items or ₹2,500).');
      throw new Error('Network error while sending order to kitchen. Check internet and try again.');
    }
    if (!data) throw new Error('Order could not be confirmed by server.');
    return data;
  }

  return local.createOrder({
    customer_name: payload.customer_name,
    order_type: payload.order_type,
    payment_mode: payload.payment_mode,
    payment_verified: payload.payment_mode === 'COUNTER',
    items: cleanItems,
    total: Number(payload.total) || 0,
    status: 'PREPARING',
  });
}

function isActive(o) {
  return o && (o.status === 'PREPARING' || o.status === 'READY');
}

export async function getActiveOrders() {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .in('status', ['PREPARING', 'READY'])
      .order('token_number', { ascending: true });
    if (error) {
      warn('getActiveOrders', error);
      throw error;
    }
    return Array.isArray(data) ? data.sort((a, b) => (a.token_number || 0) - (b.token_number || 0)) : [];
  }
  return local.getActiveOrders().sort((a, b) => (a.token_number || 0) - (b.token_number || 0));
}

export async function getOrder(id) {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.from('orders').select('*').eq('id', id).maybeSingle();
    if (error) {
      warn('getOrder', error);
      throw error;
    }
    return data || null;
  }
  return local.getOrder(id);
}

export async function updateOrderStatus(id, status) {
  if (isSupabaseConfigured && supabase) {
    const pin = getStoredPin();
    const { error } = await supabase.rpc('staff_update_order_status', {
      p_pin: pin,
      p_order_id: id,
      p_status: status,
    });
    if (error) {
      warn('updateOrderStatus', error);
      throw new Error(error.message?.includes('INVALID_PIN') ? 'Invalid PIN session. Re-login.' : 'Failed to update order status.');
    }
    return true;
  }
  local.updateOrderStatus(id, status);
  return true;
}

export async function verifyOrderPayment(id) {
  if (isSupabaseConfigured && supabase) {
    const pin = getStoredPin();
    const { error } = await supabase.rpc('staff_verify_payment', {
      p_pin: pin,
      p_order_id: id,
    });
    if (error) {
      warn('verifyOrderPayment', error);
      throw new Error(error.message?.includes('INVALID_PIN') ? 'Invalid PIN session. Re-login.' : 'Failed to verify payment.');
    }
    return true;
  }
  const orders = local.listOrders();
  const idx = orders.findIndex((o) => o.id === id);
  if (idx >= 0) {
    orders[idx].payment_verified = true;
    localStorage.setItem('gf_orders_v1', JSON.stringify(orders));
  }
  return true;
}

export function subscribeOrders(onChange, onError) {
  let stopped = false;
  const emit = async () => {
    if (stopped) return;
    try {
      const orders = await getActiveOrders();
      if (!stopped) {
        onChange(orders.filter(isActive));
        if (onError) onError(null);
      }
    } catch {
      if (!stopped && onError) onError('Connection lost — retrying...');
    }
  };

  emit();

  let unsub = () => {};
  if (isSupabaseConfigured && supabase) {
    try {
      const ch = supabase
        .channel('gf-orders-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => emit())
        .subscribe();
      unsub = () => {
        try { supabase.removeChannel(ch); } catch {}
      };
    } catch (e) {
      warn('subscribeOrders', e);
    }
  } else {
    unsub = local.subscribeOrders(() => emit());
  }

  const iv = setInterval(emit, 4000);

  return {
    unsubscribe: () => {
      stopped = true;
      clearInterval(iv);
      unsub();
    },
    refresh: emit,
  };
}

export function subscribeSettings(onChange) {
  let stopped = false;
  const emit = async () => {
    if (stopped) return;
    try {
      const s = await getSettings();
      if (!stopped) onChange(s);
    } catch {}
  };

  let unsub = () => {};
  if (isSupabaseConfigured && supabase) {
    try {
      const ch = supabase
        .channel('gf-settings-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'store_settings' }, () => emit())
        .subscribe();
      unsub = () => {
        try { supabase.removeChannel(ch); } catch {}
      };
    } catch (e) {
      warn('subscribeSettings', e);
    }
  } else {
    unsub = local.subscribeSettings(() => emit());
  }

  const iv = setInterval(emit, 12000);

  return () => {
    stopped = true;
    clearInterval(iv);
    unsub();
  };
}
export async function getTodaySummary() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  let list = [];
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('id, payment_mode, total, status')
        .eq('order_date', today)
        .neq('status', 'CANCELLED');
      if (error) throw error;
      list = Array.isArray(data) ? data : [];
    } catch (e) {
      warn('getTodaySummary', e);
    }
  } else {
    list = local.listOrders().filter((o) => o.order_date === today && o.status !== 'CANCELLED');
  }

  let totalSale = 0;
  let upiSale = 0;
  let counterSale = 0;
  let completedCount = 0;

  for (const o of list) {
    const amt = Number(o.total) || 0;
    totalSale += amt;
    if (o.payment_mode === 'UPI') upiSale += amt;
    else counterSale += amt;
    if (o.status === 'COMPLETED') completedCount += 1;
  }

  return {
    totalSale,
    upiSale,
    counterSale,
    totalOrders: list.length,
    completedCount,
  };
}
export async function getOrderHistory(dateStr = '') {
  if (isSupabaseConfigured && supabase) {
    try {
      let query = supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(300);

      if (dateStr) {
        query = query.eq('order_date', dateStr);
      }

      const { data, error } = await query;
      if (error) throw error;
      return Array.isArray(data) ? data : [];
    } catch (e) {
      warn('getOrderHistory', e);
      throw new Error('Could not load order history.');
    }
  }
  const all = local.listOrders().slice().reverse();
  return dateStr ? all.filter((o) => o.order_date === dateStr) : all;
}

export async function deleteOrderHistory(id) {
  if (isSupabaseConfigured && supabase) {
    const pin = getStoredPin();
    const { error } = await supabase.rpc('staff_delete_order', {
      p_pin: pin,
      p_order_id: id,
    });
    if (error) {
      warn('deleteOrderHistory', error);
      throw new Error(error.message?.includes('INVALID_PIN') ? 'Invalid PIN session. Re-login.' : 'Failed to delete order.');
    }
    return true;
  }
  const filtered = local.listOrders().filter((o) => o.id !== id);
  localStorage.setItem('gf_orders_v1', JSON.stringify(filtered));
  return true;
}
export async function clearOrderHistory(dateStr = '') {
  if (isSupabaseConfigured && supabase) {
    const pin = getStoredPin();
    const { error } = await supabase.rpc('staff_clear_history', {
      p_pin: pin,
      p_date: dateStr ? dateStr : null,
    });
    if (error) {
      warn('clearOrderHistory', error);
      throw new Error(error.message?.includes('INVALID_PIN') ? 'Invalid PIN session. Re-login.' : 'Failed to clear history.');
    }
    return true;
  }
  if (dateStr) {
    const filtered = local.listOrders().filter((o) => o.order_date !== dateStr);
    localStorage.setItem('gf_orders_v1', JSON.stringify(filtered));
  } else {
    localStorage.setItem('gf_orders_v1', JSON.stringify([]));
  }
  return true;
}
export async function clearOrderHistory(dateStr = '') {
  if (isSupabaseConfigured && supabase) {
    const pin = getStoredPin();
    const { error } = await supabase.rpc('staff_clear_history', {
      p_pin: pin,
      p_date: dateStr ? dateStr : null,
    });
    if (error) {
      warn('clearOrderHistory', error);
      throw new Error(error.message?.includes('INVALID_PIN') ? 'Invalid PIN session. Re-login.' : 'Failed to clear history.');
    }
    return true;
  }
  if (dateStr) {
    const filtered = local.listOrders().filter((o) => o.order_date !== dateStr);
    localStorage.setItem('gf_orders_v1', JSON.stringify(filtered));
  } else {
    localStorage.setItem('gf_orders_v1', JSON.stringify([]));
  }
  return true;
}
