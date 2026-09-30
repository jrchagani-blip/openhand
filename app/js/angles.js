/**
 * angles.js – the math. Turns 21 hand landmarks into finger angles and
 * "how open is this finger" percentages.
 *
 * MediaPipe numbers the landmarks like this (thumb first, then each finger
 * from the knuckle out to the tip):
 *
 *   0  wrist
 *   1  thumb CMC   2 thumb MCP   3 thumb IP    4 thumb tip
 *   5  index MCP   6 index PIP   7 index DIP   8 index tip
 *   9  middle MCP 10 middle PIP 11 middle DIP 12 middle tip
 *  13  ring MCP   14 ring PIP   15 ring DIP   16 ring tip
 *  17  pinky MCP  18 pinky PIP  19 pinky DIP  20 pinky tip
 *
 * (MCP = knuckle, PIP = middle joint, DIP = joint near the tip.
 *  The thumb has CMC at the base, MCP, then IP.)
 *
 * We do the geometry on MediaPipe's "world landmarks", which are real 3D
 * points in meters centered on the hand. The "screen landmarks" (0–1 fractions
 * of the video frame) are only used for drawing.
 */

export const LM = {
  WRIST: 0,
  THUMB_CMC: 1, THUMB_MCP: 2, THUMB_IP: 3, THUMB_TIP: 4,
  INDEX_MCP: 5, INDEX_PIP: 6, INDEX_DIP: 7, INDEX_TIP: 8,
  MIDDLE_MCP: 9, MIDDLE_PIP: 10, MIDDLE_DIP: 11, MIDDLE_TIP: 12,
  RING_MCP: 13, RING_PIP: 14, RING_DIP: 15, RING_TIP: 16,
  PINKY_MCP: 17, PINKY_PIP: 18, PINKY_DIP: 19, PINKY_TIP: 20,
};

export const FINGERS = ["thumb", "index", "middle", "ring", "pinky"];

/**
 * The three landmarks whose angle we measure for each finger.
 * Four fingers: MCP → PIP → DIP, so the angle is AT the PIP joint.
 * Thumb:        CMC → MCP → IP,  so the angle is AT the thumb MCP.
 * A straight finger gives ~180°, a fully bent one gives a much smaller angle.
 */
export const FINGER_JOINTS = {
  thumb: [LM.THUMB_CMC, LM.THUMB_MCP, LM.THUMB_IP],
  index: [LM.INDEX_MCP, LM.INDEX_PIP, LM.INDEX_DIP],
  middle: [LM.MIDDLE_MCP, LM.MIDDLE_PIP, LM.MIDDLE_DIP],
  ring: [LM.RING_MCP, LM.RING_PIP, LM.RING_DIP],
  pinky: [LM.PINKY_MCP, LM.PINKY_PIP, LM.PINKY_DIP],
};

export const FINGER_TIPS = {
  thumb: LM.THUMB_TIP,
  index: LM.INDEX_TIP,
  middle: LM.MIDDLE_TIP,
  ring: LM.RING_TIP,
  pinky: LM.PINKY_TIP,
};

/* ---------- small vector helpers ---------- */

function subtract(p, q) {
  return { x: p.x - q.x, y: p.y - q.y, z: p.z - q.z };
}

