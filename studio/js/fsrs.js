/* ==========================================================================
   fsrs.js — FSRS-6 memory model (pure functions, no state)
   Port of the FSRS-6 algorithm from ts-fsrs (open-spaced-repetition/ts-fsrs,
   packages/fsrs/src/models/fsrs-6, commit 40d4683, 2026-11-27).
   ts-fsrs: MIT License, Copyright (c) 2026 Open Spaced Repetition.
   Default weights are the published FSRS-6 defaults, fitted on ~727M Anki
   reviews (open-spaced-repetition/srs-benchmark).

   Model: memory state = stability S (days until recall probability falls to
   90 %) and difficulty D (1-10). Forgetting curve is a power law
   R(t) = (1 + f·t/S)^(-decay), with f chosen so that R(S) = 0.9. Grades:
   1 Again (forgot), 2 Hard, 3 Good, 4 Easy.
   ========================================================================== */

export const FSRS_W = Object.freeze([
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722,
  0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425,
  0.0912, 0.0658, 0.1542
]);
const S_MIN = 0.001;
const S_MAX = 36500;

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function decayOf(w) {
  const decay = -w[20];
  const factor = Math.exp(Math.log(0.9) / decay) - 1;
  return { decay, factor };
}

/** Recall probability after t days at stability s. */
export function fsrsR(s, t, w = FSRS_W) {
  if (!(s > 0)) return 0;
  const { decay, factor } = decayOf(w);
  return Math.pow(1 + factor * Math.max(0, t) / s, decay);
}

/** Days until recall probability falls to `retention` (>= 1). */
export function fsrsInterval(s, retention = 0.9, w = FSRS_W) {
  const { decay, factor } = decayOf(w);
  return Math.max(1, Math.round((s / factor) * (Math.pow(retention, 1 / decay) - 1)));
}

function initD(g, w) { return w[4] - Math.exp((g - 1) * w[5]) + 1; }

/** Initial difficulty for a grade (used when migrating a v4 record). */
export function fsrsInitD(g, w = FSRS_W) { return clamp(initD(g, w), 1, 10); }

function nextD(d, g, w) {
  const delta = -w[6] * (g - 3);
  const next = d + delta * (10 - d) / 9;                 // linear damping
  return clamp(w[7] * initD(4, w) + (1 - w[7]) * next, 1, 10);   // mean reversion
}

function recallS(d, s, r, g, w) {
  const hard = g === 2 ? w[15] : 1;
  const easy = g === 4 ? w[16] : 1;
  return clamp(s * (1 + Math.exp(w[8]) * (11 - d) * Math.pow(s, -w[9])
    * (Math.exp((1 - r) * w[10]) - 1) * hard * easy), S_MIN, S_MAX);
}

function forgetS(d, s, r, w) {
  return clamp(w[11] * Math.pow(d, -w[12]) * (Math.pow(s + 1, w[13]) - 1)
    * Math.exp((1 - r) * w[14]), S_MIN, S_MAX);
}

function shortTermS(s, g, w) {
  const sinc = Math.pow(s, -w[19]) * Math.exp(w[17] * (g - 3 + w[18]));
  return clamp(s * (g >= 2 ? Math.max(sinc, 1) : sinc), S_MIN, S_MAX);
}

/**
 * Next memory state after a review.
 * @param {{s:number, d:number}|null} st  null = first review
 * @param {number} t   days since the previous review (< 1 → same-day review)
 * @param {1|2|3|4} g  grade
 * @returns {{s:number, d:number}}
 */
export function fsrsNext(st, t, g, w = FSRS_W) {
  if (!st || !(st.s > 0) || !(st.d >= 1)) {
    return { s: clamp(w[g - 1], S_MIN, S_MAX), d: clamp(initD(g, w), 1, 10) };
  }
  const { s, d } = st;
  let ns;
  if (t < 1) {
    ns = shortTermS(s, g, w);
  } else {
    const r = fsrsR(s, t, w);
    if (g === 1) ns = clamp(s / Math.exp(w[17] * w[18]), S_MIN, forgetS(d, s, r, w));
    else ns = recallS(d, s, r, g, w);
  }
  return { s: ns, d: nextD(d, g, w) };
}
