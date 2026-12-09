// Optional server-side reading of the screenshot with Claude vision.
// If no ANTHROPIC_API_KEY is set, the visitor's own phone/browser reads the screenshot (free OCR) instead.
import { cfg } from './config.mjs';

export function mediaType(buf) {
  const b = Buffer.from(buf);
  if (b.length > 3 && b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.length > 12 && b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}

export async function viaClaude(buffer, type) {
  const prompt = 'This is a screenshot of a UPI payment confirmation from an Indian payment app. ' +
    'Read it and reply with ONLY a JSON object, no other text, with these keys: ' +
    '"upi_id" (the UPI ID of the person who PAID, not the receiver; "" if it is not shown), ' +
    '"utr" (the 12-digit UPI reference / UTR number, digits only, else ""), ' +
    '"transaction_id" (the payment app own transaction / order ID if shown and different from the 12-digit UTR, else ""), "date" (payment date as YYYY-MM-DD, else ""), ' +
    '"amount" (number in rupees, else null). Never guess; use "" or null when unsure.';
  const res = await fetch(cfg.anthropicUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': cfg.anthropicKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: cfg.anthropicModel, max_tokens: 300,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: type, data: Buffer.from(buffer).toString('base64') } },
        { type: 'text', text: prompt }
      ] }]
    })
  });
  if (!res.ok) throw new Error('Claude API ' + res.status);
  const body = await res.json();
  const txt = (body.content || []).map(b => b.text || '').join('');
  const j = JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1));
  const utr = String(j.utr || '').replace(/\D/g, '');
  return {
    upiId: String(j.upi_id || '').trim(),
    utr: utr.length === 12 ? utr : '',
    transactionId: String(j.transaction_id || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40),
    date: /^\d{4}-\d{2}-\d{2}$/.test(j.date || '') ? j.date : '',
    amount: typeof j.amount === 'number' && j.amount > 0 ? j.amount : null
  };
}
