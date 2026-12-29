# BeaconAR (`avalanche-beacon-ar`)

<p align="center">
  <img src="docs/store/feature-graphic.png" alt="BeaconAR — Solo AR avalanche beacon search trainer" width="100%" />
</p>

Solo augmented-reality avalanche beacon search trainer for Android (ARCore 6DoF) with a browser-based Virtual Walk simulator and 457 kHz magnetic dipole physics.

[![Prerelease](https://img.shields.io/github/v/release/ausgarcia/avalanche-beacon-ar?include_prereleases&label=prerelease)](https://github.com/ausgarcia/avalanche-beacon-ar/releases)

[Releases & Android APK](https://github.com/ausgarcia/avalanche-beacon-ar/releases)

## Google Play Store Showcase

<p align="center">
  <img src="docs/store/phone-1.png" alt="Practice 457 kHz Searches — ARCore 6DoF tracking with curved dipole flux physics" width="215" />
  <img src="docs/store/phone-2.png" alt="Train With Your Beacon — Six brands with custom park or yard search spaces" width="215" />
  <img src="docs/store/phone-3.png" alt="Authentic Beacon Displays — Model-specific LED, LCD, and 457 kHz audio beeps" width="215" />
  <img src="docs/store/phone-4.png" alt="Grade Every Probe Strike — Inspect burial error, walked path, and dipole flux loops" width="215" />
</p>

## Desktop Simulator

<p align="center">
  <img src="docs/screenshots/desktop.png" alt="BeaconAR desktop Virtual Walk search screen" width="760" />
</p>

## Features in Release

No stable release has been published yet. All builds so far are prereleases.

## Features in Prerelease (`v0.1.0-alpha.1`)

Included in the [`v0.1.0-alpha.1`](https://github.com/ausgarcia/avalanche-beacon-ar/releases/tag/v0.1.0-alpha.1) Android APK:

- **ARCore 6DoF Tracking + Virtual Walk Fallback**: Live camera background and real-world 6DoF floor tracking on ARCore-capable Android devices, with a touch/keyboard (`WASD` / arrow keys) Virtual Walk simulator on web or unsupported devices.
- **Open-Space Presets & Custom Dimensions**: Small Space / Fine Search (`5 × 5 m`), Medium Space / Coarse → Fine (`15 × 15 m`), Large Field / Full Search (`40 × 40 m`), plus Custom Space width, length, minimum spawn distance, and signal range sliders.
- **457 kHz Magnetic Dipole Simulation & Audio**: 3D dipole flux-line math (curved flux paths, U-turn detection, fine-search arrow hideout, burial depth) paired with model-specific Web Audio beeps.
- **4 Initial Beacon Models**: Mammut Barryvox, BCA Tracker 4, Black Diamond / Pieps Recon X, and Ortovox Diract Voice.
- **Start Probing & Debrief Radar**: Probe guess workflow (`Space` or button) graded as Probe Strike (`≤ 0.5 m`), Spiral Hit (`≤ 1.0 m`), or Miss (`> 1.0 m`), with exact horizontal error, AR target/probe reveal, and a top-down debrief radar.

### Unreleased on `main` (ahead of `v0.1.0-alpha.1`)

- **9 Beacon Models Across 6 Brands**: Added Mammut Barryvox S2, Pieps Pro IPS / Guide BT, Ortovox 3+, Arva Neo BT Pro, and Classic Analog (F1) with brand-tabbed selection and model-specific faces.
- **Easy Mode (AR RF Field)**: Live 457 kHz curved flux-line overlay and discovered field samples rendered in AR as you move.
- **Post-Probe Dipole Field & Collapsible Debrief**: Full dipole flux loops on the AR overlay and debrief radar, plus a collapsible result card (`Inspect AR` / `Show Summary`) with Virtual Walk inspection controls.
- **Camera Pass-Through Toggle & High-Contrast Backdrop**: Switch between live AR camera pass-through and a solid outdoor-readable snow-day backdrop.
- **Low/Stand Height Toggle & Custom Space Validation**: Crouch toggle (`Low`/`Stand` or `C` key) for fine-search bracketing near the ground, plus automatic clamping of minimum spawn distance to fit custom spaces.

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
