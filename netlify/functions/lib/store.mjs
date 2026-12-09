// All saved data lives in Netlify Blobs (built into Netlify, nothing to set up).
// Duplicate protection and ticket numbers use "only if new" writes, which are atomic.
import { getStore } from '@netlify/blobs';
import crypto from 'node:crypto';

const main = () => getStore({ name: 'reunion', consistency: 'strong' });
const shots = () => getStore({ name: 'screenshots', consistency: 'strong' });
const mails = () => getStore({ name: 'outbox', consistency: 'strong' });
const pad = n => String(n).padStart(6, '0');

function newCode() {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(10);
  let s = '';
  for (const b of bytes) s += alphabet[b % alphabet.length];
  return s;
}

async function claimSeq(s) {
  let n = Number(await s.get('meta/seq')) || 0;
  for (let i = 0; i < 2000; i++) {
    n += 1;
    const r = await s.set('seq/' + n, '1', { onlyIfNew: true });
    if (r.modified) { await s.set('meta/seq', String(n)); return n; }
  }
  throw new Error('Could not allocate a ticket number');
}

async function pool(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(...await Promise.all(items.slice(i, i + size).map(fn)));
  }
  return out;
}

export const store = {
  // ---- registrations ----
  async all() {
    const s = main();
    const { blobs } = await s.list({ prefix: 'reg/' });
    const recs = await pool(blobs, 25, b => s.get(b.key, { type: 'json' }));
    return recs.filter(Boolean).sort((a, b) => a.id - b.id);
  },
  async byId(id) { return main().get('reg/' + pad(Number(id)), { type: 'json' }); },
  async byCode(code) {
    const s = main();
    const id = await s.get('code/' + String(code).toUpperCase());
    return id ? s.get('reg/' + pad(Number(id)), { type: 'json' }) : null;
  },
  async byTicketNo(no) {
    const m = /(\d+)$/.exec(String(no));
    return m ? this.byId(Number(m[1])) : null;
  },
  // Reserve a reference number. Returns false if somebody already used it.
  async claimUtr(utr) { return (await main().set('utr/' + utr, 'claiming', { onlyIfNew: true })).modified; },
  async releaseUtr(utr) { await main().delete('utr/' + utr); },
  async utrOwner(utr) { return main().get('utr/' + utr); },
  async add(rec) {
    const s = main();
    const id = await claimSeq(s);
    let code = newCode();
    while (!(await s.set('code/' + code, String(id), { onlyIfNew: true })).modified) code = newCode();
    const full = Object.assign({
      id, ticketNo: 'KHS-AR26-' + String(id).padStart(4, '0'), code,
      status: 'pending', createdAt: new Date().toISOString()
    }, rec);
    await s.setJSON('reg/' + pad(id), full);
    await s.set('utr/' + rec.utr, String(id));
    return full;
  },
  async update(id, patch) {
    const s = main(), key = 'reg/' + pad(Number(id));
    for (let i = 0; i < 5; i++) {
      const cur = await s.getWithMetadata(key, { type: 'json' });
      if (!cur) return null;
      const next = Object.assign({}, cur.data, typeof patch === 'function' ? patch(cur.data) : patch);
      const r = await s.setJSON(key, next, { onlyIfMatch: cur.etag });
      if (r.modified) return next;
    }
    throw new Error('Could not save, please try again');
  },
  async emailSeen(email) {
    const key = 'email/' + crypto.createHash('sha1').update(email).digest('hex');
    const s = main();
    const had = await s.get(key);
    if (!had) await s.set(key, '1');
    return !!had;
  },
  // ---- registration open / closed switch ----
  async getRegistration() { return (await main().get('settings/registration', { type: 'json' })) || { closed: false, message: '' }; },
  async setRegistration(v) { await main().setJSON('settings/registration', v); },
  // ---- screenshots ----
  async putShot(key, buf, type) { await shots().set(key, buf, { metadata: { type } }); },
  async getShot(key) {
    const r = await shots().getWithMetadata(key, { type: 'arrayBuffer' });
    return r ? { data: r.data, type: (r.metadata && r.metadata.type) || 'image/jpeg' } : null;
  },
  // ---- test emails (only used while no email server is set) ----
  async putMail(name, html) { await mails().set(name, html); },
  async listMail() { return (await mails().list()).blobs.map(b => b.key); },
  async getMail(name) { return mails().get(name); },
  // ---- simple rate limit (per visitor) ----
  async hit(key, max, windowMs) {
    const s = main();
    const bucket = Math.floor(Date.now() / windowMs);
    const k = 'rl/' + key + '/' + bucket;
    const n = (Number(await s.get(k)) || 0) + 1;
    await s.set(k, String(n));
    return n <= max;
  }
};
