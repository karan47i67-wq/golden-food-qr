import { createClient } from '@supabase/supabase-js';

// Reads the public Supabase config. If missing/invalid the whole app falls back
// to the offline localStorage backend so it still runs 24/7 without blank screens.
const url = String(import.meta.env.VITE_SUPABASE_URL || '').trim();
const anonKey = String(import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured = Boolean(url && anonKey && /^https?:\/\//i.test(url));

export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: { params: { eventsPerSecond: 20 } },
    })
  : null;
