<h1>
  <img src="public/favicon.svg" alt="BeaconAR App Icon" width="40" height="40" align="absmiddle" />
  &nbsp;BeaconAR (<code>avalanche-beacon-ar</code>)
</h1>

<p align="center">
  <img src="docs/store/feature-graphic.png" alt="BeaconAR — Solo AR avalanche beacon search trainer" width="100%" />
</p>

Solo augmented-reality avalanche beacon search trainer for Android (ARCore 6DoF, portrait-locked) with an on-screen Joystick mode for no-space practice and 457 kHz magnetic dipole physics.

[![Release](https://img.shields.io/github/v/release/ausgarcia/avalanche-beacon-ar?label=release)](https://github.com/ausgarcia/avalanche-beacon-ar/releases/latest)

[Live Web App (GitHub Pages)](https://ausgarcia.github.io/avalanche-beacon-ar/) · [Releases & Android APK](https://github.com/ausgarcia/avalanche-beacon-ar/releases/latest)

## Google Play Store Showcase

<p align="center">
  <img src="docs/store/phone-1.png" alt="Practice 457 kHz Searches — ARCore 6DoF + Joystick look & strafe with dipole physics" width="215" />
  <img src="docs/store/phone-2.png" alt="Train With Your Beacon — Quick-Launch Cockpit with 9 models across 6 brands, visual spaces, and Official Stats" width="215" />
  <img src="docs/store/phone-3.png" alt="Authentic Beacon Displays — Model-specific LED, LCD, and 457 kHz audio beeps" width="215" />
  <img src="docs/store/phone-4.png" alt="Grade Every Probe Strike — Inspect burial error, walked path, and dipole flux loops" width="215" />
</p>

## Desktop Simulator

<p align="center">
  <img src="docs/screenshots/desktop.png" alt="BeaconAR desktop Joystick search screen" width="760" />
</p>

## Features in Release (`v0.1.1`)

Included in the [`v0.1.1`](https://github.com/ausgarcia/avalanche-beacon-ar/releases/tag/v0.1.1) Android APK and [GitHub Pages web app](https://ausgarcia.github.io/avalanche-beacon-ar/):

- **Quick-Launch Cockpit & Visual Slide-Over Pickers**: Zero-scroll mobile start screen showing your active kit with a live mini beacon preview, horizontal slide-over Open Space field-diagram tiles (`5×5m`, `15×15m`, `40×40m`, and Custom), and brand-filtered Beacon visual preview cards.
- **ARCore 6DoF + Joystick Mode (No-Space Practice)**: Walk outdoors with live ARCore 6DoF floor tracking on supported Android phones, or switch to **Joystick** mode with a 4-way walk/strafe thumbstick (`▲ ▼ ◀ ▶`), dedicated `↺ CAMERA ↻` horizontal look slider, horizontal swipe-to-pan anywhere above the dock (independent multi-touch supported), and `Crouch Low` / `Stand Up` — portrait-locked on Android.
- **Official Stats & Easy Mode Unranked Warning**: Persisted slide-over stats dashboard tracking Best Probe, Average Probe, Strike Rate (`≤ 0.5 m`), Hit Rate (`≤ 1.0 m`), Avg Search Time, Fastest Strike Time, Total Practice Time, streaks, and recent drills. Enabling Easy Mode (`RF Field`) from the home cockpit or mid-drill shows an `EASY MODE • UNRANKED` confirmation popup so players know RF-assisted runs won't count toward Official Stats.
- **9 Beacon Models Across 6 Brands**: Mammut (Barryvox, Barryvox S2), BCA (Tracker 4), Black Diamond / Pieps (Recon X, Pieps Pro IPS / Guide BT), Ortovox (Diract Voice, 3+), Arva (Neo BT Pro), and Classic Analog (F1 with steady 1 Hz pulse, 3D single-antenna sweep loudness, 5-LED bar, and attenuator stages).
- **457 kHz Magnetic Dipole Simulation & Audio**: 3D dipole flux-line math (curved flux paths, U-turn detection, fine-search arrow hideout, burial depth) paired with model-specific Web Audio beeps and Diract voice cues.
- **Easy Mode (AR RF Field) & End-of-Search Dipole Reveal**: Progressively draws curved 457 kHz flux-line ribbons and arrowheads in AR as you move, then reveals the full 3D dipole loops and top-down debrief radar after probing.
- **High-Contrast Outdoor Light UI & Camera Pass-Through Toggle**: Sunlight-readable UI with `Cam On / Cam Off` to switch between live ARCore camera pass-through and a solid snow-day backdrop.
- **Start Probing & Collapsible AR Debrief**: Graded Probe Strike (`≤ 0.5 m`), Spiral Hit (`≤ 1.0 m`), or Miss (`> 1.0 m`) with collapsible `Inspect AR` / `Show Summary` debrief.
- **Android Adaptive App Icon**: Custom B3a-1 BeaconAR adaptive launcher icon across all Android `mipmap-*dpi` densities and web favicon.

## Features in Prerelease

All current features are promoted into the [`v0.1.1`](https://github.com/ausgarcia/avalanche-beacon-ar/releases/tag/v0.1.1) release.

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

Open the local Vite URL in a browser to practice with the Joystick simulator (`WASD` / arrow keys to move and turn, `C` to toggle low/stand height, `Space` to probe, or drag the on-screen thumbstick and `↺ CAMERA ↻` slider).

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

## License

All rights reserved. See [LICENSE](LICENSE).
