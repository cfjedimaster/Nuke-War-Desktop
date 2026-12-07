# Nuke War Desktop

> *"A strange game. The only winning move is not to play."*

An ambient, 100% self-running desktop simulation inspired by the 1983 *WarGames* NORAD / WOPR War Room display. Open the window on your desktop and watch global thermonuclear war play out over and over at a human-watchable pace—rendered in strictly monochrome 1980s vector CRT graphics.

![WOPR Strategic Simulation Screenshot](docs/screenshot.png)

## Features

- **100% Self-Running Ambient Loop**: Starts with a brief `LOGON: JOSHUA` terminal boot, then cycles endlessly through 30 classic *WarGames* scenarios (`U.S. FIRST STRIKE`, `USSR FIRST STRIKE`, `NATO / WARSAW PACT`, `FAR EAST STRATEGY`, `CUBAN PROVOCATION`, `ICELAND MAXIMUM`, and more).
- **Human-Watchable Pacing**: Each war unfolds over ~50–60 seconds across `BRIEFING`, `FIRST STRIKE`, `RETALIATION`, `ESCALATION`, and `ASSESSMENT` (`WINNER: NONE`), followed by a vintage CRT scanline wipe into the next scenario.
- **1983 Monochrome Vector Graphics**: Crisp vector coastlines and faint 1983 political borders (with unified USSR, Yugoslavia, and Czechoslovakia borders), DEW Line radar perimeter, sweeping NORAD/BMEWS radar cones, solid (US/NATO) vs. dashed (USSR/Warsaw Pact) parabolic trajectories, mid-flight MIRV reentry splits, expanding concentric detonation shockwaves, and subtle CRT scanlines.
- **Native Desktop Controls**:
  - **Menu Bar & Right-Click Menu**: Pause/Resume, jump to the next scenario, adjust simulation pace (`Slow`, `Standard`, `Brisk`), toggle optional retro synthesized sound effects (muted by default), switch monochrome phosphor tint (`NORAD Cyan-Blue`, `P31 Green`, `P3 Amber`), toggle 1983 country borders or CRT scanlines, and pin the window **Always on Top**.
  - **Keyboard Shortcuts**: `Space` (Pause/Resume), `N` (Next Scenario), `M` (Toggle Sound), `1`/`2`/`3` (Phosphor Tint), `F` (Full Screen).
  - **Persistent State**: Remembers your window position, display preferences, and total simulations run.

## Download (macOS)

Download the universal macOS disk image (`wargames-1.0.0.dmg` — works on both **Apple Silicon** and **Intel** Macs) from the [Releases](https://github.com/cfjedimaster/Nuke-War-Desktop/releases/latest) page, open the `.dmg`, and drag **WOPR — GLOBAL THERMONUCLEAR WAR.app** into your **Applications** folder.

> [!WARNING]
> **macOS Gatekeeper / Unsigned App Notice**
>
> This app is ad-hoc signed and **not notarized** with a paid Apple Developer account ($99/year). Because of that, macOS will block it the first time you try to launch it with a warning such as *"Apple could not verify ... is free of malware"* or *"...is damaged and can't be opened."*
>
> **How to approve and run it on macOS:**
>
> **Option 1 — Terminal (fastest, works even if macOS says "damaged"):**
> ```bash
> xattr -cr "/Applications/WOPR — GLOBAL THERMONUCLEAR WAR.app"
> ```
> Then open the app normally from **Applications**.
>
> **Option 2 — System Settings:**
> 1. Try opening the app once and click **Done** on the warning dialog.
> 2. Open **System Settings → Privacy & Security**.
> 3. Scroll down to the **Security** section and click **Open Anyway**.
> 4. Authenticate when prompted and launch the app.

## Running & Building from Source

Built as a lightweight desktop app with [TinyJS](https://tinyjs.app/) (zero npm dependencies).

```bash
# Run in development mode
tinyjs dev

# Build for your local Mac
tinyjs build

# Build a universal macOS .app + .dmg (Apple Silicon + Intel)
tinyjs build --universal --dmg
```

## License

MIT
