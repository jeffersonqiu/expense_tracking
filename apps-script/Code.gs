/**
 * Expense Tracker – Gmail connector (Google Apps Script).
 *
 * Runs inside YOUR Google account. Every 5 minutes it searches Gmail for emails
 * that might be transactions and sends them to your Expense Tracker web app,
 * which decides what is spending. Your inbox access never leaves Google.
 *
 * Setup: see apps-script/README.md. In short:
 *   1. Paste this file into a new project at script.google.com
 *   2. Project Settings → Script properties: INGEST_URL and INGEST_KEY
 *   3. Run `install` once and approve the permissions
 */

var SCRIPT_VERSION = '1.3.0';
var LABEL_NAME = 'Expense Tracker';   // Gmail label for emails identified as spending
var BATCH_SIZE = 10;               // emails per request (keeps each request well under Vercel's 60 s limit)
var MAX_RUN_MS = 4.5 * 60 * 1000;  // stay under Apps Script's 6-minute limit
var OVERLAP_SEC = 15 * 60;         // re-check the last 15 min each run (server ignores repeats)
var BODY_CHARS = 20000;

// Broad on purpose: missing a transaction is worse than sending an extra email.
// Known senders always match; others must mention money or payment words.
var SEARCH =
  '-in:chats -in:spam -in:trash -category:promotions -category:social ' +
  '{from:uobgroup.com from:ocbc.com from:dbs.com from:posb.com.sg from:citibank.com.sg ' +
  'from:hsbc.com.sg from:sc.com from:maybank.com from:trustbank.sg from:gxs.com.sg ' +
  'from:tada.global from:grab.com from:gojek.com from:shopee.sg from:lazada.sg ' +
  'from:stripe.com from:paypal.com from:simba.sg from:coinhako.com from:apple.com ' +
  'receipt payment paid charged invoice transaction transfer refund refunded order ' +
  'SGD "S$" "US$"}';

// Optional script property ONLY: read just one bank's alerts, for a copy of this script in a
// second Google account. Nothing else in that mailbox is read. ONLY=bca: BCA (myBCA, KlikBCA)
// alerts, minus its statements and promotions.
var ONLY_SEARCH = {
  bca: '-in:chats -in:spam -in:trash {from:bca.co.id from:klikbca.com} ' +
    '-from:estatement@klikbca.com -from:informasi@klikbca.com -from:pasporbca@klikbca.com',
};

function only_() {
  var v = (PropertiesService.getScriptProperties().getProperty('ONLY') || '').trim().toLowerCase();
  if (v && !ONLY_SEARCH[v]) throw new Error('ONLY must be one of: ' + Object.keys(ONLY_SEARCH).join(', '));
  return v;
}

function search_() {
  var v = only_();
  return v ? ONLY_SEARCH[v] : SEARCH;
}

/** Run once: creates the 5-minute timer and does a first sync. */
function install() {
  props_();  // fail fast if properties are missing
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sync') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('sync').timeBased().everyMinutes(5).create();
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('CURSOR')) {
    p.setProperty('CURSOR', String(Math.floor(Date.now() / 1000) - 2 * 86400)); // start 2 days back
  }
  sync();
}

/**
 * Optional: import history. Example: startBackfill(12) imports the last 12 months,
 * a few weeks at a time, alongside the normal 5-minute sync.
 */
function startBackfill(months) {
  var now = Math.floor(Date.now() / 1000);
  var p = PropertiesService.getScriptProperties();
  p.setProperty('BACKFILL_FROM', String(now - (months || 12) * 31 * 86400));
  p.setProperty('BACKFILL_UNTIL', p.getProperty('CURSOR') || String(now));
  console.log('Backfill set: ' + new Date(Number(p.getProperty('BACKFILL_FROM')) * 1000).toISOString() +
    ' .. ' + new Date(Number(p.getProperty('BACKFILL_UNTIL')) * 1000).toISOString() + '. The next sync starts it.');
}

/**
 * Manual check: how many emails the search finds per month over the last 2 years, and
 * where the backfill is. Sends nothing.
 */
function backfillCheck() {
  var p = PropertiesService.getScriptProperties();
  var from = p.getProperty('BACKFILL_FROM');
  console.log(from ? 'Backfill running, at ' + new Date(Number(from) * 1000).toISOString() : 'No backfill running.');
  var now = new Date();
  for (var i = 23; i >= 0; i--) {
    var a = new Date(now.getFullYear(), now.getMonth() - i, 1);
    var b = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    var q = search_() + ' after:' + Math.floor(a.getTime() / 1000) + ' before:' + Math.floor(b.getTime() / 1000);
    var n = 0;
    GmailApp.search(q, 0, 100).forEach(function (t) {
      t.getMessages().forEach(function (m) { if (m.getDate() >= a && m.getDate() < b) n++; });
    });
    if (n) console.log(Utilities.formatDate(a, 'UTC', 'yyyy-MM') + ': ' + n);
  }
}

