/**
 * main.js – wires everything together.
 *
 * Flow every frame (see `loop()` near the bottom):
 *   camera frame → MediaPipe landmarks → finger angles → One Euro smoothing
 *   → 0–100 % using calibration → bars, virtual hand, current page, servo.
 *
 * The page has five "views" (Live, Calibrate, Exercise, Progress, Settings).
 * The camera stage (video + overlay + virtual hand + bars) is shared by the
 * first three; it is hidden on Progress and Settings.
 */

import { startCamera, createHandTracker, detectHand, drawHandOverlay } from "./tracking.js";
import {
  FINGERS,
  fingerAngles,
  totalSpread,
  thumbTipDistances,
  allOpenPercents,
  toOpenPercent,
  loadCalibration,
  saveCalibration,
  clearCalibration,
  buildCalibration,
  validateCalibration,
} from "./angles.js";
import { AngleSmoother } from "./filter.js";
import { EXERCISES, getExercise, startExercise } from "./exercises.js";
import { createVirtualHand } from "./virtualHand.js";
import {
  loadSessions,
  saveSession,
  clearSessions,
  drawChart,
  downloadCsv,
  seriesColor,
  averageRange,
} from "./progress.js";
import { isSerialSupported, createServoLink } from "./serial.js";

/* ---------- DOM lookups ---------- */

const $ = (id) => document.getElementById(id);
const video = $("video");
const overlay = $("overlay");
const overlayCtx = overlay.getContext("2d");
const statusEl = $("status");
const fpsEl = $("fps");

const VIEWS_WITH_CAMERA = ["live", "calibrate", "exercise"];
const SETTINGS_KEY = "handrehab.settings";

/* ---------- app state (one object so it's easy to inspect in DevTools) ---------- */

const app = {
  view: "live",
  landmarker: null,
  delegate: "",
  calibration: loadCalibration(),
  smoother: new AngleSmoother([...FINGERS, "spread"]),
  virtualHand: createVirtualHand($("virtualHand")),
  hand: null, // latest per-frame results, or null when no hand is visible
  lastVideoTime: -1,
  fps: { frames: 0, since: 0, value: 0 },
  calib: {
    phase: "idle",   // "idle" or the current step's phase name
    steps: [],       // the steps being run right now (both poses, or one on retry)
    stepIndex: -1,
    phaseEndsAt: 0,
    openSamples: [],     // smoothed angles recorded during the open-and-spread pose
    togetherSamples: [], // ...during the open, fingers-together pose
    fistSamples: [],     // ...and during the fist pose
    retryPoses: [],      // which pose(s) the Retry button will redo
  },
  exercise: null, // the running ExerciseSession
  selectedExerciseId: EXERCISES[0].id,
  settings: loadSettings(),
  servo: createServoLink(),
};
window.handrehab = app; // handy for debugging in the console

/* ---------- settings ---------- */

function loadSettings() {
  const defaults = { showFps: true, servoEnabled: false, servoInvert: false };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };
  } catch {
    return defaults;
  }
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(app.settings));
}

/* ---------- status + fps ---------- */

/** Show a message over the video. Empty string hides it. */
function setStatus(text, kind = "info") {
  statusEl.textContent = text;
  statusEl.className = "status" + (text ? " is-visible" : "") + (kind === "error" ? " is-error" : "");
}

/** Count detection frames and refresh the corner counter twice a second. */
function updateFps(now) {
  const f = app.fps;
  f.frames += 1;
  if (now - f.since >= 500) {
    f.value = Math.round((f.frames * 1000) / (now - f.since));
    f.frames = 0;
    f.since = now;
    fpsEl.textContent = `${f.value} fps · ${app.delegate}`;
  }
}

/* ---------- views / navigation ---------- */

