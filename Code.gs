/**
 * Vizznity enquiry backend (Google Apps Script web app).
 * Deploy: Execute as "Me", access "Anyone". See DEPLOY.md.
 * Writes ONLY to its own "Enquiries" and "Logs" tabs; existing tabs are never modified.
 */
const CFG = {
  INTERNAL_TO: 'info@vizznity.com',
  FROM_ADDRESS: 'info@vizznity.com',
  TZ: 'Asia/Kolkata',
  SHEET: 'Enquiries', LOGS: 'Logs',
  CATEGORIES: ['General enquiry','Product information','Custom software development','Business collaboration','Request a demo','Commercial proposal','Other'],
  MIN_ELAPSED_MS: 3000, MAX_PER_EMAIL_DAY: 3, MAX_PER_DAY: 150, MAX_ATTEMPTS: 5, RETENTION_DAYS: 730
};
const HEADERS = ['Enquiry ID','Submission Date','Full Name','Email','Phone','Company','Enquiry Type','Subject','Message',
  'Status','Internal Email Status','Acknowledgement Status','Request ID','Consent','Policy Version',
  'Internal Sent At','Ack Sent At','Attempts','Last Error','Ack Via'];
const C = {}; HEADERS.forEach(function(h, i){ C[h] = i; });

function json_(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function doGet(){ return json_({ ok: true, service: 'vizznity-enquiry' }); }

function doPost(e){
  try{
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (b.formType !== 'enquiry') return json_({ ok: false, error: 'form_closed', message: 'This form is no longer available.' });
    return json_(handleEnquiry_(b));
  }catch(err){
    log_('ERROR', 'doPost', String(err && err.message || err));
    return json_({ ok: false, error: 'server', message: 'Server error. Please email info@vizznity.com.' });
  }
}

function handleEnquiry_(b){
  const d = clean_(b), bad = validate_(d);
  if (bad) return { ok: false, error: 'validation', message: bad };
  if (b.website) { log_('SPAM', 'honeypot', ''); return { ok: true, recorded: true, enquiryId: '', internal: 'skipped', ack: 'skipped' }; }
  if (Number(b.elapsedMs) < CFG.MIN_ELAPSED_MS) { log_('SPAM', 'too_fast', ''); return { ok: true, recorded: true, enquiryId: '', internal: 'skipped', ack: 'skipped' }; }

  const sh = sheet_(), lock = LockService.getScriptLock();
  let row;
  lock.waitLock(25000);
  try{
    const dup = findRow_(sh, d.requestId);
    if (dup) return statusOf_(sh, dup);                       // retry of a request we already recorded
    if (countToday_(sh, d.email) >= CFG.MAX_PER_EMAIL_DAY || countToday_(sh, '') >= CFG.MAX_PER_DAY)
      return { ok: false, error: 'rate', message: 'Too many enquiries received today. Please email info@vizznity.com.' };
    const id = nextId_();
    const rec = new Array(HEADERS.length).fill('');
    rec[C['Enquiry ID']] = id; rec[C['Submission Date']] = new Date();
    rec[C['Full Name']] = safe_(d.name); rec[C['Email']] = safe_(d.email); rec[C['Phone']] = safe_(d.phone);
    rec[C['Company']] = safe_(d.company); rec[C['Enquiry Type']] = d.category;
    rec[C['Subject']] = safe_(d.category + ' - ' + (d.company || d.name)); rec[C['Message']] = safe_(d.message);
    rec[C['Status']] = 'New'; rec[C['Internal Email Status']] = 'Pending'; rec[C['Acknowledgement Status']] = 'Pending';
    rec[C['Request ID']] = d.requestId; rec[C['Consent']] = 'Yes'; rec[C['Policy Version']] = d.policyVersion; rec[C['Attempts']] = 0;
    sh.appendRow(rec); row = sh.getLastRow();
  } finally { lock.releaseLock(); }
  processRow_(sh, row);                                        // emails sent outside the lock
  return statusOf_(sh, row);
}

/* Sends whichever of the two emails is not yet 'Sent'. Each outcome is stored independently. */
function processRow_(sh, row){
  const r = sh.getRange(row, 1, 1, HEADERS.length).getValues()[0];
  const set = function(h, v){ sh.getRange(row, C[h] + 1).setValue(v); };
  const rec = { id: r[C['Enquiry ID']], name: r[C['Full Name']], email: r[C['Email']], phone: r[C['Phone']], company: r[C['Company']],
    category: r[C['Enquiry Type']], message: r[C['Message']], date: r[C['Submission Date']] };
  set('Attempts', Number(r[C['Attempts']] || 0) + 1);
  const errs = [];
  if (r[C['Internal Email Status']] !== 'Sent'){
    try{ sendInternal_(rec); set('Internal Email Status', 'Sent'); set('Internal Sent At', new Date()); }
    catch(err){ set('Internal Email Status', 'Failed'); errs.push('internal: ' + err.message); }
  }
  if (r[C['Acknowledgement Status']] !== 'Sent'){
    try{ set('Ack Via', sendAck_(rec)); set('Acknowledgement Status', 'Sent'); set('Ack Sent At', new Date()); }
    catch(err){ set('Acknowledgement Status', 'Failed'); errs.push('ack: ' + err.message); }
  }
  set('Last Error', errs.join(' | ').slice(0, 400));
  if (errs.length) log_('ERROR', 'email ' + rec.id, errs.join(' | '));
}

function sendInternal_(r){
  if (MailApp.getRemainingDailyQuota() < 1) throw new Error('Mail quota exhausted');
  const rows = [['Reference', r.id], ['Received', fmt_(r.date)], ['Name', r.name], ['Email', r.email], ['Phone', r.phone],
    ['Company', r.company], ['Category', r.category], ['Message', r.message]];
  MailApp.sendEmail({ to: CFG.INTERNAL_TO, replyTo: r.email, name: 'Vizznity Website',
    subject: '[Vizznity Enquiry ' + r.id + '] ' + r.category + ' - ' + oneLine_(r.name),
    body: rows.map(function(x){ return x[0] + ': ' + x[1]; }).join('\n'),
    htmlBody: '<table cellpadding="6" style="font-family:Arial,sans-serif;font-size:14px">' + rows.map(function(x){
      return '<tr><td><b>' + esc_(x[0]) + '</b></td><td style="white-space:pre-wrap">' + esc_(x[1]) + '</td></tr>'; }).join('') + '</table>' });
}

/* Visitor acknowledgement. Preferred: Zoho Mail API (really sent as info@vizznity.com). */
function sendAck_(r){
  const subject = 'We received your enquiry (' + r.id + ') - Vizznity';
  const text = 'Hello ' + oneLine_(r.name) + ',\n\nThank you for contacting Vizznity. We have received your enquiry (reference ' + r.id +
    ', category: ' + r.category + ') and will respond by email.\n\nYou can reply to this email to add details.\n\nVizznity, Delhi, India\ninfo@vizznity.com';
  const html = '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.6"><p>Hello ' + esc_(oneLine_(r.name)) + ',</p><p>Thank you for contacting Vizznity. We have received your enquiry (reference <b>' +
    esc_(r.id) + '</b>, category: ' + esc_(r.category) + ') and will respond by email.</p><p>You can reply to this email to add details.</p><p>Vizznity, Delhi, India<br>info@vizznity.com</p></div>';
  if (prop_('ZOHO_REFRESH_TOKEN')){ zohoSend_(r.email, subject, html); return 'zoho'; }
  if (GmailApp.getAliases().indexOf(CFG.FROM_ADDRESS) >= 0){
    GmailApp.sendEmail(r.email, subject, text, { from: CFG.FROM_ADDRESS, name: 'Vizznity', replyTo: CFG.FROM_ADDRESS, htmlBody: html }); return 'gmail-alias';
  }
  MailApp.sendEmail({ to: r.email, subject: subject, body: text, htmlBody: html, name: 'Vizznity', replyTo: CFG.FROM_ADDRESS });
  return 'mailapp-owner-account';   // NOT sent as info@; From is the script owner's account
}

function zohoToken_(){
  const cache = CacheService.getScriptCache(), hit = cache.get('zoho_at');
  if (hit) return hit;
  const res = UrlFetchApp.fetch('https://' + (prop_('ZOHO_ACCOUNTS_DOMAIN') || 'accounts.zoho.in') + '/oauth/v2/token', { method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'refresh_token', refresh_token: prop_('ZOHO_REFRESH_TOKEN'), client_id: prop_('ZOHO_CLIENT_ID'), client_secret: prop_('ZOHO_CLIENT_SECRET') } });
  const j = JSON.parse(res.getContentText() || '{}');
  if (!j.access_token) throw new Error('Zoho token refresh failed: ' + (j.error || res.getResponseCode()));
  cache.put('zoho_at', j.access_token, 3000);
  return j.access_token;
}

