# AI Use Log

Honest record of what was written with Claude Code (Anthropic's coding
assistant) and what the team changed by hand. Update this every time you edit
the code so the AI-disclosure answer on the submission form is accurate.

## 2026-09-30 – initial build (Claude Code, prompted by Jamil)

Jamil wrote the specification in `notes/claude-code-prompt.md` (what the app
does, the file layout, the four milestones, the constraints). Claude Code
generated the first version of every file below from that spec in one session.
No code existed before this.

### Files and functions written by Claude Code

- `PLAN.md` – milestones, design choices, manual test checklists.
- `index.html` – full page structure, five views.
- `styles.css` – all styling.
- `js/filter.js` – `OneEuroFilter` (`filter`, `reset`), `AngleSmoother`,
  helpers `smoothingFactor`, `lowPass`.
- `js/angles.js` – landmark constants, `angleAt`, `fingerAngles`,
  `spreadAngles`, `totalSpread`, `palmSize`, `thumbTipDistances`,
  `toOpenPercent`, `allOpenPercents`, `loadCalibration`, `saveCalibration`,
  `clearCalibration`, `buildCalibration`, `DEFAULT_CALIBRATION`.
- `js/tracking.js` – `startCamera`, `friendlyCameraError`, `createHandTracker`
  (GPU → CPU fallback), `detectHand`, `drawHandOverlay`, `HAND_CONNECTIONS`,
  `FINGER_COLORS`.
- `js/exercises.js` – threshold constants, `RepCounter`, the four exercise
  definitions in `EXERCISES`, `ExerciseSession` (`update`, `bestRange`,
  `score`, `toRecord`), `startExercise`, `getExercise`.
- `js/virtualHand.js` – `createVirtualHand` with `update`/`clear`,
  `projectLandmarks`, `drawPalm`, `drawFinger`, `percentColor`.
- `js/progress.js` – `loadSessions`, `saveSession`, `clearSessions`,
  `drawChart`, `sessionsToCsv`, `downloadCsv`.
- `js/serial.js` – `isSerialSupported`, `createServoLink` (`connect`,
  `setAngles`, `disconnect`, `onStatus`, 20 Hz `tick`).
- `js/main.js` – app state, `showView`, bars/live rendering, calibration state
  machine (`beginCalibration`, `tickCalibration`, `finishCalibration`),
  exercise flow (`renderExercisePicker`, `beginExercise`, `tickExercise`,
  `finishExercise`), `renderProgress`, `renderSettings`, `sendToServo`,
  `loop`, `init`.
- `README.md`, this file.
- `../.claude/launch.json` (project root) – dev-server config for Claude's preview (can be deleted).

### Testing Claude Code did (no webcam available to it)

- Node syntax check on every module.
- A throwaway Node script that fed synthetic 3D hands into `angles.js`,
  noisy values into `filter.js`, and scripted frames into each exercise to
  confirm reps count correctly and never double-count. (Script was not kept.)
- Loaded the page in a browser without a camera to confirm the modules load,
  the views switch, and the camera-error message shows.

Everything involving a real hand (angles look right, calibration feels right,
reps count on real movement, thresholds) is untested by AI and must be verified
by the team. See the checklists in `PLAN.md`.

### Design decisions Claude Code made without asking (review these)

See "Choices made where the prompt was ambiguous" in `PLAN.md`. The main ones:
world landmarks for the math, spread measured without the thumb, calibration
also captures spread, the exact hysteresis thresholds, the score formula, and
pinning MediaPipe to version 1.0.1.

## 2026-09-30 – calibration fixes (Claude Code, requested and specified by Jamil)

Jamil tested with a real webcam, found finger spread reading higher in a fist
(39°) than open (27°), and specified both fixes. Claude Code wrote the code.

- `js/angles.js`: new `angleBetween(v, w)` helper (`angleAt` now uses it);
  `spreadAngles` rewritten to use each finger's MCP→PIP bone direction instead
  of wrist→fingertip; default spread bounds changed to 45°/8°; new
  `MAX_CLOSED_ANGLE` (140) and `validateCalibration(calibration)`.
