/**
 * Corridors & Connections - registrations mirror.
 * Receives each registration from the website and keeps one row per ticket in this Sheet.
 *
 * SETUP (about 5 minutes) is in README.md, section "Google Sheet".
 */
var HEADERS = ['Ticket no', 'Registered at', 'First name', 'Last name', 'Phone', 'Email', 'Batch', 'Jacket',
  'UPI ID', 'Reference no (UTR)', 'Transaction ID', 'Payment date', 'Amount read', 'Status', 'Ticket emailed at', 'Checked in at', 'Note', 'Flags'];
var KEYS = ['ticketNo', 'createdAt', 'firstName', 'lastName', 'phone', 'email', 'batch', 'jacket',
  'upiId', 'utr', 'transactionId', 'payDate', 'amountRead', 'status', 'ticketSentAt', 'checkedInAt', 'note', 'flags'];
var TAB = 'Registrations';

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(TAB) || ss.insertSheet(TAB);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#2e0b30').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    sh.getRange(2, 5, 1000, 1).setNumberFormat('@');   // phone as text
    sh.getRange(2, 10, 1000, 1).setNumberFormat('@');  // reference number as text (keeps all 12 digits)
  }
  return sh;
}

function toRow_(r) {
  return KEYS.map(function (k) { var v = r[k]; return v === undefined || v === null ? '' : String(v); });
}

function colour_(sh, rowIndex, status) {
  var c = status === 'verified' ? '#e3f1e7' : status === 'rejected' ? '#f7dcd9' : '#fdf1d6';
  sh.getRange(rowIndex, KEYS.indexOf('status') + 1).setBackground(c);
}

function upsert_(sh, r, ticketIndex) {
  var row = toRow_(r), idx = ticketIndex[r.ticketNo];
  if (!idx) { idx = sh.getLastRow() + 1; ticketIndex[r.ticketNo] = idx; }
  sh.getRange(idx, 1, 1, HEADERS.length).setValues([row]);
  colour_(sh, idx, r.status);
}

function index_(sh) {
  var map = {}, n = sh.getLastRow();
  if (n < 2) return map;
  var vals = sh.getRange(2, 1, n - 1, 1).getValues();
  for (var i = 0; i < vals.length; i++) map[String(vals[i][0])] = i + 2;
  return map;
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var body = JSON.parse(e.postData.contents);
    var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    if (!secret || body.secret !== secret) return out_({ ok: false, error: 'Wrong secret' });
    var sh = sheet_(), idx = index_(sh);
    if (body.action === 'upsert') { upsert_(sh, body.record, idx); return out_({ ok: true }); }
    if (body.action === 'bulk') {
      body.records.forEach(function (r) { upsert_(sh, r, idx); });
      return out_({ ok: true, count: body.records.length });
    }
    return out_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) {}
  }
}

function doGet() { return out_({ ok: true, message: 'Reunion sheet is connected' }); }

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
