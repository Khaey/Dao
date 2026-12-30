// #1088 — Photos d'un matériel loué, au départ et au retour : visibles des deux seules parties de la commande.
// La base décide des droits et du chemin ; le serveur vérifie le contenu réel de chaque photo avant de la montrer.
import { contractFileMatches } from './workContractsHandler.js';

type Db = { rpc: (name: string, input: Record<string, unknown>) => PromiseLike<{ data: any; error: any }> };
export type SupplyPhotosPorts = {
  db: Db; service: () => Db; resolveActor: (authorization: string | null) => Promise<{ id: string } | null>;
  signUpload: (path: string) => Promise<string>; readUpload: (path: string) => Promise<Uint8Array | null>; signRead: (paths: string[]) => Promise<Record<string, string>>;
};
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9._:-]{8,100}$/;
const fail = (status: number, code: string, error: string) => Response.json({ error, code }, { status, headers });
const unavailable = () => fail(503, 'UNAVAILABLE', 'Les photos sont momentanément indisponibles. Réessayez dans un instant.');
const hints: Record<string, [number, string]> = {
  photo_file: [400, 'Photo refusée : JPG, PNG ou WebP, 10 Mo au maximum.'], photo_limit: [429, 'Six photos au maximum. Gardez les plus utiles.'], supply_closed: [409, 'Cette location est terminée.'],
};
function refused(error: any) {
  const known = hints[String(error.hint ?? '')];
  return known ? fail(known[0], String(error.hint).toUpperCase(), known[1]) : error.code === '42501' ? fail(403, 'FORBIDDEN', 'Cette action n’est pas autorisée.') : error.code === '22023' ? fail(400, 'BAD_REQUEST', 'Demande invalide.') : unavailable();
}
const only = (body: any, keys: string[]) => Object.keys(body).every(key => keys.includes(key));

export function createSupplyPhotosHandler({ db, service, resolveActor, signUpload, readUpload, signRead }: SupplyPhotosPorts) {
  return async (request: Request) => {
    try {
      const actor = await resolveActor(request.headers.get('authorization'));
      if (!actor) return fail(401, 'UNAUTHENTICATED', 'Session expirée. Reconnectez-vous.');
      if (request.method === 'GET') {
        const query = new URL(request.url).searchParams, order = query.get('order_id') ?? '';
        if ([...query.keys()].join() !== 'order_id' || !UUID.test(order)) return fail(400, 'BAD_REQUEST', 'Demande invalide.');
        const { data, error } = await db.rpc('supply_photos_v1', { p_order_id: order });
        if (error) return refused(error);
        const urls = data.length ? await signRead(data.map((photo: any) => photo.path)) : {};
        return Response.json({ data: data.map(({ path, ...photo }: any) => ({ ...photo, url: urls[path] ?? null })) }, { headers });
      }
      if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', 'Méthode refusée.');
      const body: any = await request.json().catch(() => null);
      if (!body || typeof body !== 'object') return fail(400, 'BAD_REQUEST', 'Demande invalide.');
      if (body.action === 'upload') {
        if (!only(body, ['action', 'orderId', 'side', 'step', 'mime', 'size', 'key']) || !UUID.test(String(body.orderId)) || !['buyer', 'supplier'].includes(body.side) || !['received', 'returned'].includes(body.step)
          || typeof body.mime !== 'string' || !Number.isSafeInteger(body.size) || !KEY.test(String(body.key))) return fail(400, 'BAD_REQUEST', 'Demande invalide.');
        const { data, error } = await db.rpc('supply_photo_v1', { p_order_id: body.orderId, p_side: body.side, p_step: body.step, p_mime_type: body.mime, p_size_bytes: body.size, p_key: body.key });
        if (error) return refused(error);
        return Response.json({ data: { id: data.id, path: data.path, token: data.ready ? null : await signUpload(data.path) } }, { headers });
      }
      if (body.action !== 'ready' || !only(body, ['action', 'photoId']) || !UUID.test(String(body.photoId))) return fail(400, 'BAD_REQUEST', 'Demande invalide.');
      const check = (ready: boolean) => service().rpc('supply_photo_check_v1', { p_photo_id: body.photoId, p_actor: actor.id, p_ready: ready });
      const { data: file, error } = await check(false);
      if (error) return refused(error);
      if (!file.ready) {
        const bytes = await readUpload(file.path);
        if (!bytes || !contractFileMatches(bytes, file.mime, Number(file.size))) return fail(400, 'FILE', 'La photo est illisible ou incomplète. Reprenez-la.');
        const done = await check(true);
        if (done.error) return refused(done.error);
      }
      return Response.json({ data: { ready: true } }, { headers });
    } catch { return unavailable(); }
  };
}