/** Imports the last 24 months. Run once from the function dropdown. */
function importTwoYears() { startBackfill(24); }

/**
 * For a one-bank copy (ONLY=bca): imports that bank's emails back to where the rest of your
 * data in the app starts, and nothing older. Run once from the function dropdown.
 */
function importFromAppStart() {
  var res = post_({ scriptVersion: SCRIPT_VERSION, scanned: 0, emails: [], askSince: true });
  if (!res || !res.since) throw new Error('The app did not say where your data starts; nothing changed.');
  var from = Math.floor(new Date(res.since).getTime() / 1000);
  var p = PropertiesService.getScriptProperties();
  var until = Number(p.getProperty('CURSOR') || Math.floor(Date.now() / 1000));
  p.setProperty('BACKFILL_FROM', String(from));
  p.setProperty('BACKFILL_UNTIL', String(until));
  console.log('Backfill set: ' + new Date(from * 1000).toISOString() + ' .. ' + new Date(until * 1000).toISOString() + '. The next sync starts it.');
}

/** Main job, run by the timer. */
function sync() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // previous run still going
  var started = Date.now();
  try {
    var p = PropertiesService.getScriptProperties();
    var cursor = Number(p.getProperty('CURSOR') || 0);
    var res = sendRange_(cursor - OVERLAP_SEC, null, started);
    if (res.ok && res.maxDate) p.setProperty('CURSOR', String(Math.max(cursor, res.maxDate)));

    // Backfill in the remaining time, oldest first, one week per step.
    var from = Number(p.getProperty('BACKFILL_FROM') || 0);
    var until = Number(p.getProperty('BACKFILL_UNTIL') || 0);
    var sentBack = 0;
    while (from && from < until && Date.now() - started < MAX_RUN_MS) {
      var to = Math.min(from + 7 * 86400, until);
      var b = sendRange_(from, to, started);
      if (!b.ok) { console.warn('Backfill paused at ' + new Date(from * 1000).toISOString() + ' (send failed; retried next run)'); break; }
      sentBack += b.sent || 0;
      from = to;
      p.setProperty('BACKFILL_FROM', String(from));
    }
    if (from) console.log('Backfill: ' + sentBack + ' emails sent, now at ' + new Date(Math.min(from, until) * 1000).toISOString());
    if (from && from >= until) {
      console.log('Backfill done.');
      p.deleteProperty('BACKFILL_FROM');
      p.deleteProperty('BACKFILL_UNTIL');
    }
  } catch (e) {
    post_({ scriptVersion: SCRIPT_VERSION, scanned: 0, error: String(e).slice(0, 400), emails: [] });
    throw e;
  } finally {
    lock.releaseLock();
  }
}

/** Sends every matching message received in [after, before). */
function sendRange_(after, before, started) {
  var q = search_() + ' after:' + Math.floor(after) + (before ? ' before:' + Math.floor(before) : '');
  var batch = [];
  var scanned = 0;
  var maxDate = 0;
  var ok = true;
  var start = 0;
  while (Date.now() - started < MAX_RUN_MS) {
    var threads = GmailApp.search(q, start, 50);
    if (!threads.length) break;
    for (var i = 0; i < threads.length; i++) {
      var msgs = threads[i].getMessages();
      for (var j = 0; j < msgs.length; j++) {
        var m = msgs[j];
        var ts = Math.floor(m.getDate().getTime() / 1000);
        if (ts < after || (before && ts >= before)) continue;
        scanned++;
        batch.push(toPayload_(m, threads[i]));
        if (batch.length >= BATCH_SIZE) {
          var r = flush_(batch, scanned);
          if (!r.ok) return { ok: false, maxDate: maxDate };
          maxDate = Math.max(maxDate, r.maxDate);
          batch = [];
        }
      }
    }
    start += threads.length;
  }
  var last = flush_(batch, scanned);
  ok = last.ok;
  maxDate = Math.max(maxDate, last.maxDate);
  return { ok: ok, maxDate: maxDate, sent: scanned };
}

