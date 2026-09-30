/**
 * virtualHand.js – the cartoon hand on the right side of the screen.
 *
 * Version 1 is a 2D drawing made straight from the 21 screen landmarks:
 * a filled palm, thick rounded finger "bones", and joint dots. Each finger is
 * tinted by how open it is (red = closed, green = open) so a viewer can read
 * the hand at a glance even from across the room.
 *
 * The whole thing is behind one small interface so it can be swapped for a
 * Three.js rigged hand later without touching main.js:
 *
 *   const hand = createVirtualHand(canvasElement);
 *   hand.update(screenLandmarks, openPercents, videoAspect);  // every frame
 *   hand.clear();                                            // when no hand
 */

import { FINGERS, FINGER_JOINTS, FINGER_TIPS, LM } from "./angles.js";

/** Palm outline: wrist → thumb base → knuckles → back to wrist. */
const PALM_OUTLINE = [LM.WRIST, LM.THUMB_CMC, LM.INDEX_MCP, LM.MIDDLE_MCP, LM.RING_MCP, LM.PINKY_MCP];

/** Blend from red (0 %) through yellow (50 %) to green (100 %). */
function percentColor(percent) {
  const hue = (percent / 100) * 120; // 0 = red, 120 = green
  return `hsl(${hue.toFixed(0)} 80% 55%)`;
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
}

export function createVirtualHand(canvas) {
  const ctx = canvas.getContext("2d");

  /**
   * Work out where each landmark goes on the canvas.
   * - x is multiplied by the video's aspect ratio so the hand isn't squashed
   *   (screen landmarks are fractions of width and height, which differ).
   * - We scale so the palm is always the same size on screen, otherwise the
   *   hand would zoom in and out as you move closer to the camera.
   * - x is mirrored so the drawing behaves like a mirror, same as the video.
   */
  function projectLandmarks(landmarks, aspect) {
    const W = canvas.width;
    const H = canvas.height;
    const pts = landmarks.map((p) => ({ x: p.x * aspect, y: p.y }));

    // Palm length (wrist to middle knuckle) in the same units.
    const wrist = pts[LM.WRIST];
    const midMcp = pts[LM.MIDDLE_MCP];
    const palmLen = Math.hypot(midMcp.x - wrist.x, midMcp.y - wrist.y) || 0.1;
    const scale = (0.24 * H) / palmLen;

    // Centre the drawing on the average of all points.
    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;

    return pts.map((p) => ({
      x: W / 2 - (p.x - cx) * scale, // minus = mirrored
      y: H / 2 + (p.y - cy) * scale,
    }));
  }

  function drawPalm(pts) {
    ctx.beginPath();
    PALM_OUTLINE.forEach((i, n) => {
      if (n === 0) ctx.moveTo(pts[i].x, pts[i].y);
      else ctx.lineTo(pts[i].x, pts[i].y);
    });
    ctx.closePath();
    ctx.fillStyle = "#2a2f3a";
    ctx.strokeStyle = "#3b4150";
    ctx.lineJoin = "round";
    ctx.lineWidth = canvas.height * 0.06;
    ctx.stroke();
    ctx.fill();
  }

  function drawFinger(pts, finger, percent) {
    const [a, b, c] = FINGER_JOINTS[finger];
    const tip = FINGER_TIPS[finger];
    const chain = finger === "thumb" ? [LM.WRIST, a, b, c, tip] : [a, b, c, tip];
    const color = percentColor(percent);

    // Thick rounded line through the joints = the finger.
    ctx.beginPath();
    chain.forEach((i, n) => {
      if (n === 0) ctx.moveTo(pts[i].x, pts[i].y);
      else ctx.lineTo(pts[i].x, pts[i].y);
    });
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = canvas.height * 0.055;
    ctx.stroke();

    // Small dark joint dots so bends are easy to see.
    ctx.fillStyle = "rgba(15, 17, 21, 0.55)";
    for (const i of [a, b, c]) {
      ctx.beginPath();
      ctx.arc(pts[i].x, pts[i].y, canvas.height * 0.012, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return {
    /** Draw the hand for this frame. `percents` is { thumb: 0–100, ... }. */
    update(screenLandmarks, percents, aspect = 4 / 3) {
      fitCanvasToDisplay(canvas);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const pts = projectLandmarks(screenLandmarks, aspect);
      drawPalm(pts);
      for (const finger of FINGERS) drawFinger(pts, finger, percents[finger]);
    },

    /** Blank the canvas and show a hint when no hand is tracked. */
    clear(message = "No hand") {
      fitCanvasToDisplay(canvas);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#6b7280";
      ctx.font = `${Math.round(canvas.height * 0.08)}px system-ui, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(message, canvas.width / 2, canvas.height / 2);
    },
  };
}