function showView(name) {
  app.view = name;
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("is-active", b.dataset.view === name);
  });
  document.querySelectorAll(".view").forEach((v) => {
    v.classList.toggle("hidden", v.id !== "view-" + name);
  });
  $("stage").classList.toggle("hidden", !VIEWS_WITH_CAMERA.includes(name));

  if (name === "progress") renderProgress();
  if (name === "settings") renderSettings();
  if (name === "exercise" && !app.exercise) renderExercisePicker();
  if (name !== "calibrate") cancelCalibration();
}

/* ---------- finger bars (shared by Live and Exercise) ---------- */

function updateBars(percents) {
  for (const f of FINGERS) {
    const p = percents ? percents[f] : 0;
    $("bar-fill-" + f).style.height = p.toFixed(0) + "%";
    $("bar-value-" + f).textContent = percents ? p.toFixed(0) : "–";
  }
}

/* ---------- Live view ---------- */

function renderLive() {
  const h = app.hand;
  for (const f of FINGERS) {
    $("angle-raw-" + f).textContent = h ? h.rawAngles[f].toFixed(0) + "°" : "–";
    $("angle-smooth-" + f).textContent = h ? h.angles[f].toFixed(0) + "°" : "–";
    $("angle-pct-" + f).textContent = h ? h.percents[f].toFixed(0) + " %" : "–";
  }
  $("live-spread").textContent = h ? `${h.angles.spread.toFixed(0)}° (${h.spreadPercent.toFixed(0)} %)` : "–";
  $("live-calib-note").textContent = app.calibration.savedAt
    ? "Calibrated " + new Date(app.calibration.savedAt).toLocaleString()
    : "Not calibrated yet – percentages use rough defaults. Go to Calibrate.";
}

/* ---------- Calibrate view ---------- */

// Each step: which pose it belongs to, what to show, how long it lasts, and
// whether we record samples during it. Three poses, two steps each:
//   1. open + spread   → finger "open" angles and the wide spread
//   2. open + together → the narrow spread (only used for Finger Spread)
//   3. fist            → finger "closed" angles
const CALIB_STEPS = [
  { pose: "open", phase: "readyOpen", text: "Pose 1 of 3 – get ready: open hand, fingers spread wide", seconds: 3, record: false },
  { pose: "open", phase: "open", text: "Hold it open and spread!", seconds: 2, record: true },
  { pose: "together", phase: "readyTogether", text: "Pose 2 of 3 – get ready: open hand, fingers touching each other", seconds: 3, record: false },
  { pose: "together", phase: "together", text: "Hold it open, fingers together!", seconds: 2, record: true },
  { pose: "fist", phase: "readyFist", text: "Pose 3 of 3 – get ready: make a tight fist", seconds: 3, record: false },
  { pose: "fist", phase: "fist", text: "Hold the fist!", seconds: 2, record: true },
];
const ALL_POSES = ["open", "together", "fist"];
const SAMPLES_FOR_POSE = { open: "openSamples", together: "togetherSamples", fist: "fistSamples" };
const POSE_NAMES = { open: "open and spread", together: "fingers together", fist: "fist" };
const MIN_SAMPLES = 10; // frames with a visible hand needed per pose

/**
 * Start recording. Normally all three poses; after a failed check the Retry
 * button calls this with just the pose(s) that need redoing, keeping the rest.
 */
function beginCalibration(poses = ALL_POSES) {
  const c = app.calib;
  if (!app.landmarker) {
    // The countdown runs inside the camera loop, so without a camera it would never tick.
    $("calib-phase").textContent = "The camera isn't running, so calibration can't start. See the message on the video.";
    return;
  }
  c.steps = CALIB_STEPS.filter((s) => poses.includes(s.pose));
  c.stepIndex = -1;
  for (const pose of poses) c[SAMPLES_FOR_POSE[pose]] = [];
  $("calib-result").textContent = "";
  $("calib-retry").classList.add("hidden");
  advanceCalibration(performance.now());
}

function cancelCalibration() {
  if (app.calib.phase !== "idle") {
    app.calib.phase = "idle";
    $("calib-phase").textContent = "Press Start when you're ready.";
    $("calib-countdown").textContent = "";
  }
}

