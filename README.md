# Wattever

Build and ride structured workouts on your smart trainer, right in the browser. It is made for trainers that support the open Bluetooth FTMS standard, sets the target power in ERG mode, and runs locally, with no account and no cloud.

## Features

- Put together workouts from steady segments and ramps, import and export them as JSON
- Enter power in watts or as percent of FTP; percent workouts adapt when your FTP changes
- Charts colored by seven power zones, relative to your FTP
- Optional target cadence per segment, with a hint to pedal faster or slower while riding
- Voice control in German or English, fully offline: pause, resume, skip segment, ±5 W
- Generate random workouts by FTP, duration, training load and type
- Control smart trainers over Bluetooth FTMS in ERG mode
- Automatic pause when you stop pedaling, automatic reconnect after a dropped connection
- Virtual speed and distance calculated from measured power
- Save every ride to disk as TCX automatically
- See at a glance which workouts you have already ridden, and how often
- Ride history with total time and distance, sortable and paged
- Simulator for trying it out without a trainer
- Light and dark theme
- Settings in tabs: rider, backup, folders and an event log for troubleshooting
- Every page has its own address, so you can bookmark it and use the browser's back button

## Requirements

- Node.js 22 (22.12 or later), 24, or 26 and later
- A browser with Web Bluetooth: Chrome, Edge, Opera, Vivaldi or Brave. Firefox and Safari do not support it. See [Browser setup](#browser-setup)
- A smart trainer with Bluetooth FTMS (Fitness Machine Service) and ERG mode. Tested with the Wahoo Kickr Core 2. Most current trainers support FTMS, for example from Wahoo, Tacx, Elite, Saris and Zwift, but these are untested. Older models may need a firmware update. Trainers without controllable resistance and power meters alone are not supported.
- For voice control: a microphone, and the `unzip` and `tar` commands to set up the speech models

## Getting started

```sh
npm ci           # once
npm run models   # once, only for voice control: downloads two speech models (about 90 MB) into models/
npm start        # build and serve at http://localhost:5173
```

Close Zwift, the manufacturer's app and other training apps on all devices before connecting, because a trainer accepts only one controller.

### Browser setup

Web Bluetooth works without any setup in Chrome, Edge, Opera and Vivaldi on Windows, macOS and ChromeOS. Some cases need a browser flag. Open the address, set the flag to *Enabled* and restart the browser:

| Case | Flag |
|---|---|
| Linux, all browsers | `chrome://flags/#enable-experimental-web-platform-features`, with the browser's own prefix: `edge://`, `opera://`, `vivaldi://` or `brave://` |
| Brave, all systems | `brave://flags/#brave-web-bluetooth-api`, Brave turns Web Bluetooth off by default |

On Linux, the Bluetooth service (BlueZ) must be running. If the app says the browser does not support Web Bluetooth, or no device dialog appears, check these settings first.

Sample workouts to import are in [`workouts/`](workouts).

## Voice control

Turn it on under "Settings" → "Rider" and pick German or English. While riding, Wattever listens for these commands only:

| German | English | Action |
|---|---|---|
| Pause | Pause | Pause |
| Weiter | Resume, Continue | Resume |
| Überspringen, Segment überspringen | Skip, Skip segment, Next segment | Skip segment |
| Härter | Harder | +5 W |
| Sanfter, Leichter | Easier, Lighter | −5 W |

Recognition uses [Vosk](https://alphacephei.com/vosk/) small models and runs in the browser; no audio leaves your computer. Connecting the trainer still needs a click, because browsers only open the Bluetooth dialog after a real input.

## Data

Workouts and rides are stored in the browser's IndexedDB, tied to `http://localhost:5173`. The local server also saves a copy as plain files in `~/wattever-data`:

```text
workouts/   one JSON file per workout
rides/      one JSON and one TCX file per ride
deleted/    files of items you deleted in the app
```

- Rides are saved every 5 seconds while you ride, and immediately on a pause or a lost connection. After a crash, the TCX file contains the ride up to that point.
- If the server is unreachable, the ride continues. Missing files are written once the server is back and the app is open.
- If the browser data is gone, the app restores everything on the next start. You can restore individual missing items under "Settings" → "Backup".
- Settings such as FTP and weight are stored only in the browser.

To use a different folder, change it under "Settings" → "Folders". Wattever copies everything stored in the browser there; the old folder stays as it is. The choice is remembered in `~/.config/wattever/config.json` (or under `$XDG_CONFIG_HOME`). Setting `WATTEVER_DATA` before starting the server overrides it.

The "Folders" tab also shows how many items each folder holds and whether the speech models are installed. The "Logs" tab lists trainer connections, backup problems, voice commands and errors; it keeps the last 500 entries in the browser and can be downloaded as text.

## Development

| Command | Purpose |
|---|---|
| `npm run dev` | Development server with live reload |
| `npm run check` | Type check |
| `npm test` | Tests |
| `npm run build` | Production build to `dist` |
| `npm run models` | Download the speech models for voice control |

Built with Svelte, TypeScript and Vite.

Voice control uses [vosk-browser](https://github.com/lichess-org/vosk-browser) and the small [Vosk](https://alphacephei.com/vosk/models) speech models by Alpha Cephei, both under the Apache License 2.0. The models are downloaded separately and are not part of this repository.

Wattever is a personal project and is not affiliated with Wahoo, Tacx, Elite, Saris, Zwift or Strava. Their names are used only to describe compatibility.

## License

Copyright (C) 2026 chr-bch

[GNU Affero General Public License v3.0](LICENSE) (version 3 only). You may use, modify and share Wattever. If you distribute a modified version or offer it over a network, you must provide its source code under the same license.
