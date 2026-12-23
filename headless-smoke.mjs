// Headless SmartSpectra check: feed a recorded face video via useFile(),
// log pulse/breathing readings, exit non-zero if none appear.
// Follows the official doc: https://presagetech.com/docs/smartspectra-sdk/nodejs/headless-testing-in-ci
//
// Usage:
//   npm install
//   PRESAGE_API_KEY=<your key> node headless-smoke.mjs [video.mp4] [--fps 30]
// Key is read from the environment only — never commit it, never paste it in chat.

import { SmartSpectraSDK, ProcessingStatus, breathingMetrics, cardioMetrics }
  from '@smartspectra/node-sdk';
// decodeMetrics from /messages always decodes with the bundled Metrics class;
// the root export returns the raw Buffer unless setMetricsClass() was called.
import { decodeMetrics } from '@smartspectra/node-sdk/messages';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';

const apiKey = process.env.PRESAGE_API_KEY || process.env.SMARTSPECTRA_API_KEY;
if (!apiKey) {
  console.error('Set PRESAGE_API_KEY in the environment first (free key: https://physiology.presagetech.com).');
  process.exit(2);
}
const args = process.argv.slice(2);
const video = resolve(args.find((a) => !a.startsWith('--')) ?? './demo/face.mp4');
console.log('video:', video, 'exists:', existsSync(video));
const fpsIdx = args.indexOf('--fps');
const fps = fpsIdx >= 0 ? Number(args[fpsIdx + 1]) : 30;

const sdk = new SmartSpectraSDK({
  apiKey,
  requestedMetrics: [...breathingMetrics, ...cardioMetrics],
  enableTelemetry: false,
});

let sawPulse = false, sawBreathing = false, lastLog = 0;
sdk.on('metrics', (buf) => {
  const m = decodeMetrics(buf);
  const pulse = m.cardio?.pulseRate?.at(-1)?.value;
  const breathing = m.breathing?.rate?.at(-1)?.value;
  if (pulse) sawPulse = true;
  if (breathing) sawBreathing = true;
  const now = Date.now();
  if (now - lastLog >= 1000 && (pulse || breathing)) {
    lastLog = now;
    console.log(`pulse=${pulse?.toFixed(1) ?? '–'} bpm  breathing=${breathing?.toFixed(1) ?? '–'}/min`);
  }
});
sdk.on('validationStatus', (code, _ts, hint) => console.log('validation:', code, hint));
sdk.on('error', (code, message, retryable) => {
  console.error(`SmartSpectra error ${code}: ${message} (retryable=${retryable})`);
  process.exitCode = 1;
});

const settled = new Promise((resolve) => {
  let started = false;
  sdk.on('processingStatus', (status) => {
    if (status === ProcessingStatus.kRunning) started = true;
    if (started && (status === ProcessingStatus.kIdle || status === ProcessingStatus.kError)) resolve();
  });
});

// Pace at the clip's real frame rate; unpaced playback drops frames.
sdk.useFile(video, { interframeDelayMs: Math.round(1000 / fps) });
sdk.start();
await settled;
await sdk.destroy();

if (!sawPulse || !sawBreathing) {
  console.error('FAIL: no pulse/breathing readings were produced');
  process.exit(1);
}
console.log('OK: pulse and breathing readings appeared');
