// Une seule seconde tentative sur une lecture en erreur serveur. Aucun rejeu de commande.
export async function qualityRequest(url: string, init: RequestInit, send = fetch): Promise<Response> {
  const response = await send(url, init);
  if (init.method !== 'GET' || ![500, 502, 503, 504].includes(response.status)) return response;
  await response.body?.cancel().catch(() => undefined);
  await new Promise(resolve => setTimeout(resolve, 1200));
  return send(url, init);
}