function length(v) {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

function dot(v, w) {
  return v.x * w.x + v.y * w.y + v.z * w.z;
}

function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

/** Straight-line distance between two landmarks. */
export function distance(p, q) {
  return length(subtract(p, q));
}

/**
 * Angle in degrees at point b, between the lines b→a and b→c.
 *
 *        a
 *         \
 *          b  ← angle measured here
 *         /
 *        c
 *
 * Uses the dot-product rule:  cos(angle) = (v1 · v2) / (|v1| |v2|)
 * where v1 = a − b and v2 = c − b. Then angle = acos(cos).
 */
export function angleAt(a, b, c) {
  const v1 = subtract(a, b);
  const v2 = subtract(c, b);
  if (length(v1) === 0 || length(v2) === 0) return 180; // points on top of each other; treat as straight
  return angleBetween(v1, v2);
}

/** Angle in degrees between two direction vectors (same dot-product rule as above). */
export function angleBetween(v, w) {
  const denominator = length(v) * length(w);
  if (denominator === 0) return 0;
  const cosine = clamp(dot(v, w) / denominator, -1, 1); // clamp fixes tiny rounding errors
  return (Math.acos(cosine) * 180) / Math.PI;
}

/** Flexion angle for each finger: { thumb, index, middle, ring, pinky } in degrees. */
export function fingerAngles(world) {
  const out = {};
  for (const finger of FINGERS) {
    const [a, b, c] = FINGER_JOINTS[finger];
    out[finger] = angleAt(world[a], world[b], world[c]);
  }
  return out;
}

/**
 * Finger spread (abduction). For each finger we take the direction of its
 * first bone (knuckle MCP → middle joint PIP), then measure the angle between
 * neighbouring fingers' directions:
 *
 *      PIP        PIP
 *       ↑  θ      ↑        θ = angle between the two arrows
 *      MCP ──── MCP
 *     index     middle
 *
 * Why the first bone and not wrist → fingertip? In a fist the fingertips curl
 * into the palm and cross each other, so wrist→tip angles get BIGGER in a fist
 * than in an open hand (we measured 27° open vs 39° fist). The first bone only
 * swings side to side when you actually spread, so it stays honest in a fist.
 *
 * The thumb is left out because it wraps across the fingers in a fist.
 * Returns the three angles in degrees.
 */
export function spreadAngles(world) {
  // Direction of the finger's first bone.
  const boneDirection = (finger) => {
    const [mcp, pip] = FINGER_JOINTS[finger];
    return subtract(world[pip], world[mcp]);
  };
  return {
    indexMiddle: angleBetween(boneDirection("index"), boneDirection("middle")),
    middleRing: angleBetween(boneDirection("middle"), boneDirection("ring")),
    ringPinky: angleBetween(boneDirection("ring"), boneDirection("pinky")),
  };
}

/** Total fan angle from index to pinky. Small = fingers together, large = spread wide. */
export function totalSpread(world) {
  const s = spreadAngles(world);
  return s.indexMiddle + s.middleRing + s.ringPinky;
}

/**
 * Palm length: wrist to the middle-finger knuckle. We divide other distances by
 * this so "touching" means the same thing for a child's hand and an adult's.
 */
export function palmSize(world) {
  return distance(world[LM.WRIST], world[LM.MIDDLE_MCP]);
}

/**
 * Distance from the thumb tip to each other fingertip, as a fraction of palm
 * length, measured on the 2D SCREEN landmarks (x, y only).
 *
 * Why 2D and not the 3D world landmarks? MediaPipe's depth guess inflates the
 * gap when the thumb crosses in front of the palm, so a real touch looked far
 * apart in 3D. On screen a touch is a touch. Screen x is a fraction of the
 * frame WIDTH and y of the HEIGHT, so x is multiplied by the video's aspect
 * ratio first to make the two axes the same scale.
 *
 * The numbers only mean something relative to each finger's own resting
 * distance (see thumbRest in the calibration): the Thumb Opposition exercise
 * compares "now" to "at rest" rather than to a fixed cut-off.
 */
export function thumbTipDistances(screen, aspect = 4 / 3) {
  const point = (i) => ({ x: screen[i].x * aspect, y: screen[i].y });
  const flatDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const palm = flatDistance(point(LM.WRIST), point(LM.MIDDLE_MCP)) || 1e-6;
  const thumb = point(LM.THUMB_TIP);
  return {
    index: flatDistance(thumb, point(LM.INDEX_TIP)) / palm,
    middle: flatDistance(thumb, point(LM.MIDDLE_TIP)) / palm,
    ring: flatDistance(thumb, point(LM.RING_TIP)) / palm,
    pinky: flatDistance(thumb, point(LM.PINKY_TIP)) / palm,
  };
}

/* ---------- calibration: turning raw angles into 0–100 % ---------- */

/**
 * Every hand is different, so the app measures YOUR fully-open and fully-closed
 * angles once (see the Calibrate page) and stores them. These defaults are only
 * used before you calibrate, so the bars still move a little on first launch.
 */
export const DEFAULT_CALIBRATION = {
  fingers: {
    thumb: { open: 165, closed: 135 },
    index: { open: 175, closed: 70 },
    middle: { open: 175, closed: 65 },
    ring: { open: 175, closed: 65 },
    pinky: { open: 175, closed: 70 },
  },
  // Total index→pinky fan angle with fingers together vs. spread wide.
  spread: { open: 45, closed: 8 },
  // Thumb tip to each fingertip (÷ palm length, 2D) with the hand open and
  // spread. Thumb Opposition counts a touch relative to these.
  thumbRest: { index: 1.1, middle: 1.3, ring: 1.4, pinky: 1.5 },
  savedAt: null, // null means "not calibrated yet, using defaults"
};

const CALIBRATION_KEY = "handrehab.calibration";

/**
 * Map an angle onto 0–100 where 0 = your calibrated "closed" and
 * 100 = your calibrated "open". Values outside the range are clipped.
 */
export function toOpenPercent(angle, bounds) {
  let range = bounds.open - bounds.closed;
  if (Math.abs(range) < 5) range = 5; // avoid dividing by ~zero if calibration was bad
  return clamp(((angle - bounds.closed) / range) * 100, 0, 100);
}

/** Open % for all five fingers at once. */
export function allOpenPercents(angles, calibration) {
  const out = {};
  for (const finger of FINGERS) {
    out[finger] = toOpenPercent(angles[finger], calibration.fingers[finger]);
  }
  return out;
}

/** Read the saved calibration from localStorage, or the defaults if there is none. */
export function loadCalibration() {
  try {
    const raw = localStorage.getItem(CALIBRATION_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && saved.fingers && saved.spread) {
        // Calibrations saved before thumbRest existed get the defaults until
        // the user recalibrates.
        if (!saved.thumbRest) saved.thumbRest = { ...DEFAULT_CALIBRATION.thumbRest };
        return saved;
      }
    }
  } catch (err) {
    console.warn("Could not read calibration", err);
  }
  return structuredClone(DEFAULT_CALIBRATION);
}

