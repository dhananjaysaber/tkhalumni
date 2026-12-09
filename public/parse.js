// Reads text from a payment screenshot into UPI ID, reference number, date and amount.
(function (root) {
var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

function pad(n) { return String(n).padStart(2, '0'); }
function iso(y, m, d) {
  y = Number(y); m = Number(m); d = Number(d);
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2020 || y > 2100) return null;
  return y + '-' + pad(m) + '-' + pad(d);
}


// ---------- text parsing (used for OCR output) ----------
function parseText(raw) {
  var text = String(raw || '').replace(/ /g, ' ');
  var out = { upiId: '', utr: '', transactionId: '', date: '', amount: null };

  // Reference number: 12 digits, may be printed as "4358 2217 9012".
  var cands = [];
  var re12 = /(?<!\d)(\d{12})(?!\d)/g;
  var re12s = /(?<!\d)(\d{4})[ -](\d{4})[ -](\d{4})(?!\d)/g;
  var m;
  while ((m = re12.exec(text))) cands.push({ v: m[1], i: m.index });
  while ((m = re12s.exec(text))) cands.push({ v: m[1] + m[2] + m[3], i: m.index });
  if (cands.length) {
    var kw = /(utr|upi\s*ref|ref(?:erence)?\s*(?:no|number|id)?|transaction\s*id|upi\s*transaction)/ig;
    var best = null, bestDist = 1e9;
    var k;
    while ((k = kw.exec(text))) {
      for (var c of cands) {
        var d = c.i - (k.index + k[0].length);
        if (d >= -5 && d < bestDist && d < 80) { best = c; bestDist = d; }
      }
    }
    out.utr = (best || cands[0]).v;
  }

  // Transaction ID (PhonePe style T + digits, or text after the words "Transaction ID" / "Order ID")
  var tm = text.match(/(?<![A-Za-z0-9])(T\d{15,25})(?![A-Za-z0-9])/) ||
           text.match(/(?:transaction|order|txn)\s*id[^A-Za-z0-9]{0,6}([A-Za-z0-9]{10,40})/i);
  if (tm && tm[1].replace(/\D/g, '') !== out.utr) out.transactionId = tm[1];

  // UPI ID: name@bank
  var upis = text.match(/[A-Za-z0-9][A-Za-z0-9._-]{1,}@[A-Za-z][A-Za-z0-9]{1,}/g) || [];
  var upi = upis.find(u => !/\.(com|in|org|net|co)$/i.test(u));
  if (upi) out.upiId = upi;

  // Date
  var dm1 = text.match(/(\d{1,2})(?:st|nd|rd|th)?[ ,.-]+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[ ,.-]+(\d{2,4})/i);
  var dm2 = text.match(/(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[ .]+(\d{1,2})(?:st|nd|rd|th)?,?[ ]+(\d{4})/i);
  var dm3 = text.match(/(?<!\d)(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?!\d)/);
  var dm4 = text.match(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/);
  if (dm1) out.date = iso(dm1[3], MONTHS[dm1[2].toLowerCase()], dm1[1]) || '';
  else if (dm2) out.date = iso(dm2[3], MONTHS[dm2[1].toLowerCase()], dm2[2]) || '';
  else if (dm4) out.date = iso(dm4[1], dm4[2], dm4[3]) || '';
  else if (dm3) out.date = iso(dm3[3], dm3[2], dm3[1]) || '';

  // Amount
  var am = text.match(/(?:₹|Rs\.?|INR)\s?([\d,]+(?:\.\d{1,2})?)/i);
  if (am) {
    var n = Number(am[1].replace(/,/g, ''));
    if (n > 0) out.amount = n;
  }
  if (!out.amount) {
    // OCR often drops or garbles the rupee sign. Look at lines that talk about money, or are just a number.
    var lines = text.split(/\n/);
    var money = /(paid|amount|sent|received|success|completed|debited|total|to pay)/i;
    var pick = function (re, only) {
      for (var li = 0; li < lines.length; li++) {
        var line = lines[li].trim();
        if (!line || (only && !only.test(line))) continue;
        var lm = line.match(re);
        if (lm) { var n = Number(String(lm[1]).replace(/,/g, '')); if (n >= 1 && n < 1000000 && !/^\d{12}$/.test(lm[1]) && !(n >= 2020 && n <= 2100 && !/[.,]/.test(lm[1]) && lines[li].length > 8)) return n; }
      }
      return null;
    };
    // a line that is only a number, maybe with a stray symbol in front (e.g. "?699", "= 699", "699.00")
    out.amount = pick(/^[^\w\s]{0,2}\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,6}(?:\.\d{1,2})?)\s?$/)
      // a money line like "Paid Rs 699" or "Amount: 699.00"
      || pick(/(?:paid|amount|sent|total|pay)[^\d\n]{0,14}(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,6}(?:\.\d{1,2})?)/i, money);
  }
  return out;
}


root.parsePayment = parseText;
})(typeof window !== 'undefined' ? window : globalThis);
