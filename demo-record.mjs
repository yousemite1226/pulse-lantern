// PULSE LANTERN — one-command demo recording helper (Windows-friendly).
//
// What it does, all in one process:
//   1. Serves the game at http://127.0.0.1:8123/ and streams live signals
//      to it over SSE (/signals) — same bridge logic as sdk-bridge.mjs.
//   2. Runs the SmartSpectra SDK on the recorded CC BY 4.0 clip via
//      useFile() (default ./face-a.avi, the clip verified on 2026-12-23).
//   3. Prints a CLEAN log: one signal line per second, validation only
//      when the code changes (no "Hold still" spam). The same lines are
//      written to demo-log.txt next to this script.
//
// Usage (PowerShell, in the folder that has face-a.avi + index.html):
//   $env:PRESAGE_API_KEY="your key"        # never recorded, never logged
//   node demo-record.mjs                   # defaults: ./face-a.avi, 30 fps
//   node demo-record.mjs ./face-a.avi      # explicit clip path
// Then open http://127.0.0.1:8123/ in the browser, arrange the game
// window + this terminal side by side, and screen-record 60-90 s.
// Stop with Ctrl+C. The API key is read from the environment only and
// is never printed or written to the log file.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createWriteStream, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const videoArg = args.find((a) => !a.startsWith('--')) ?? './face-a.avi';
const fpsIdx = args.indexOf('--fps');
const fps = fpsIdx >= 0 ? Number(args[fpsIdx + 1]) : 30;
const PORT = Number(process.env.PORT || 8123);
const apiKey = process.env.PRESAGE_API_KEY || process.env.SMARTSPECTRA_API_KEY;

if (!apiKey) {
  console.error('Set PRESAGE_API_KEY first (free key: https://physiology.presagetech.com).');
  console.error('PowerShell:  $env:PRESAGE_API_KEY="your key"');
  process.exit(2);
}
const video = resolve(videoArg);
if (!existsSync(video)) {
  console.error(`Video not found: ${video}`);
  console.error('Put face-a.avi next to this script, or pass its path: node demo-record.mjs <path>');
  process.exit(2);
}
if (!existsSync(join(here, 'index.html'))) {
  console.error('index.html not found next to demo-record.mjs — keep them in the same folder.');
  process.exit(2);
}

// ---- clean log: terminal + demo-log.txt, identical lines, no key ever ----
const t0 = Date.now();
const stamp = () => {
  const s = Math.floor((Date.now() - t0) / 1000);
  return `[${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}]`;
};
const logStream = createWriteStream(join(here, 'demo-log.txt'), { flags: 'w' });
function log(line) {
  const out = `${stamp()} ${line}`;
  console.log(out);
  logStream.write(out + '\n');
}
log('PULSE LANTERN demo — live SmartSpectra signal via useFile()');
log(`clip: ${videoArg} @ ${fps} fps (CC BY 4.0 MCD-rPPG, see ATTRIBUTION.md)`);
log(`game: http://127.0.0.1:${PORT}/  — open it, wait for the LIVE badge, then record`);

// ---- game server + SSE (same as sdk-bridge.mjs) ----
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
      'cache-control': 'no-cache', connection: 'keep-alive',
    });
    res.write(': pulse-lantern signals\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
  } else {
    res.writeHead(404); res.end('not found');
  }
});
server.listen(PORT, '127.0.0.1');

// ---- SDK: dual metrics, chest trace normalized to breathLevel 0..1 ----
const { SmartSpectraSDK, ProcessingStatus, breathingMetrics, cardioMetrics } =
  await import('@smartspectra/node-sdk');
// decodeMetrics MUST come from /messages (root export returns raw Buffer).
const { decodeMetrics } = await import('@smartspectra/node-sdk/messages');

const sdk = new SmartSpectraSDK({
  apiKey,
  requestedMetrics: [...breathingMetrics, ...cardioMetrics],
  enableTelemetry: false,
});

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

let lastSent = 0, lastLog = 0, lastValidation = null;
let sawPulse = false, sawBreathing = false;
sdk.on('metrics', (buf) => {
  const m = decodeMetrics(buf);
  if (!m || Buffer.isBuffer(m)) return;
  const breathingRate = m.breathing?.rate?.at(-1)?.value;
  const pulseRate = m.cardio?.pulseRate?.at(-1)?.value;
  const breathLevel = normalizeChest(m.breathing?.upperTrace?.at(-1)?.value);
  const now = Date.now();
  if (now - lastSent >= 100 &&
      (breathingRate || pulseRate || breathLevel !== undefined)) {
    lastSent = now;
    broadcast({ breathingRate, pulseRate, breathLevel, source: 'smartspectra' });
  }
  if (pulseRate) sawPulse = true;
  if (breathingRate) sawBreathing = true;
  if (now - lastLog >= 1000 && (pulseRate || breathingRate || breathLevel !== undefined)) {
    lastLog = now;
    log(`pulse=${pulseRate?.toFixed(1) ?? '–'} bpm  breathing=${breathingRate?.toFixed(1) ?? '–'}/min  breathLevel=${breathLevel?.toFixed(2) ?? '–'}`);
  }
});
// Validation only on change — this is what kills the per-frame spam.
sdk.on('validationStatus', (code, _ts, hint) => {
  if (code !== lastValidation) {
    lastValidation = code;
    log(`validation: ${code} ${hint ?? ''}`.trim());
  }
});
sdk.on('error', (code, message, retryable) =>
  log(`SmartSpectra error ${code}: ${message} (retryable=${retryable})`));

let started = false;
const settled = new Promise((resolvePromise) => {
  sdk.on('processingStatus', (status) => {
    if (status === ProcessingStatus.kRunning) started = true;
    if (started && (status === ProcessingStatus.kIdle ||
                    status === ProcessingStatus.kError)) resolvePromise();
  });
});

// Forward slashes: the native layer on Windows rejects backslash paths
// (verified 2026-12-23 — MP4 also failed to open; MJPEG AVI works).
sdk.useFile(video.replaceAll('\\', '/'), { interframeDelayMs: Math.round(1000 / fps) });
sdk.start();

process.on('SIGINT', async () => {
  log('stopped by user (Ctrl+C)');
  try { await sdk.stopAsync(); await sdk.destroy(); } catch { /* already down */ }
  logStream.end();
  process.exit(0);
});

await settled;
await sdk.destroy();
log(sawPulse && sawBreathing
  ? 'OK: pulse and breathing readings appeared — clip finished, Ctrl+C to stop the server'
  : 'FAIL: clip finished without both pulse and breathing readings');
logStream.end();
// Keep serving the game until Ctrl+C so the recording can end gracefully.
