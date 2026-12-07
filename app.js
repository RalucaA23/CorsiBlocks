// Study flow (main app): language → consent → questionnaire → instructions → practice → test → end,
// plus sending the data. Participant-facing texts live in texts.js (Romanian and English); everything
// else is English.
(function () {
  "use strict";
  const cfg = window.CORSI_CONFIG;
  const E = window.CorsiEngine;
  const TEXTS = window.CORSI_TEXTS;
  const $ = (id) => document.getElementById(id);

  const KEY_QUEUE = "corsi_unsent";
  const KEY_COMPLETED = "corsi_completed";
  // Game types: tick any number, or none (= doesn't play); one 0/1 column each.
  // Strategy includes MOBA; simulation includes sports and racing.
  const GAME_TYPES = ["game_action", "game_adventure", "game_rpg", "game_strategy", "game_sim_sports",
    "game_puzzle_casual", "game_other"];

  const S = {
    id: makeId(),
    testMode: new URLSearchParams(location.search).get("test") === "1",
    lang: "ro",       // chosen on the first screen: "ro" or "en"
    startDate: new Date(),
    startT: performance.now(),
    answers: null,
    trials: [],        // every trial (practice + test), full records; only test trials are sent
    results: [],       // main test only: {length, correct}
    practiceRepeated: 0,
    replays: [],       // optional extra rounds after the main run ("replays" tab)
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

  // ---------- 0. Language ----------

  const t = (key) => TEXTS[S.lang][key];

  // Fills every element marked with data-t / data-t-placeholder from texts.js in the chosen language.
  function applyTexts(lang) {
    S.lang = lang;
    document.documentElement.lang = lang;
    document.title = t("title");
    document.querySelectorAll("[data-t]").forEach((el) => { el.innerHTML = t(el.dataset.t); });
    document.querySelectorAll("[data-t-placeholder]").forEach((el) => { el.placeholder = t(el.dataset.tPlaceholder); });
  }

  function initLanguage() {
    $("b-lang-ro").addEventListener("click", () => { applyTexts("ro"); show("screen-consent"); });
    $("b-lang-en").addEventListener("click", () => { applyTexts("en"); show("screen-consent"); });
  }

  // ---------- 1. Consent ----------

  function initConsent() {
    if (S.testMode) { $("test-banner").hidden = false; document.body.classList.add("test"); }
    if (!S.testMode && readLS(KEY_COMPLETED, null)) $("repeat-notice").hidden = false;
    $("b-agree").addEventListener("click", () => {
      if (!$("c-adult").checked) return void ($("e-consent").textContent = t("err_adult"));
      if (!$("c-consent").checked) return void ($("e-consent").textContent = t("err_agree"));
      show("screen-questionnaire");
    });
  }

  // ---------- 2. Questionnaire ----------

  function initQuestionnaire() {
    const boxes = Array.from(document.querySelectorAll("#q-games input"));

    $("questionnaire").addEventListener("submit", (e) => {
      e.preventDefault();
      const fail = (msg) => { $("e-questionnaire").textContent = msg; };
      const age = parseNumber($("q-age").value);
      const gender = (document.querySelector("input[name=gender]:checked") || {}).value;
      const hours = parseNumber($("q-hours").value);
      const chosen = boxes.filter((b) => b.checked).map((b) => b.value);
      const device = (document.querySelector("input[name=device]:checked") || {}).value;

      if (!Number.isInteger(age) || age < 18 || age > 99) return fail(t("err_age"));
      if (!gender) return fail(t("err_gender"));
      if (isNaN(hours) || hours > 100) return fail(t("err_hours"));
      // Nothing ticked means "doesn't play", so it can't go with an hour or more per week
      // (under 1 h/week counts as a non-player anyway). Genres with 0 h are allowed: occasional players.
      if (hours >= 1 && !chosen.length) return fail(t("err_games"));
      if (!device) return fail(t("err_device"));

      // One 0/1 column per genre; none ticked = doesn't play (all seven 0).
      const games = {};
      GAME_TYPES.forEach((g) => { games[g] = chosen.includes(g) ? 1 : 0; });
      S.answers = Object.assign({ age, gender, gaming_hours_week: hours }, games, { device_reported: device });
      fail("");
      show("screen-instructions");
    });
  }

  // ---------- 3–4. Task ----------

  function ensureTask() {
    if (!task) task = new E.CorsiTask({ board: $("board"), status: $("status"), done: $("b-done") }, cfg,
      { watch: t("watch"), cue: t("cue") });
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
    $("phase-label").textContent = t("practice_label");
    await countdown();
    for (let i = 0; i < sequences.length; i++) {
      const r = await run("practice", sequences[i], i + 1);
      task.setStatus(r.correct ? t("correct") : t("wrong"), r.correct ? "correct" : "wrong");
      await wait(cfg.interTrialMs);
      task.setStatus("");
    }
    $("b-repeat-practice").hidden = S.practiceRepeated >= 1;
    show("screen-after-practice");
  }

  // Apps Script needs a few extra seconds when it hasn't run for a while ("cold start"). A light
  // request (no data) when the task starts wakes it up, so sending at the end is faster.
  function warmUp() {
    if (cfg.endpoint) fetch(cfg.endpoint, { method: "GET" }).catch(() => {});
  }

  async function mainTest() {
    warmUp();
    show("screen-task");
    ensureTask();
    $("phase-label").textContent = "";
    await countdown();
    let step = E.nextStep(S.results, cfg);
    while (step) {
      const sequence = cfg.sequences[step.length][step.attempt - 1];
      const r = await run("forward", sequence, step.attempt);
      S.results.push({ length: step.length, correct: r.correct === 1 });
      step = E.nextStep(S.results, cfg);
      if (step) { task.setStatus(t("next_sequence")); await wait(cfg.interTrialMs); task.setStatus(""); }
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
        duration_s: Math.round((performance.now() - S.startT) / 1000),
        language: S.lang                     // language chosen on the first screen: ro / en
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

  // Contact address, assembled here from pieces so it never appears whole in the page or in the
  // repository (simple address scrapers read the page text). Shown as a link that opens an e-mail
  // with the subject (and, for deletion, the participant's code) already filled in.
  function contactLink(subject, body) {
    const address = ["raluca.axon", ["s", "utm", "ro"].join(".")].join("@");
    const a = document.createElement("a");
    a.href = "mailto:" + address + "?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
    a.textContent = address;
    return a;
  }

  function fillContacts() {
    $("contact-delete").replaceChildren(contactLink(t("mail_delete_subject"), t("mail_delete_body") + S.id));
    $("contact-failure").replaceChildren(contactLink(t("mail_failure_subject"), t("mail_failure_body") + S.id));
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
    fillContacts();
    show("screen-end");
    sendNow();
  }

  async function sendNow() {
    $("end-status").textContent = t("sending");
    $("end-error").hidden = true;
    try {
      await send(S.payload);
      removeFromQueue(S.id);
      $("end-status").textContent = t("sent");
      $("replay-offer").hidden = false; // replays only once the main run is safely stored
    } catch (e) {
      $("end-status").textContent = cfg.endpoint
        ? t("send_failed")
        : t("not_configured");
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
        signal: ctrl.signal,
        keepalive: true // finishes even if the page is closed meanwhile
      });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error || "invalid-response");
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- 6. Optional replays ----------
  // Exploratory: after the main run has been sent, participants may play more rounds. Replays use
  // random sequences (so practice isn't confounded with learning the fixed ones) and show ✓/✗ after
  // each trial. Each round is one row in the "replays" tab, linked by participant_id; the main
  // measure (participants / trials) is never changed.
  async function replay() {
    const runNo = S.replays.length + 2; // the main run is round 1
    const startDate = new Date();
    const startT = performance.now();
    const exitsAtStart = E.pageExits;
    show("screen-task");
    ensureTask();
    $("phase-label").textContent = t("round_label").replace("{n}", runNo);
    await countdown();
    const results = [];
    const records = [];
    let step = E.nextStep(results, cfg);
    while (step) {
      const r = await task.runTrial(E.randomSequence(step.length, cfg.blocks.length), false);
      records.push(r);
      results.push({ length: step.length, correct: r.correct === 1 });
      task.setStatus(r.correct ? t("correct") : t("wrong"), r.correct ? "correct" : "wrong");
      await wait(cfg.interTrialMs);
      task.setStatus("");
      step = E.nextStep(results, cfg);
    }
    $("phase-label").textContent = "";
    const sc = E.score(results);
    const rts = records.filter((r) => r.correct === 1 && r.first_tap_rt_ms !== "").map((r) => r.first_tap_rt_ms);
    const row = {
      id: S.id + "-R" + runNo,
      participant_id: S.id,
      run_no: runNo,
      start_time: startDate.toISOString(),
      duration_s: Math.round((performance.now() - startT) / 1000),
      span: sc.span,
      total_correct: sc.total_correct,
      mean_first_tap_rt_ms: rts.length ? Math.round(rts.reduce((a, b) => a + b, 0) / rts.length) : "",
      page_exits: E.pageExits - exitsAtStart,
      presentation_deviation_max_ms: records.reduce((m, r) => Math.max(m, r.presentation_deviation_ms || 0), 0),
      app_version: cfg.version,
      test_mode: S.testMode ? 1 : 0
    };
    S.replays.push(row);

    const item = document.createElement("li");
    item.textContent = t("replay_result").replace("{n}", runNo).replace("{span}", sc.span);
    $("replay-list").appendChild(item);
    show("screen-end");
    $("replay-offer").scrollIntoView({ block: "center" });
    try {
      await send({ token: cfg.token, kind: "replay", replay: row, trials: [] });
      item.textContent += " (" + t("replay_saved") + ")";
    } catch (e) {
      item.textContent += " (" + t("replay_not_saved") + ")";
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

  applyTexts("ro"); // test banner before a language is chosen; replaced on the choice
  initLanguage();
  initConsent();
  initQuestionnaire();
  $("b-practice").addEventListener("click", () => practice(cfg.practice));
  $("b-repeat-practice").addEventListener("click", () => { S.practiceRepeated++; practice(cfg.practiceRepeat); });
  $("b-start-test").addEventListener("click", () => mainTest());
  $("b-retry").addEventListener("click", () => sendNow());
  $("b-download").addEventListener("click", download);
  $("b-replay").addEventListener("click", () => replay());
  flushQueue();

  const params = new URLSearchParams(location.search);
  const presetLang = params.get("lang");

  // Test mode only: ?test=1&start=practice (instructions screen) or &start=test (start-test screen)
  // skips language, consent and questionnaire; questionnaire columns are left empty.
  // &lang=en picks English for these shortcuts (default Romanian).
  const startAt = params.get("start");
  if (S.testMode && (startAt === "practice" || startAt === "test")) {
    applyTexts(presetLang === "en" ? "en" : "ro");
    S.answers = { age: "", gender: "", gaming_hours_week: "" };
    GAME_TYPES.forEach((g) => { S.answers[g] = ""; });
    S.answers.device_reported = "";
    show(startAt === "practice" ? "screen-instructions" : "screen-after-practice");
  } else if (presetLang === "ro" || presetLang === "en") {
    // A link with ?lang=ro or ?lang=en skips the language screen (e.g. a link shared in one language).
    applyTexts(presetLang);
    show("screen-consent");
  }

  // Handle for checking from the browser console.
  window.CorsiApp = { S, participantRecord };
})();
