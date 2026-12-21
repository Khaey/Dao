import { test, expect } from '@playwright/test';
import { qualityRequest } from '../../components/execution-native/quality-request';

test('Contrôles techniques : une lecture HTTP 500 peut aboutir à la seconde tentative', async () => {
  const attempts: string[] = [];
  const result = await qualityRequest('/inspections', { method: 'GET', cache: 'no-store' }, async (url, init) => {
    attempts.push([url, init?.method, init?.cache].join(' '));
    return new Response(null, { status: attempts.length === 1 ? 500 : 200 });
  });
  expect(result.status).toBe(200);
  expect(attempts).toEqual(['/inspections GET no-store', '/inspections GET no-store']);
});

test('Réserves : une erreur persistante reste visible après deux lectures', async () => {
  let calls = 0;
  const result = await qualityRequest('/reserves', { method: 'GET' }, async () => {
    calls++;
    return new Response(null, { status: 503 });
  });
  expect(result.status).toBe(503);
  expect(calls).toBe(2);
});

test('Aucune répétition des commandes, refus ou conflits', async () => {
  for (const [method, status] of [['POST', 500], ['POST', 503], ['GET', 401], ['GET', 403], ['GET', 409], ['GET', 429], ['GET', 200]] as const) {
    let calls = 0;
    const result = await qualityRequest('/reserves', { method }, async () => {
      calls++;
      return new Response(null, { status });
    });
    expect(result.status).toBe(status);
    expect(calls).toBe(1);
  }
});
