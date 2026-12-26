// #926 — Alertes sur le téléphone : envoi Web Push (RFC 8291 et 8292) avec node:crypto, sans service payant ni dépendance.
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';

export type PushIdentity = { publicKey: string; privateKey: string };
export type PushSubscriptionRow = { id: string; endpoint: string; p256dh: string; auth: string; language: 'fr' | 'ar' };

const b64 = (value: Uint8Array | string) => Buffer.from(value as Uint8Array).toString('base64url');
const raw = (value: string) => Buffer.from(value, 'base64url');

/** L'adresse vient du navigateur : seuls les services d'alerte connus sont joints, jamais une adresse arbitraire. */
export function knownPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1000) return false;
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  return url.protocol === 'https:' && url.port === '' && !url.username && !url.password
    && (url.hostname === 'fcm.googleapis.com' || url.hostname === 'updates.push.services.mozilla.com'
      || url.hostname === 'web.push.apple.com' || url.hostname.endsWith('.push.apple.com') || url.hostname.endsWith('.notify.windows.com'));
}

export function createPushIdentity(): PushIdentity {
  const ecdh = createECDH('prime256v1');
  const publicKey = ecdh.generateKeys();
  return { publicKey: b64(publicKey), privateKey: b64(Buffer.concat([Buffer.alloc(32), ecdh.getPrivateKey()]).subarray(-32)) };
}

/** Chiffrement aes128gcm : seul le téléphone abonné peut lire le message. `fixed` ne sert qu'au vecteur de test de la RFC. */
export function encryptPush(text: string, p256dh: string, auth: string, fixed?: { salt: string; privateKey: string }): Buffer {
  const ecdh = createECDH('prime256v1');
  if (fixed) ecdh.setPrivateKey(raw(fixed.privateKey)); else ecdh.generateKeys();
  const own = ecdh.getPublicKey(); const phone = raw(p256dh); const salt = fixed ? raw(fixed.salt) : randomBytes(16);
  const derive = (key: Uint8Array, saltBytes: Uint8Array, info: Uint8Array | string, length: number) => Buffer.from(hkdfSync('sha256', key, saltBytes, info, length));
  const secret = derive(ecdh.computeSecret(phone), raw(auth), Buffer.concat([Buffer.from('WebPush: info\0'), phone, own]), 32);
  const cipher = createCipheriv('aes-128-gcm', derive(secret, salt, 'Content-Encoding: aes128gcm\0', 16), derive(secret, salt, 'Content-Encoding: nonce\0', 12));
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([own.length]), own, body]);
}

export function vapidAuthorization(endpoint: string, identity: PushIdentity, subject: string, now = Date.now()): string {
  const point = raw(identity.publicKey);
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: identity.privateKey, x: b64(point.subarray(1, 33)), y: b64(point.subarray(33, 65)) } });
  const token = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }))}`;
  return `vapid t=${token}.${b64(sign('sha256', Buffer.from(token), { key, dsaEncoding: 'ieee-p1363' }))}, k=${identity.publicKey}`;
}

/** Envoie à chaque téléphone ; rend les abonnements que le service d'alerte déclare terminés, à oublier. */
export async function sendPush(rows: PushSubscriptionRow[], message: (language: 'fr' | 'ar') => object, identity: PushIdentity, subject: string, fetcher: typeof fetch = fetch): Promise<string[]> {
  const gone = await Promise.all(rows.map(async row => {
    if (!knownPushEndpoint(row.endpoint)) return row.id;
    try {
      const response = await fetcher(row.endpoint, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000),
        headers: { TTL: '86400', Urgency: 'normal', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: vapidAuthorization(row.endpoint, identity, subject) },
        body: encryptPush(JSON.stringify(message(row.language)), row.p256dh, row.auth) as BodyInit,
      });
      return response.status === 404 || response.status === 410 ? row.id : null;
    } catch { return null; }
  }));
  return gone.filter((id): id is string => id !== null);
}
