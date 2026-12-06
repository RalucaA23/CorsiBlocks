// Standalone demo: only the Corsi task (same engine, look and timing as the study),
// with feedback after each trial and the results shown at the end.
// Each run is sent anonymously to the "demo_sessions" / "demo_trials" tabs of the study spreadsheet
// (kept apart from the study data). Sequences are random on each run, so practising here
// does not reveal the study's fixed sequences.
(function () {
  "use strict";
  const cfg = window.CORSI_CONFIG;
  const E = window.CorsiEngine;
  const $ = (id) => document.getElementById(id);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const SLOW_PRESENTATION_MS = 50; // presentation deviation above this = timing warning

  let task = null;
  let trials = [];
  let runNo = 0;       // runs since the page was opened ("Încă o dată" adds one)
  let payload = null;  // last run, as sent

  function show(id) {
    document.querySelectorAll(".screen").forEach((s) => { s.hidden = s.id !== id; });
    E.lockZoom(id === "screen-task"); // no page zoom during the task only
    window.scrollTo(0, 0);
  }

  function makeId() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const v = new Uint8Array(6);
    crypto.getRandomValues(v);
    return "D-" + Array.from(v, (x) => alphabet[x % alphabet.length]).join("");
  }

  // The board and the "Gata" button are hidden (but keep their place, so nothing shifts) until it ends.
  async function countdown() {
    const hide = [$("board"), $("b-done")];
    hide.forEach((el) => { el.style.visibility = "hidden"; });
    $("countdown").hidden = false;
    for (let n = cfg.countdownFrom; n >= 1; n--) {
      $("countdown-num").textContent = String(n);
      await wait(cfg.countdownStepMs);
    }
    $("countdown").hidden = true;
    hide.forEach((el) => { el.style.visibility = ""; });
  }

  // Apps Script needs a few extra seconds when it hasn't run for a while ("cold start"). A light
  // request (no data) when the task starts wakes it up, so sending at the end is faster.
  function warmUp() {
    if (cfg.endpoint) fetch(cfg.endpoint, { method: "GET" }).catch(() => {});
  }

  async function run() {
    warmUp();
    show("screen-task");
    if (!task) task = new E.CorsiTask({ board: $("board"), status: $("status"), done: $("b-done") }, cfg);
    const id = makeId();
    const startDate = new Date();
    const startT = performance.now();
    const exitsAtStart = E.pageExits;
    runNo++;
    trials = [];
    const results = [];
    await countdown();
    let step = E.nextStep(results, cfg);
    while (step) {
      $("phase-label").textContent = "Lungime " + step.length + " · încercarea " + step.attempt;
      const t = await task.runTrial(E.randomSequence(step.length, cfg.blocks.length), false);
      t.attempt = step.attempt;
      trials.push(t);
      results.push({ length: step.length, correct: t.correct === 1 });
      task.setStatus(t.correct ? "✓ Corect" : "✗ Greșit", t.correct ? "correct" : "wrong");
      await wait(cfg.interTrialMs);
      task.setStatus("");
      step = E.nextStep(results, cfg);
    }
    $("phase-label").textContent = "";
    const sc = E.score(results);
    // Build the payload while the board is still visible (block_px is measured from it).
    payload = buildPayload(id, startDate, startT, exitsAtStart, sc);
    showResults(sc);
    sendNow();
  }

  const mean = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  const correctTrials = () => trials.filter((t) => t.correct === 1);
  const meanFirstTap = () => mean(correctTrials().map((t) => t.first_tap_rt_ms).filter((x) => x !== ""));
  const meanTotal = () => mean(correctTrials().map((t) => t.total_rt_ms));

  function showResults(sc) {
    const stats = [
      ["Span", sc.span],
      ["Secvențe corecte", sc.total_correct + " din " + sc.n_trials],
      ["Total Score", sc.total_score],
      ["Prima atingere, medie (corecte)", fmtMs(meanFirstTap())],
      ["Timp total, mediu (corecte)", fmtMs(meanTotal())]
    ];
    $("stats").innerHTML = stats.map(([k, v]) =>
      '<div class="stat"><div class="stat-value">' + v + '</div><div class="stat-label">' + k + "</div></div>").join("");

    $("trials-table").querySelector("tbody").innerHTML = trials.map((t, i) =>
      "<tr class=\"" + (t.correct ? "ok" : "bad") + "\">" +
      "<td>" + (i + 1) + "</td><td>" + t.length + "</td><td>" + t.sequence + "</td>" +
      "<td>" + (t.response || "–") + "</td><td>" + (t.correct ? "✓" : "✗") + "</td>" +
      "<td>" + (t.first_tap_rt_ms === "" ? "–" : t.first_tap_rt_ms) + "</td><td>" + t.total_rt_ms + "</td>" +
      "<td>" + (t.inter_tap_ms ? t.inter_tap_ms.split(";").join(", ") : "–") + "</td></tr>").join("");

    $("timing-warning").hidden = !trials.some((t) => t.presentation_deviation_ms > SLOW_PRESENTATION_MS);
    show("screen-results");
  }

  function fmtMs(x) { return x === null ? "–" : x + " ms"; }

  // ---------- Sending (demo tabs of the study spreadsheet) ----------

  // Same trimmed set as the study, plus `sequence` (random in the demo, so it can't be derived).
  const TRIAL_COLUMNS = ["id", "length", "attempt", "sequence", "response", "correct",
    "first_tap_rt_ms", "total_rt_ms", "inter_tap_ms"];

  function buildPayload(id, startDate, startT, exitsAtStart, sc) {
    const layout = task.layoutInfo();
    const session = {
      id: id,
      start_time: startDate.toISOString(),
      duration_s: Math.round((performance.now() - startT) / 1000),
      run_no: runNo,
      pointer_primary: matchMedia("(pointer: coarse)").matches ? "coarse" : (matchMedia("(pointer: fine)").matches ? "fine" : "none"),
      input_type: E.majority(trials.map((t) => t.input_type).filter(Boolean)),
      block_px: layout.block_px,
      board_rotated: layout.board_rotated,
      span: sc.span,
      total_correct: sc.total_correct,
      mean_first_tap_rt_ms: meanFirstTap() === null ? "" : meanFirstTap(),
      page_exits: E.pageExits - exitsAtStart,
      presentation_deviation_max_ms: trials.reduce((m, t) => Math.max(m, t.presentation_deviation_ms || 0), 0),
      app_version: cfg.version
    };
    const rows = trials.map((t) => {
      const all = Object.assign({ id: id }, t);
      const r = {};
      TRIAL_COLUMNS.forEach((k) => { r[k] = all[k]; });
      return r;
    });
    // `session` (not `participant`): the script routes it to the demo tabs only.
    return { token: cfg.token, kind: "demo", session: session, trials: rows };
  }

  // text/plain avoids a CORS preflight, which Apps Script does not answer.
  async function sendNow() {
    const sent = payload;
    const status = $("save-status");
    if (!cfg.endpoint) { status.textContent = ""; return; }
    status.textContent = "Se salvează rezultatele…";
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 20000);
      const r = await fetch(cfg.endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(sent),
        signal: ctrl.signal,
        keepalive: true // finishes even if the page is closed meanwhile
      });
      clearTimeout(timer);
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || "invalid-response");
      if (sent === payload) status.textContent = "Rezultatele au fost salvate.";
    } catch (e) {
      if (sent === payload) status.textContent = "Rezultatele nu au putut fi salvate (verifică conexiunea la internet).";
    }
  }

  function downloadCsv() {
    const cols = ["trial_no", "length", "attempt", "sequence", "response", "correct",
      "first_tap_rt_ms", "inter_tap_ms", "total_rt_ms", "ended_with_done", "input_type", "presentation_deviation_ms"];
    const rows = trials.map((t, i) => cols.map((c) => (c === "trial_no" ? i + 1 : t[c])).join(","));
    const blob = new Blob([cols.join(",") + "\n" + rows.join("\n") + "\n"], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "corsi_demo_" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-") + ".csv";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  $("b-start").addEventListener("click", run);
  $("b-again").addEventListener("click", run);
  $("b-csv").addEventListener("click", downloadCsv);

  // For checking from the console.
  window.CorsiDemo = { get trials() { return trials; }, get payload() { return payload; } };
})();
