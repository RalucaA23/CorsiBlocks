/**
 * Receives data from the Corsi app and writes it to the spreadsheet this script is bound to.
 * Study (index.html): "participants" (one row per person) and "trials" (one row per trial).
 * Demo (demo.html):   "demo_sessions" (one row per run) and "demo_trials" (one row per trial),
 *                     kept apart so demo runs never mix with the study data.
 *
 * @OnlyCurrentDoc  (the script asks for access to this spreadsheet only, not to all of them)
 */
const VERSION = 2; // 2: demo runs accepted (separate tabs)
const TOKEN = "cb-7f3k9q2m"; // same as `token` in config.js
const TABS = {
  study: { sessions: "participants", trials: "trials", key: "participant" },
  demo: { sessions: "demo_sessions", trials: "demo_trials", key: "session" }
};

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.token !== TOKEN) return reply({ ok: false, error: "token" });
    const tabs = data.kind === "demo" ? TABS.demo : TABS.study;
    // The study sends `participant`, the demo `session`: a payload of one kind can't land in the other's tabs.
    const s = data[tabs.key];
    if (!s || !s.id || !Array.isArray(data.trials)) return reply({ ok: false, error: "format" });

    lock.waitLock(20000);
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sessions = sheet(ss, tabs.sessions);
    // A resend (the earlier reply got lost): don't write the same session twice.
    if (idExists(sessions, s.id)) return reply({ ok: true, duplicate: true });

    appendRows(sheet(ss, tabs.trials), data.trials);
    appendRows(sessions, [s]);
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// Quick check that the web app is deployed (and which script version runs): open its URL in a browser.
function doGet() {
  return reply({ ok: true, version: VERSION, message: "Corsi: the web app is running." });
}

function sheet(ss, name) {
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function idExists(sh, id) {
  if (sh.getLastRow() < 2) return false;
  return sh.getRange(2, 1, sh.getLastRow() - 1, 1)
    .createTextFinder(id).matchEntireCell(true).findNext() !== null;
}

// Columns come from the object keys; a new key (e.g. from a newer app version)
// adds a new column on the right without breaking the existing data.
function appendRows(sh, objects) {
  if (!objects.length) return;
  let header = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
  const added = [];
  objects.forEach(function (o) {
    Object.keys(o).forEach(function (k) {
      if (header.indexOf(k) < 0 && added.indexOf(k) < 0) added.push(k);
    });
  });
  if (added.length) {
    sh.getRange(1, header.length + 1, 1, added.length).setValues([added]);
    header = header.concat(added);
    sh.setFrozenRows(1);
  }
  const rows = objects.map(function (o) {
    return header.map(function (k) { return o[k] === undefined || o[k] === null ? "" : o[k]; });
  });
  const r = sh.getLastRow() + 1;
  // Text columns stay text ("3-7-1" must not become a date, "640;512" not a number);
  // numbers stay numbers.
  header.forEach(function (k, c) {
    const isText = objects.some(function (o) { return typeof o[k] === "string" && o[k] !== ""; });
    if (isText) sh.getRange(r, c + 1, rows.length, 1).setNumberFormat("@");
  });
  sh.getRange(r, 1, rows.length, header.length).setValues(rows);
}

function reply(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
