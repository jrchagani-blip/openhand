/**
 * serial.js – optional link to a servo hand over the Web Serial API.
 *
 * When enabled in Settings, the app sends one line of text about 20 times a
 * second, five servo angles separated by commas, e.g.
 *     "12,150,148,160,155\n"
 * An Arduino sketch reads each line and moves five servos. Nothing here is
 * awaited by the main loop, so a slow or unplugged device can never freeze
 * the tracking. In browsers without Web Serial (Safari, Firefox) every
 * function is a safe no-op and the UI just shows "not supported".
 */

const SEND_INTERVAL_MS = 50; // 20 Hz
const BAUD_RATE = 115200;

/** True in Chrome / Edge on desktop; false in Safari, Firefox, and most phones. */
export function isSerialSupported() {
  return typeof navigator !== "undefined" && "serial" in navigator;
}

/**
 * Creates the link object. Use it like:
 *   const servo = createServoLink();
 *   await servo.connect();         // must be called from a button click
 *   servo.setAngles([0, 90, 90, 90, 90]);  // every frame; cheap, just stores the numbers
 *   await servo.disconnect();
 */
export function createServoLink() {
  let port = null;
  let writer = null;
  let timer = null;
  let latestLine = null; // newest angles waiting to be sent
  let busy = false;      // true while a write is in flight
  let status = isSerialSupported() ? "Not connected" : "Web Serial not supported in this browser";
  const encoder = new TextEncoder();
  const listeners = new Set();

  function setStatus(text) {
    status = text;
    for (const fn of listeners) fn(text);
  }

  /** Called every 50 ms. Sends the latest line if the previous write has finished. */
  function tick() {
    if (!writer || busy || latestLine === null) return;
    busy = true;
    const line = latestLine;
    latestLine = null;
    writer
      .write(encoder.encode(line))
      .catch((err) => {
        console.warn("Serial write failed", err);
        setStatus("Write failed – device unplugged?");
      })
      .finally(() => {
        busy = false;
      });
  }

  return {
    get connected() {
      return writer !== null;
    },
    get status() {
      return status;
    },

    /** Get told whenever the status text changes (for the Settings page). */
    onStatus(fn) {
      listeners.add(fn);
    },

    /** Ask the user to pick a serial port and open it. Must run from a click. */
    async connect() {
      if (!isSerialSupported()) return false;
      try {
        port = await navigator.serial.requestPort();
        await port.open({ baudRate: BAUD_RATE });
        writer = port.writable.getWriter();
        timer = setInterval(tick, SEND_INTERVAL_MS);
        setStatus("Connected – sending angles at 20 Hz");
        return true;
      } catch (err) {
        // "NotFoundError" just means the user closed the port chooser.
        if (err && err.name === "NotFoundError") setStatus("No port chosen");
        else setStatus("Could not open port: " + (err.message || err));
        port = null;
        writer = null;
        return false;
      }
    },

    /** Store the newest angles. Values are rounded to whole degrees, 0–180. */
    setAngles(angles) {
      if (!writer) return;
      latestLine =
        angles.map((a) => Math.round(Math.min(180, Math.max(0, a)))).join(",") + "\n";
    },

    async disconnect() {
      if (timer) clearInterval(timer);
      timer = null;
      latestLine = null;
      try {
        if (writer) {
          await writer.close().catch(() => {});
          writer.releaseLock();
        }
        if (port) await port.close();
      } catch (err) {
        console.warn("Serial close problem", err);
      }
      writer = null;
      port = null;
      setStatus("Not connected");
    },
  };
}
