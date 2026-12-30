/* Notes to people's phones (web push): the keys that say who is sending, the encryption, and the sending itself.
   What a note says is encrypted for the one phone it goes to, so Apple, Google and the rest can't read it. */
const enc = new TextEncoder();
export const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };
const EC = { name: 'ECDSA', namedCurve: 'P-256' }, DH = { name: 'ECDH', namedCurve: 'P-256' };

// Only the push services browsers really use, so nobody can have this server send things to an address of their choosing.
const HOSTS = [/^(web|[a-z0-9-]+)\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^(updates|[a-z0-9-]+)\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];
export function goodSub(sub) {
  try {
    const u = new URL(sub.endpoint), p = unb64(sub.keys.p256dh), a = unb64(sub.keys.auth);
    return sub.endpoint.length < 1000 && u.protocol === 'https:' && !u.port && !u.username && HOSTS.some((h) => h.test(u.hostname)) && p.length === 65 && p[0] === 4 && a.length === 16;
  } catch { return false; }
}

export async function newKeys() {
  const k = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
  return { jwk: await crypto.subtle.exportKey('jwk', k.privateKey), pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)) };
}

// The pass that says this site is the sender. Good for 12 hours at one push service.
export async function pass(keys, aud, site, now) {
  const part = (o) => b64(enc.encode(JSON.stringify(o))), head = part({ typ: 'JWT', alg: 'ES256' }) + '.' + part({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: site });
  const key = await crypto.subtle.importKey('jwk', keys.jwk, EC, false, ['sign']);
  return head + '.' + b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head)));
}

const derive = async (salt, secret, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']), n * 8));

// RFC 8291: a fresh key pair for each note, mixed with the phone's own keys.
export async function seal(text, p256dh, auth) {
  const theirs = unb64(p256dh), pair = await crypto.subtle.generateKey(DH, true, ['deriveBits']), ours = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)), salt = crypto.getRandomValues(new Uint8Array(16));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, DH, false, []) }, pair.privateKey, 256));
  const ikm = await derive(unb64(auth), shared, join(enc.encode('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await derive(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']), iv = await derive(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, body); // salt, record size 4096, our key, the note
}

// Sends one note. Gives back the status, and why if it was refused: 201 is sent, 404 and 410 mean that phone has turned notes off.
export async function send(sub, note, { keys, jwt, topic }) {
  const r = await fetch(sub.endpoint, { method: 'POST', body: await seal(JSON.stringify(note), sub.p256dh, sub.auth), redirect: 'manual', signal: AbortSignal.timeout(8000),
    headers: { authorization: `vapid t=${jwt}, k=${keys.pub}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(24 * 3600), urgency: 'high', topic } });
  return { status: r.status, why: r.status < 300 ? '' : (await r.text()).slice(0, 200) };
}