/** Move to the next step, or finish if there are none left. */
function advanceCalibration(now) {
  const c = app.calib;
  c.stepIndex += 1;
  const step = c.steps[c.stepIndex];
  if (!step) {
    finishCalibration();
    return;
  }
  c.phase = step.phase;
  c.phaseEndsAt = now + step.seconds * 1000;
  $("calib-phase").textContent = step.text;
}

/** Runs every frame while on the Calibrate page (with or without a hand). */
function tickCalibration(now) {
  const c = app.calib;
  if (c.phase === "idle") return;
  const step = c.steps[c.stepIndex];

  // Record smoothed angles (plus thumb-to-fingertip distances) during the "hold" steps.
  if (step.record && app.hand) {
    c[SAMPLES_FOR_POSE[step.pose]].push({ ...app.hand.angles, thumbDistances: app.hand.thumbDistances });
  }

  const remaining = Math.max(0, (c.phaseEndsAt - now) / 1000);
  $("calib-countdown").textContent = remaining.toFixed(1);
  if (!app.hand) $("calib-phase").textContent = step.text + " (hand not seen!)";
  else $("calib-phase").textContent = step.text;

  if (now >= c.phaseEndsAt) advanceCalibration(now);
}

/**
 * All steps done. Check the recording is usable BEFORE saving:
 *   - each pose needs enough frames with a hand in view
 *   - the fist must actually be closed (no finger above MAX_CLOSED_ANGLE)
 *   - the spread pose must read wider than the fingers-together pose
 * If anything is off, nothing is saved and the user can redo just those poses.
 */
function finishCalibration() {
  const c = app.calib;
  c.phase = "idle";
  $("calib-countdown").textContent = "";

  const problems = [];
  for (const pose of ALL_POSES) {
    if (c[SAMPLES_FOR_POSE[pose]].length < MIN_SAMPLES) {
      problems.push({ poses: [pose], message: `Your hand wasn't in view during the ${POSE_NAMES[pose]} pose` });
    }
  }

  let candidate = null;
  if (problems.length === 0) {
    candidate = buildCalibration(c.openSamples, c.togetherSamples, c.fistSamples);
    problems.push(...validateCalibration(candidate));
  }

  if (problems.length > 0) {
    offerCalibrationRetry(problems);
    return;
  }

  app.calibration = candidate;
  saveCalibration(app.calibration);
  $("calib-retry").classList.add("hidden");
  $("calib-phase").textContent = "Saved! Your bars now use your own range.";
  $("calib-result").textContent = describeCalibration(app.calibration);
}

// Lets you test the save/retry logic from the DevTools console without a hand:
//   handrehab.calib.openSamples = [...]; handrehab.calib.fistSamples = [...]; handrehab.debug.finishCalibration()
app.debug = { finishCalibration };

/** Show what went wrong and a Retry button for just the pose(s) that failed. */
function offerCalibrationRetry(problems) {
  // Union of every pose named by a problem, kept in the normal pose order.
  const named = new Set(problems.flatMap((p) => p.poses));
  const poses = ALL_POSES.filter((pose) => named.has(pose));
  app.calib.retryPoses = poses;
  $("calib-phase").textContent = problems.map((p) => p.message).join(". ") + ".";
  $("calib-result").textContent = "Nothing was saved. Retry those poses, or press Start to redo all three.";
  const btn = $("calib-retry");
  btn.textContent = "Retry: " + poses.map((pose) => POSE_NAMES[pose]).join(" + ");
  btn.classList.remove("hidden");
}

/** One line per finger, e.g. "index: open 176° / closed 62°". */
function describeCalibration(cal) {
  if (!cal.savedAt) return "Using default ranges (not calibrated).";
  const parts = FINGERS.map(
    (f) => `${f}: ${cal.fingers[f].open.toFixed(0)}° / ${cal.fingers[f].closed.toFixed(0)}°`
  );
  parts.push(`spread (wide / together): ${cal.spread.open.toFixed(0)}° / ${cal.spread.closed.toFixed(0)}°`);
  const rest = ["index", "middle", "ring", "pinky"].map((f) => `${f} ${cal.thumbRest[f].toFixed(2)}`);
  return "Open / closed – " + parts.join(", ") + ". Thumb resting distance (÷ palm): " + rest.join(", ");
}

