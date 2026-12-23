# PULSE LANTERN — Your Heartbeat Is the Wind 🏮

A signal-driven game built for the **Presage SmartSpectra SDK Challenge: Round Two** (DEV).

**Your breath is the lift. Your pulse is the wind.**
Breathe in and the lantern climbs; breathe out and it sinks. A faster pulse
blows a stronger wind — rings rush at you and each one is worth more — while a
calm pulse (62–82 bpm) earns a ×2 calm bonus. Thread golden rings, gather
stars, dodge storm clouds. 75 seconds, three shields, one very honest heart.

## Play right now (no camera, no key)

Open `index.html` in any browser. It runs on a clearly-labelled **simulated
signal**: hold `SPACE` / mouse / touch to inhale, release to exhale, and use
the pulse & breathing sliders (or Auto-breath) to feel how live signals drive
the game. Nothing is recorded; the page never opens a camera.

## Play with live SmartSpectra signals

The browser page cannot run the native SDK, so a tiny Node bridge does the
sensing and streams signals to the page over Server-Sent Events:

```
camera / recorded video ──▶ @smartspectra/node-sdk (sdk-bridge.mjs)
                            breathing + cardio metrics, telemetry OFF
                                   │  SSE  GET /signals
                                   ▼
                            index.html  { pulseRate, breathingRate, breathLevel }
```

### Setup

Requirements: Node.js ≥ 20 (24 LTS recommended); macOS Apple Silicon,
Linux x64/ARM64 (glibc ≥ 2.35), or Windows x64 — the platforms the
SmartSpectra Node SDK supports. `npm install` downloads the per-platform
native runtimes (a few hundred MB total); there is no install script.

1. Get a free API key (no credit card) at <https://physiology.presagetech.com>
2. Install and run one of:

```bash
npm install

# Recorded-video demo (nobody on camera) — CC BY 4.0 clip, see ATTRIBUTION.md
SMARTSPECTRA_API_KEY=your_key npm run demo:file
#   = node sdk-bridge.mjs --file ./demo/face.mp4 --fps 30

# Live webcam (only on a person who explicitly consents)
SMARTSPECTRA_API_KEY=your_key npm run demo:camera
#   = node sdk-bridge.mjs --camera --consent
```

3. Open <http://127.0.0.1:8123/> — the badge flips to
   `LIVE · PRESAGE SMARTSPECTRA SDK` as soon as real metrics arrive.
   Without a key the bridge still serves the game in simulated mode.

Never commit your key (`.env` is git-ignored; see `.env.example`).

### How the SDK integration works (`sdk-bridge.mjs`)

```js
import { SmartSpectraSDK, CameraSelection, breathingMetrics, cardioMetrics, decodeMetrics }
  from '@smartspectra/node-sdk';

const sdk = new SmartSpectraSDK({
  apiKey: process.env.SMARTSPECTRA_API_KEY,
  requestedMetrics: [...breathingMetrics, ...cardioMetrics],
  enableTelemetry: false,
});
sdk.on('metrics', (buf) => {
  const m = decodeMetrics(buf);
  const breathingRate = m.breathing?.rate?.at(-1)?.value;      // /min
  const chestTrace    = m.breathing?.upperTrace?.at(-1)?.value; // -> breathLevel 0..1
  const pulseRate     = m.cardio?.pulseRate?.at(-1)?.value;     // bpm
  // ...broadcast to the game over SSE at ~10 Hz
});
sdk.useFile('./demo/face.mp4', { interframeDelayMs: Math.round(1000 / 30) }); // or
sdk.useCamera(CameraSelection.default);
sdk.start();
```

Two details that matter:

- **`useFile()` must be paced at the clip's real frame rate.**
  `interframeDelayMs: 0` means "as fast as possible", which drops frames and
  starves the metrics. The bridge always paces at `--fps`.
- **Chest trace → lift.** The raw chest-breathing trace is normalized with
  slow min/max tracking per session into `breathLevel` 0..1, so inhaling
  literally lifts the lantern in real time, not just the breathing rate.

## How it responds to human signals

| Live signal | Game effect |
|---|---|
| Chest breathing trace | Lantern altitude (inhale = climb, exhale = sink) |
| Breathing rate | HUD + breath waveform; sets the rhythm you fly to |
| Pulse rate | Wind speed (scroll speed) and ring score multiplier ×1.0–×2.6 |
| Pulse in calm zone 62–82 bpm | ×2 calm bonus on every ring |

The design tension is real physiology: chasing a high score speeds your heart
up, which makes the game harder; calming down pays double but flies slower.
You cannot fake it — the SDK is reading the actual person (or the actual
recorded person in `useFile` demo mode).

## Consent and data handling

- **Simulated mode (default):** no camera, no microphone, no recording, no network.
- **Live camera mode:** the bridge refuses to start without an explicit
  `--consent` flag, and it should only ever point at a person who agreed.
- **Recorded-video mode:** uses a CC BY 4.0 licensed dataset clip
  (see `ATTRIBUTION.md`); nobody from this project appears on camera.
- **Storage/sharing/retention:** the game and bridge store nothing, log no
  vitals to disk, and share nothing. Signals exist only in memory and on the
  local SSE stream. The SDK authenticates the API key with Presage's service
  over the network (required for measurement); SDK telemetry is explicitly
  disabled with `enableTelemetry: false`. No optional AI/LLM service is used.
- **Not a medical device.** Wellness toy only: no diagnosis or treatment
  claims, no medical decision-making, no covert or non-consensual monitoring.

## Files

- `index.html` — the whole game, single file, zero dependencies
- `sdk-bridge.mjs` — SmartSpectra Node SDK bridge (camera / `useFile` → SSE)
- `demo/` — where the CC BY 4.0 demo clip goes (git-ignored, see `ATTRIBUTION.md`)
- `screenshots/` — start screen and gameplay

## License

MIT for the code in this repo. The SmartSpectra SDK is proprietary and
governed by Presage's own terms. Demo video data: CC BY 4.0, see `ATTRIBUTION.md`.
