# HandRehab Build Plan

Browser-based hand rehabilitation coach. Plain HTML/CSS/JS (ES modules), no build
step, no framework, no backend. Runs from `index.html` on GitHub Pages.

## Milestones

- [x] **M1 – Tracking + angles + smoothing**
  - Webcam opens, video is mirrored.
  - MediaPipe HandLandmarker (GPU delegate, CPU fallback) tracks one hand.
  - 21 landmarks + skeleton drawn on an overlay canvas.
  - Five finger flexion angles computed each frame (`js/angles.js`).
  - One Euro filter smooths each angle (`js/filter.js`).
  - Raw angles shown as large numbers; FPS counter in the corner.
  - Clear messages for "starting camera", "camera denied", "no hand detected".

- [x] **M2 – Calibration + 2D virtual hand + Full Fist exercise**
  - Calibration screen: open + spread 2 s, open + together 2 s, fist 2 s. Saves
    per-finger open/closed angles and wide/together spread to `localStorage`.
  - Every finger is shown as a 0–100 "open %" using those bounds.
  - 2D cartoon hand on the right side, drawn from the landmarks, mirrored,
    fingers colored by open %. Lives in `js/virtualHand.js` so it can be swapped
    for a Three.js hand later.
  - Full Fist exercise: instruction, target reps, rep counter with hysteresis,
    live per-finger bars, completion score.

- [x] **M3 – Remaining exercises + scoring + progress page**
  - Finger Spread (abduction): angle between adjacent fingertip vectors from the
    wrist, normalized with the spread bounds from calibration.
  - Thumb Opposition: thumb tip touches index, middle, ring, pinky tips in turn.
    Detected by landmark distance relative to palm size.
  - Individual Finger Lift: bend one target finger while the other three stay
    open. Target finger cycles index → middle → ring → pinky.
  - Each exercise reports its own range-of-motion measure: bend per finger
    (Full Fist), spread % (Finger Spread), thumb reach per fingertip (Thumb
    Opposition), bend of the target finger on its own turn (Finger Lift).
  - Completion score = half from reps done, half from the average of those
    range values.
  - Progress page: sessions saved in `localStorage` (date, exercise, reps,
    score, range per measure). Line chart drawn on a canvas (no library), one
    line per measure for a chosen exercise, average range for "All". Export CSV.

- [x] **M4 – Polish, README, deploy notes, Web Serial toggle**
  - Settings page: hide FPS counter, servo toggle, clear data.
  - Web Serial: optional, behind a toggle, sends five comma-separated servo
    angles per line at 20 Hz, non-blocking, safely disabled where unsupported.
  - Responsive layout: side-by-side on laptop, stacked on phone.
  - `README.md` for judges and `AI_USE_LOG.md` for the AI disclosure answer.

## Choices made where the prompt was ambiguous

- **MediaPipe version is pinned** to `@mediapipe/tasks-vision@1.0.1` (the current
  `latest` tag on jsDelivr on 2026-09-30) instead of `@latest`, so a new release
  cannot break the demo the week of recording. Bump it on purpose, not by accident.
- **3D landmarks for angles.** The flexion angle uses x, y and z of the normalized
  landmarks so the angle holds up when the hand tilts toward the camera. The
  z value is only an estimate, so the thumb is the least reliable finger.
- **Spread is calibrated too, with its own pose.** Calibration is three poses,
  2 s each, in this order: open + spread wide, open + fingers together, fist.
  The wide and together spreads become the 0–100 bounds for Finger Spread; the
  fist is only used for finger "closed" angles. Version 1 used the fist for the
  together bound, but a real test read 54° wide vs 38° fist, a 16° band that
  made Finger Spread twitchy, because MediaPipe fans out hidden fingers in a
  fist. Fingers-together on an open hand reads much lower. One calibration
  still covers all four exercises.