- `js/main.js`: calibration steps now tagged by pose; `beginCalibration(poses)`
  can run one pose or both and refuses to start when the camera isn't running;
  `finishCalibration` validates before saving; new
  `offerCalibrationRetry(problems)` shows the message and a Retry button;
  `handrehab.debug.finishCalibration` exposed for console testing.
- `index.html` / `styles.css`: `#calib-retry` button, `.row-center`.
- `PLAN.md`, `README.md`, this file updated.
- Tested with the same Node script (synthetic curled vs straight hands give the
  same spread; validation flags loose fists and non-spread open poses) and in a
  camera-less browser (no-hand run ends in "Retry both poses").

## 2026-09-30 – third calibration pose (Claude Code, specified by Jamil)

Jamil's real calibration read spread 54° wide vs 38° fist, a band too narrow
for Finger Spread. He specified a third pose; Claude Code wrote the code.

- `js/angles.js`: `buildCalibration(openSamples, togetherSamples, fistSamples)`
  now takes the fingers-together samples for the closed spread bound;
  `validateCalibration` problems carry `poses: [...]` (an array) and the spread
  check now names both spread poses.
- `js/main.js`: `CALIB_STEPS` has six steps in the order open+spread,
  open+together, fist; new `ALL_POSES`, `POSE_NAMES`, `togetherSamples`;
  missing-hand checks loop over all poses; Retry button label lists the poses
  it will redo.
- `index.html`: Calibrate page copy describes the three poses.
- `PLAN.md`, `README.md`, this file updated.
- Tested with the Node script (three-list `buildCalibration`, validation poses)
  and in a camera-less browser via `handrehab.debug.finishCalibration()`.

## 2026-09-30 – percentile range + per-exercise measures (Claude Code, specified by Jamil)

Jamil's first Finger Spread run reported 100 % bend range on four fingers
because he made one fist mid-session (min–max range) and because Spread was
being scored on finger bend at all. He specified both fixes; Claude Code wrote
the code.

- `js/exercises.js`: new `RANGE_LOW`/`RANGE_HIGH` (5/95), `TOUCH_FAR`,
  `percentile()`, `thumbCloseness()`; every exercise definition gained
  `rangeTitle`, `rangeKeys`, `rangeValues(state, frame)`; `ExerciseSession`
  now stores all readings in `samples`, `bestRange()` replaced by
  `rangeOfMotion()` (95th − 5th percentile per key, null if no readings),
  `score()` averages the exercise's own keys, records store `rangeTitle` and
  `range` instead of `bestRange`.
- `js/progress.js`: `loadSessions` migrates old `bestRange` records;
  `drawChart(canvas, sessions, series)` takes generic series with gaps for
  nulls; `SERIES_COLORS`/`seriesColor`, `averageRange`; CSV gains a
  `rangeType` column and a `spread` column, blanks for untracked keys.
- `js/main.js`: results card uses `record.rangeTitle`/`record.range`;
  `renderProgress` builds series per exercise (average line for "All") and a
  dynamic caption.
- `index.html`: `#sum-range-title`, `#progress-caption`, table headers.
- `styles.css` (spotted while testing, not requested): between 560 and 900 px
  wide the hand, bars and caption sat in one row and the bar labels overlapped.
  The virtual hand and bars now always stack under the video on narrow
  screens, and labels truncate instead of overlapping.
- `PLAN.md`, `README.md`, this file updated.
- Tested with the Node script (percentile, glitch-frame immunity, per-exercise
  keys) and in a camera-less browser with seeded mixed-exercise sessions
  (old-record migration, CSV columns, both chart modes, results card).

## 2026-09-30 – thumb opposition relative to resting distance (Claude Code, specified by Jamil)

Jamil found Thumb Opposition only registered the pinky, and barely, and
specified the fix: 2D screen distances, per-finger resting distance from the
open-and-spread pose, 35 % / 55 % thresholds, live readout. Claude Code wrote
the code.

