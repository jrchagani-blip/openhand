/**
 * exercises.js – the four exercises, the rep counter, and scoring.
 *
 * Every frame main.js hands an exercise a "frame" object:
 *   {
 *     percents:       { thumb, index, middle, ring, pinky }  0–100 open %
 *     spreadPercent:  0–100 (0 = fingers together, 100 = spread wide)
 *     thumbDistances: { index, middle, ring, pinky } thumb tip to fingertip now (÷ palm, 2D)
 *     thumbRest:      { index, middle, ring, pinky } the same distances with the hand
 *                     open and spread, from calibration
 *   }
 * and the exercise says whether a rep was just completed and what hint to show.
 */

import { FINGERS } from "./angles.js";

/* ---------- thresholds (tune these if reps count too easily / too hard) ---------- */

export const FIST_CLOSED = 25;     // average open % below this = "closed"
export const FIST_OPEN = 75;       // average open % above this = "open"
export const SPREAD_TOGETHER = 25; // spread % below this = fingers together
export const SPREAD_WIDE = 75;     // spread % above this = spread wide
export const LIFT_BENT = 40;       // target finger open % below this = bent
export const LIFT_STRAIGHT = 60;   // target finger open % above this = straight again
export const LIFT_OTHERS_OPEN = 50;// the other three fingers must stay above this
// Thumb Opposition works on the thumb-to-fingertip distance as a FRACTION of
// that finger's resting distance (measured with the hand open and spread
// during calibration). 1.0 = as far as at rest, 0 = tips on top of each other.
export const TOUCH_ON = 0.35;      // below 35 % of resting distance = touching
export const TOUCH_OFF = 0.55;     // back above 55 % = released (hysteresis)

/**
 * Range of motion is measured between the 5th and 95th percentile of the
 * readings, not the absolute lowest and highest. One glitchy frame (or one
 * accidental fist in the middle of a spread exercise) would otherwise set the
 * range for the whole session. RANGE_LOW/HIGH are percentiles (0–100).
 */
export const RANGE_LOW = 5;
export const RANGE_HIGH = 95;

/**
 * Thumb-to-fingertip distance right now as a fraction of the resting
 * distance, for each of the four fingers. 1.0 = at rest, 0.3 = 30 % of the
 * way, i.e. nearly touching. Guards against a missing or zero rest value.
 */
export function thumbRatios(frame) {
  const out = {};
  for (const f of ["index", "middle", "ring", "pinky"]) {
    const rest = frame.thumbRest && frame.thumbRest[f] > 0 ? frame.thumbRest[f] : 1;
    out[f] = frame.thumbDistances[f] / rest;
  }
  return out;
}

/**
 * How close the thumb tip is to a fingertip, as 0–100 %.
 * 100 = touching, 0 = at the resting distance (or further).
 */
export function thumbCloseness(ratio) {
  return Math.max(0, Math.min(100, (1 - ratio) * 100));
}

/**
 * Counts reps using two thresholds ("hysteresis") so a value that wobbles
 * around one line can't rack up fake reps.
 *
 * With restIsHigh = true (Full Fist): rest = value above `high`, active = value
 * below `low`. A rep is: rest → active → back to rest.
 *
 * With restIsHigh = false (Finger Spread): rest = value below `low`, active =
 * value above `high`. Same idea, flipped.
 *
 *   value
 *   100 ┤ ─────rest─────╮                     ╭──rest──  ← crosses `high`: rep done
 *       │                ╲                   ╱
 *    75 ┤·················╲·················╱··········  high
 *       │                  ╲               ╱
 *    25 ┤···················╲·············╱············  low
 *       │                    ╰───active──╯              ← crossed `low`: armed
 *     0 ┼──────────────────────────────────────────→ time
 */
export class RepCounter {
  constructor({ low, high, restIsHigh }) {
    this.low = low;
    this.high = high;
    this.restIsHigh = restIsHigh;
    this.reset();
  }

  reset() {
    this.phase = "rest";
    this.reps = 0;
  }

