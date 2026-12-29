<p align="center">
  <img src="public/favicon.svg" alt="BeaconAR App Icon" width="96" height="96" />
</p>

<h1 align="center">BeaconAR</h1>

<p align="center">
  Augmented-reality solo avalanche beacon search trainer for Android (ARCore 6DoF) with a browser Virtual Walk simulator.
</p>

---

Practice avalanche transceiver searching anywhere — a park, backyard, or over a lunch break — without carrying a physical beacon or needing a partner to bury one. Select your open-space size, pick a real-world beacon interface, follow curved 457 kHz magnetic dipole flux lines in AR, and drop a probe pin to measure your exact accuracy.

## Releases & Features

> **No stable release yet.** The latest Android APK is available on the prerelease channel: **[v0.1.0-alpha.1](https://github.com/ausgarcia/avalanche-beacon-ar/releases/tag/v0.1.0-alpha.1)**.

### Features in Prerelease (`v0.1.0-alpha.1`)

- **Android ARCore 6DoF + Web Virtual Walk**: Native Capacitor ARCore plugin tracks your real-world position, heading, and floor height with optional live **Camera Pass-Through** (`On / Off` on Setup and `Cam On / Cam Off` in the search HUD), plus a browser/desktop Virtual Walk fallback (`WASD` / touch pad + Low/Stand snow-surface height toggle).
- **Configurable Open Space & Search Fidelity**:
  - **Small Space (5 × 5 m)** — Fine search & bracketing (min spawn 2.2 m)
  - **Medium Space (15 × 15 m)** — Coarse flux-line → fine search (min spawn 6 m)
  - **Large Field (40 × 40 m)** — Signal strip → coarse → fine search (min spawn 16 m)
  - **Custom Space** — Adjustable width, length, minimum spawn distance, and signal range
- **9 Beacon Models Across 6 Brands (Brand → Model Selector)**:
  - **Mammut**: Barryvox, Barryvox S2 (MIP LCD, 360° compass ring, burial list, acoustic on-line pitch cue)
  - **BCA**: Tracker 4 (classic LED distance + 5-LED direction arc)
  - **Black Diamond / Pieps**: Recon X, Pieps Pro IPS / Guide BT (inverted dark OLED-style display, IPS scan badge)
  - **Ortovox**: Diract Voice (voice cues + 360° arrow), Ortovox 3+ (warm amber LCD + 8-sector circular dial)
  - **Arva**: Neo BT Pro (wide cyan LCD, 5-arrow fan, 8-segment signal bar)
  - **Classic Analog**: Classic Analog F1 (no arrow or digital distance — steady 1 Hz pulse, 3D single-antenna sweep loudness, 5-LED strength bar, attenuator stages)
- **3D 457 kHz Magnetic Dipole Physics**: Models `B(r) = (3(m · r̂)r̂ - m) / r³` with random buried orientation, burial depth, flux-line bearing, U-turn detection, and model-specific fine-search thresholds.
- **Easy Mode (AR RF Field) & End-of-Search Reveal**: Progressively draws curved 457 kHz RF flux ribbons and arrowheads in AR as you walk, then reveals the full 3D dipole field loops and top-down debrief radar after probing so beginners can see why beacons curve toward the burial.
- **High-Contrast Outdoor Light UI**: Designed for legibility on bright snow and sunny days.
- **Probe Grading**: Tap **Start Probing (Guess Here)** to drop a probe pin and receive exact horizontal error (`Probe Strike ≤ 0.5 m`, `Spiral Hit ≤ 1.0 m`, or `Missed > 1.0 m`) with walking path, burial depth, time, and lowest reading.

## Screenshots

### Mobile (390 × 844)

| Setup (Brand → Model & Options) | Live Easy Mode AR Search | Probe Debrief Radar | 3D AR Dipole Reveal |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/mobile-setup.png" alt="Mobile Setup" width="200" /> | <img src="docs/screenshots/mobile-search-easy-mode.png" alt="Live AR Search with Easy Mode RF Field" width="200" /> | <img src="docs/screenshots/mobile-debrief-radar.png" alt="Probe Debrief Radar" width="200" /> | <img src="docs/screenshots/mobile-3d-reveal.png" alt="3D AR Dipole Field Reveal" width="200" /> |

### Desktop Web Simulator (1280 × 800)

<p align="center">
  <img src="docs/screenshots/desktop-setup.png" alt="Desktop Setup Screen" width="760" />
</p>

## Development

```bash
npm install
npm run dev        # Launch browser Virtual Walk dev server
npm test           # Run Vitest unit tests (dipole physics, spawning, models)
npm run build      # TypeScript typecheck + Vite production build
```

### Android APK Build

```bash
npm run android:sync
cd android && ./gradlew assembleDebug
# Output: android/app/build/outputs/apk/debug/app-debug.apk
```

> **Note:** BeaconAR is a training simulator and does not transmit or receive real 457 kHz avalanche transceiver signals. Never use it as a substitute for a real avalanche beacon in backcountry terrain.
