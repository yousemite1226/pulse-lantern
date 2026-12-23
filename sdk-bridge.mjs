// PULSE LANTERN — Presage SmartSpectra SDK bridge (Node.js)
//
// Serves index.html and streams live breathing/pulse to it over SSE (/signals).
// The browser page never opens a camera; all sensing happens here, in Node,
// through the official @smartspectra/node-sdk.
//
// Usage:
//   SMARTSPECTRA_API_KEY=... node sdk-bridge.mjs --file ./demo/face.mp4 --fps 30
//   SMARTSPECTRA_API_KEY=... node sdk-bridge.mjs --camera --consent
//   node sdk-bridge.mjs            # no key -> simulated signal only (still playable)
//
// Consent rules enforced here:
//   * --camera refuses to start without an explicit --consent flag.
//   * --file is for a recording you have the rights/consent to use
//     (this repo's demo plan: CC BY 4.0 MCD-rPPG clip, see ATTRIBUTION.md).
//   * Telemetry is disabled (enableTelemetry: false). Nothing is recorded
//     or stored by this bridge; signals live only in memory / SSE.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const has = (name) => args.includes(name);

const PORT = Number(process.env.PORT || 8123);
const apiKey = process.env.PRESAGE_API_KEY || process.env.SMARTSPECTRA_API_KEY;
const filePath = opt('--file');
const fps = Number(opt('--fps') || 30);
const useCamera = has('--camera');

const clients = new Set();
function broadcast(obj) {
  const line = `data: ${JSON.stringify(obj)}\n\n`;
  for (const res of clients) res.write(line);
}

const server = createServer(async (req, res) => {
  if (req.url === '/' || req.url === '/index.html') {
    const html = await readFile(join(here, 'index.html'));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(html);
  } else if (req.url === '/signals') {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    res.write(': pulse-lantern signals\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
  } else {
    res.writeHead(404); res.end('not found');
  }
});
server.listen(PORT, '127.0.0.1', () =>
  console.log(`PULSE LANTERN at http://127.0.0.1:${PORT}/  (simulated signal until the SDK streams)`));

if (!apiKey) {
  console.log([
    '',
    'No SMARTSPECTRA_API_KEY set -> simulated mode only. The game is fully playable.',
    'For live signals: get a free key (no credit card) at https://physiology.presagetech.com',
    'then:  npm install && SMARTSPECTRA_API_KEY=your_key node sdk-bridge.mjs --file ./demo/face.mp4 --fps 30',
    '',
  ].join('\n'));
} else if (!filePath && !useCamera) {
  console.log('API key present but no input chosen. Add --file <video.mp4> or --camera --consent.');
} else if (useCamera && !has('--consent')) {
  console.error('Refusing to open the camera without --consent. '
    + 'Only run --camera on a person who has explicitly agreed to be sensed.');
  process.exitCode = 2;
} else {
  // Dynamic import so simulated mode works without installing the native SDK
  // (npm install downloads a few hundred MB of per-platform runtimes).
  const { SmartSpectraSDK, CameraSelection, breathingMetrics, cardioMetrics } =
    await import('@smartspectra/node-sdk');
  // decodeMetrics MUST come from /messages: the root export returns the raw
  // Buffer unless setMetricsClass() was called (official headless-testing doc).
  const { decodeMetrics } = await import('@smartspectra/node-sdk/messages');

  const sdk = new SmartSpectraSDK({
    apiKey,
    requestedMetrics: [...breathingMetrics, ...cardioMetrics],
    enableTelemetry: false,
  });

  // Chest trace -> breathLevel 0..1 via rolling 15 s min-max (see below).
  // Rolling 15 s min-max (5th/95th percentile) normalization.
  // The old session-wide min/max only ever widened: an early warm-up
  // transient stretched the range, after which real breathing occupied a
  // tiny fraction around the middle and the lantern barely moved.
  const chestWindow = []; // {t, v} for the last 15 seconds
  let smoothedLevel = 0.5, lastChestAt = 0;
  const normalizeChest = (v, now = Date.now()) => {
    if (!Number.isFinite(v)) return undefined;
    chestWindow.push({ t: now, v });
    while (chestWindow.length && now - chestWindow[0].t > 15000) chestWindow.shift();
    if (chestWindow.length < 8 || now - chestWindow[0].t < 1000) return smoothedLevel;
    const sorted = chestWindow.map((p) => p.v).sort((a, b) => a - b);
    const pct = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    let lo = pct(0.05), hi = pct(0.95);
    if (hi - lo < 1e-9) return smoothedLevel;
    const pad = (hi - lo) * 0.1; lo -= pad; hi += pad; // avoid pinning at 0/1
    const raw = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
    const dt = lastChestAt ? Math.min(1, (now - lastChestAt) / 1000) : 0.1;
    lastChestAt = now;
    smoothedLevel += (raw - smoothedLevel) * (1 - Math.exp(-dt / 0.3)); // ~0.3 s smoothing
    return smoothedLevel;
  };

  let lastSent = 0;
  sdk.on('metrics', (buf) => {
    const now = Date.now();
    if (now - lastSent < 100) return; // ~10 Hz is plenty for game physics
    lastSent = now;
    const m = decodeMetrics(buf);
    if (!m || Buffer.isBuffer(m)) return;
    const breathingRate = m.breathing?.rate?.at(-1)?.value;
    const pulseRate = m.cardio?.pulseRate?.at(-1)?.value;
    const breathLevel = normalizeChest(m.breathing?.upperTrace?.at(-1)?.value);
    if (breathingRate || pulseRate || breathLevel !== undefined) {
      broadcast({ breathingRate, pulseRate, breathLevel, source: 'smartspectra' });
      console.log(`live  pulse=${pulseRate?.toFixed?.(1) ?? '–'} bpm  breathing=${breathingRate?.toFixed?.(1) ?? '–'}/min  breathLevel=${breathLevel?.toFixed?.(2) ?? '–'}`);
    }
  });
  sdk.on('validationStatus', (code, _ts, hint) => console.log('validation:', code, hint));
  sdk.on('error', (code, message, retryable) =>
    console.error('SmartSpectra error', code, message, 'retryable=', retryable));
  sdk.on('processingStatus', (status) => console.log('processing status:', status));

  if (filePath) {
    // Real-time pacing matters: interframeDelayMs=0 ("as fast as possible")
    // makes the SDK drop frames and starve the metrics. Pace at the clip fps.
    sdk.useFile(filePath, { interframeDelayMs: Math.round(1000 / fps) });
    console.log(`useFile(${filePath}) at ${fps} fps — recorded-video demo mode, nobody on camera.`);
  } else {
    sdk.useCamera(CameraSelection.default);
    console.log('useCamera(default) — live webcam mode (consent flag given).');
  }
  sdk.start();

  process.on('SIGINT', async () => {
    try { await sdk.stopAsync(); await sdk.destroy(); } finally { process.exit(0); }
  });
}