function zohoSend_(to, subject, html){
  const res = UrlFetchApp.fetch('https://' + (prop_('ZOHO_MAIL_DOMAIN') || 'mail.zoho.in') + '/api/accounts/' + prop_('ZOHO_ACCOUNT_ID') + '/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Zoho-oauthtoken ' + zohoToken_(), Accept: 'application/json' },
    payload: JSON.stringify({ fromAddress: CFG.FROM_ADDRESS, toAddress: to, subject: subject, content: html, mailFormat: 'html' }) });
  if (res.getResponseCode() !== 200) throw new Error('Zoho send HTTP ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 150));
}

/* ---------- helpers ---------- */
function clean_(b){
  const s = function(v, n, multi){ v = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''); if (!multi) v = v.replace(/[\r\n\t]+/g, ' '); return v.trim().slice(0, n); };
  return { requestId: s(b.requestId, 64), name: s(b.name, 100), email: s(b.email, 254).toLowerCase(), phone: s(b.phone, 20), company: s(b.company, 120),
    category: s(b.category, 60), message: s(b.message, 3000, true), consent: b.consent === true, policyVersion: s(b.policyVersion, 30) };
}
function validate_(d){
  if (!/^[A-Za-z0-9-]{8,64}$/.test(d.requestId)) return 'Invalid request.';
  if (!d.name) return 'Please enter your full name.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return 'Please enter a valid email address.';
  if (d.phone && !/^[0-9+()\-\s]{7,20}$/.test(d.phone)) return 'Please enter a valid contact number.';
  if (CFG.CATEGORIES.indexOf(d.category) < 0) return 'Please select an enquiry category.';
  if (!d.message) return 'Please describe your enquiry.';
  if (!d.consent) return 'Please accept the privacy acknowledgement.';
  return '';
}
function safe_(v){ v = String(v || ''); return /^[=+\-@]/.test(v) ? "'" + v : v; }      // blocks spreadsheet formula injection
function esc_(v){ return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function oneLine_(v){ return String(v || '').replace(/[\r\n]+/g, ' ').replace(/^'/, ''); }
function fmt_(d){ return Utilities.formatDate(new Date(d), CFG.TZ, 'dd MMM yyyy HH:mm:ss'); }
function prop_(k){ return PropertiesService.getScriptProperties().getProperty(k); }

function sheet_(){
  const id = prop_('SPREADSHEET_ID'), ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(CFG.SHEET);
  if (!sh){ sh = ss.insertSheet(CFG.SHEET); sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]); sh.setFrozenRows(1); sh.getRange('B:B').setNumberFormat('dd mmm yyyy hh:mm:ss'); }
  return sh;
}
function findRow_(sh, rid){
  const last = sh.getLastRow(); if (last < 2) return 0;
  const start = Math.max(2, last - 999), v = sh.getRange(start, C['Request ID'] + 1, last - start + 1, 1).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (v[i][0] === rid) return start + i;
  return 0;
}
function countToday_(sh, email){
  const last = sh.getLastRow(); if (last < 2) return 0;
  const start = Math.max(2, last - 499), v = sh.getRange(start, 1, last - start + 1, C['Email'] + 1).getValues(), today = Utilities.formatDate(new Date(), CFG.TZ, 'yyyyMMdd');
  return v.filter(function(r){ return r[C['Submission Date']] && Utilities.formatDate(new Date(r[C['Submission Date']]), CFG.TZ, 'yyyyMMdd') === today && (!email || String(r[C['Email']]) === email); }).length;
}
function nextId_(){
  const day = Utilities.formatDate(new Date(), CFG.TZ, 'yyyyMMdd'), p = PropertiesService.getScriptProperties(), k = 'ctr_' + day, n = Number(p.getProperty(k) || 0) + 1;
  p.setProperty(k, String(n)); return 'VZ-' + day + '-' + ('0000' + n).slice(-4);
}
function statusOf_(sh, row){
  const r = sh.getRange(row, 1, 1, HEADERS.length).getValues()[0], m = function(x){ return String(x || 'Pending').toLowerCase(); };
  return { ok: true, recorded: true, enquiryId: r[C['Enquiry ID']], internal: m(r[C['Internal Email Status']]), ack: m(r[C['Acknowledgement Status']]) };
}
function log_(level, where, msg){
  try{
    console.log(level + ' ' + where + ' ' + msg);
    const id = prop_('SPREADSHEET_ID'), ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(CFG.LOGS) || ss.insertSheet(CFG.LOGS);
    sh.appendRow([new Date(), level, where, String(msg).slice(0, 500)]);
  }catch(e){ console.error(e); }
}

/* ---------- maintenance (run setup() once; triggers do the rest) ---------- */
function retryFailed(){
  const sh = sheet_(), last = sh.getLastRow(); if (last < 2) return;
  const start = Math.max(2, last - 199), v = sh.getRange(start, 1, last - start + 1, HEADERS.length).getValues(), lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try{
    v.forEach(function(r, i){
      const open = r[C['Internal Email Status']] !== 'Sent' || r[C['Acknowledgement Status']] !== 'Sent';
      const old = Date.now() - new Date(r[C['Submission Date']]).getTime() > 5 * 60000;
      if (open && old && Number(r[C['Attempts']] || 0) < CFG.MAX_ATTEMPTS) processRow_(sh, start + i);
    });
  } finally { lock.releaseLock(); }
}
function dailyHealth(){
  const sh = sheet_(), last = sh.getLastRow(); let failed = 0, review = 0;
  if (last > 1) sh.getRange(2, 1, last - 1, HEADERS.length).getValues().forEach(function(r){
    if (r[C['Internal Email Status']] === 'Failed' || r[C['Acknowledgement Status']] === 'Failed') failed++;
    if (r[C['Submission Date']] && Date.now() - new Date(r[C['Submission Date']]).getTime() > CFG.RETENTION_DAYS * 86400000) review++;
  });
  if (failed || review || MailApp.getRemainingDailyQuota() < 20)
    MailApp.sendEmail(CFG.INTERNAL_TO, 'Vizznity enquiry system: attention needed', 'Rows with failed email: ' + failed + '\nRows older than ' + CFG.RETENTION_DAYS + ' days to review for deletion: ' + review + '\nMail quota left today: ' + MailApp.getRemainingDailyQuota());
}
function setup(){
  sheet_();
  const have = ScriptApp.getProjectTriggers().map(function(t){ return t.getHandlerFunction(); });
  if (have.indexOf('retryFailed') < 0) ScriptApp.newTrigger('retryFailed').timeBased().everyMinutes(10).create();
  if (have.indexOf('dailyHealth') < 0) ScriptApp.newTrigger('dailyHealth').timeBased().atHour(8).everyDays(1).create();
  console.log('Setup complete. Quota left: ' + MailApp.getRemainingDailyQuota());
}