/* ---------- Exercise view ---------- */

function renderExercisePicker() {
  $("exercise-picker").classList.remove("hidden");
  $("exercise-run").classList.add("hidden");
  $("exercise-summary").classList.add("hidden");

  const list = $("exercise-list");
  list.innerHTML = "";
  for (const ex of EXERCISES) {
    const card = document.createElement("button");
    card.className = "ex-card" + (ex.id === app.selectedExerciseId ? " is-selected" : "");
    card.innerHTML = `<strong>${ex.name}</strong><span>${ex.short}</span>`;
    card.addEventListener("click", () => {
      app.selectedExerciseId = ex.id;
      $("exercise-reps").value = ex.defaultReps;
      renderExercisePicker();
    });
    list.appendChild(card);
  }
  $("exercise-instruction").textContent = getExercise(app.selectedExerciseId).instruction;
}

function beginExercise() {
  const reps = Math.max(1, parseInt($("exercise-reps").value, 10) || 1);
  app.exercise = startExercise(app.selectedExerciseId, reps);
  $("exercise-picker").classList.add("hidden");
  $("exercise-summary").classList.add("hidden");
  $("exercise-run").classList.remove("hidden");
  $("ex-name").textContent = app.exercise.def.name;
  $("ex-instruction").textContent = app.exercise.def.instruction;
  $("ex-target").textContent = reps;
  renderExerciseRun();
}

function renderExerciseRun() {
  const s = app.exercise;
  $("ex-reps").textContent = s.reps;
  $("ex-hint").textContent = app.hand ? s.hint : "Show your hand to the camera";
  $("ex-detail").textContent = s.detail;
  $("ex-metric-fill").style.width = (s.metric || 0).toFixed(0) + "%";
}

/** Runs every frame while an exercise is active and a hand is visible. */
function tickExercise() {
  const s = app.exercise;
  const h = app.hand;
  const repCompleted = s.update({
    percents: h.percents,
    spreadPercent: h.spreadPercent,
    thumbDistances: h.thumbDistances,
    thumbRest: app.calibration.thumbRest,
  });
  renderExerciseRun();
  if (repCompleted) {
    // Quick flash on the big number so a rep is obvious on video.
    const el = $("ex-reps");
    el.classList.remove("flash");
    void el.offsetWidth; // restart the CSS animation
    el.classList.add("flash");
  }
  if (s.done) finishExercise();
}

function finishExercise() {
  const s = app.exercise;
  if (!s) return;
  const record = s.toRecord();
  if (s.reps > 0) saveSession(record); // don't save a session with zero reps
  app.exercise = null;

  $("exercise-run").classList.add("hidden");
  $("exercise-summary").classList.remove("hidden");
  $("sum-name").textContent = record.exerciseName;
  $("sum-score").textContent = record.score;
  $("sum-reps").textContent = `${record.reps} / ${record.targetReps}`;
  // Each exercise reports its own kind of range (see rangeTitle / rangeKeys in exercises.js).
  $("sum-range-title").textContent = record.rangeTitle;
  const body = $("sum-rom");
  body.innerHTML = "";
  for (const [key, value] of Object.entries(record.range)) {
    const row = document.createElement("tr");
    row.innerHTML = `<td>${key}</td><td>${value === null ? "–" : value + " %"}</td>`;
    body.appendChild(row);
  }
  $("sum-note").textContent = s.reps > 0 ? "Saved to Progress." : "No reps counted, so nothing was saved.";
}

/* ---------- Progress view ---------- */

