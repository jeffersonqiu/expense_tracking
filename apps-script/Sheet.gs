/**
 * Expense Tracker → Google Sheet (the household settle-up workbook).
 *
 * Bound to the spreadsheet (Extensions → Apps Script). Adds a "Tracker" menu whose
 * "Update month…" writes one month of rows into the "Splitwise expenses" tab, in the tab's own
 * format (Date, Description, Category, Cost, Currency, <partner>, <you>):
 *   - the partner's Splitwise expenses that she paid (Splitwise API), shares as Splitwise gives them;
 *   - your Household spends from the app (allowance pot, confirmed; no Bills, no Settle-up),
 *     shares written as half each way so the tab's "paid" formulas mark you as the payer.
 * Only that month's rows change. A preview with counts and totals comes first; after writing the
 * month is read back and checked, and the other months are checked unchanged.
 *
 * Script properties (Project Settings → Script properties):
 *   TRACKER_URL    https://expense-tracking-black.vercel.app
 *   TRACKER_KEY    a "Sheet (read only)" key from the app's Settings
 *   SPLITWISE_KEY  your Splitwise API key (secure.splitwise.com/apps → register → API key)
 * Optional: TAB (default "Splitwise expenses").
 */
var SHEET_SCRIPT_VERSION = '1.0.0';

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Tracker')
    .addItem('Update month…', 'updateMonth')
    .addItem('Check setup', 'checkSetup')
    .addToUi();
}

function props_() {
  var p = PropertiesService.getScriptProperties();
  var url = (p.getProperty('TRACKER_URL') || '').replace(/\/+$/, '');
  var key = p.getProperty('TRACKER_KEY');
  var sw = p.getProperty('SPLITWISE_KEY');
  var missing = [];
  if (!url) missing.push('TRACKER_URL');
  if (!key) missing.push('TRACKER_KEY');
  if (!sw) missing.push('SPLITWISE_KEY');
  if (missing.length) throw new Error('Missing script properties: ' + missing.join(', '));
  return { url: url, key: key, sw: sw, tab: p.getProperty('TAB') || 'Splitwise expenses' };
}

function json_(url, token) {
  var res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
  var code = res.getResponseCode();
  if (code === 401 || code === 403) throw new Error('Key refused by ' + url.split('/')[2]);
  if (code !== 200) throw new Error(url.split('/')[2] + ' answered ' + code);
  return JSON.parse(res.getContentText());
}

