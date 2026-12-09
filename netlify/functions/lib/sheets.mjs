// Mirrors every registration into a Google Sheet through a small Google Apps Script (see google-sheet/Code.gs).
// The Sheet is a live copy. If it is down, registration still works, and "Re-send all to Sheet" in admin catches it up.
import { cfg } from './config.mjs';

export const sheetsOn = () => !!(cfg.sheetUrl && cfg.sheetSecret);

const row = r => ({
  ticketNo: r.ticketNo, createdAt: r.createdAt, firstName: r.firstName, lastName: r.lastName,
  phone: r.phone, email: r.email, batch: r.batch, jacket: r.jacket,
  upiId: r.upiId, utr: r.utr, transactionId: r.transactionId || '', payDate: r.payDate, amountRead: r.amountRead || '',
  status: r.status, ticketSentAt: r.ticketSentAt || '', checkedInAt: r.checkedInAt || '', note: r.note || '', flags: (r.flags || []).join('; ')
});

async function post(payload) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch(cfg.sheetUrl, {
      method: 'POST', redirect: 'follow', signal: ctl.signal,
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ secret: cfg.sheetSecret }, payload))
    });
    const txt = await res.text();
    let j = {}; try { j = JSON.parse(txt); } catch (e) {}
    if (!j.ok) throw new Error(j.error || ('Sheet replied ' + res.status));
    return j;
  } finally { clearTimeout(t); }
}

export async function pushOne(rec) {
  if (!sheetsOn()) return { skipped: true };
  try { await post({ action: 'upsert', record: row(rec) }); return { ok: true }; }
  catch (e) { console.warn('[sheet] could not update the Google Sheet:', e.message); return { ok: false, error: e.message }; }
}

export async function pushAll(recs) {
  if (!sheetsOn()) throw new Error('Google Sheet is not connected yet (set SHEETS_WEBHOOK_URL and SHEETS_SECRET).');
  return post({ action: 'bulk', records: recs.map(row) });
}
