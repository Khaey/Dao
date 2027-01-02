import { directOfferNegotiationCases } from './direct-offer-negotiation-cases.mjs';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
const db = new PGlite();
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema public,auth to anon,authenticated,service_role;grant execute on function auth.uid() to anon,authenticated,service_role;
create schema storage; create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
alter table storage.objects enable row level security;grant usage on schema storage to anon,authenticated;
grant select,insert,update,delete on storage.objects to anon,authenticated;
create policy test_broad_policy on storage.objects for all to anon,authenticated using(true) with check(true);
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);`);
const dir = new URL('../supabase/migrations/', import.meta.url);
for (const name of readdirSync(dir).filter(n => n.endsWith('.sql') && !n.startsWith('20261028000000_provider_secret_vault_bridge') && !n.startsWith('20261028100000_provider_connection_secret_binding')).sort()) {
  try { await db.exec(readFileSync(new URL(name,dir),'utf8')); }
  catch (error) { console.error('Migration failed', name, error.message, error.code); throw error; }
}
await db.exec(readFileSync(new URL('../supabase/seed.sql',import.meta.url),'utf8'));
await directOfferNegotiationCases(db);
await db.close();
