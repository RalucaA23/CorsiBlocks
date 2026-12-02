// Study flow: consent → questionnaire → instructions → practice → test → end, plus sending the data.
// Participant-facing text is Romanian; everything else is English.
(function () {
  "use strict";
  const cfg = window.CORSI_CONFIG;
  const E = window.CorsiEngine;
  const $ = (id) => document.getElementById(id);

  const KEY_QUEUE = "corsi_unsent";
  const KEY_COMPLETED = "corsi_completed";
  const GAME_TYPES = ["game_action", "game_strategy", "game_moba", "game_rpg", "game_sports_racing",
    "game_puzzle_casual", "game_other", "no_games"];

  const S = {
    id: makeId(),
    testMode: new URLSearchParams(location.search).get("test") === "1",
    startDate: new Date(),
    startT: performance.now(),
    answers: null,
    trials: [],        // every trial (practice + test), full records; only test trials are sent
    results: [],       // main test only: {length, correct}
    practiceRepeated: 0,
    payload: null
  };

  let task = null;

  // ---------- Utilities ----------

  function makeId() {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const v = new Uint8Array(6);
    crypto.getRandomValues(v);
    return "P-" + Array.from(v, (x) => alphabet[x % alphabet.length]).join("");
  }

  function show(id) {
    document.querySelectorAll(".screen").forEach((s) => { s.hidden = s.id !== id; });
    E.lockZoom(id === "screen-task"); // no page zoom during the task only
    window.scrollTo(0, 0);
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  function readLS(key, fallback) {
    try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); }
    catch (e) { return fallback; }
  }
  function writeLS(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* private mode: ignore */ }
  }

  // Accepts "7", "7.5" and "7,5" (Romanian decimal comma).
  function parseNumber(text) {
    const t = String(text).trim().replace(",", ".");
    return t !== "" && /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
  }

  // ---------- 1. Consent ----------

  function initConsent() {
    if (S.testMode) { $("test-banner").hidden = false; document.body.classList.add("test"); }
    if (!S.testMode && readLS(KEY_COMPLETED, null)) $("repeat-notice").hidden = false;
    $("b-agree").addEventListener("click", () => {
      if (!$("c-adult").checked) return void ($("e-consent").textContent = "Studiul este doar pentru persoane de cel puțin 18 ani.");
      if (!$("c-consent").checked) return void ($("e-consent").textContent = "Bifează acordul pentru a continua.");
      show("screen-questionnaire");
    });
  }

  // ---------- 2. Questionnaire ----------

  function initQuestionnaire() {
    const boxes = Array.from(document.querySelectorAll("#q-games input"));
    // "nu joc" excludes every other game type, and vice versa.
    boxes.forEach((b) => b.addEventListener("change", () => {
      if (!b.checked) return;
      if (b.value === "no_games") boxes.forEach((x) => { if (x !== b) x.checked = false; });
      else $("q-no-games").checked = false;
    }));

    $("questionnaire").addEventListener("submit", (e) => {
      e.preventDefault();
      const fail = (msg) => { $("e-questionnaire").textContent = msg; };
      const age = parseNumber($("q-age").value);
      const gender = (document.querySelector("input[name=gender]:checked") || {}).value;
      const hours = parseNumber($("q-hours").value);
      const chosen = boxes.filter((b) => b.checked).map((b) => b.value);
      const device = (document.querySelector("input[name=device]:checked") || {}).value;

      if (!Number.isInteger(age) || age < 18 || age > 99) return fail("Scrie vârsta în ani (între 18 și 99).");
      if (!gender) return fail("Alege o variantă la gen.");
      if (isNaN(hours) || hours > 100) return fail("Scrie numărul de ore pe săptămână (între 0 și 100; 0 dacă nu joci).");
      if (!chosen.length) return fail("Alege cel puțin un tip de joc sau „nu joc”.");
      if (chosen.includes("no_games") && hours >= 1) return fail("Ai bifat „nu joc”, dar ai scris cel puțin o oră pe săptămână. Verifică răspunsurile.");
      if (!device) return fail("Alege dispozitivul pe care faci testul.");

      // One 0/1 column per genre; "nu joc" is not stored (it is 1 exactly when every genre is 0).
      const games = {};
      GAME_TYPES.filter((g) => g !== "no_games").forEach((g) => { games[g] = chosen.includes(g) ? 1 : 0; });
      S.answers = Object.assign({ age, gender, gaming_hours_week: hours }, games, { device_reported: device });
      fail("");
      show("screen-instructions");
    });
  }

  // ---------- 3–4. Task ----------

  function ensureTask() {
    if (!task) task = new E.CorsiTask({ board: $("board"), status: $("status"), done: $("b-done") }, cfg);
  }

  // Columns sent to the "trials" tab (test trials only; practice is summarised by practice_repeated).
  // Left out as derivable or covered at participant level: sequence (fixed: length + attempt identify it),
  // trial number (row order), ended_with_done (response shorter than the sequence), input type,
  // page exits and presentation deviation (participant-level columns), test_mode (join on id).
  const SENT_TRIAL_COLUMNS = ["id", "length", "attempt", "response", "correct",
    "first_tap_rt_ms", "total_rt_ms", "inter_tap_ms"];

  // Keeps the full record in memory (participant-level summaries use some of the extra fields).
  async function run(phase, sequence, attempt) {
    const r = await task.runTrial(sequence, false);
    const record = Object.assign({ id: S.id, phase, attempt }, r);
    S.trials.push(record);
    return record;
  }

  function sentTrials() {
    return S.trials.filter((t) => t.phase === "forward").map((t) => {
      const row = {};
      SENT_TRIAL_COLUMNS.forEach((k) => { row[k] = t[k]; });
      return row;
    });
  }

  // "Pregătește-te 3 2 1" with the board hidden; the blocks appear when it ends.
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

  async function practice(sequences) {
    show("screen-task");
    ensureTask();
    $("phase-label").textContent = "Exersare";
    await countdown();
    for (let i = 0; i < sequences.length; i++) {
      const t = await run("practice", sequences[i], i + 1);
      task.setStatus(t.correct ? "✓ Corect" : "✗ Greșit", t.correct ? "correct" : "wrong");
      await wait(cfg.interTrialMs);
      task.setStatus("");
    }
    $("b-repeat-practice").hidden = S.practiceRepeated >= 1;
    show("screen-after-practice");
  }

  async function mainTest() {
    show("screen-task");
    ensureTask();
    $("phase-label").textContent = "";
    await countdown();
    let step = E.nextStep(S.results, cfg);
    while (step) {
      const sequence = cfg.sequences[step.length][step.attempt - 1];
      const t = await run("forward", sequence, step.attempt);
      S.results.push({ length: step.length, correct: t.correct === 1 });
      step = E.nextStep(S.results, cfg);
      if (step) { task.setStatus("Următoarea secvență…"); await wait(cfg.interTrialMs); task.setStatus(""); }
    }
    finish();
  }

  // ---------- 5. End ----------

  // One row of the "participants" tab. Left out as derivable or unused (data minimisation):
  // end_time (start + duration), total_score (total_correct × span), n_trials (fixed by the span),
  // no_games, screen/window size and pixel ratio (block_px holds what matters), user agent, "completed".
  function participantRecord() {
    const sc = E.score(S.results);
    const forward = S.trials.filter((t) => t.phase === "forward");
    const correctRts = forward.filter((t) => t.correct === 1 && t.first_tap_rt_ms !== "").map((t) => t.first_tap_rt_ms);
    const layout = task.layoutInfo();
    return Object.assign(
      {
        id: S.id,
        start_time: S.startDate.toISOString(),
        duration_s: Math.round((performance.now() - S.startT) / 1000)
      },
      S.answers,
      {
        // Detected by the browser (main input is a touchscreen or a mouse/touchpad): cross-check for device_reported.
        pointer_primary: matchMedia("(pointer: coarse)").matches ? "coarse" : (matchMedia("(pointer: fine)").matches ? "fine" : "none"),
        // Measured from the participant's own taps in the test.
        input_type: E.majority(forward.map((t) => t.input_type).filter(Boolean)),
        block_px: layout.block_px,           // side of a block on screen (CSS px)
        board_rotated: layout.board_rotated, // 1 = board rotated 90° (portrait screen)
        practice_repeated: S.practiceRepeated,
        span_forward: sc.span,
        total_correct: sc.total_correct,
        mean_first_tap_rt_ms: correctRts.length ? Math.round(correctRts.reduce((a, b) => a + b, 0) / correctRts.length) : "",
        page_exits: E.pageExits,
        presentation_deviation_max_ms: forward.reduce((m, t) => Math.max(m, t.presentation_deviation_ms || 0), 0),
        completed_before: !S.testMode && readLS(KEY_COMPLETED, null) ? 1 : 0,
        app_version: cfg.version,
        test_mode: S.testMode ? 1 : 0
      }
    );
  }

  function finish() {
    const participant = participantRecord();
    S.payload = { token: cfg.token, participant, trials: sentTrials() };
    if (!S.testMode) writeLS(KEY_COMPLETED, S.id);
    const queue = readLS(KEY_QUEUE, []);
    queue.push(S.payload);
    writeLS(KEY_QUEUE, queue);

    $("end-span").textContent = participant.span_forward;
    $("end-id").textContent = S.id;
    show("screen-end");
    sendNow();
  }

  async function sendNow() {
    $("end-status").textContent = "Se trimit datele…";
    $("end-error").hidden = true;
    try {
      await send(S.payload);
      removeFromQueue(S.id);
      $("end-status").textContent = "Datele au fost trimise. Poți închide pagina.";
    } catch (e) {
      $("end-status").textContent = cfg.endpoint
        ? "Datele nu au putut fi trimise (verifică conexiunea la internet)."
        : "Trimiterea automată nu este configurată.";
      $("end-error").hidden = false;
    }
  }

  // text/plain avoids a CORS preflight, which Apps Script does not answer.
  async function send(payload) {
    if (!cfg.endpoint) throw new Error("no-endpoint");
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const r = await fetch(cfg.endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
        signal: ctrl.signal
      });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || "invalid-response");
    } finally {
      clearTimeout(timer);
    }
  }

  function removeFromQueue(id) {
    writeLS(KEY_QUEUE, readLS(KEY_QUEUE, []).filter((p) => p.participant.id !== id));
  }

  // On page load: resend anything left unsent by an earlier session.
  async function flushQueue() {
    for (const p of readLS(KEY_QUEUE, [])) {
      try { await send(p); removeFromQueue(p.participant.id); } catch (e) { return; }
    }
  }

  function download() {
    const blob = new Blob([JSON.stringify(S.payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "corsi_" + S.id + ".json";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ---------- Start ----------

  initConsent();
  initQuestionnaire();
  $("b-practice").addEventListener("click", () => practice(cfg.practice));
  $("b-repeat-practice").addEventListener("click", () => { S.practiceRepeated++; practice(cfg.practiceRepeat); });
  $("b-start-test").addEventListener("click", () => mainTest());
  $("b-retry").addEventListener("click", () => sendNow());
  $("b-download").addEventListener("click", download);
  flushQueue();

  // Test mode only: ?test=1&start=practice (instructions screen) or &start=test (start-test screen)
  // skips consent and questionnaire; questionnaire columns are left empty.
  const startAt = new URLSearchParams(location.search).get("start");
  if (S.testMode && (startAt === "practice" || startAt === "test")) {
    S.answers = { age: "", gender: "", gaming_hours_week: "" };
    GAME_TYPES.filter((g) => g !== "no_games").forEach((g) => { S.answers[g] = ""; });
    S.answers.device_reported = "";
    show(startAt === "practice" ? "screen-instructions" : "screen-after-practice");
  }

  // Handle for checking from the browser console.
  window.CorsiApp = { S, participantRecord };
})();
