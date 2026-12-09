const num = (v, d) => (v !== undefined && v !== '' && !isNaN(Number(v)) ? Number(v) : d);
const env = process.env;

export const cfg = {
  adminPassword: env.ADMIN_PASSWORD || '',
  fee: num(env.EVENT_FEE, 699),
  closesAt: env.REGISTRATION_CLOSES || '',
  maxTickets: num(env.MAX_TICKETS, 0),
  anthropicKey: env.ANTHROPIC_API_KEY || '',
  anthropicModel: env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
  anthropicUrl: env.ANTHROPIC_API_URL || 'https://api.anthropic.com/v1/messages',
  smtp: {
    host: env.SMTP_HOST || '',
    port: num(env.SMTP_PORT, 587),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.SMTP_FROM || 'The Knowledge Habitat School <no-reply@example.com>'
  },
  // A short "we received your registration" email (no ticket). The ticket is only sent after you verify the payment.
  sendReceiptEmail: (env.SEND_RECEIPT_EMAIL || 'true').toLowerCase() !== 'false',
  sheetUrl: env.SHEETS_WEBHOOK_URL || '',
  sheetSecret: env.SHEETS_SECRET || '',
  event: {
    school: 'The Knowledge Habitat School',
    title: 'Corridors & Connections',
    subtitle: 'Grand Alumni Reunion',
    dateText: '28 December 2026',
    timeText: '11 am onwards',
    venue: 'School Auditorium'
  }
};

// The public address of the site. Used inside ticket QR codes and emails.
export function baseUrl(req) {
  const fixed = env.BASE_URL || env.URL || '';
  if (fixed) return fixed.replace(/\/+$/, '');
  return new URL(req.url).origin;
}
