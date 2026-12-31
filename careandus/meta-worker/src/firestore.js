// The small part of Firestore's REST API this server needs, signed in as a service account.
// The security rules do not apply to a service account, so every caller is checked in index.js first.
import { SignJWT, importPKCS8 } from 'jose';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/datastore';

/** A date that Firestore stores as a timestamp. Everything else is written as it is. */
export function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  throw new TypeError('unsupported value');
}

export function decode(v) {
  if (!v || 'nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('timestampValue' in v) return new Date(v.timestampValue);
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, decode(x)]));
  return null;
}

const row = (doc) => ({ id: doc.name.split('/').pop(), ...Object.fromEntries(Object.entries(doc.fields || {}).map(([k, v]) => [k, decode(v)])) });

let cached = null; // { key, token, until }
export async function serviceToken(env, { fetch: f = fetch, now = Date.now } = {}) {
  let account;
  try {
    account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  } catch {
    throw new Error('service-account');
  }
  if (cached && cached.key === account.private_key_id && cached.until > now()) return cached.token;
  const key = await importPKCS8(account.private_key, 'RS256');
  const at = Math.floor(now() / 1000);
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT', kid: account.private_key_id })
    .setIssuer(account.client_email).setSubject(account.client_email).setAudience(TOKEN_URL)
    .setIssuedAt(at).setExpirationTime(at + 3600)
    .sign(key);
  const r = await f(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }) });
  if (!r.ok) throw new Error(`google-token-${r.status}`);
  const j = await r.json();
  cached = { key: account.private_key_id, token: j.access_token, until: now() + (j.expires_in - 120) * 1000 };
  return cached.token;
}

/** Paths are relative to the database, for example `salons/abc/chats/wa_968…`. */
export function firestore({ projectId, token, fetch: f = fetch, base = 'https://firestore.googleapis.com/v1' }) {
  const root = `projects/${projectId}/databases/(default)/documents`;
  const full = (path) => `${root}/${path}`;

  async function call(method, url, body) {
    const r = await f(`${base}/${url}`, { method, headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (r.ok) return r.json();
    const text = await r.text();
    throw Object.assign(new Error(`firestore-${r.status}`), { status: r.status, exists: r.status === 409 && text.includes('ALREADY_EXISTS') });
  }

  const db = {
    async get(path) {
      try {
        return row(await call('GET', full(path)));
      } catch (e) {
        if (e.status === 404) return null;
        throw e;
      }
    },
    /** The documents in the order of the paths; null where there is none. */
    async getAll(paths) {
      if (!paths.length) return [];
      const found = new Map();
      for (const x of await call('POST', `${root}:batchGet`, { documents: paths.map(full) })) if (x.found) found.set(x.found.name, row(x.found));
      return paths.map((p) => found.get(full(p)) || null);
    },
    /** All documents of one collection where a field is one of the values. `fields` keeps the answer small. */
    async where(parent, collectionId, field, values, fields, limit = 2000) {
      const list = Array.isArray(values) ? values : [values];
      const value = list.length === 1 ? encode(list[0]) : { arrayValue: { values: list.map(encode) } };
      const out = await call('POST', `${full(parent)}:runQuery`, {
        structuredQuery: {
          select: { fields: fields.map((fieldPath) => ({ fieldPath })) },
          from: [{ collectionId }],
          where: { fieldFilter: { field: { fieldPath: field }, op: list.length === 1 ? 'EQUAL' : 'IN', value } },
          limit,
        },
      });
      return out.filter((x) => x.document).map((x) => row(x.document));
    },
    /** One write: only the given fields change. add: numbers to count up. fresh: refuse when it exists already. */
    set: (path, data, { add = {}, fresh = false } = {}) => ({
      update: { name: full(path), fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, encode(v)])) },
      ...(fresh ? {} : { updateMask: { fieldPaths: Object.keys(data) } }),
      ...(Object.keys(add).length ? { updateTransforms: Object.entries(add).map(([fieldPath, n]) => ({ fieldPath, increment: encode(n) })) } : {}),
      ...(fresh ? { currentDocument: { exists: false } } : {}),
    }),
    remove: (path) => ({ delete: full(path) }),
    /** All or nothing. */
    commit: (writes) => call('POST', `${root}:commit`, { writes }),
    /** Each write on its own: true where it worked. */
    async each(writes) {
      if (!writes.length) return [];
      const r = await call('POST', `${root}:batchWrite`, { writes });
      return writes.map((_, i) => !r.status?.[i]?.code);
    },
  };
  return db;
}
