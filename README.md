# Wattever

Build and ride structured workouts for the Wahoo Kickr Core 2 in your browser. Wattever runs locally, with no account and no cloud.

## Features

- Put together workouts from steady segments and ramps, import and export them as JSON
- Generate random workouts by FTP, duration, training load and type
- Control the trainer over Bluetooth (FTMS) in ERG mode
- Automatic pause when you stop pedaling, automatic reconnect after a dropped connection
- Virtual speed and distance calculated from measured power
- Download rides as TCX, for example to upload them to Strava manually
- Simulator for trying it out without a trainer

## Requirements

- Node.js 22 (22.12 or later), 24, or 26 and later
- A Chromium browser with Web Bluetooth. Wattever is used with Vivaldi on Linux. Firefox does not support Web Bluetooth, and Brave disables it by default.
- Only tested with the Kickr Core 2. Other FTMS trainers may work.

## Getting started

```sh
npm ci      # once
npm start   # build and serve at http://localhost:5173
```

Close Zwift and the Wahoo app on all devices before connecting. If no device dialog appears on Linux, enabling `vivaldi://flags/#enable-experimental-web-platform-features` in Vivaldi can help.

Sample workouts to import are in [`workouts/`](workouts).

## Data

Workouts and rides are stored only in the browser's IndexedDB, tied to `http://localhost:5173`. They are not visible from another port or browser, and clearing the browser data deletes them. You can back up workouts with "Export all" and rides individually as TCX.

## Development

| Command | Purpose |
|---|---|
| `npm run dev` | Development server with live reload |
| `npm run check` | Type check |
| `npm test` | Tests |
| `npm run build` | Production build to `dist` |

Built with Svelte, TypeScript and Vite.

Wattever is a personal project and is not affiliated with Wahoo, Strava or Zwift.

## License

Copyright (C) 2026 chr-bch

[GNU Affero General Public License v3.0](LICENSE) (version 3 only). You may use, modify and share Wattever. If you distribute a modified version or offer it over a network, you must provide its source code under the same license.
