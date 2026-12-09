import crypto from 'node:crypto';
import { cfg, baseUrl } from './lib/config.mjs';
import { store } from './lib/store.mjs';
import { mediaType, viaClaude } from './lib/extract.mjs';
import { pdfBuffer, qrPng, statusLabel } from './lib/ticket.mjs';
import * as mailer from './lib/mailer.mjs';
import * as sheets from './lib/sheets.mjs';
import { ADMIN_HTML } from './lib/admin-html.mjs';

export const config = { path: ['/api/*', '/verify/*', '/admin', '/admin/*'] };

const BATCHES = ['2021-22', '2022-23', '2023-24', '2024-25', '2025-26'];
const SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
const clean = (s, n = 80) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const html = (s, status = 200) => new Response(s, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
const fail = (msg, status = 400) => json({ error: msg }, status);

async function isClosed() {
  const sw = await store.getRegistration();
  if (sw.closed) return sw.message || 'Registration for this event is now closed.';
  if (cfg.closesAt && Date.now() > new Date(cfg.closesAt).getTime()) return 'Registration for this event has closed.';
  if (cfg.maxTickets) {
    const n = (await store.all()).filter(r => r.status !== 'rejected').length;
    if (n >= cfg.maxTickets) return 'All tickets have been taken.';
  }
  return '';
}

function publicTicket(r) {
  return { ticketNo: r.ticketNo, code: r.code, name: r.firstName + ' ' + r.lastName, batch: r.batch, jacket: r.jacket, status: r.status, statusLabel: statusLabel(r) };
}

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function adminDenied(req, base) {
  if (!cfg.adminPassword) return new Response('Admin is switched off. Set ADMIN_PASSWORD in Netlify (Site configuration > Environment variables) and redeploy.', { status: 503 });
  if (cfg.adminPassword === 'change-this-password' && !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(base)) return new Response('Admin is switched off because ADMIN_PASSWORD is still the sample value. Choose your own password.', { status: 503 });
  const h = req.headers.get('authorization') || '';
  if (h.startsWith('Basic ')) {
    const dec = Buffer.from(h.slice(6), 'base64').toString();
    const pass = dec.slice(dec.indexOf(':') + 1);
    if (safeEq(pass, cfg.adminPassword)) return null;
  }
  return new Response('Password needed', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Reunion admin"' } });
}

async function limited(ip, name, max, windowMs) {
  try { return !(await store.hit(crypto.createHash('sha1').update(ip + name).digest('hex').slice(0, 16), max, windowMs)); }
  catch (e) { return false; }
}

// Pull every plain money-looking cell out of one statement line.
function amountsIn(line) {
  const cells = [];
  const re = /("([^"]|"")*"|[^,]*)(,|$)/g;
  let m;
  while ((m = re.exec(line)) && m[0] !== '') { cells.push(m[1]); if (m.index + m[0].length >= line.length) break; }
  line.split(/\t|\s{2,}/).forEach(c => cells.push(c));
  const out = [];
  cells.forEach(c => {
    const t = c.replace(/^"|"$/g, '').trim();
    if (/^\d{1,3}(,\d{3})*(\.\d{1,2})?$|^\d+(\.\d{1,2})?$/.test(t)) out.push(Number(t.replace(/,/g, '')));
  });
  return out;
}

async function setStatus(base, id, status, note) {
  const before = await store.byId(id);
  if (!before) return null;
  const r = await store.update(id, { status, note: clean(note, 200), verifiedAt: status === 'verified' ? new Date().toISOString() : null });
  if (status === 'rejected' && before.status !== 'rejected') await store.releaseUtr(before.utr);
  if (status !== 'rejected' && before.status === 'rejected') await store.claimUtr(before.utr).catch(() => {});
  await sheets.pushOne(r);
  return r;
}

export default async (req, context) => {
  const url = new URL(req.url);
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const m = req.method;
  const base = baseUrl(req);
  const ip = (context && context.ip) || req.headers.get('x-nf-client-connection-ip') || 'unknown';
  let g;

  try {
    // ---------- public ----------
    if (p === '/api/config' && m === 'GET') {
      return json({ fee: cfg.fee, closed: await isClosed(), batches: BATCHES, sizes: SIZES, vision: !!cfg.anthropicKey });
    }

    if (p === '/api/extract' && m === 'POST') {
      if (!cfg.anthropicKey) return json({ engine: 'none' });
      if (await limited(ip, 'extract', 15, 600000)) return fail('Too many attempts. Please wait a few minutes and try again.', 429);
      const fd = await req.formData();
      const f = fd.get('screenshot');
      if (!f || typeof f === 'string') return fail('Please choose a screenshot.');
      const buf = Buffer.from(await f.arrayBuffer());
      const type = mediaType(buf);
      if (!type) return fail('Please upload a PNG, JPG or WebP screenshot.');
      try {
        const r = await viaClaude(buf, type);
        return json({ upiId: r.upiId, utr: r.utr, date: r.date, amount: r.amount, expected: cfg.fee, engine: 'claude' });
      } catch (e) {
        console.warn('[extract] Claude vision failed, the page will use its own OCR:', e.message);
        return json({ engine: 'none' });
      }
    }

    if (p === '/api/register' && m === 'POST') {
      if (await limited(ip, 'register', 10, 600000)) return fail('Too many attempts. Please wait a few minutes and try again.', 429);
      const closed = await isClosed();
      if (closed) return fail(closed, 403);
      const fd = await req.formData();
      const b = k => { const v = fd.get(k); return typeof v === 'string' ? v : ''; };
      const rec = {
        firstName: clean(b('firstName'), 40), lastName: clean(b('lastName'), 40),
        phone: b('phone').replace(/[^\d+]/g, '').slice(0, 15),
        email: clean(b('email'), 120).toLowerCase(),
        batch: clean(b('batch'), 10), jacket: clean(b('jacket'), 4).toUpperCase(),
        upiId: clean(b('upiId'), 80), transactionId: clean(b('transactionId'), 40).replace(/\s/g, ''), utr: b('utr').replace(/\D/g, ''),
        payDate: clean(b('payDate'), 10),
        amountRead: b('amountRead') ? Number(b('amountRead')) || null : null
      };
      if (!rec.firstName || !rec.lastName) return fail('Please enter your first and last name.');
      if (rec.phone.replace(/\D/g, '').length < 10) return fail('Please enter a valid phone number.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rec.email)) return fail('Please enter a valid email ID.');
      if (!BATCHES.includes(rec.batch)) return fail('Please choose your batch.');
      if (!SIZES.includes(rec.jacket)) return fail('Please choose a jacket size.');
      if (!rec.upiId) return fail('Please enter your UPI ID.');
      if (b('confirmed') !== 'yes') return fail('Please confirm that you have checked your payment details.');
      if (!/^\d{12}$/.test(rec.utr)) return fail('The transaction ID / UPI reference number must be 12 digits.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rec.payDate) || isNaN(new Date(rec.payDate))) return fail('Please enter the payment date.');
      const f = fd.get('screenshot');
      if (!f || typeof f === 'string') return fail('Please upload your payment screenshot.');
      const buf = Buffer.from(await f.arrayBuffer());
      const type = mediaType(buf);
      if (!type) return fail('The screenshot must be a PNG, JPG or WebP image.');

      // Reserve the reference number first. Only one person can ever hold it.
      if (!(await store.claimUtr(rec.utr))) {
        return fail('This reference number has already been used for a registration. If you think this is a mistake, please contact the school office.', 409);
      }
      try {
        const flags = [];
        const paid = new Date(rec.payDate + 'T00:00:00+05:30').getTime();
        if (paid > Date.now() + 24 * 3600e3) flags.push('Payment date is in the future');
        if (paid < Date.now() - 45 * 24 * 3600e3) flags.push('Payment date is more than 45 days old');
        if (rec.amountRead && rec.amountRead !== cfg.fee) flags.push('Screenshot amount (' + rec.amountRead + ') is not ' + cfg.fee);
        if (!rec.amountRead) flags.push('Amount not read from screenshot');
        if (await store.emailSeen(rec.email)) flags.push('Email already used for another registration');
        rec.flags = flags;

        const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[type];
        rec.screenshot = crypto.randomBytes(12).toString('hex') + '.' + ext;
        await store.putShot(rec.screenshot, buf, type);
        rec.ip = ip;

        const saved = await store.add(rec);
        if (cfg.sendReceiptEmail) {
          try { await mailer.sendReceived(base, saved); } catch (e) { console.warn('[mail] could not send receipt email:', e.message); }
        }
        await sheets.pushOne(saved);
        return json({ ticket: publicTicket(saved) });
      } catch (e) {
        await store.releaseUtr(rec.utr).catch(() => {});
        throw e;
      }
    }

    if ((g = /^\/api\/ticket\/([A-Za-z0-9]+)\/(qr\.png|ticket\.pdf)$/.exec(p)) && m === 'GET') {
      const r = await store.byCode(g[1]);
      if (!r) return new Response('Not found', { status: 404 });
      if (r.status !== 'verified') return new Response('Ticket is not available until payment is verified', { status: 403 });
      if (g[2] === 'qr.png') return new Response(await qrPng(base, r, 400), { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=3600' } });
      return new Response(await pdfBuffer(base, r), { headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="Ticket-' + r.ticketNo + '.pdf"' } });
    }

    if ((g = /^\/verify\/([A-Za-z0-9]+)$/.exec(p)) && m === 'GET') {
      const r = await store.byCode(g[1]);
      let color = '#a8281f', head = 'Ticket not found', sub = 'This code is not valid.', name = '';
      if (r) {
        name = esc(r.firstName + ' ' + r.lastName) + ' &middot; Batch ' + esc(r.batch);
        if (r.status === 'verified') { color = '#1d6b46'; head = 'Valid ticket'; sub = 'Payment verified'; }
        else if (r.status === 'rejected') { color = '#a8281f'; head = 'Not valid'; sub = 'Payment was not confirmed'; }
        else { color = '#a56a00'; head = 'Payment pending'; sub = 'Not yet verified. Please check with the registration desk.'; }
        if (r.checkedInAt) sub += ' &middot; Already checked in';
      }
      return html('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ticket check</title>' +
        '<body style="margin:0;font-family:system-ui,sans-serif;background:' + color + ';color:#fff;min-height:100vh;display:grid;place-items:center;text-align:center">' +
        '<div style="padding:24px"><div style="font-size:14px;letter-spacing:.3em;opacity:.85">CORRIDORS &amp; CONNECTIONS</div>' +
        '<h1 style="font-size:44px;margin:18px 0 6px">' + head + '</h1><div style="font-size:20px">' + sub + '</div>' +
        '<div style="font-size:22px;margin-top:22px;font-weight:600">' + name + '</div>' +
        (r ? '<div style="margin-top:6px;opacity:.85">' + esc(r.ticketNo) + '</div><p style="margin-top:28px"><a style="color:#fff" href="/admin/checkin/' + esc(r.code) + '">Gate staff: check in</a></p>' : '') +
        '</div></body>');
    }

    // ---------- admin ----------
    if (p === '/admin' || p.startsWith('/admin/')) {
      const denied = adminDenied(req, base);
      if (denied) return denied;

      if (p === '/admin' && m === 'GET') return html(ADMIN_HTML);

      if (p === '/admin/api/list' && m === 'GET') {
        const items = (await store.all()).map(r => Object.assign({}, r, { ip: undefined }));
        return json({ fee: cfg.fee, items, sheet: sheets.sheetsOn(), mail: mailer.live() });
      }

      if ((g = /^\/admin\/screenshot\/(\d+)$/.exec(p)) && m === 'GET') {
        const r = await store.byId(g[1]);
        const s = r && r.screenshot ? await store.getShot(r.screenshot) : null;
        if (!s) return new Response('Not found', { status: 404 });
        return new Response(s.data, { headers: { 'content-type': s.type, 'cache-control': 'private, max-age=600' } });
      }

      if (p === '/admin/api/status' && m === 'POST') {
        const { id, status, note } = await req.json();
        if (!['pending', 'verified', 'rejected'].includes(status)) return fail('bad status');
        const r = await setStatus(base, id, status, note);
        return r ? json({ ok: true }) : new Response('Not found', { status: 404 });
      }

      if (p === '/admin/api/resend' && m === 'POST') {
        const r = await store.byId((await req.json()).id);
        if (!r) return new Response('Not found', { status: 404 });
        try {
          if (r.status !== 'verified') return fail('Verify the payment first. Tickets are only sent for verified payments.');
          const x = await mailer.sendTicket(base, r);
          await sheets.pushOne(await store.update(r.id, { ticketSentAt: new Date().toISOString(), emailSent: x.mode }));
          return json({ ok: true, mode: x.mode });
        } catch (e) { return fail(e.message, 500); }
      }

      // Bulk: verify (if still pending) and email tickets to the ticked people.
      if (p === '/admin/api/send-tickets' && m === 'POST') {
        const { ids, verify } = await req.json();
        const sent = [], failed = [], skipped = [];
        for (const id of (ids || []).slice(0, 20)) {
          let r = await store.byId(id);
          if (!r) continue;
          if (r.status === 'rejected') { skipped.push(r.ticketNo + ' (rejected)'); continue; }
          if (r.status !== 'verified') {
            if (!verify) { skipped.push(r.ticketNo + ' (not verified)'); continue; }
            r = await setStatus(base, r.id, 'verified', r.note || 'Checked by admin');
          }
          try {
            const x = await mailer.sendTicket(base, r);
            await sheets.pushOne(await store.update(r.id, { ticketSentAt: new Date().toISOString(), emailSent: x.mode }));
            sent.push(r.ticketNo);
          } catch (e) { console.warn('[mail] ticket email failed for', r.ticketNo, e.message); failed.push(r.ticketNo + ' (' + e.message + ')'); }
        }
        return json({ ok: true, sent, failed, skipped, mode: mailer.live() ? 'smtp' : 'outbox' });
      }

      if (p === '/admin/api/registration') {
        if (m === 'POST') {
          const b = await req.json();
          await store.setRegistration({ closed: !!b.closed, message: clean(b.message, 300), changedAt: new Date().toISOString() });
        }
        const sw = await store.getRegistration();
        return json({ closed: sw.closed, message: sw.message || '', auto: !!(cfg.closesAt && Date.now() > new Date(cfg.closesAt).getTime()) });
      }

      if (p === '/admin/api/checkin' && m === 'POST') {
        const b = await req.json();
        const r = await store.byId(b.id);
        if (!r) return new Response('Not found', { status: 404 });
        let n = r;
        if (b.undo) n = await store.update(r.id, { checkedInAt: null });
        else if (r.status === 'verified' && !r.checkedInAt) n = await store.update(r.id, { checkedInAt: new Date().toISOString() });
        await sheets.pushOne(n);
        return json({ ok: true });
      }

      if (p === '/admin/api/reconcile' && m === 'POST') {
        const fd = await req.formData();
        const f = fd.get('statement');
        if (!f || typeof f === 'string') return fail('Choose a statement file.');
        const lines = Buffer.from(await f.arrayBuffer()).toString('utf8').split(/\r?\n/);
        const verified = [], amountMismatch = [], notFound = [];
        for (const r of await store.all()) {
          if (r.status !== 'pending') continue;
          const line = lines.find(l => l.includes(r.utr));
          if (!line) { notFound.push(r.ticketNo); continue; }
          if (amountsIn(line).includes(cfg.fee)) {
            await setStatus(base, r.id, 'verified', 'Matched on bank statement');
            verified.push(r.ticketNo);
          } else amountMismatch.push(r.ticketNo);
        }
        return json({ verified, amountMismatch, notFound });
      }

      if (p === '/admin/api/sheet-sync' && m === 'POST') {
        try { const all = await store.all(); const j = await sheets.pushAll(all); return json({ ok: true, count: all.length, detail: j }); }
        catch (e) { return fail(e.message, 500); }
      }

      if (p === '/admin/export.csv' && m === 'GET') {
        const q = v => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
        const cols = ['ticketNo', 'firstName', 'lastName', 'phone', 'email', 'batch', 'jacket', 'upiId', 'utr', 'transactionId', 'payDate', 'amountRead', 'status', 'ticketSentAt', 'checkedInAt', 'createdAt', 'flags'];
        const rows = [cols.join(',')].concat((await store.all()).map(r => cols.map(c => q(c === 'flags' ? (r.flags || []).join('; ') : r[c])).join(',')));
        return new Response(rows.join('\n'), { headers: { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="reunion-registrations.csv"' } });
      }

      if (p === '/admin/backup.json' && m === 'GET') {
        const items = (await store.all()).map(r => Object.assign({}, r, { ip: undefined }));
        return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), items }, null, 1), { headers: { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="reunion-backup.json"' } });
      }

      if ((g = /^\/admin\/outbox(?:\/(.+))?$/.exec(p)) && m === 'GET') {
        if (g[1]) { const h = await store.getMail(decodeURIComponent(g[1])); return h ? html(h) : new Response('Not found', { status: 404 }); }
        const names = await store.listMail();
        return html('<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:20px"><h3>Saved test emails (no email server set up)</h3>' +
          names.map(n => '<div><a href="/admin/outbox/' + encodeURIComponent(n) + '">' + esc(n) + '</a></div>').join('') + '</body>');
      }

      if ((g = /^\/admin\/checkin\/([A-Za-z0-9]+)$/.exec(p))) {
        const r = await store.byCode(g[1]);
        if (!r) return new Response('Ticket not found', { status: 404 });
        if (m === 'POST') {
          if (r.status === 'verified' && !r.checkedInAt) { const n = await store.update(r.id, { checkedInAt: new Date().toISOString() }); await sheets.pushOne(n); }
          return new Response(null, { status: 303, headers: { location: '/admin/checkin/' + r.code } });
        }
        const ok = r.status === 'verified';
        return html('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Check in</title>' +
          '<body style="font-family:system-ui,sans-serif;max-width:480px;margin:30px auto;padding:0 18px">' +
          '<h2>' + esc(r.firstName + ' ' + r.lastName) + '</h2><p>' + esc(r.ticketNo) + ' &middot; Batch ' + esc(r.batch) + ' &middot; Jacket ' + esc(r.jacket) + '</p>' +
          '<p><b>' + esc(statusLabel(r)) + '</b></p>' +
          (r.checkedInAt ? '<p style="color:#a8281f"><b>Already checked in at ' + esc(new Date(r.checkedInAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })) + '</b></p>' : '') +
          (ok && !r.checkedInAt ? '<form method="post" action="/admin/checkin/' + esc(r.code) + '"><button style="font-size:20px;padding:14px 22px">Mark as checked in</button></form>' : '') +
          (!ok ? '<p>Payment is not verified yet, so check-in is blocked. Verify it in the admin page first.</p>' : '') +
          '<p><a href="/admin">Open admin</a></p></body>');
      }
    }

    return new Response('Not found', { status: 404 });
  } catch (e) {
    console.error(e);
    return fail('Something went wrong on our side. Please try again.', 500);
  }
};