export function saveCalibration(calibration) {
  localStorage.setItem(CALIBRATION_KEY, JSON.stringify(calibration));
}

export function clearCalibration() {
  localStorage.removeItem(CALIBRATION_KEY);
}

/**
 * Build a calibration object from three lists of samples, one per pose:
 *   openSamples     – open hand, fingers spread wide  → finger "open" angles + spread "open"
 *   togetherSamples – open hand, fingers touching     → spread "closed" only
 *   fistSamples     – tight fist                      → finger "closed" angles
 * Each sample looks like { thumb, index, middle, ring, pinky, spread } in
 * degrees, plus thumbDistances: { index, middle, ring, pinky } (thumb tip to
 * each fingertip ÷ palm length). We average each list so a single wobbly
 * frame can't ruin it. The open pose also gives thumbRest, the resting
 * thumb-to-fingertip distances that Thumb Opposition measures touches against.
 *
 * Why a separate "together" pose for spread? The Finger Spread exercise
 * starts from an open hand with the fingers touching, not from a fist, and a
 * fist reads a surprisingly wide spread (Jamil measured 38°) because MediaPipe
 * fans the hidden fingers out. Fingers-together reads ~10–20°, which gives the
 * exercise a much wider, steadier range to count reps in.
 */
export function buildCalibration(openSamples, togetherSamples, fistSamples) {
  const mean = (samples, key) =>
    samples.reduce((sum, s) => sum + s[key], 0) / samples.length;

  const fingers = {};
  for (const finger of FINGERS) {
    fingers[finger] = { open: mean(openSamples, finger), closed: mean(fistSamples, finger) };
  }
  const thumbRest = {};
  for (const finger of ["index", "middle", "ring", "pinky"]) {
    const withDistance = openSamples.filter((s) => s.thumbDistances);
    thumbRest[finger] = withDistance.length
      ? withDistance.reduce((sum, s) => sum + s.thumbDistances[finger], 0) / withDistance.length
      : DEFAULT_CALIBRATION.thumbRest[finger];
  }
  return {
    fingers,
    spread: { open: mean(openSamples, "spread"), closed: mean(togetherSamples, "spread") },
    thumbRest,
    savedAt: new Date().toISOString(),
  };
}

/** A "closed" finger angle above this means the fist wasn't tight enough to be useful. */
export const MAX_CLOSED_ANGLE = 140;

/**
 * Sanity-check a calibration before saving it. Returns a list of problems,
 * each { poses: [...], message }, naming which pose(s) to redo
 * ("open", "together" or "fist"). An empty list means the calibration is good.
 */
export function validateCalibration(calibration) {
  const problems = [];
  const looseFingers = FINGERS.filter((f) => calibration.fingers[f].closed > MAX_CLOSED_ANGLE);
  if (looseFingers.length > 0) {
    problems.push({
      poses: ["fist"],
      message: `Make a tighter fist (${looseFingers.join(", ")} stayed too straight)`,
    });
  }
  if (!(calibration.spread.open > calibration.spread.closed)) {
    problems.push({
      poses: ["open", "together"],
      message: "Spread your fingers wider in the first pose and keep them touching in the second",
    });
  }
  return problems;
}
