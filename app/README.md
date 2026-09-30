# HandRehab

A browser-based hand rehabilitation coach. Point a webcam at your hand and
HandRehab tracks all five fingers, measures how far each one bends, guides you
through four rehab exercises, counts your reps, and charts your range of motion
over time. Everything runs in the browser: no app store, no account, no server.

Built for the Congressional App Challenge.

## Who it's for

People rebuilding hand movement after an injury, surgery, a stroke, or with
arthritis, who have been given hand exercises to do at home but have no way to
see whether they are improving. HandRehab turns "open and close your hand ten
times" into something you can see, count and track.

It is a practice aid, not a medical device. Use it alongside, not instead of,
a therapist's plan.

## What it does

- **Live view**: webcam with a 21-point hand skeleton drawn on top, five
  finger angles and a mirrored cartoon hand that bends with you.
- **Calibrate**: three poses, 2 s each: open hand with fingers spread, open
  hand with fingers together, then a fist. From then on every finger is shown
  as 0–100 % of *your* range.
- **Exercises**: Full Fist, Finger Spread, Thumb Opposition, Individual
  Finger Lift. Each one shows an instruction, counts reps, shows live per-finger
  bars, and ends with a score.
- **Progress**: every finished exercise is saved in the browser. A line chart
  shows range of motion over time, using each exercise's own measure (bend per
  finger, spread, thumb reach). Export to CSV.
- **Optional servo hand**: a Settings toggle streams five servo angles over USB
  (Web Serial) so a 3D-printed hand can copy your movements.

## How the math works

MediaPipe gives us 21 points on the hand every frame (wrist, plus four joints
on each finger). For each finger we take three points in a row and measure the
angle at the middle one:

```
     MCP (knuckle)                    A
        \                              \
         PIP  <-- angle here            B  <-- θ = angle at B
        /                              /
     DIP                               C

     cos θ = (A−B) · (C−B) / (|A−B| · |C−B|)        θ = acos(...)
```

A straight finger gives about 180°. A fully bent finger gives a much smaller
angle. The thumb uses its own three joints (CMC, MCP, IP). We do this on
MediaPipe's *world* landmarks, which are real 3D coordinates in meters, so the
angle doesn't change when you tilt your hand.

Those raw angles jitter a little every frame, so each one goes through a
**One Euro filter** (`js/filter.js`): a low-pass filter that smooths hard when
the finger is still and relaxes when it moves fast, so the numbers are steady
but never laggy.

Then **calibration** turns degrees into a percentage:

```
open % = (angle − your fist angle) / (your open angle − your fist angle) × 100
```

Finger **spread** is the angle between neighbouring fingers' first bones
(knuckle to middle joint). We don't use the fingertips because in a fist they
curl across each other and would read as "spread".

Calibration is **checked before it's saved**: if a finger stayed above 140° in
the fist pose, or the spread pose wasn't wider than the fingers-together pose,
the app refuses and lets you redo just those poses.
**Thumb touches** are measured on the 2D picture, not in 3D, because the depth
estimate is unreliable when the thumb crosses the palm. Calibration records
how far the thumb tip sits from each fingertip with the hand open. Each frame
the thumb is matched to the fingertip it is nearest to; a touch counts when
that distance drops below 35 % of the resting value, and the finger is
released when the thumb lifts above 55 % or lands on another fingertip.

**Reps** use two thresholds (hysteresis): a Full Fist rep only counts when the
hand goes below 25 % open and then back above 75 %. A wobble around one line
can't create fake reps.

**Range of motion** is the 95th percentile of an exercise's readings minus
the 5th, so one glitchy frame can't set it. Each exercise measures what it
trains: Full Fist tracks bend per finger, Finger Spread tracks spread, Thumb
Opposition tracks how close the thumb got to each fingertip, and Finger Lift
tracks each finger's bend only on its own turn.

**Score** = half for reps completed + half for average range of motion.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page: camera stage, five views, all the buttons |
| `styles.css` | Layout and colours (dark, big numbers, phone-friendly) |
| `js/main.js` | Wires everything: views, frame loop, calibration flow, exercise flow |
| `js/tracking.js` | Camera, MediaPipe HandLandmarker (GPU → CPU fallback), skeleton drawing |
| `js/angles.js` | All the geometry + calibration storage |
| `js/filter.js` | One Euro filter |
| `js/exercises.js` | The four exercises, rep counter, scoring |
| `js/virtualHand.js` | 2D cartoon hand drawn from the landmarks |
| `js/progress.js` | Session history, canvas line chart, CSV export |
| `js/serial.js` | Optional Web Serial link to a servo hand |

## Run it locally

The browser only allows camera access on `https://` or `localhost`, so you
can't just double-click `index.html`. Any static server works:

```bash
cd app
python3 -m http.server 8000
```

Then open <http://localhost:8000> in Chrome or Edge (Safari and Firefox work
too, except for the optional servo feature). Allow the camera when asked.

The first load downloads the MediaPipe runtime and the hand model (about 8 MB)
from the CDN; after that the browser caches them.

## Deploy to GitHub Pages

1. Push the repo to GitHub (public).
2. GitHub Pages can only serve from the repo root or a `/docs` folder. Either
   copy the contents of `app/` to the repo root, or rename `app/` to `docs/`.
3. Repo → Settings → Pages → Source: "Deploy from a branch", pick the branch
   and the folder, Save.
4. After a minute the site is live at `https://<user>.github.io/<repo>/`.
   It's https, so the camera prompt works on phones and laptops.

## Known limits

- **Lighting**: backlight (a window behind you) makes tracking drop out. Face
  the light.
- **Too close / cut off**: keep the whole hand, including the wrist, inside
  the frame, roughly arm's length from the camera.
- **Fingers touching or overlapping** confuse the model. Finger Lift is the
  most sensitive to this.
- **Thumb depth**: the thumb mostly moves toward the camera, and depth is the
  least accurate axis, so the thumb reading is the noisiest.
- **One hand at a time.** Tracking is set to a single hand.
- **Calibration is per browser.** It lives in `localStorage`, so a new device
  or a cleared browser needs a new calibration.
- **Not medical advice.**

## Credits

- Hand tracking: [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker)
  by Google, loaded from jsDelivr (`@mediapipe/tasks-vision`).
- Smoothing: the One Euro filter, Géry Casiez, Nicolas Roussel and Daniel
  Vogel, CHI 2012.
- Everything else is plain HTML, CSS and JavaScript with no other dependencies.
