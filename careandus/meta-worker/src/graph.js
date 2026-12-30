// Everything that is sent to Meta. One permanent key (system user) opens WhatsApp and the Facebook Page; the key of the
// Page, which also serves the Instagram account linked to it, is asked for when it is needed.

export class MetaError extends Error {
  constructor(code, detail = '', number = 0) {
    super(detail || code);
    this.code = code;
    this.number = number;
  }
}

// What the app can explain to the team. Every other number is shown as it is.
const KNOWN = { 190: 'token', 131047: 'closed', 131042: 'payment', 132001: 'template', 132000: 'template', 132012: 'template', 132015: 'template', 132016: 'template', 131031: 'locked' };
/** Errors that hit every customer the same way: no reason to try the next one. */
export const GENERAL = new Set(['token', 'payment', 'template', 'locked', 'network']);

export function graph(env, { fetch: f = fetch } = {}) {
  const base = `https://graph.facebook.com/${env.GRAPH_VERSION || 'v27.0'}`;

  async function call(method, path, token, body) {
    let r;
    try {
      r = await f(`${base}/${path}`, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    } catch {
      throw new MetaError('network');
    }
    const j = await r.json().catch(() => ({}));
    if (r.ok && !j.error) return j;
    const e = j.error || {};
    const outside = e.code === 10 && [2018278, 2534022].includes(e.error_subcode);
    throw new MetaError(outside ? 'closed' : KNOWN[e.code] || (r.status >= 500 ? 'network' : 'meta'), String(e.error_user_msg || e.message || `HTTP ${r.status}`).slice(0, 160), e.code || r.status);
  }

  let page = null;
  const api = {
    whatsappReady: Boolean(env.META_TOKEN && env.WA_PHONE_ID),
    pageReady: Boolean(env.META_TOKEN && env.FB_PAGE_ID),
    /** { token, name, instagram: { id, username } | null } */
    async page() {
      if (!api.pageReady) throw new MetaError('off');
      if (!page) {
        const j = await call('GET', `${env.FB_PAGE_ID}?fields=name,access_token,instagram_business_account{id,username}`, env.META_TOKEN);
        if (!j.access_token) throw new MetaError('token', 'The key does not open this Facebook Page.');
        page = { token: j.access_token, name: j.name || '', instagram: j.instagram_business_account || null };
      }
      return page;
    },
    number: () => call('GET', `${env.WA_PHONE_ID}?fields=display_phone_number,verified_name`, env.META_TOKEN),
    /** Meta sends new messages here only after these two calls. Calling them again changes nothing. */
    listenWhatsApp: () => (env.WA_ACCOUNT_ID ? call('POST', `${env.WA_ACCOUNT_ID}/subscribed_apps`, env.META_TOKEN) : null),
    listenPage: async () => call('POST', `${env.FB_PAGE_ID}/subscribed_apps`, (await api.page()).token, { subscribed_fields: 'messages,messaging_postbacks,message_echoes' }),

    /** `handle` is the number (+968…) or, for customers who hide it, the id Meta gives instead. */
    async whatsapp(handle, message) {
      const who = handle.startsWith('+') ? { to: handle.slice(1) } : { recipient: handle };
      const j = await call('POST', `${env.WA_PHONE_ID}/messages`, env.META_TOKEN, { messaging_product: 'whatsapp', recipient_type: 'individual', ...who, ...message });
      return j.messages?.[0]?.id || '';
    },
    /** Facebook and Instagram go through the same door; the id of the person tells which. */
    async direct(personId, text) {
      const { token } = await api.page();
      const j = await call('POST', `${env.FB_PAGE_ID}/messages`, token, { recipient: { id: personId }, messaging_type: 'RESPONSE', message: { text } });
      return j.message_id || '';
    },
    async person(channel, id) {
      try {
        const { token } = await api.page();
        const j = await call('GET', `${id}?fields=${channel === 'instagram' ? 'name,username' : 'first_name,last_name'}`, token);
        const name = j.name || [j.first_name, j.last_name].filter(Boolean).join(' ') || j.username || '';
        return { name, handle: j.username ? `@${j.username}` : '' };
      } catch {
        return { name: '', handle: '' }; // Meta does not always give the name; the message counts
      }
    },
    async postFacebook(picture, text) {
      const { token } = await api.page();
      await call('POST', `${env.FB_PAGE_ID}/photos`, token, { url: picture, caption: text });
    },
    async postInstagram(picture, text, wait = (ms) => new Promise((ok) => setTimeout(ok, ms))) {
      const { token, instagram } = await api.page();
      if (!instagram) throw new MetaError('not-linked');
      const { id } = await call('POST', `${instagram.id}/media`, token, { image_url: picture, caption: text });
      for (let i = 0; i < 6; i++) {
        const { status_code: state } = await call('GET', `${id}?fields=status_code`, token);
        if (state === 'FINISHED') return call('POST', `${instagram.id}/media_publish`, token, { creation_id: id });
        if (state === 'ERROR' || state === 'EXPIRED') throw new MetaError('meta', 'Instagram did not accept the picture.');
        await wait(1500);
      }
      throw new MetaError('meta', 'Instagram needs too long for the picture.');
    },
  };
  return api;
}

/** Cuts a long text between words, so that no part is longer than the bytes Instagram takes (1,000). */
export function parts(text, max) {
  const size = (s) => new TextEncoder().encode(s).length;
  if (size(text) <= max) return [text];
  const out = [];
  let now = '';
  for (const piece of text.split(/(?<=\s)/)) {
    if (size(now + piece) <= max) {
      now += piece;
      continue;
    }
    if (now.trim()) out.push(now.trim());
    now = '';
    for (const c of piece) { // a single word longer than a whole message
      if (size(now + c) > max) {
        out.push(now);
        now = '';
      }
      now += c;
    }
  }
  if (now.trim()) out.push(now.trim());
  return out;
}
