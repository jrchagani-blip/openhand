/**
 * progress.js – session history, the line chart, and CSV export.
 *
 * Every finished exercise is saved as one record in localStorage:
 *   {
 *     date: "2026-10-05T18:32:10.000Z",
 *     exerciseId: "fingerSpread", exerciseName: "Finger Spread",
 *     reps: 10, targetReps: 10, score: 87,
 *     rangeTitle: "Spread range",
 *     range: { spread: 62 }          // one entry per range key of that exercise
 *   }
 * Full Fist stores five finger entries, Finger Lift and Thumb Opposition
 * store four (index..pinky), Finger Spread stores one. Each value is a
 * 0–100 range of motion (see exercises.js). No backend – the data lives only
 * in this browser.
 */

import { FINGER_COLORS } from "./tracking.js";

const STORAGE_KEY = "handrehab.sessions";

/** Colour for each chart line, keyed by range key. */
export const SERIES_COLORS = {
  ...FINGER_COLORS,
  spread: "#ff7b9c",
  average: "#e5e7eb",
};

export function seriesColor(key) {
  return SERIES_COLORS[key] || "#e5e7eb";
}

/** All saved sessions, oldest first. */
export function loadSessions() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    // Records saved by the first version stored five finger ranges as
    // `bestRange`. Read them as if they were a Full Fist-style range so old
    // sessions still show up.
    for (const s of list) {
      if (s.bestRange && !s.range) {
        s.range = s.bestRange;
        s.rangeTitle = "Bend range per finger";
      }
    }
    return list;
  } catch (err) {
    console.warn("Could not read session history", err);
    return [];
  }
}

/** Append one record and save. */
export function saveSession(record) {
  const list = loadSessions();
  list.push(record);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export function clearSessions() {
  localStorage.removeItem(STORAGE_KEY);
}

/** Mean of a session's range values (ignoring keys with no reading), or null. */
export function averageRange(record) {
  const values = Object.values(record.range || {}).filter((v) => v !== null && v !== undefined);
  if (values.length === 0) return null;
  return Math.round(values.reduce((s, v) => s + v, 0) / values.length);
}

/** "10/5" style short date for chart labels. */
function shortDate(isoString) {
  const d = new Date(isoString);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** Make the canvas's pixel size match its CSS size (sharp on retina screens). */
function fitCanvasToDisplay(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return dpr;
}

/**
 * Draw a line chart on a plain <canvas>, no chart library.
 *   sessions – the records being shown (one x position each, oldest first)
 *   series   – the lines: [{ key, label, color, values }] where values has one
 *              number (0–100) or null per session. Nulls leave a gap.
 */
export function drawChart(canvas, sessions, series) {
  const dpr = fitCanvasToDisplay(canvas);
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const font = (px) => `${Math.round(px * dpr)}px system-ui, sans-serif`;
  const pad = { left: 46 * dpr, right: 16 * dpr, top: 34 * dpr, bottom: 34 * dpr };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  // Y axis: 0–100 % with grid lines every 25.
  ctx.strokeStyle = "#2a2f3a";
  ctx.fillStyle = "#9ca3af";
  ctx.font = font(12);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.lineWidth = 1 * dpr;
  for (let v = 0; v <= 100; v += 25) {
    const y = pad.top + plotH - (v / 100) * plotH;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(W - pad.right, y);
    ctx.stroke();
    ctx.fillText(v + "%", pad.left - 8 * dpr, y);
  }

  // Legend across the top.
  let lx = pad.left;
  ctx.textAlign = "left";
  for (const line of series) {
    ctx.fillStyle = line.color;
    ctx.fillRect(lx, pad.top - 24 * dpr, 12 * dpr, 12 * dpr);
    ctx.fillStyle = "#e5e7eb";
    ctx.fillText(line.label, lx + 16 * dpr, pad.top - 18 * dpr);
    lx += 16 * dpr + ctx.measureText(line.label).width + 18 * dpr;
  }

  if (sessions.length === 0) {
    ctx.fillStyle = "#6b7280";
    ctx.font = font(16);
    ctx.textAlign = "center";
    ctx.fillText("No sessions yet – finish an exercise to see progress here.", W / 2, pad.top + plotH / 2);
    return;
  }

  // X positions: sessions evenly spaced left to right.
  const n = sessions.length;
  const xAt = (i) => (n === 1 ? pad.left + plotW / 2 : pad.left + (i / (n - 1)) * plotW);
  const yAt = (v) => pad.top + plotH - (v / 100) * plotH;

  // One line per series. A null value breaks the line and gets no dot.
  for (const line of series) {
    ctx.strokeStyle = line.color;
    ctx.fillStyle = line.color;
    ctx.lineWidth = 2 * dpr;
    ctx.beginPath();
    let penDown = false;
    line.values.forEach((v, i) => {
      if (v === null || v === undefined) {
        penDown = false;
        return;
      }
      if (penDown) ctx.lineTo(xAt(i), yAt(v));
      else ctx.moveTo(xAt(i), yAt(v));
      penDown = true;
    });
    ctx.stroke();
    line.values.forEach((v, i) => {
      if (v === null || v === undefined) return;
      ctx.beginPath();
      ctx.arc(xAt(i), yAt(v), 3.5 * dpr, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Date labels: skip some if there are too many to fit.
  ctx.fillStyle = "#9ca3af";
  ctx.font = font(12);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const labelEvery = Math.max(1, Math.ceil((n * 40 * dpr) / plotW));
  sessions.forEach((s, i) => {
    if (i % labelEvery === 0 || i === n - 1) {
      ctx.fillText(shortDate(s.date), xAt(i), pad.top + plotH + 8 * dpr);
    }
  });
}

/** Every range key any exercise can store, in CSV column order. */
const CSV_RANGE_KEYS = ["thumb", "index", "middle", "ring", "pinky", "spread"];

/**
 * Turn the session list into CSV text (opens in Excel / Google Sheets).
 * The `rangeType` column says what the range numbers mean for that row;
 * keys the exercise doesn't track are left blank.
 */
export function sessionsToCsv(sessions) {
  const header = ["date", "exercise", "reps", "targetReps", "score", "rangeType", ...CSV_RANGE_KEYS];
  const rows = sessions.map((s) => [
    s.date,
    s.exerciseName,
    s.reps,
    s.targetReps,
    s.score,
    s.rangeTitle || "",
    ...CSV_RANGE_KEYS.map((k) => (s.range && s.range[k] !== null && s.range[k] !== undefined ? s.range[k] : "")),
  ]);
  return [header, ...rows].map((r) => r.join(",")).join("\n");
}

/** Trigger a download of the CSV file in the browser. */
export function downloadCsv(sessions, filename = "handrehab-progress.csv") {
  const blob = new Blob([sessionsToCsv(sessions)], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