function renderProgress() {
  const filter = $("progress-filter").value;
  const all = loadSessions();
  const sessions = filter === "all" ? all : all.filter((s) => s.exerciseId === filter);
  const def = filter === "all" ? null : getExercise(filter);

  // One chart line per range key of the chosen exercise. With "All exercises"
  // the keys don't match up, so we draw one line: each session's average range.
  const series = def
    ? def.rangeKeys.map((key) => ({
        key,
        label: key,
        color: seriesColor(key),
        values: sessions.map((s) => (s.range && s.range[key] !== undefined ? s.range[key] : null)),
      }))
    : [{ key: "average", label: "average range", color: seriesColor("average"), values: sessions.map(averageRange) }];
  drawChart($("progress-chart"), sessions, series);
  $("progress-caption").textContent = def
    ? `${def.rangeTitle}, one point per session (5th–95th percentile of readings).`
    : "Average range of motion per session across all exercises. Pick one exercise to see its own measures.";

  const body = $("progress-table");
  body.innerHTML = "";
  // Newest first in the table.
  [...sessions].reverse().forEach((s) => {
    const row = document.createElement("tr");
    const rom = Object.entries(s.range || {})
      .map(([key, v]) => `${key} ${v === null || v === undefined ? "–" : v}`)
      .join(" / ");
    row.innerHTML = `<td>${new Date(s.date).toLocaleString()}</td><td>${s.exerciseName}</td>` +
      `<td>${s.reps}/${s.targetReps}</td><td>${s.score}</td><td class="rom">${rom}</td>`;
    body.appendChild(row);
  });
  $("progress-empty").classList.toggle("hidden", sessions.length > 0);
  $("progress-export").disabled = all.length === 0;
}

/* ---------- Settings view ---------- */

function renderSettings() {
  $("set-fps").checked = app.settings.showFps;
  $("set-servo").checked = app.settings.servoEnabled;
  $("set-servo-invert").checked = app.settings.servoInvert;
  $("servo-controls").classList.toggle("hidden", !app.settings.servoEnabled);
  $("servo-status").textContent = app.servo.status;
  $("servo-connect").disabled = !isSerialSupported() || app.servo.connected;
  $("servo-disconnect").disabled = !app.servo.connected;
  $("settings-calib-info").textContent = describeCalibration(app.calibration);
  $("tracker-info").textContent = app.delegate ? `Tracker running on ${app.delegate}` : "Tracker not loaded";
}

function applyFpsVisibility() {
  fpsEl.classList.toggle("hidden", !app.settings.showFps);
}

/** Map open % to servo degrees and hand it to the serial link (non-blocking). */
function sendToServo(percents) {
  if (!app.settings.servoEnabled || !app.servo.connected) return;
  const angles = FINGERS.map((f) => {
    const deg = percents[f] * 1.8; // 0–100 % → 0–180°
    return app.settings.servoInvert ? deg : 180 - deg; // default: fist = 180°
  });
  app.servo.setAngles(angles);
}

/* ---------- the main loop ---------- */

function loop(now) {
  requestAnimationFrame(loop);
  if (!app.landmarker || video.readyState < 2) return;
  if (!VIEWS_WITH_CAMERA.includes(app.view)) return; // nothing to see, save CPU
  if (video.currentTime === app.lastVideoTime) return; // same frame as last time
  app.lastVideoTime = video.currentTime;
  updateFps(now);

  // 1. Track.
  const hand = detectHand(app.landmarker, video, now);
  drawHandOverlay(overlayCtx, hand ? hand.screen : null, overlay.width, overlay.height);

  if (!hand) {
    app.hand = null;
    app.smoother.reset();
    setStatus("No hand detected. Hold one hand up, palm facing the camera, about arm's length away.");
    updateBars(null);
    app.virtualHand.clear();
  } else {
    // 2. Angles → 3. smoothing → 4. percentages.
    const raw = fingerAngles(hand.world);
    raw.spread = totalSpread(hand.world);
    const smooth = app.smoother.filterAll(raw, now);
    app.hand = {
      landmarks: hand.screen,
      rawAngles: raw,
      angles: smooth,
      percents: allOpenPercents(smooth, app.calibration),
      spreadPercent: toOpenPercent(smooth.spread, app.calibration.spread),
      // 2D screen distances: depth guesses made real touches look far apart.
      thumbDistances: thumbTipDistances(hand.screen, video.videoWidth / video.videoHeight),
    };
    setStatus("");
    updateBars(app.hand.percents);
    app.virtualHand.update(hand.screen, app.hand.percents, video.videoWidth / video.videoHeight);
    sendToServo(app.hand.percents);
  }

  // 5. Whatever the current page needs.
  if (app.view === "live") renderLive();
  if (app.view === "calibrate") tickCalibration(now);
  if (app.view === "exercise" && app.exercise) {
    if (app.hand) tickExercise();
    else renderExerciseRun();
  }
}

