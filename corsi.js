// Corsi task: pure functions (checking, test rule, scoring) + the presentation/response engine.
(function () {
  "use strict";

  // Participant-facing cues (default Romanian; the main app passes its chosen language).
  // RTs are measured from the moment the response cue appears.
  const RESPONSE_CUE = "Reprodu secvența!";
  const WATCH_CUE = "Urmărește…";

  // ---------- Pure functions ----------

  // backward = true for backward Corsi (the response must be the sequence in reverse order).
  function isCorrect(presented, response, backward) {
    const target = backward ? presented.slice().reverse() : presented;
    return response.length === target.length && target.every((b, i) => response[i] === b);
  }

  // results: [{length, correct}] from the main test, in the order given.
  // Returns {length, attempt} for the next trial, or null when the test stops.
  // Rule: every trial at a length is given; continue if at least one of them is correct.
  function nextStep(results, cfg) {
    if (!results.length) return { length: cfg.startLength, attempt: 1 };
    const last = results[results.length - 1];
    const atLength = results.filter((r) => r.length === last.length);
    if (atLength.length < cfg.trialsPerLength) {
      return { length: last.length, attempt: atLength.length + 1 };
    }
    if (!atLength.some((r) => r.correct)) return null;
    if (last.length >= cfg.maxLength) return null;
    return { length: last.length + 1, attempt: 1 };
  }

  // A random sequence of `length` distinct blocks out of 1..nBlocks (demo and replays; the main
  // test uses the fixed standardized sequences).
  function randomSequence(length, nBlocks) {
    const blocks = Array.from({ length: nBlocks }, (_, i) => i + 1);
    for (let i = blocks.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
    }
    return blocks.slice(0, length);
  }

  // Span = longest sequence reproduced correctly at least once (0 if none).
  // Total Score (Kessels et al., 2000) = total correct sequences × span.
  function score(results) {
    const correct = results.filter((r) => r.correct);
    const span = correct.length ? Math.max(...correct.map((r) => r.length)) : 0;
    return {
      span: span,
      total_correct: correct.length,
      total_score: span * correct.length,
      n_trials: results.length
    };
  }

  // ---------- Time and frames ----------

  const frame = () => new Promise((r) => requestAnimationFrame(r));
  // Wait until the frame at which (almost) ms have passed since t0 (tolerance: half a frame).
  async function until(t0, ms) {
    let t;
    do { t = await frame(); } while (t - t0 < ms - 8);
    return t;
  }

  // Times the participant left the page (tab hidden, app minimised).
  let pageExits = 0;
  document.addEventListener("visibilitychange", () => { if (document.hidden) pageExits++; });

  // Safety net against Safari's double-tap zoom on the task screen. Every tap on the task screen
  // counts as a possible first tap; any second tap within 350 ms is cancelled, except on an enabled
  // button (its click must fire). Cancelling is safe on the blocks: responses are recorded on
  // pointerdown, which has already happened when the tap ends.
  let lastTouchEnd = -1e9;
  document.addEventListener("touchend", (e) => {
    const t = e.target;
    if (!t.closest || !t.closest(".task")) return;
    const quick = e.timeStamp - lastTouchEnd < 350;
    lastTouchEnd = e.timeStamp;
    const button = t.closest("button");
    if (quick && !(button && !button.disabled)) e.preventDefault();
  }, { passive: false });

  // Page zoom is switched off only while the task screen is shown (Safari also double-tap zooms
  // when the page may scale); intro and results pages keep normal zoom for anyone who needs it.
  const viewport = document.querySelector('meta[name="viewport"]');
  const viewportDefault = viewport ? viewport.content : "";
  function lockZoom(on) {
    if (viewport) viewport.content = on ? viewportDefault + ", maximum-scale=1, user-scalable=no" : viewportDefault;
  }

  // Log of the real presentation durations (for checking; not sent).
  const timingLog = [];

  // ---------- Engine ----------

  class CorsiTask {
    constructor(ui, cfg, labels) {
      this.ui = ui; // {board, status, done}
      this.cfg = cfg;
      this.labels = Object.assign({ watch: WATCH_CUE, cue: RESPONSE_CUE }, labels || {});
      this.blocks = this._draw();
      this._listening = null;
      ui.board.addEventListener("pointerdown", (e) => this._onPointerDown(e));
      ui.board.addEventListener("contextmenu", (e) => e.preventDefault());
      ui.done.addEventListener("click", (e) => this._onDone(e));
    }

    _draw() {
      const { board } = this.ui;
      board.innerHTML = "";
      const blocks = this.cfg.blocks.map((_, i) => {
        const el = document.createElement("div");
        el.className = "block";
        el.dataset.nr = String(i + 1);
        board.appendChild(el);
        return el;
      });
      this.blocks = blocks;
      this._layout();
      window.addEventListener("resize", () => this._layout());
      return blocks;
    }

    // Blocks are placed in percent of the board, so the layout scales to any screen while keeping
    // the board's proportions (CSS sizes the board from --board-ratio). On a portrait screen the
    // board (wider than tall) is rotated 90° clockwise, so the blocks come out bigger; a rotation
    // keeps every distance between blocks, and block numbers and sequences don't change.
    _layout() {
      const { width: W, height: H, blockSize: S } = this.cfg.board;
      const rotated = this.cfg.rotateOnPortrait !== false && window.innerHeight > window.innerWidth;
      const bw = rotated ? H : W;
      const bh = rotated ? W : H;
      this.rotated = rotated;
      this.ui.board.style.setProperty("--board-ratio", String(bw / bh));
      this.cfg.blocks.forEach(([x, y], i) => {
        const [px, py] = rotated ? [H - S - y, x] : [x, y]; // top-left corner after rotation
        const el = this.blocks[i];
        el.style.left = (px / bw) * 100 + "%";
        el.style.top = (py / bh) * 100 + "%";
        el.style.width = (S / bw) * 100 + "%";
        el.style.height = (S / bh) * 100 + "%";
      });
    }

    // Size of a block on screen (CSS px) and whether the board is rotated: recorded with the data.
    layoutInfo() {
      return { block_px: Math.round(this.blocks[0].getBoundingClientRect().width), board_rotated: this.rotated ? 1 : 0 };
    }

    setStatus(text, cls) {
      this.ui.status.textContent = text;
      this.ui.status.className = "status" + (cls ? " " + cls : "");
    }

    // Returns the largest deviation (ms) of the real lit/gap durations from the configured ones.
    async _present(sequence) {
      const c = this.cfg;
      let deviation = 0;
      this.setStatus(this.labels.watch);
      const start = await frame();
      await until(start, c.preDelayMs);
      let prevOff = null;
      for (let i = 0; i < sequence.length; i++) {
        const el = this.blocks[sequence[i] - 1];
        el.classList.add("lit");
        const on = await frame();
        if (prevOff !== null) {
          const gap = on - prevOff;
          deviation = Math.max(deviation, Math.abs(gap - c.gapMs));
          timingLog.push({ gap_ms: Math.round(gap) });
        }
        await until(on, c.litMs);
        el.classList.remove("lit");
        const off = await frame();
        deviation = Math.max(deviation, Math.abs(off - on - c.litMs));
        timingLog.push({ block: sequence[i], lit_ms: Math.round(off - on) });
        prevOff = off;
        if (i < sequence.length - 1) await until(off, c.gapMs);
      }
      return Math.round(deviation);
    }

    // Runs one trial and returns its record (without the identifying fields).
    async runTrial(sequence, backward) {
      const exitsAtStart = pageExits;
      this.ui.done.disabled = true;
      const deviation = await this._present(sequence);

      const resp = await new Promise((resolve) => {
        const t0 = performance.now();
        this._listening = { t0, n: sequence.length, response: [], times: [], types: [], resolve, done: false, finished: false };
        this.setStatus(this.labels.cue, "now");
        this.ui.done.disabled = false;
      });

      this.ui.done.disabled = true;
      this.setStatus("");
      const correct = isCorrect(sequence, resp.response, backward);
      const interTap = resp.times.slice(1).map((t, i) => Math.round(t - resp.times[i]));
      return {
        length: sequence.length,
        sequence: sequence.join("-"),
        response: resp.response.join("-"),
        correct: correct ? 1 : 0,
        first_tap_rt_ms: resp.times.length ? Math.round(resp.times[0]) : "",
        inter_tap_ms: interTap.join(";"),
        total_rt_ms: Math.round(resp.end),
        ended_with_done: resp.done ? 1 : 0,
        input_type: majority(resp.types),
        page_exits_in_trial: pageExits - exitsAtStart,
        presentation_deviation_ms: deviation
      };
    }

    _onPointerDown(e) {
      const l = this._listening;
      const block = e.target.closest && e.target.closest(".block");
      e.preventDefault();
      if (!l || l.finished || !block) return;
      const t = eventTime(e) - l.t0;
      l.response.push(Number(block.dataset.nr));
      l.times.push(t);
      l.types.push(e.pointerType || "unknown");
      block.classList.add("tapped");
      // A second tap on the same block restarts its check mark instead of ending it early.
      clearTimeout(block._tapTimer);
      block._tapTimer = setTimeout(() => block.classList.remove("tapped"), this.cfg.tapFlashMs);
      if (l.response.length >= l.n) {
        l.finished = true;
        l.end = t;
        setTimeout(() => this._finish(), this.cfg.postResponseMs);
      }
    }

    _onDone(e) {
      const l = this._listening;
      if (!l || l.finished) return;
      l.finished = true;
      l.done = true;
      l.end = eventTime(e) - l.t0;
      this._finish();
    }

    _finish() {
      const l = this._listening;
      this._listening = null;
      l.resolve(l);
    }
  }

  // Event time, on the same clock as performance.now().
  function eventTime(e) {
    const now = performance.now();
    const ts = e && e.timeStamp;
    return ts && ts > 0 && ts <= now && now - ts < 1000 ? ts : now;
  }

  function majority(list) {
    const n = {};
    list.forEach((x) => { n[x] = (n[x] || 0) + 1; });
    return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || "";
  }

  window.CorsiEngine = {
    CorsiTask, isCorrect, nextStep, score, randomSequence, majority, timingLog, RESPONSE_CUE, lockZoom,
    get pageExits() { return pageExits; }
  };
})();
