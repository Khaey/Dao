// Offline-only interception for the real professional fixture entrypoint.
// Throws on every unapproved URL. NEVER calls an external endpoint.
const origin = 'https://nmbpjdltirotoifwuzat.supabase.co';
const mode = process.env.DAO_MOCK_MODE ?? 'deny-trades';
const errorStatus = Number(process.env.DAO_MOCK_STATUS ?? 403);
const allTrades = [
  { id: 'trade1', name_fr: 'Plomberie' },
  { id: 'trade2', name_fr: 'Électricité' },
  { id: 'trade3', name_fr: 'Peinture' },
];
const allAreas = Array.from({ length: 10 }, (_, n) => ({
  id: 'area' + n, name_fr: 'Zone ' + n, governorate_id: 'g' + n,
}));
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

globalThis.fetch = async (input, options = {}) => {
  const url = new URL(String(input));
  const method = String(options.method || 'GET').toUpperCase();
  if (url.origin !== origin) throw new Error('BLOCKED EXTERNAL NETWORK: wrong target');
  if (mode === 'deny-trades' && method === 'GET' && url.pathname === '/rest/v1/trades')
    return json({ message: 'synthetic HTTP denial' }, errorStatus);
  if (url.pathname === '/rest/v1/trades' && method === 'GET') return json(allTrades);
  if (url.pathname === '/rest/v1/delegations' && method === 'GET') return json(allAreas);
  if (url.pathname === '/auth/v1/admin/users' && method === 'GET') {
    if (mode === 'duplicate-auth') return json({ users: [
      { id: 'existing-id-1', email: 'ahmedhattab.pro+1@gmail.com' },
      { id: 'existing-id-2', email: 'ahmedhattab.pro+1@gmail.com' },
    ] });
    if (mode === 'existing-auth') return json({ users: [
      { id: 'existing-id-1', email: 'ahmedhattab.pro+1@gmail.com' },
    ] });
    return json({ users: [] });
  }
  if (mode === 'existing-auth' && method === 'PUT' &&
      url.pathname === '/auth/v1/admin/users/existing-id-1')
    return json({ id: 'existing-id-1' });
  if (mode === 'existing-auth' && method === 'GET' && url.pathname === '/rest/v1/user_roles')
    return json([{ role: 'contractor' }]);
  if (mode === 'existing-auth' && method === 'GET' && url.pathname === '/rest/v1/profiles')
    return json([{ user_id: 'existing-id-1' }]);
  if (mode === 'existing-auth' && method === 'PATCH' && url.pathname === '/rest/v1/profiles')
    return json({ message: 'synthetic stop after reusing an existing account' }, 403);
  if (mode === 'deny-auth-write' && method === 'POST' && url.pathname === '/auth/v1/admin/users')
    return json({ message: 'synthetic forbidden Auth write' }, errorStatus);
  throw new Error('BLOCKED UNEXPECTED MOCK REQUEST: ' + method + ' ' + url.pathname);
};
