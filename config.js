// Study parameters: everything that can be tuned without touching the app logic.
window.CORSI_CONFIG = {
  version: "1.7.5", // 1.1.0: eCorsi timing (500/500 ms); 1.2.0: eCorsi look, full screen, countdown;
                    // 1.2.1: device question merged (phone_tablet / pc);
                    // 1.3.0: classic Kessels board and standardized sequences;
                    // 1.4.0: trimmed data columns; demo results saved to demo tabs;
                    // 1.5.0: board rotated 90° on portrait screens, tap margin; block_px + board_rotated;
                    // 1.5.1: "Gata" always visible, muted while unusable;
                    // 1.5.2: no double-tap zoom on the task screen (iPhone);
                    // 1.5.3: stronger double-tap guard, zoom locked during the task, versioned file links;
                    // 1.5.4: study texts (greeting, contact address, sending message);
                    // 1.5.5: contact address assembled in code; script warm-up; keepalive sending;
                    // 1.6.0: main app in Romanian or English (language screen, texts.js, language column);
                    // 1.6.1: game types optional (no "nu joc"), new game list, consent without screen size;
                    // 1.7.0: optional replays after the main run (random sequences, feedback, replays tab);
                    // 1.7.1: no "prefer not to say" gender option; ≥ 1 h/week needs a game type; check mark 500 ms;
                    // 1.7.2: shorter consent texts; 1.7.3: consent data texts shortened, no questionnaire title;
                    // 1.7.4: ?lang=ro / ?lang=en in the link skips the language screen;
                    // 1.7.5: consent page asks to use a computer if possible (device balance)

  // Google Apps Script web app URL (Deploy → Web app). Empty = data is not sent;
  // the participant is only offered a file download.
  endpoint: "https://script.google.com/macros/s/AKfycbw8eFGhhKen0DkVmCdwMvFkKh0EX5KuCEC0TTNAZbTaFQzCVa78xc_L4gkLq2dNj1QE6w/exec",
  // Must match TOKEN in apps-script/Code.gs (only filters out accidental requests).
  token: "cb-7f3k9q2m",

  // Classic Corsi board (Kessels et al., 2000), as implemented in eCorsi (Brunetti et al., 2014,
  // Supplementary Material, Appendix A): Kessels' millimetre coordinates × 4 give a 1020 × 820 area
  // with 120 × 120 blocks. Coordinates are each block's top-left corner, origin top-left.
  // Shown from the participant's side: Kessels' examiner-side coordinates rotated 180°
  // (x' = 900 − x, y' = 700 − y), as eCorsi did. Rotation keeps every distance between blocks.
  // Block numbers 1–9 (array order) are Kessels' numbers and the ones used in the data.
  board: { width: 1020, height: 820, blockSize: 120 },
  // On portrait screens (phones held upright) rotate the board 90°, so the blocks are bigger
  // (iPhone 13: ~54 px instead of ~44 px). Distances between blocks are unchanged.
  rotateOnPortrait: true,
  blocks: [
    [380, 620], [780, 580], [180, 490],
    [620, 440], [340, 360], [120, 240],
    [840, 200], [600, 80], [360, 120]
  ],

  // Timing (ms)
  preDelayMs: 1000,      // from "Urmărește" to the first block
  // Lit 500 ms, onset-to-onset 1000 ms, as in eCorsi (Brunetti, Del Gatto & Delogu, 2014).
  litMs: 500,            // how long a block stays lit
  gapMs: 500,            // pause between two blocks
  tapFlashMs: 500,       // how long the check mark shows on a tapped block (from touch-down: on phones
                         // the finger covers it at first, so 300 ms was easy to miss)
  postResponseMs: 400,   // after the last tap, before the transition
  interTrialMs: 1200,    // neutral transition between trials
  countdownFrom: 3,      // "Pregătește-te 3 2 1" before practice and before the test
  countdownStepMs: 1000,

  // Test rule
  startLength: 2,
  maxLength: 9,
  trialsPerLength: 2,

  // Practice sequences (not used in the test).
  practice: [[1, 6], [8, 3]],
  practiceRepeat: [[5, 7], [9, 4]],
  // Standardized forward sequences, the same for every participant: lengths 2–8 from
  // Kessels et al. (2000); length 9 created by Brunetti et al. (2014) on the same criteria
  // (eCorsi Appendix A). No block repeats within a sequence.
  sequences: {
    2: [[4, 7], [2, 9]],
    3: [[9, 3, 4], [6, 3, 7]],
    4: [[1, 5, 2, 8], [7, 4, 3, 9]],
    5: [[3, 1, 8, 6, 5], [9, 3, 1, 4, 7]],
    6: [[2, 8, 3, 5, 6, 4], [5, 3, 1, 2, 8, 9]],
    7: [[7, 3, 2, 9, 1, 8, 6], [4, 3, 7, 6, 2, 5, 9]],
    8: [[1, 9, 6, 3, 5, 4, 2, 8], [2, 9, 4, 6, 1, 7, 3, 5]],
    9: [[5, 3, 8, 7, 1, 2, 4, 6, 9], [4, 2, 6, 8, 1, 7, 9, 3, 5]]
  }
};