function toPayload_(m, thread) {
  var labels = thread.getLabels().map(function (l) { return l.getName(); });
  if (m.isInInbox()) labels.push('INBOX');
  return {
    messageId: m.getId(),
    threadId: thread.getId(),
    from: m.getFrom(),
    subject: m.getSubject() || '',
    date: m.getDate().toISOString(),
    labels: labels,
    text: (m.getPlainBody() || '').slice(0, BODY_CHARS),
  };
}

/** Posts a batch (also acts as the heartbeat). Only accepted messages advance the cursor. */
function flush_(batch, scanned) {
  var res = post_({ scriptVersion: SCRIPT_VERSION, scanned: scanned, emails: batch });
  if (!res) return { ok: false, maxDate: 0 };
  var accepted = {};
  (res.accepted || []).forEach(function (id) { accepted[id] = true; });
  labelTransactions_(batch, res.results || []);
  var maxDate = 0;
  for (var i = 0; i < batch.length; i++) {
    if (!accepted[batch[i].messageId]) return { ok: false, maxDate: maxDate }; // retry next run
    maxDate = Math.max(maxDate, Math.floor(new Date(batch[i].date).getTime() / 1000));
  }
  return { ok: true, maxDate: maxDate };
}

/** Adds the "Expense Tracker" label to threads the app identified as spending. */
function labelTransactions_(batch, results) {
  var isTx = {};
  results.forEach(function (r) { if (r.status === 'transaction') isTx[r.messageId] = true; });
  var done = {};
  batch.forEach(function (e) {
    if (!isTx[e.messageId] || done[e.threadId]) return;
    done[e.threadId] = true;
    try { GmailApp.getThreadById(e.threadId).addLabel(label_()); } catch (err) { console.warn('label failed: ' + err); }
  });
}

function label_() {
  return GmailApp.getUserLabelByName(LABEL_NAME) || GmailApp.createLabel(LABEL_NAME);
}

/**
 * Run once after updating the script: labels emails the app already identified
 * as spending. If it stops because of the time limit, run it again to continue.
 */
function labelPast() {
  var cfg = props_();
  var url = cfg.url.replace(/\/api\/ingest\/?$/, '/api/ingest/labels');
  var p = PropertiesService.getScriptProperties();
  var offset = Number(p.getProperty('LABEL_OFFSET') || 0);
  var started = Date.now();
  var label = label_();
  var count = 0;
  while (offset !== null && Date.now() - started < MAX_RUN_MS) {
    var resp = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + cfg.key }, payload: JSON.stringify({ offset: offset }),
    });
    if (resp.getResponseCode() !== 200) throw new Error('Expense Tracker returned ' + resp.getResponseCode());
    var body = JSON.parse(resp.getContentText());
    for (var i = 0; i < body.threads.length; i++) {
      if (Date.now() - started > MAX_RUN_MS) break;
      try { GmailApp.getThreadById(body.threads[i]).addLabel(label); count++; } catch (err) { /* thread deleted */ }
    }
    offset = body.next;
    p.setProperty('LABEL_OFFSET', String(offset === null ? 0 : offset));
  }
  console.log(offset === null ? 'Done: labelled ' + count + ' threads.' : 'Labelled ' + count + ' threads so far. Run labelPast again to continue.');
}

function post_(payload) {
  var cfg = props_();
  payload.source = only_() || 'main';
  var resp = UrlFetchApp.fetch(cfg.url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + cfg.key },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  var code = resp.getResponseCode();
  if (code !== 200) {
    console.warn('Expense Tracker returned ' + code + ': ' + resp.getContentText().slice(0, 200));
    return null;
  }
  return JSON.parse(resp.getContentText());
}

function props_() {
  var p = PropertiesService.getScriptProperties();
  var url = p.getProperty('INGEST_URL');
  var key = p.getProperty('INGEST_KEY');
  if (!url || !key) throw new Error('Set INGEST_URL and INGEST_KEY in Project Settings → Script properties.');
  return { url: url, key: key };
}

/** Manual check: sends nothing, just lists what would be scanned (default: the last day). */
function dryRun(days) {
  var q = search_() + ' newer_than:' + (days || 1) + 'd';
  var threads = GmailApp.search(q, 0, 50);
  threads.forEach(function (t) {
    t.getMessages().forEach(function (m) { console.log(m.getDate() + ' | ' + m.getFrom() + ' | ' + m.getSubject()); });
  });
  console.log(threads.length + ' threads');
}

/** dryRun over the last 2 years (sends nothing). */
function dryRunTwoYears() { dryRun(730); }
