/**
 * filter.js – smoothing for jittery numbers.
 *
 * The hand tracker gives us a slightly different angle every frame even when the
 * hand is perfectly still. If we showed those raw numbers they would flicker and
 * our rep counter could count a "rep" that never happened.
 *
 * We use the One Euro filter (Casiez, Roussel & Vogel, 2012). It is a low-pass
 * filter whose strength changes with speed:
 *   - when the value is barely moving, it smooths hard (kills jitter)
 *   - when the value moves fast, it smooths less (no visible lag)
 *
 * A simple exponential moving average (EMA) has to pick ONE strength, so you
 * either get jitter or lag. The One Euro filter gets both right with two knobs:
 *   minCutoff – smoothing when still. Lower = smoother but laggier. (Hz)
 *   beta      – how quickly smoothing relaxes as speed goes up. Higher = snappier.
 */

/**
 * Turns a cutoff frequency (Hz) and a time step (seconds) into the "alpha" used
 * by an exponential moving average. alpha near 1 means "trust the new value",
 * alpha near 0 means "mostly keep the old value".
 */
function smoothingFactor(dtSeconds, cutoffHz) {
  const r = 2 * Math.PI * cutoffHz * dtSeconds;
  return r / (r + 1);
}

/** One step of an exponential moving average. */
function lowPass(alpha, newValue, previousValue) {
  return alpha * newValue + (1 - alpha) * previousValue;
}

/** Filters ONE number over time. Make one of these per finger. */
export class OneEuroFilter {
  constructor({ minCutoff = 1.5, beta = 0.01, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff; // smoothing strength when the hand is still
    this.beta = beta;           // how much speed loosens the smoothing
    this.dCutoff = dCutoff;     // smoothing applied to the speed estimate itself
    this.reset();
  }

  /** Forget history. Call this when the hand disappears so we don't "slide" from an old value. */
  reset() {
    this.prevValue = null;
    this.prevDerivative = 0;
    this.prevTime = null;
  }

  /**
   * Feed in the newest raw value and its timestamp (milliseconds, e.g.
   * performance.now()). Returns the smoothed value.
   */
  filter(value, timestampMs) {
    // First sample: nothing to smooth against yet.
    if (this.prevValue === null) {
      this.prevValue = value;
      this.prevTime = timestampMs;
      return value;
    }

    // Time since the last sample, in seconds. Guard against zero/negative gaps.
    let dt = (timestampMs - this.prevTime) / 1000;
    if (!(dt > 0)) dt = 1 / 60;

    // Step 1: estimate how fast the value is changing (units per second),
    // and smooth that estimate a little so noise doesn't look like "speed".
    const rawDerivative = (value - this.prevValue) / dt;
    const dAlpha = smoothingFactor(dt, this.dCutoff);
    const derivative = lowPass(dAlpha, rawDerivative, this.prevDerivative);

    // Step 2: faster movement → higher cutoff → less smoothing.
    const cutoff = this.minCutoff + this.beta * Math.abs(derivative);

    // Step 3: smooth the actual value with that adaptive cutoff.
    const alpha = smoothingFactor(dt, cutoff);
    const filtered = lowPass(alpha, value, this.prevValue);

    this.prevValue = filtered;
    this.prevDerivative = derivative;
    this.prevTime = timestampMs;
    return filtered;
  }
}

/**
 * Convenience wrapper: one OneEuroFilter per named value, so we can smooth an
 * object like { thumb: 171, index: 92, ... } in a single call.
 */
export class AngleSmoother {
  constructor(names, options) {
    this.filters = {};
    for (const name of names) {
      this.filters[name] = new OneEuroFilter(options);
    }
  }

  /** Smooth every key in `values`. Keys we don't have a filter for pass through unchanged. */
  filterAll(values, timestampMs) {
    const out = {};
    for (const name of Object.keys(values)) {
      const f = this.filters[name];
      out[name] = f ? f.filter(values[name], timestampMs) : values[name];
    }
    return out;
  }

  reset() {
    for (const f of Object.values(this.filters)) f.reset();
  }
}