function money_(n) { return Math.round(Number(n) * 100) / 100; }
function sgtDate_(iso) { return Utilities.formatDate(new Date(iso), 'Asia/Singapore', 'yyyy-MM-dd'); }
function monthLabel_(ym) {
  var names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return names[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(0, 4);
}
/** Text the sheet must keep as text (not a formula, number or date). */
function text_(s) {
  s = String(s == null ? '' : s);
  return /^[=+\-@']|^\s*[\d.,/:\- ]+\s*$|^(true|false)$/i.test(s) && s !== '' ? "'" + s : s;
}

function people_(cfg, sheet) {
  var header = sheet.getRange(1, 1, 1, 7).getDisplayValues()[0];
  if (header.slice(0, 5).join('|') !== 'Date|Description|Category|Cost|Currency') {
    throw new Error('"' + cfg.tab + '" columns A–E are not Date, Description, Category, Cost, Currency.');
  }
  var me = json_('https://secure.splitwise.com/api/v3.0/get_current_user', cfg.sw).user;
  var friends = json_('https://secure.splitwise.com/api/v3.0/get_friends', cfg.sw).friends || [];
  var name = function (u) { return [u.first_name, u.last_name].filter(String).join(' ').trim().toLowerCase(); };
  var partner = friends.filter(function (f) { return name(f) === header[5].trim().toLowerCase(); });
  if (partner.length !== 1) throw new Error('No single Splitwise friend named "' + header[5] + '" (column F).');
  if (name(me) !== header[6].trim().toLowerCase()) throw new Error('Splitwise key is for "' + name(me) + '", column G is "' + header[6] + '".');
  return { me: me.id, partner: partner[0].id, partnerName: header[5], meName: header[6] };
}

function checkSetup() {
  var ui = SpreadsheetApp.getUi();
  var cfg = props_();
  var sheet = SpreadsheetApp.getActive().getSheetByName(cfg.tab);
  if (!sheet) throw new Error('No tab named "' + cfg.tab + '".');
  var who = people_(cfg, sheet);
  var ym = Utilities.formatDate(new Date(), 'Asia/Singapore', 'yyyy-MM');
  var app = json_(cfg.url + '/api/sheet/household?m=' + ym, cfg.key);
  ui.alert('Setup OK', 'Splitwise: ' + who.meName + ' + ' + who.partnerName + '\nTracker: ' + app.rows.length + ' rows in ' + monthLabel_(ym) + '\nv' + SHEET_SCRIPT_VERSION, ui.ButtonSet.OK);
}

/** Splitwise expenses between you two in the month that she paid, as tab rows. */
function splitwiseRows_(cfg, who, ym) {
  var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  var after = new Date(Date.UTC(y, m - 1, 1, -8) - 86400e3).toISOString();
  var before = new Date(Date.UTC(y, m, 1, -8) + 86400e3).toISOString();
  var list = json_('https://secure.splitwise.com/api/v3.0/get_expenses?friend_id=' + who.partner + '&dated_after=' + encodeURIComponent(after) +
    '&dated_before=' + encodeURIComponent(before) + '&limit=0', cfg.sw).expenses || [];
  var out = { rows: [], skippedMine: 0, skippedMineTotal: 0, otherCurrency: [] };
  list.forEach(function (x) {
    if (x.deleted_at || x.payment) return;
    var date = sgtDate_(x.date);
    if (date.slice(0, 7) !== ym) return;
    var her = null, mine = null;
    (x.users || []).forEach(function (u) {
      var id = u.user_id || (u.user && u.user.id);
      if (id === who.partner) her = u;
      if (id === who.me) mine = u;
    });
    if (!her || Number(her.paid_share) <= 0) {
      out.skippedMine++;
      out.skippedMineTotal = money_(out.skippedMineTotal + Number(x.cost));
      return;
    }
    if (x.currency_code !== 'SGD') { out.otherCurrency.push(date + ' ' + x.description + ' ' + x.currency_code); return; }
    out.rows.push([date, x.description, (x.category && x.category.name) || '', money_(x.cost), x.currency_code,
      money_(her.net_balance), money_(mine ? mine.net_balance : -Number(her.net_balance))]);
  });
  return out;
}

function updateMonth() {
  var ui = SpreadsheetApp.getUi();
  var cfg = props_();
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(cfg.tab);
  if (!sheet) throw new Error('No tab named "' + cfg.tab + '".');

  var last = Utilities.formatDate(new Date(new Date().getTime() - 20 * 86400e3), 'Asia/Singapore', 'yyyy-MM');
  var ask = ui.prompt('Update month', 'YYYY-MM (blank = ' + last + ')', ui.ButtonSet.OK_CANCEL);
  if (ask.getSelectedButton() !== ui.Button.OK) return;
  var ym = ask.getResponseText().trim() || last;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) { ui.alert('Month must look like ' + last + '.'); return; }

  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(30000)) { ui.alert('Another update is running.'); return; }
  try {
    var who = people_(cfg, sheet);
    var sw = splitwiseRows_(cfg, who, ym);
    var app = json_(cfg.url + '/api/sheet/household?m=' + ym, cfg.key);
    if (app.currency !== 'SGD') throw new Error('Tracker base currency is ' + app.currency + ', the tab is in SGD.');
    if (sw.otherCurrency.length) {
      ui.alert('Not SGD in Splitwise', sw.otherCurrency.join('\n') + '\n\nNothing written.', ui.ButtonSet.OK);
      return;
    }
    var mine = app.rows.map(function (r) {
      var half = money_(Math.abs(r.cost) / 2);
      return [r.date, r.description, r.category, money_(r.cost), 'SGD', -half, half];
    });
    var fresh = sw.rows.concat(mine).sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; });

    // Current rows of the tab (A:G up to the last dated row).
    var lastRow = sheet.getLastRow();
    var n = Math.max(0, lastRow - 1);
    var dates = n ? sheet.getRange(2, 1, n, 1).getDisplayValues().map(function (r) { return r[0]; }) : [];
    while (dates.length && !dates[dates.length - 1]) dates.pop();
    n = dates.length;
    var body = n ? sheet.getRange(2, 2, n, 6).getValues() : [];
    var rows = dates.map(function (d, i) { return [d].concat(body[i]); });
    var idx = [];
    rows.forEach(function (r, i) { if (r[0].slice(0, 7) === ym) idx.push(i); });
    for (var i = 1; i < idx.length; i++) if (idx[i] !== idx[i - 1] + 1) throw new Error(monthLabel_(ym) + ' rows are not together in the tab; nothing written.');
    var bad = rows.filter(function (r) { return r.join('') !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(r[0]); }).length;
    if (bad) throw new Error(bad + ' rows in column A are not yyyy-mm-dd dates; nothing written.');
    var at = idx.length ? idx[0] : rows.filter(function (r) { return r[0].slice(0, 7) < ym; }).length;
    var oldCount = idx.length;
    var oldTotal = money_(idx.reduce(function (s, i) { return s + Number(rows[i][3]); }, 0));
    var tail = rows.slice(at + oldCount);
    var others = rows.slice(0, at).concat(tail);
    var sum = function (list) { return money_(list.reduce(function (s, r) { return s + Number(r[3]); }, 0)); };
    var herTotal = sum(sw.rows), myTotal = sum(mine), newTotal = money_(herTotal + myTotal);

    var msg = monthLabel_(ym) + '\n\n' +
      who.partnerName + ' (Splitwise): ' + sw.rows.length + ' · S$' + herTotal.toFixed(2) + '\n' +
      who.meName + ' (Tracker): ' + mine.length + ' · S$' + myTotal.toFixed(2) + '\n' +
      'Total: ' + fresh.length + ' · S$' + newTotal.toFixed(2) + '\n\n' +
      'Replaces: ' + oldCount + ' · S$' + oldTotal.toFixed(2) +
      (sw.skippedMine ? '\nSplitwise paid by ' + who.meName + ', left out: ' + sw.skippedMine + ' · S$' + sw.skippedMineTotal.toFixed(2) : '') +
      (app.inReview ? '\nIn Review: ' + app.inReview : '') +
      (app.noBase ? '\nNo SGD amount: ' + app.noBase : '') +
      (tail.length ? '\nLater rows moved down: ' + tail.length : '');
    if (ui.alert('Write ' + monthLabel_(ym) + '?', msg, ui.ButtonSet.YES_NO) !== ui.Button.YES) return;

    // Write the month and the rows after it (usually none), then clear what is left below.
    var write = fresh.concat(tail).map(function (r) {
      return [r[0], text_(r[1]), text_(r[2]), Number(r[3]), text_(r[4]), r[5] === '' ? '' : Number(r[5]), r[6] === '' ? '' : Number(r[6])];
    });
    var startRow = 2 + at;
    if (write.length) {
      sheet.getRange(startRow, 1, write.length, 7).setValues(write);
      sheet.getRange(startRow, 1, write.length, 1).setNumberFormat('yyyy-mm-dd');
    }
    var extra = (oldCount + tail.length) - write.length;
    if (extra > 0) sheet.getRange(startRow + write.length, 1, extra, 7).clearContent();
    SpreadsheetApp.flush();

    // Read back: the month matches what was previewed and every other row is unchanged.
    var after = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, Math.max(1, n + fresh.length - oldCount), 7) : null;
    var back = after ? after.getDisplayValues().map(function (r, i) { return r; }) : [];
    var backVals = after ? after.getValues() : [];
    var monthRows = [], otherRows = [];
    back.forEach(function (r, i) {
      if (!r[0]) return;
      var row = [r[0]].concat(backVals[i].slice(1));
      (r[0].slice(0, 7) === ym ? monthRows : otherRows).push(row);
    });
    var key = function (r) { return [r[0], r[1], r[2], Number(r[3]), r[4], r[5] === '' ? '' : Number(r[5]), r[6] === '' ? '' : Number(r[6])].join('\u0001'); };
    var same = otherRows.length === others.length && otherRows.every(function (r, i) { return key(r) === key(others[i]); });
    var okMonth = monthRows.length === fresh.length && sum(monthRows) === newTotal;
    if (!same || !okMonth) {
      ui.alert('Check failed', 'Month rows: ' + monthRows.length + ' · S$' + sum(monthRows).toFixed(2) + ' (expected ' + fresh.length + ' · S$' + newTotal.toFixed(2) + ')\nOther rows unchanged: ' + (same ? 'yes' : 'NO') + '\n\nUse Edit → Version history to go back.', ui.ButtonSet.OK);
      return;
    }
    ss.toast(monthLabel_(ym) + ': ' + fresh.length + ' rows · S$' + newTotal.toFixed(2), 'Updated', 8);
  } finally {
    lock.releaseLock();
  }
}
