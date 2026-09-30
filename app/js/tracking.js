/**
 * tracking.js – camera + MediaPipe hand tracking + skeleton drawing.
 *
 * MediaPipe Tasks Vision is loaded straight from the jsDelivr CDN. The version
 * is pinned so a new release can't change behaviour the week of the demo.
 * The model file (hand_landmarker.task) is downloaded from Google's storage
 * the first time and cached by the browser.
 */

import {
  FilesetResolver,
  HandLandmarker,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/vision_bundle.mjs";

const WASM_PATH = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm";
const MODEL_PATH =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

/** Pairs of landmark indices that get a line between them (the "skeleton"). */
export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],          // thumb
  [0, 5], [5, 6], [6, 7], [7, 8],          // index
  [0, 9], [9, 10], [10, 11], [11, 12],     // middle
  [0, 13], [13, 14], [14, 15], [15, 16],   // ring
  [0, 17], [17, 18], [18, 19], [19, 20],   // pinky
  [5, 9], [9, 13], [13, 17],               // across the knuckles
];

/** Colour for each landmark index, grouped by finger (matches the bars/virtual hand). */
export const FINGER_COLORS = {
  thumb: "#f4a261",
  index: "#2ec4b6",
  middle: "#4cc9f0",
  ring: "#c77dff",
  pinky: "#ffd166",
  palm: "#e5e7eb",
};

function colorForLandmark(i) {
  if (i === 0) return FINGER_COLORS.palm;
  if (i <= 4) return FINGER_COLORS.thumb;
  if (i <= 8) return FINGER_COLORS.index;
  if (i <= 12) return FINGER_COLORS.middle;
  if (i <= 16) return FINGER_COLORS.ring;
  return FINGER_COLORS.pinky;
}

/**
 * Ask for the front camera and attach it to the <video> element.
 * Throws an Error with a friendly `message` the UI can show directly.
 */
export async function startCamera(videoEl) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error(
      "This browser can't open a camera here. Use Chrome, Edge or Safari over https:// or localhost."
    );
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    videoEl.srcObject = stream;
    // Wait until the browser knows the video size, so canvases can match it.
    await new Promise((resolve) => {
      if (videoEl.readyState >= 1) resolve();
      else videoEl.onloadedmetadata = () => resolve();
    });
    await videoEl.play();
    return stream;
  } catch (err) {
    throw new Error(friendlyCameraError(err));
  }
}

/** Translate getUserMedia's error names into something a person can act on. */
function friendlyCameraError(err) {
  switch (err && err.name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return "Camera permission was denied. Click the camera icon in the address bar, allow access, then reload the page.";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "No camera was found on this device.";
    case "NotReadableError":
    case "TrackStartError":
      return "The camera is busy in another app (Zoom, FaceTime...). Close it and reload.";
    default:
      return "Could not start the camera: " + (err && err.message ? err.message : err);
  }
}

/**
 * Download the WASM runtime and the hand model, then build a HandLandmarker.
 * We try the GPU first (faster, uses WebGL) and fall back to the CPU if the
 * GPU version fails to build on this machine.
 * Returns { landmarker, delegate } where delegate is "GPU" or "CPU".
 */
export async function createHandTracker() {
  const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
  const options = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_PATH, delegate },
    runningMode: "VIDEO", // we call detectForVideo() with a timestamp each frame
    numHands: 1,
    minHandDetectionConfidence: 0.5,
    minHandPresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });

  try {
    const landmarker = await HandLandmarker.createFromOptions(vision, options("GPU"));
    return { landmarker, delegate: "GPU" };
  } catch (err) {
    console.warn("GPU delegate failed, falling back to CPU:", err);
    const landmarker = await HandLandmarker.createFromOptions(vision, options("CPU"));
    return { landmarker, delegate: "CPU" };
  }
}

/**
 * Run the tracker on the current video frame.
 * Returns { screen, world } for the first hand, or null if no hand is seen.
 *   screen – 21 points with x, y in 0–1 (fractions of the frame). For drawing.
 *   world  – 21 points with x, y, z in meters, centred on the hand. For math.
 * `timestampMs` must always go up (use performance.now()).
 */
export function detectHand(landmarker, videoEl, timestampMs) {
  const result = landmarker.detectForVideo(videoEl, timestampMs);
  if (!result || !result.landmarks || result.landmarks.length === 0) return null;
  return { screen: result.landmarks[0], world: result.worldLandmarks[0] };
}

/**
 * Draw the skeleton lines and the 21 joint dots on the overlay canvas.
 * The canvas is the same size as the video, and it is mirrored with CSS
 * (transform: scaleX(-1)) together with the video, so we can draw in plain
 * video coordinates here and it will still line up.
 */
export function drawHandOverlay(ctx, screenLandmarks, width, height) {
  ctx.clearRect(0, 0, width, height);
  if (!screenLandmarks) return;

  // Lines first so the dots sit on top.
  ctx.lineWidth = Math.max(2, width / 320);
  ctx.lineCap = "round";
  for (const [a, b] of HAND_CONNECTIONS) {
    const p = screenLandmarks[a];
    const q = screenLandmarks[b];
    ctx.strokeStyle = colorForLandmark(b);
    ctx.beginPath();
    ctx.moveTo(p.x * width, p.y * height);
    ctx.lineTo(q.x * width, q.y * height);
    ctx.stroke();
  }

  // Joint dots.
  const radius = Math.max(3, width / 200);
  screenLandmarks.forEach((p, i) => {
    ctx.fillStyle = colorForLandmark(i);
    ctx.beginPath();
    ctx.arc(p.x * width, p.y * height, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#0f1115";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });
}
