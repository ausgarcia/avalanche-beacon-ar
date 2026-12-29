<h1>
  <img src="public/favicon.svg" alt="BeaconAR App Icon" width="40" height="40" align="absmiddle" />
  &nbsp;BeaconAR (<code>avalanche-beacon-ar</code>)
</h1>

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

Included in the latest [`v0.1.0-alpha.1`](https://github.com/ausgarcia/avalanche-beacon-ar/releases/tag/v0.1.0-alpha.1) Android APK:

- **ARCore 6DoF Tracking + Virtual Walk Fallback**: Live camera background and real-world 6DoF floor tracking on ARCore-capable Android devices, with a touch/keyboard (`WASD` / arrow keys) Virtual Walk simulator on web or unsupported devices.
- **Open-Space Presets & Custom Dimensions**: Small Space / Fine Search (`5 × 5 m`), Medium Space / Coarse → Fine (`15 × 15 m`), Large Field / Full Search (`40 × 40 m`), plus Custom Space width, length, minimum spawn distance (auto-clamped to fit), and signal range sliders.
- **9 Beacon Models Across 6 Brands (Brand → Model Selector)**: Mammut (Barryvox, Barryvox S2), BCA (Tracker 4), Black Diamond / Pieps (Recon X, Pieps Pro IPS / Guide BT), Ortovox (Diract Voice, 3+), Arva (Neo BT Pro), and Classic Analog (F1 with steady 1 Hz pulse, 3D single-antenna sweep loudness, 5-LED bar, and attenuator stages).
- **457 kHz Magnetic Dipole Simulation & Audio**: 3D dipole flux-line math (curved flux paths, U-turn detection, fine-search arrow hideout, burial depth) paired with model-specific Web Audio beeps and Diract voice cues.
- **Easy Mode (AR RF Field) & End-of-Search Dipole Reveal**: Progressively draws curved 457 kHz flux-line ribbons and arrowheads in AR as you walk, then reveals the full 3D dipole loops and top-down debrief radar after probing.
- **High-Contrast Outdoor Light UI & Camera Pass-Through Toggle**: Sunlight-readable UI with a `Camera Pass-Through` toggle (`On / Off` on Setup and `Cam On / Cam Off` in the search HUD) to switch between live ARCore camera and a solid snow-day backdrop.
- **Start Probing, Low/Stand Height Toggle & Collapsible Debrief**: Probe guess workflow (`Space` or button) graded as Probe Strike (`≤ 0.5 m`), Spiral Hit (`≤ 1.0 m`), or Miss (`> 1.0 m`), crouch toggle (`Low`/`Stand` or `C` key) for fine-search bracketing, and collapsible `Inspect AR` / `Show Summary` debrief card.
- **Android Adaptive App Icon**: Custom B3a-1 BeaconAR adaptive launcher icon across all Android `mipmap-*dpi` densities and web favicon.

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
