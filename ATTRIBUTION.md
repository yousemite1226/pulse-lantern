# Attribution — demo face video (useFile mode)

The demo is recorded **without anyone from this project on camera**. The
SmartSpectra SDK reads a pre-recorded, openly licensed face video through its
public `useFile()` input, played back at the clip's own frame rate.

## Source

- **Dataset:** MCD-rPPG (Multi-Camera Dataset for Remote Photoplethysmography)
- **Hugging Face:** https://huggingface.co/datasets/kyegorov/mcd_rppg
- **Paper:** Egorov, K., Botman, S., Blinov, P., Zubkova, G., Ivaschenko, A.,
  Kolsanov, A., & Savchenko, A. (2025). *Gaze into the Heart: A Multi-View
  Video Dataset for rPPG and Health Biomarkers Estimation.* Proceedings of
  the 33rd ACM International Conference on Multimedia.
  DOI: 10.1145/3746027.3758255
- **License:** **CC BY 4.0** (as stated on the dataset card) — use and
  adaptation allowed with attribution, which this file + the DEV post provide.
- Dataset: 3,600 synchronized recordings (600 subjects × resting/post-exercise
  × 3 cameras), frontal webcam / FullHD camcorder / phone camera views.

## Clip actually used (downloaded 2026-12-23, not redistributed)

- File: `video/1020_IriunWebcam_before.avi` (subject 1020, phone-webcam view,
  resting state, 640×480) from the dataset above, CC BY 4.0.
- Prepared locally as `demo/face.mp4`: first 50 s, H.264, 30 fps, no audio
  (git-ignored; fetched by whoever runs the demo).

## How to prepare the clip (not redistributed in this repo)

1. From the dataset's Files tab, download **one** frontal, resting-state
   recording of a single subject (phone-camera or webcam view).
2. Trim/transcode to a 30–60 s, well-lit, mostly-still-face H.264 MP4 at 30 fps:

   ```bash
   ffmpeg -i INPUT -t 45 -r 30 -c:v libx264 -pix_fmt yuv420p -an demo/face.mp4
   ```

3. Run: `SMARTSPECTRA_API_KEY=your_key npm run demo:file`

`demo/*.mp4` is git-ignored on purpose: the clip is fetched from the dataset
by whoever runs the demo, with this attribution attached, rather than being
re-hosted here.

## Alternatives if the dataset download is unavailable

- Any face video you recorded **of yourself, with your own consent**, fed
  through the same `--file` path (keep it local; don't commit it).
- A consenting volunteer on live camera: `npm run demo:camera`
  (bridge enforces an explicit `--consent` flag).
- Do **not** substitute stock footage or another person's video without a
  license/consent that covers this use.

## Chest-framing variant (2026-12-23)

SDK validation on the Iriun clip repeatedly reported code 7 ("Place more of
the chest in view") — subject too small/low in frame. `demo/face-chest.avi`
is derived from the same subject's USB-camera recording
(`video/1020_USBVideo_before.avi`, same dataset, CC BY 4.0): seconds 10–60,
cropped 480×360 at (0,120) to center head+shoulders+upper chest, scaled to
640×480, MJPEG AVI 30 fps. Crop/scale only — no synthetic motion or signal.

## Chest-framing candidates A/B/C (2026-12-23)

Validation code 7 persisted on subject 1020 (Iriun original and USB crop),
including with cardio-only metrics, so three further resting-state (`_before`)
subjects from the same dataset (CC BY 4.0) were prepared as MJPEG AVI
640×480, 30 fps, 50 s (seconds 10–60 of each source), no audio. Crop/scale/pad
only — no synthetic motion or signal:

- `demo/face-a.avi` ← `video/4187_FullHDwebcam_before.avi`, native framing,
  no crop. Head in upper third, both shoulders and torso fill lower half.
- `demo/face-b.avi` ← `video/7437_FullHDwebcam_before.avi`, cropped
  560×420 at (40,50), scaled to 640×480. Subject centered, larger face,
  shoulders/chest occupy lower half.
- `demo/face-c.avi` ← `video/1749_FullHDwebcam_before.avi`, scaled to
  544×408 and padded to 640×480 (wall-colour pad) so the whole upper body
  including waist sits inside the frame instead of being cut at the bottom.

**Verified 2026-12-23** (Windows, `@smartspectra/node-sdk`, dual
cardio+breathing metrics): `demo/face-a.avi` passes validation
(code 0, "Hold still and record") and produces live readings —
pulse 73.7 bpm at rest, run completed OK. This is the clip used for
the demo video (see `demo-record.mjs`). Note: on Windows the native
layer failed to open MP4 (H.264) files and backslash paths; MJPEG AVI
with forward-slash paths works.
