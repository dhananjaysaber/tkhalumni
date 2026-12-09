import nodemailer from 'nodemailer';
import { cfg } from './config.mjs';
import { pdfBuffer, qrPng, verifyUrl } from './ticket.mjs';
import { store } from './store.mjs';

export const live = () => !!cfg.smtp.host;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const head = '<div style="background:#2e0b30;color:#f6ecdc;padding:28px;text-align:center">' +
  '<div style="letter-spacing:4px;font-size:11px;color:#d9b865">THE KNOWLEDGE HABITAT SCHOOL</div>' +
  '<h1 style="margin:10px 0 4px;font-size:32px;font-weight:normal">Corridors <span style="color:#d9b865;font-style:italic">&amp;</span> Connections</h1>' +
  '<div style="color:#d9b865;letter-spacing:3px;font-size:11px">GRAND ALUMNI REUNION</div></div>';

function ticketHtml(base, rec) {
  return '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#2e0b30;border:2px solid #d9b865;border-radius:10px;margin:18px 0"><tr>' +
    '<td style="padding:20px;color:#f6ecdc;vertical-align:top">' +
    '<div style="color:#d9b865;font-size:11px;letter-spacing:3px">ADMIT</div>' +
    '<div style="font-size:24px;color:#fff;margin:4px 0 6px">' + esc(rec.firstName + ' ' + rec.lastName) + '</div>' +
    '<div style="font-size:14px">Batch ' + esc(rec.batch) + ' &nbsp;|&nbsp; Jacket size ' + esc(rec.jacket) + '</div>' +
    '<div style="color:#d9b865;font-size:11px;letter-spacing:3px;margin-top:14px">WHEN AND WHERE</div>' +
    '<div style="font-size:14px">' + esc(cfg.event.dateText) + ' &middot; ' + esc(cfg.event.timeText) + '<br>' + esc(cfg.event.venue) + '</div>' +
    '<div style="margin-top:14px;font-size:12px;color:#d9b865;letter-spacing:2px">' + esc(rec.ticketNo) + ' &middot; PAYMENT VERIFIED</div></td>' +
    '<td width="150" style="padding:16px;background:#ffffff;text-align:center;vertical-align:middle"><img src="cid:ticketqr" width="130" height="130" alt="Ticket QR" style="display:block;margin:auto"><div style="font-size:11px;color:#444;margin-top:6px">Show this at the gate</div></td>' +
    '</tr></table>';
}

function send(to, subject, body, attachments) {
  if (live()) {
    const t = nodemailer.createTransport({
      host: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.port === 465,
      auth: cfg.smtp.user ? { user: cfg.smtp.user, pass: cfg.smtp.pass } : undefined
    });
    return t.sendMail({ from: cfg.smtp.from, to, subject, html: body, attachments }).then(() => ({ sent: true, mode: 'smtp' }));
  }
  return null;
}

// The real ticket: welcome message, the ticket itself in the email, and the PDF attached.
export async function sendTicket(base, rec) {
  const [pdf, qr] = await Promise.all([pdfBuffer(base, rec), qrPng(base, rec, 300)]);
  const subject = 'Welcome to ' + cfg.event.title + ' - your ticket, ' + rec.firstName;
  const body = '<div style="font-family:Georgia,serif;max-width:600px;margin:auto;color:#2a1230">' + head +
    '<div style="padding:24px;background:#fffaf1">' +
    '<p style="font-size:18px">Dear ' + esc(rec.firstName) + ',</p>' +
    '<p>Welcome back to the corridors you know so well! Your payment has been verified and your place at the <b>Grand Alumni Reunion</b> is confirmed.</p>' +
    ticketHtml(base, rec) +
    '<p>Your ticket is also attached to this email as a PDF. Please bring it (on your phone or printed) and show the QR code at the gate.</p>' +
    '<p><b>' + esc(cfg.event.dateText) + '</b> &middot; ' + esc(cfg.event.timeText) + '<br>' + esc(cfg.event.venue) + '</p>' +
    '<p style="font-size:13px;color:#6f5a6f">Ticket link: ' + esc(verifyUrl(base, rec)) + '</p>' +
    '<p style="font-style:italic">Same corridors. New stories. See you there!</p>' +
    '<p>Warm regards,<br>' + esc(cfg.event.school) + '</p></div></div>';
  const files = [
    { filename: 'Ticket-' + rec.ticketNo + '.pdf', content: pdf, contentType: 'application/pdf' },
    { filename: 'qr.png', content: qr, contentType: 'image/png', cid: 'ticketqr' }
  ];
  const r = await send(rec.email, subject, body, files);
  if (r) return r;
  await store.putMail(rec.ticketNo + '-ticket.html', '<!-- To: ' + rec.email + ' | Subject: ' + subject + ' -->\n' + body.replace('cid:ticketqr', 'data:image/png;base64,' + qr.toString('base64')));
  return { sent: false, mode: 'outbox' };
}

// Short "we have your registration" note. No ticket yet.
export async function sendReceived(base, rec) {
  const subject = 'We received your registration - ' + cfg.event.title;
  const body = '<div style="font-family:Georgia,serif;max-width:560px;margin:auto;color:#2a1230">' + head +
    '<div style="padding:24px;background:#fffaf1"><p>Dear ' + esc(rec.firstName) + ',</p>' +
    '<p>Thank you for registering for the Grand Alumni Reunion. We have received your payment details and are checking them against our bank record.</p>' +
    '<p>Once confirmed, your ticket will be emailed to you. Your reference: <b>' + esc(rec.ticketNo) + '</b>.</p>' +
    '<p style="font-size:13px;color:#6f5a6f">If the transaction details you entered are incorrect, the registration will be cancelled.</p>' +
    '<p style="font-style:italic">Same corridors. New stories.</p></div></div>';
  const r = await send(rec.email, subject, body, []);
  if (r) return r;
  await store.putMail(rec.ticketNo + '-received.html', '<!-- To: ' + rec.email + ' | Subject: ' + subject + ' -->\n' + body);
  return { sent: false, mode: 'outbox' };
}