/* ---------- startup ---------- */

async function init() {
  // Navigation buttons.
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.addEventListener("click", () => showView(b.dataset.view));
  });

  // Calibrate page.
  $("calib-start").addEventListener("click", () => beginCalibration(ALL_POSES));
  $("calib-retry").addEventListener("click", () => beginCalibration(app.calib.retryPoses));

  // Exercise page.
  $("exercise-reps").value = getExercise(app.selectedExerciseId).defaultReps;
  $("exercise-start").addEventListener("click", beginExercise);
  $("ex-finish").addEventListener("click", finishExercise);
  $("sum-again").addEventListener("click", renderExercisePicker);
  $("sum-progress").addEventListener("click", () => showView("progress"));

  // Progress page.
  const filter = $("progress-filter");
  for (const ex of EXERCISES) {
    const opt = document.createElement("option");
    opt.value = ex.id;
    opt.textContent = ex.name;
    filter.appendChild(opt);
  }
  filter.addEventListener("change", renderProgress);
  $("progress-export").addEventListener("click", () => downloadCsv(loadSessions()));
  window.addEventListener("resize", () => {
    if (app.view === "progress") renderProgress();
  });

  // Settings page.
  $("set-fps").addEventListener("change", (e) => {
    app.settings.showFps = e.target.checked;
    saveSettings();
    applyFpsVisibility();
  });
  $("set-servo").addEventListener("change", (e) => {
    app.settings.servoEnabled = e.target.checked;
    saveSettings();
    if (!e.target.checked && app.servo.connected) app.servo.disconnect();
    renderSettings();
  });
  $("set-servo-invert").addEventListener("change", (e) => {
    app.settings.servoInvert = e.target.checked;
    saveSettings();
  });
  $("servo-connect").addEventListener("click", async () => {
    await app.servo.connect();
    renderSettings();
  });
  $("servo-disconnect").addEventListener("click", async () => {
    await app.servo.disconnect();
    renderSettings();
  });
  app.servo.onStatus(() => {
    if (app.view === "settings") renderSettings();
  });
  $("set-clear-calib").addEventListener("click", () => {
    if (!confirm("Delete your calibration and go back to defaults?")) return;
    clearCalibration();
    app.calibration = loadCalibration();
    renderSettings();
  });
  $("set-clear-history").addEventListener("click", () => {
    if (!confirm("Delete all saved sessions? This cannot be undone.")) return;
    clearSessions();
    renderSettings();
  });
  applyFpsVisibility();

  // Camera, then the tracker. Each can fail with a message we show on screen.
  setStatus("Starting camera…");
  try {
    await startCamera(video);
  } catch (err) {
    setStatus(err.message, "error");
    return;
  }
  overlay.width = video.videoWidth;
  overlay.height = video.videoHeight;

  setStatus("Loading hand tracker (first time downloads ~8 MB)…");
  try {
    const { landmarker, delegate } = await createHandTracker();
    app.landmarker = landmarker;
    app.delegate = delegate;
  } catch (err) {
    console.error(err);
    setStatus("Could not load the hand tracking model. Check your internet connection and reload.", "error");
    return;
  }

  setStatus("Show your hand to the camera.");
  app.fps.since = performance.now();
  requestAnimationFrame(loop);
}

init();
