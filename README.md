# HandRehab

A browser-based hand rehabilitation coach built for the 2026 Congressional App
Challenge (TX-22) by Jamil Chagani and Kaiden, Elkins High School.

Point a webcam at your hand and HandRehab tracks all five fingers, calibrates
to your own range of motion, guides you through four rehab exercises with a rep
counter, and charts your progress over time. Plain HTML, CSS and JavaScript on
top of MediaPipe Hand Landmarker. No install, no account, no server.

**Live app:** https://jrchagani-blip.github.io/handrehab/app/

**Code and full write-up:** see the [`app/`](app/) folder. Its
[README](app/README.md) explains what the app does, who it's for, how the
angle math works, how to run it locally, known limits and credits. AI use
during development is documented in [`app/AI_USE_LOG.md`](app/AI_USE_LOG.md).

## Run locally

```bash
cd app
python3 -m http.server 8000
```

Then open http://localhost:8000 in Chrome and allow the camera.