  /** Feed the newest value. Returns true on the frame a rep completes. */
  update(value) {
    const atRest = this.restIsHigh ? value > this.high : value < this.low;
    const atActive = this.restIsHigh ? value < this.low : value > this.high;

    if (this.phase === "rest" && atActive) {
      this.phase = "active";
    } else if (this.phase === "active" && atRest) {
      this.phase = "rest";
      this.reps += 1;
      return true;
    }
    return false;
  }
}

const FOUR_FINGERS = ["index", "middle", "ring", "pinky"];

function average(values) {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function capitalize(word) {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/* ---------- the exercise definitions ---------- */

/**
 * Every exercise has, besides its rep logic:
 *   rangeTitle  – what its "range of motion" numbers mean, for the results card
 *   rangeKeys   – the named values it tracks (one chart line / table row each)
 *   rangeValues(state, frame) – this frame's 0–100 reading for each key
 * The session keeps every reading and reports the 5th–95th percentile spread
 * of each one as that key's range of motion.
 */
export const EXERCISES = [
  {
    id: "fullFist",
    name: "Full Fist",
    short: "Close into a fist, then open all the way.",
    instruction: "Hold your hand up, palm facing the camera. Squeeze into a full fist, then open your fingers all the way. That's one rep.",
    defaultReps: 10,
    rangeTitle: "Bend range per finger",
    rangeKeys: FINGERS,
    rangeValues(state, frame) {
      return { ...frame.percents }; // all five fingers, open %
    },
    createState() {
      return { counter: new RepCounter({ low: FIST_CLOSED, high: FIST_OPEN, restIsHigh: true }) };
    },
    update(state, frame) {
      // Average the four fingers (the thumb moves less, so it would blur the signal).
      const metric = average(FOUR_FINGERS.map((f) => frame.percents[f]));
      const repCompleted = state.counter.update(metric);
      const hint = state.counter.phase === "rest" ? "Squeeze into a fist" : "Now open all the way";
      return { repCompleted, hint, detail: `Hand ${metric.toFixed(0)} % open`, metric };
    },
  },

  {
    id: "fingerSpread",
    name: "Finger Spread",
    short: "Fingers together, then spread them wide.",
    instruction: "Keep your hand open. Start with your fingers touching each other, spread them as wide as you can, then bring them back together. That's one rep.",
    defaultReps: 10,
    rangeTitle: "Spread range",
    rangeKeys: ["spread"],
    rangeValues(state, frame) {
      return { spread: frame.spreadPercent }; // how far apart the fingers got
    },
    createState() {
      return { counter: new RepCounter({ low: SPREAD_TOGETHER, high: SPREAD_WIDE, restIsHigh: false }) };
    },
    update(state, frame) {
      const metric = frame.spreadPercent;
      const repCompleted = state.counter.update(metric);
      const hint = state.counter.phase === "rest" ? "Spread your fingers wide" : "Now bring them back together";
      return { repCompleted, hint, detail: `Spread ${metric.toFixed(0)} %`, metric };
    },
  },

  {
    id: "thumbOpposition",
    name: "Thumb Opposition",
    short: "Touch your thumb to each fingertip in turn.",
    instruction: "Touch the tip of your thumb to your index fingertip, then middle, ring and pinky. Lift the thumb off between touches. All four touches is one rep.",
    defaultReps: 5,
    rangeTitle: "Thumb reach per fingertip",
    rangeKeys: FOUR_FINGERS,
    rangeValues(state, frame) {
      // How close the thumb got to each fingertip, 0 (at rest) to 100 (touching).
      const ratios = thumbRatios(frame);
      const out = {};
      for (const f of FOUR_FINGERS) out[f] = thumbCloseness(ratios[f]);
      return out;
    },
    createState() {
      return {
        targetIndex: 0,      // which finger is due next
        held: null,          // the fingertip the thumb is on right now, or null
        lastCounted: null,   // the finger most recently counted, for the hint
      };
    },
    /**
     * Each frame we work out which fingertip the thumb is NEAREST to (relative
     * to each one's resting distance) and treat that as the finger being
     * touched once it is within TOUCH_ON. A touch on the target counts the
     * moment it happens. The held finger is released either by lifting clear
     * (above TOUCH_OFF) or by landing on a different fingertip, so sliding
     * straight from index to middle works even though those tips are close
     * together and the index never gets "far away".
     */
    update(state, frame) {
      const ratios = thumbRatios(frame);
      const target = FOUR_FINGERS[state.targetIndex];
      const nearest = FOUR_FINGERS.reduce((best, f) => (ratios[f] < ratios[best] ? f : best));
      let repCompleted = false;

      // 1. Release the held finger if the thumb lifted off it, or moved onto another tip.
      if (state.held !== null) {
        const liftedOff = ratios[state.held] > TOUCH_OFF;
        const movedToOther = nearest !== state.held && ratios[nearest] < TOUCH_ON;
        if (liftedOff || movedToOther) state.held = null;
      }

      // 2. Nothing held and the nearest tip is close enough: that's a new touch.
      if (state.held === null && ratios[nearest] < TOUCH_ON) {
        state.held = nearest;
        if (nearest === target) {
          state.lastCounted = nearest;
          state.targetIndex += 1;
          if (state.targetIndex >= FOUR_FINGERS.length) {
            state.targetIndex = 0;
            repCompleted = true;
          }
        }
      }

      // 3. Tell the user what to do next.
      const nextTarget = FOUR_FINGERS[state.targetIndex];
      let hint;
      if (state.held === null) hint = `Touch thumb to your ${nextTarget} fingertip`;
      else if (state.held === state.lastCounted) hint = `Got ${state.held} – now ${nextTarget}`;
      else hint = `Touching ${state.held}, but ${nextTarget} is next`;

      // Live readout for tuning, e.g.
      // "Nearest: middle · Index ✓ 26 %   Middle ● 31 %   Ring ○ 90 %   Pinky ○ 100 %"
      // The % is the current distance as a share of that finger's resting distance.
      const marks = FOUR_FINGERS.map((f, i) => {
        const mark = i < state.targetIndex ? "✓" : i === state.targetIndex ? "●" : "○";
        return `${capitalize(f)} ${mark} ${(ratios[f] * 100).toFixed(0)} %`;
      }).join("   ");
      const detail = `Nearest: ${nearest} · ${marks}`;
      const metric = thumbCloseness(ratios[nextTarget]); // bar fills as the thumb nears the next target
      return { repCompleted, hint, detail, metric };
    },
  },

  {
    id: "fingerLift",
    name: "Individual Finger Lift",
    short: "Bend one finger while the others stay straight.",
    instruction: "Hold your hand open. Curl only the finger shown, then straighten it while the other fingers stay open. The target finger changes after each rep.",
    defaultReps: 8,
    rangeTitle: "Bend range while it was the target",
    rangeKeys: FOUR_FINGERS,
    rangeValues(state, frame) {
      // Only the finger currently being lifted counts, so each finger's range
      // is what it managed on its own turn.
      const target = FOUR_FINGERS[state.targetIndex];
      return { [target]: frame.percents[target] };
    },
    createState() {
      return {
        targetIndex: 0,
        counter: new RepCounter({ low: LIFT_BENT, high: LIFT_STRAIGHT, restIsHigh: true }),
      };
    },
    update(state, frame) {
      const target = FOUR_FINGERS[state.targetIndex];
      const others = FOUR_FINGERS.filter((f) => f !== target);
      const othersOpen = others.every((f) => frame.percents[f] > LIFT_OTHERS_OPEN);
      const metric = frame.percents[target];

      if (!othersOpen) {
        // Whole hand moved – doesn't count. Start the current rep over.
        state.counter.reset();
        return {
          repCompleted: false,
          hint: "Keep the other fingers open",
          detail: `Target: ${capitalize(target)} finger`,
          metric,
        };
      }

      const repCompleted = state.counter.update(metric);
      if (repCompleted) {
        state.targetIndex = (state.targetIndex + 1) % FOUR_FINGERS.length;
      }
      const shownTarget = FOUR_FINGERS[state.targetIndex];
      const hint =
        state.counter.phase === "rest"
          ? `Curl your ${shownTarget} finger`
          : `Now straighten your ${shownTarget} finger`;
      return { repCompleted, hint, detail: `Target: ${capitalize(shownTarget)} finger`, metric };
    },
  },
];

/** Look up an exercise by id. */
export function getExercise(id) {
  return EXERCISES.find((e) => e.id === id);
}

/**
 * The value below which `percent` % of the samples fall.
 * e.g. percentile([1,2,3,4,5], 50) = 3. Uses the nearest sample, no interpolation.
 */
export function percentile(samples, percent) {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.round(((sorted.length - 1) * percent) / 100);
  return sorted[index];
}

/**
 * One run of one exercise. Holds the rep count, every range reading, and
 * works out the range of motion and the final score.
 */
export class ExerciseSession {
  constructor(definition, targetReps) {
    this.def = definition;
    this.targetReps = targetReps;
    this.reps = 0;
    this.done = false;
    this.hint = definition.instruction;
    this.detail = "";
    this.metric = 0;
    this.state = definition.createState();
    this.startedAt = new Date();
    // Every reading for each range key, so we can take percentiles at the end.
    this.samples = {};
    for (const key of definition.rangeKeys) this.samples[key] = [];
  }

  /** Call once per frame while a hand is visible. Returns true if a rep just completed. */
  update(frame) {
    if (this.done) return false;

    // Record range readings first, so they belong to the target finger of
    // THIS frame (Finger Lift changes target when a rep completes).
    const values = this.def.rangeValues(this.state, frame);
    for (const key of Object.keys(values)) {
      if (this.samples[key]) this.samples[key].push(values[key]);
    }

    const result = this.def.update(this.state, frame);
    this.hint = result.hint;
    this.detail = result.detail;
    this.metric = result.metric;

    if (result.repCompleted) {
      this.reps += 1;
      if (this.reps >= this.targetReps) this.done = true;
    }
    return result.repCompleted;
  }

  /**
   * Range of motion for each range key: the 95th percentile of its readings
   * minus the 5th percentile, rounded to a whole %. A key with no readings
   * (a Finger Lift finger that never got a turn) is null.
   */
  rangeOfMotion() {
    const out = {};
    for (const key of this.def.rangeKeys) {
      const s = this.samples[key];
      out[key] = s.length === 0
        ? null
        : Math.max(0, Math.round(percentile(s, RANGE_HIGH) - percentile(s, RANGE_LOW)));
    }
    return out;
  }

  /**
   * Completion score, 0–100:
   *   half for finishing the reps (10 of 10 reps = 50 points)
   *   half for range of motion (average across this exercise's keys, 100 % = 50 points)
   */
  score() {
    const repPart = Math.min(1, this.reps / this.targetReps) * 50;
    const ranges = Object.values(this.rangeOfMotion()).filter((v) => v !== null);
    const romPart = ranges.length === 0 ? 0 : (average(ranges) / 100) * 50;
    return Math.round(repPart + romPart);
  }

  /** Plain object that gets saved to the progress history. */
  toRecord() {
    return {
      date: this.startedAt.toISOString(),
      exerciseId: this.def.id,
      exerciseName: this.def.name,
      reps: this.reps,
      targetReps: this.targetReps,
      score: this.score(),
      rangeTitle: this.def.rangeTitle,
      range: this.rangeOfMotion(), // e.g. { spread: 62 } or { thumb: 40, index: 90, ... }
    };
  }
}

/** Convenience: start a session for the exercise with this id. */
export function startExercise(id, targetReps) {
  const def = getExercise(id);
  if (!def) throw new Error("Unknown exercise: " + id);
  return new ExerciseSession(def, targetReps || def.defaultReps);
}
