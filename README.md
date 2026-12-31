<h1>
  <img src="public/favicon.svg" alt="BeaconAR App Icon" width="40" height="40" align="absmiddle" />
  &nbsp;BeaconAR (<code>avalanche-beacon-ar</code>)
</h1>

<p align="center">
  <img src="docs/store/feature-graphic.png" alt="BeaconAR — Solo AR avalanche beacon search trainer" width="100%" />
</p>

Solo augmented-reality avalanche beacon search trainer for Android (ARCore 6DoF, portrait-locked) with an on-screen Joystick mode for no-space practice and 457 kHz magnetic dipole physics.

[![Release](https://img.shields.io/github/v/release/ausgarcia/avalanche-beacon-ar?label=release)](https://github.com/ausgarcia/avalanche-beacon-ar/releases/latest)

[Play in Browser (GitHub Pages)](https://ausgarcia.github.io/avalanche-beacon-ar/) · [Releases & Android APK](https://github.com/ausgarcia/avalanche-beacon-ar/releases/latest)

## Google Play Store Showcase

<p align="center">
  <img src="docs/store/phone-1.png" alt="Practice 457 kHz Searches — ARCore 6DoF + Joystick with dipole physics and AI partners" width="215" />
  <img src="docs/store/phone-2.png" alt="50m–200m Strip Drills — Multi-burial, multi-searcher, and 9 authentic beacon models" width="215" />
  <img src="docs/store/phone-3.png" alt="Pinpoint With Precision — Bracket Search heading-locked 15 cm micro-steps and motion-gated flux" width="215" />
  <img src="docs/store/phone-4.png" alt="Grade Every Probe Strike — Inspect burial error, team trails, and dipole flux loops" width="215" />
</p>

## Desktop Simulator

<p align="center">
  <img src="docs/screenshots/desktop.png" alt="BeaconAR desktop Joystick search screen with live RF flux line and companion callout" width="760" />
</p>

## Features in Release (`v0.2.0`)

Included in the [`v0.2.0`](https://github.com/ausgarcia/avalanche-beacon-ar/releases/tag/v0.2.0) Android APK and [GitHub Pages web app](https://ausgarcia.github.io/avalanche-beacon-ar/):

- **Bracket Search Precision Mode**: Dedicated heading-locked fine-search dock below 2 m (`0.15 m` tap micro-steps, `0.55 m/s` hold glide, inline `LOW` readout + `Reset`) replacing twitchy close-range movement.
- **50 m / 100 m / 200 m Strip Scenarios & Mode Recommendations**: Full-scale strip search presets (`50×60 m`, `60×100 m`, `80×200 m`) alongside compact `5×5 m`, `15×15 m`, `40×40 m`, and Custom spaces — with ARCore vs. Joystick recommendations on each tile and the cockpit.
- **Multiple Burials (1–3) & Multiple Searchers (1–3)**: Multi-burial probe-and-mark flow with worst-burial grading, plus AI companion rescuers sweeping parallel strip lanes with 3D AR markers, debrief radar trails, and live radio callouts.
- **Motion-Gated Flux Readings & Beacon Realism**: Regular mode requires active movement or beacon sweeping to refresh readings (while Easy/Training mode with `RF Field: On` keeps readings continuously on screen); BCA Tracker 4 accurately keeps all 5 directional LEDs off in fine/bracket search.
- **Quick-Launch Cockpit & Visual Slide-Over Pickers**: Zero-scroll mobile start screen showing your active kit with a live mini beacon preview, Open Space field-diagram tiles, Scenario picker, and brand-filtered Beacon preview cards.
- **ARCore 6DoF + Joystick Mode (No-Space Practice)**: Walk outdoors with live ARCore 6DoF floor tracking on supported Android phones, or practice anywhere in **Joystick** mode (4-way analog thumbstick + horizontal camera look slider/swipe) — portrait-locked on Android.
- **Official Stats (Easy Mode Excluded)**: Persisted slide-over stats dashboard tracking Best Probe, Average Probe, Strike Rate (`≤ 0.5 m`), Hit Rate (`≤ 1.0 m`), Avg Search Time, Fastest Strike Time, Total Practice Time, streaks, and recent drills — with an unranked confirmation popup when enabling Easy Mode (`RF Field`).
- **9 Beacon Models Across 6 Brands**: Mammut (Barryvox, Barryvox S2), BCA (Tracker 4), Black Diamond / Pieps (Recon X, Pieps Pro IPS / Guide BT), Ortovox (Diract Voice, 3+), Arva (Neo BT Pro), and Classic Analog (F1 with steady 1 Hz pulse, 3D single-antenna sweep loudness, 5-LED bar, and attenuator stages).
- **457 kHz Magnetic Dipole Simulation & Audio**: 3D dipole flux-line math (curved flux paths, U-turn detection, fine-search behavior, burial depth) paired with model-specific Web Audio beeps and Diract voice cues.
- **Easy Mode (AR RF Field) & End-of-Search Dipole Reveal**: Progressively draws curved 457 kHz flux-line ribbons and arrowheads in AR as you move, then reveals the full 3D dipole loops and top-down debrief radar after probing.
- **High-Contrast Outdoor Light UI & Camera Pass-Through Toggle**: Sunlight-readable UI with `Cam On / Cam Off` to switch between live ARCore camera pass-through and a solid snow-day backdrop.
- **Android Adaptive App Icon**: Custom B3a-1 BeaconAR adaptive launcher icon across all Android `mipmap-*dpi` densities and web favicon.

## Features in Prerelease

All current features are promoted into the [`v0.2.0`](https://github.com/ausgarcia/avalanche-beacon-ar/releases/tag/v0.2.0) release.

## Tech Stack

- **Web / UI**: TypeScript, Vite, HTML5 2D Canvas (3D projection overlay), Web Audio API
- **Native Android**: Capacitor 9, custom ARCore plugin (`ARTrackerPlugin`, `ARCameraRenderer`)
- **Testing**: Vitest

## Getting Started

### Prerequisites

- Node.js 20+ and npm
- For Android builds: Android SDK (`platform-tools`, `platforms;android-37.0`, `build-tools;37.0.0`) and JDK

### Development (Web Simulator)

```bash
npm install
npm run dev
```

Open the local Vite URL in a browser to practice with the Virtual Walk simulator (`WASD` / arrow keys to move and turn, `C` to toggle low/stand height, `Space` to probe).

### Scripts

```bash
npm test              # Run dipole & session unit tests (Vitest)
npm run build         # Type-check and build web bundle to dist/
npm run preview       # Preview the production web build
npm run android:sync  # Build web assets and sync into android/
```

### Android Debug APK

```bash
npm run android:sync
cd android && ./gradlew assembleDebug
```