- **Spread uses the first finger bone, not wrist→fingertip.** Version 1 measured
  the angle at the wrist between fingertips. Real test (Jamil, 2026-09-30): 27°
  open vs 39° fist, because curled fingertips cross each other in a fist. Now
  each finger's direction is knuckle (MCP) → middle joint (PIP), and spread is
  the angle between neighbouring fingers' directions. That only changes when
  fingers move sideways, so a fist reads small. Thumb still excluded.
- **Calibration is validated before saving.** After all poses: any finger with a
  "closed" angle above 140° means the fist was loose ("Make a tighter fist"),
  and wide spread not larger than together spread means the two spread poses
  need redoing. Nothing is saved; a Retry button redoes only the failed
  pose(s) and keeps the others' samples. The 140° limit is `MAX_CLOSED_ANGLE` in `js/angles.js`.
  Watch the thumb: its fist angle is naturally larger, so if it trips the check
  on a real tight fist, exempt the thumb or raise the limit.
- **Thumb angle uses CMC–MCP–IP** as the prompt asked. It moves less than the
  other fingers, which is why the thumb bar looks "lazy" in a fist.
- **One Euro filter, not EMA.** It is a few more lines but it removes jitter
  when the hand is still and stays responsive when the hand moves fast, which
  matters for rep counting. Explained line by line in `js/filter.js`.
- **Rep hysteresis thresholds** are 25 % (closed) and 75 % (open) of the
  calibrated range for Full Fist and Finger Spread, 40 % / 60 % for Finger Lift.
  They are constants at the top of `js/exercises.js`.
- **Thumb touches are relative to each fingertip's resting distance, in 2D.**
  Version 1 used the 3D world landmarks and a fixed cut-off (30 % of palm
  length). Real test (Jamil, 2026-09-30): only the pinky registered, and
  barely, because MediaPipe's depth guess inflates the thumb-to-fingertip gap
  when the thumb crosses in front of the palm. Now the distance is measured on
  the 2D screen landmarks (x scaled by the video aspect ratio, divided by palm
  length), and the open-and-spread calibration pose records each fingertip's
  resting distance from the thumb (`thumbRest`). A touch counts when the
  current distance drops below 35 % of that finger's resting distance and
  releases above 55 % (`TOUCH_ON` / `TOUCH_OFF` in `js/exercises.js`). The
  exercise shows the live distance % for all four fingers so the thresholds can
  be tuned by eye. Thumb Opposition's range measure ("thumb reach") is 100 −
  that %, clipped to 0–100. Calibrations saved before this get default resting
  distances until redone, so recalibrate.
- **Thumb Opposition counts on touch, using the nearest fingertip.** Second
  real test (Jamil, 2026-09-30) showed touches were being seen (thumb reach
  88–93 % on every finger) but only one rep in five counted. The old logic
  advanced on *release* of the target finger, and neighbouring tips are so
  close that sliding from index to middle never released the index, so the
  state machine ran one finger behind. Now each frame picks the fingertip the
  thumb is nearest to (relative to resting distance); a touch on the target
  counts immediately when it drops under `TOUCH_ON`; the held finger is
  released by lifting above `TOUCH_OFF` or by landing on a different tip; a
  touch on the wrong finger is called out in the hint. The readout shows
  "Nearest: <finger>" so you can see what it thinks you're on.
- **Virtual hand** is the 2D canvas version. A Three.js rigged hand was skipped
  on purpose (time and "no extra dependencies"). The module exposes
  `createVirtualHand(canvas)` returning `{ update(landmarks, percents), clear() }`
  so a 3D version can be swapped in without touching `main.js`.
- **Range of motion is the 5th–95th percentile band, not min–max.** Jamil's
  first Finger Spread session showed 100 % bend range on four fingers because he
  made one fist mid-session; min–max remembers a single frame forever. Every
  exercise now keeps all its readings and reports the 95th minus the 5th
  percentile (`RANGE_LOW` / `RANGE_HIGH` in `js/exercises.js`), so a glitch or
  a stray fist can't set the number.
