'use client';
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { sharedReadFetch } from './shared-reads';

let browserClient: SupabaseClient | undefined;
export function supabaseBrowser() {
  browserClient ??= createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { global: { fetch: sharedReadFetch } });
  return browserClient;
}
