import QRCode from 'qrcode';
import { cfg } from './config.mjs';
import { SCHOOL_JPG_B64 } from './assets.mjs';
// pdfkit needs its font files next to it, so netlify.toml keeps it as a separate package (external_node_modules).
import PDFDocument from 'pdfkit';

const PLUM = '#2e0b30', PLUM2 = '#4a154a', GOLD = '#d9b865', CREAM = '#f6ecdc';
const SCHOOL = Buffer.from(SCHOOL_JPG_B64, 'base64');

export const verifyUrl = (base, rec) => base + '/verify/' + rec.code;

export function qrPng(base, rec, width = 400) {
  return QRCode.toBuffer(verifyUrl(base, rec), { width, margin: 1, errorCorrectionLevel: 'M', color: { dark: '#1b1020', light: '#ffffff' } });
}

export function statusLabel(rec) {
  if (rec.status === 'verified') return 'PAYMENT VERIFIED';
  if (rec.status === 'rejected') return 'PAYMENT NOT CONFIRMED';
  return 'PAYMENT UNDER VERIFICATION';
}

export async function pdfBuffer(base, rec) {
  const W = 612, H = 300;
  const doc = new PDFDocument({ size: [W, H], margin: 0, info: { Title: 'Ticket ' + rec.ticketNo, Author: cfg.event.school } });
  const chunks = [];
  doc.on('data', c => chunks.push(c));
  const done = new Promise(res => doc.on('end', () => res(Buffer.concat(chunks))));

  const g = doc.linearGradient(0, 0, W, H);
  g.stop(0, PLUM).stop(1, PLUM2);
  doc.rect(0, 0, W, H).fill(g);

  doc.save();
  doc.rect(0, 0, W, 92).clip();
  doc.image(SCHOOL, 0, -60, { width: W });
  doc.restore();
  doc.rect(0, 0, W, 92).fillOpacity(0.55).fill(PLUM).fillOpacity(1);

  doc.fillColor(GOLD).font('Helvetica').fontSize(8.5).text('THE KNOWLEDGE HABITAT SCHOOL', 30, 70, { characterSpacing: 3 });
  doc.fillColor(CREAM).font('Helvetica').fontSize(8.5).text(rec.ticketNo, 0, 14, { width: W - 28, align: 'right', characterSpacing: 2 });

  doc.moveTo(24, 104).lineTo(W - 24, 104).dash(3, { space: 3 }).strokeColor(GOLD).strokeOpacity(0.5).stroke().undash().strokeOpacity(1);

  doc.fillColor('#ffffff').font('Times-Bold').fontSize(30).text('Corridors ', 30, 116, { continued: true });
  doc.fillColor(GOLD).font('Times-Italic').text('& ', { continued: true });
  doc.fillColor('#ffffff').font('Times-Bold').text('Connections');
  doc.fillColor(GOLD).font('Helvetica').fontSize(8).text('GRAND ALUMNI REUNION', 31, 154, { characterSpacing: 3 });

  doc.fillColor(GOLD).font('Helvetica').fontSize(7.5).text('ADMIT', 31, 182, { characterSpacing: 2.5 });
  doc.fillColor('#ffffff').font('Times-Bold').fontSize(22).text(rec.firstName + ' ' + rec.lastName, 30, 194, { width: 330, lineBreak: false, ellipsis: true });
  doc.fillColor(CREAM).font('Helvetica').fontSize(10).text('Batch ' + rec.batch + '   |   Jacket size ' + rec.jacket, 31, 224);

  doc.fillColor(GOLD).font('Helvetica').fontSize(7.5).text('WHEN AND WHERE', 31, 246, { characterSpacing: 2.5 });
  doc.fillColor(CREAM).font('Helvetica').fontSize(10).text(cfg.event.dateText + '  |  ' + cfg.event.timeText + '  |  ' + cfg.event.venue, 31, 258);

  const qx = W - 168, qy = 122, qs = 128;
  doc.rect(qx - 8, qy - 8, qs + 16, qs + 16).fill('#ffffff');
  doc.image(await qrPng(base, rec, 512), qx, qy, { width: qs, height: qs });
  doc.rect(qx - 8, qy - 8, qs + 16, qs + 16).lineWidth(1).strokeColor(GOLD).stroke();
  doc.fillColor(CREAM).font('Helvetica').fontSize(7).text('Show this QR at the gate', qx - 8, qy + qs + 14, { width: qs + 16, align: 'center' });

  const label = statusLabel(rec);
  doc.font('Helvetica').fontSize(7.5);
  const bw = doc.widthOfString(label, { characterSpacing: 1.5 }) + 18;
  doc.roundedRect(30, 276, bw, 16, 2).lineWidth(0.8).strokeColor(GOLD).stroke();
  doc.fillColor(GOLD).text(label, 39, 281, { characterSpacing: 1.5 });

  doc.fillColor(GOLD).font('Times-Italic').fontSize(11).text('Same corridors. New stories. See you there!', W - 300, 280, { width: 270, align: 'right' });
  doc.rect(3, 3, W - 6, H - 6).lineWidth(1).strokeColor(GOLD).stroke();

  doc.end();
  return done;
}