- `js/angles.js`: `thumbTipDistances(screen, aspect)` now uses 2D screen
  landmarks (x scaled by aspect, ÷ 2D palm length) instead of world
  landmarks; `DEFAULT_CALIBRATION.thumbRest`; `loadCalibration` fills
  `thumbRest` defaults into older saved calibrations; `buildCalibration`
  averages `thumbDistances` from the open-pose samples into `thumbRest`.
- `js/exercises.js`: `TOUCH_ON` 0.35 / `TOUCH_OFF` 0.55 now fractions of
  resting distance (`TOUCH_FAR` removed); new `thumbRatios(frame)`;
  `thumbCloseness(ratio)` now relative; Thumb Opposition `update` and
  `rangeValues` use ratios; `detail` shows live distance % per finger; the
  metric bar fills as the thumb approaches.
- `js/main.js`: calibration samples include `thumbDistances`; exercise frames
  carry `thumbRest`; distances computed from `hand.screen` with the video
  aspect; `describeCalibration` lists resting distances.
- `PLAN.md`, `README.md`, this file updated.
- Tested with the Node script (2D distances, ratio thresholds, rest capture
  and defaults) and in a camera-less browser (calibration saves `thumbRest`,
  a scripted session shows the live % readout and counts a rep).

## 2026-09-30 – thumb opposition counts on touch via nearest fingertip (Claude Code, diagnosed by Claude Code, approved by Jamil)

Jamil's run after the relative-distance change still counted 1 rep in 5
although thumb reach was 88–93 % on every finger. Claude Code diagnosed that
advancing on release could never fire between neighbouring fingertips, proposed
the nearest-finger / count-on-touch logic, and Jamil approved it.

- `js/exercises.js`: Thumb Opposition state is now `{ targetIndex, held,
  lastCounted }`; `update` picks the nearest fingertip by resting-relative
  distance, counts a target touch immediately under `TOUCH_ON`, releases the
  held finger on lift (`TOUCH_OFF`) or on landing on another tip, hints
  "Touching X, but Y is next" for wrong fingers, and prefixes the readout with
  "Nearest: <finger>". Thresholds unchanged.
- `PLAN.md`, `README.md`, this file updated.
- Tested with the Node script (slide index→middle→ring→pinky without lifting =
  1 rep; wrong finger doesn't advance; holding doesn't double count) and in a
  camera-less browser with a scripted session.

## Changes made by the team

(Add entries here: date, who, file/function, what changed and why. Example:
"2026-10-06, teammate, `js/exercises.js` FIST_CLOSED 25 → 30 because a loose
fist never reached 25 %.")

## Open questions for the team to decide

- Are the thresholds in `js/exercises.js` right for real hands? Especially
  `LIFT_OTHERS_OPEN` (finger coupling makes neighbours bend a little) and
  `TOUCH_ON` for thumb opposition.
- Should the score formula weight reps and range of motion 50/50, or should
  range of motion count more for rehab?
- Should calibration be redone each session (hands stiffen over a day) or
  kept until the user clears it (current behaviour)?
- Is the 2D cartoon hand good enough for the video, or is the Three.js hand
  worth an evening?
- Servo mapping: does your servo hand want fist = 180° or fist = 0°? Use the
  "Invert" checkbox and note which you picked.
- App name: renamed to Openhand on 2026-10-20 (was HandRehab). Storage keys and the `window.handrehab` debug handle were left alone so saved calibrations and sessions survive.

## 2026-10-20: rename to Openhand

Claude Code renamed the app from HandRehab to Openhand in `index.html`
(title and header), `styles.css` (header comment), the root `README.md`,
`README.md`, `PLAN.md` and this file. No JavaScript changed: localStorage
keys (`handrehab.calibration`, `handrehab.sessions`, `handrehab.settings`),
the CSV filename and the `window.handrehab` debug handle keep their old names
so existing test data survives. Tested by searching the tree for the old name
and by loading the page to check the header.