- **Each exercise has its own range measure** (`rangeTitle`, `rangeKeys`,
  `rangeValues` on each definition). Bend per finger only makes sense for Full
  Fist; Spread reports spread %, Thumb Opposition reports how close the thumb got
  to each fingertip (100 = touching, 0 = a relaxed open hand's distance), and
  Finger Lift reports each finger's bend only during its own turn. The results
  card and the CSV `rangeType` column say which measure a row is.
- **Progress chart** draws one line per measure when an exercise is selected.
  With "All exercises" the measures don't line up, so it draws a single line of
  each session's average range. Reps are in the table, not the chart. Old
  records saved as `bestRange` are read as bend-per-finger so they still show.
- **Servo mapping** sends `180 − openPercent × 1.8` (so a fist is 180°) with an
  "invert" checkbox in Settings for servos mounted the other way.
- **Camera keeps running** while you are on the Progress or Settings pages, but
  detection is skipped there to save CPU.

## What to test manually after each milestone (needs a webcam)

### M1
1. Open `index.html` through a local server (`python3 -m http.server` in `app/`,
   then `http://localhost:8000`). Camera permission prompt should appear.
2. Deny it once → the message must explain how to re-enable. Reload and allow.
3. Hold a hand up: skeleton overlay should follow it and be mirrored (raise your
   right hand, it should appear on the right of the screen).
4. Open hand → five angles near 160–180°. Fist → four fingers drop to roughly
   40–100°, thumb drops less.
5. Hold still: numbers should barely flicker (filter working). Move fast: numbers
   should keep up with no visible lag.
6. FPS counter should read at least ~20 on a laptop.
7. Cover the camera: "No hand detected" message appears.

### M2
1. Go to Calibrate, press Start. Three poses with a 3 s "get ready" before each:
   open + spread (2 s), open + fingers together (2 s), fist (2 s). It should
   say "Saved" and list wide / together spread, e.g. ~50° / ~15°.
2. Live view bars should now read ~100 % open and ~0 % fist.
2a. Redo calibration with a lazy half-fist: it must refuse with "Make a tighter
    fist", show "Retry: fist", and the retry should only run the fist pose.
2b. Redo with fingers together in pose 1 and spread in pose 2: it must refuse
    and offer "Retry: open and spread + fingers together", running just those two.
2c. Live view: the "Finger spread" row should read clearly higher with fingers
    spread than in a fist (the old wrist→tip method got this backwards).
3. Virtual hand on the right should bend as your hand bends and be mirrored.
4. Exercise → Full Fist. Close and open 5 times; the rep counter should count
   each one and not double-count a half-close.
5. Reload the page: calibration should still be there (localStorage).

### M3
1. Finger Spread: fingers together → spread wide → together should count one rep.
2. Thumb Opposition: recalibrate first (the open pose records resting thumb
   distances). Touch thumb to index, middle, ring, pinky. The live readout
   should show ~100 % for a finger at rest and drop toward 0 % on a touch; the
   prompt should advance the moment each touch lands and count a rep on the
   pinky. Sliding thumb from tip to tip without lifting must also work. Touch
   the ring while index is due: hint should say "Touching ring, but index is
   next" and not advance. If a finger won't trigger, note the lowest % it
   reaches and raise `TOUCH_ON`.
3. Finger Lift: with an open hand, curl only the index finger and re-open. It
   should count and move on to the middle finger.
4. Finish an exercise (or press Finish early) → Progress page shows the session,
   chart draws a point, Export CSV downloads a file that opens in Excel/Sheets.
5. Results card shows the right measure: Finger Spread lists one "spread" row,
   Thumb Opposition lists four fingertips, Finger Lift lists only fingers that
   had a turn (others show "–").
6. Do Finger Spread and make one deliberate fist mid-way: the spread range
   should barely change (percentile band, not min–max).

### M4
1. Settings → hide FPS: counter disappears.
2. Settings → "Send angles to servo hand": in Safari it should say unsupported
   and nothing else breaks. In Chrome with no device connected, Connect should
   show the port chooser and cancelling should not break anything.
3. Resize the window to phone width: video on top, virtual hand and bars below,
   numbers still readable.
4. Deploy to GitHub Pages and open the https link on a phone.
