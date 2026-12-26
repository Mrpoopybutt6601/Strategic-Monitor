# Strategic Monitor

An open-source situational-awareness workspace: live conflict, air-threat, aircraft, maritime, fire and webcam feeds turned into linked objects on a 3D satellite globe, with a link graph, timeline replay and triage queue. Runs locally on Windows as a desktop app or in the browser.

![Overview: satellite globe with live activity, triage queue, selected US carrier with range rings, and the timeline](docs/overview.jpg)

**What it shows**

- **Air attacks on Ukraine, live and as a replay.** Public Air Force warnings, posted in Ukrainian, are interpreted into moving threats on the map. Paths are estimates and labelled that way.
- **The Ukraine front line,** with ground captured and regained over 7 or 30 days.
- **Military aircraft, US Navy deployments and Baltic ships.** Aircraft glide smoothly between updates (projected from speed and heading for up to 90 s) and, when the map is tilted, stand on stalks at their reported altitude (heights exaggerated ×3).
- **Ops wall** (W key or the screen button): full-screen rotating globe with world clocks, headline counts and the priority queue.
- **Conflict news** from GDELT, with animated links between the countries involved.
- **Shipping chokepoints, military facilities and internet outages.**
- **Headlines from 45 news outlets**, linked to the countries they mention.
- **An object model with link analysis:** every feed becomes typed objects (aircraft, vessels, threats, strikes, facilities, countries…) linked by relationships you can explore in a graph, search, filter and pin into an investigation.
- **Imagery:** detailed satellite mosaic, NASA daily imagery, 10-minute cloud imagery, 3D terrain, and NASA fire detections.
- **About 8,000 public webcams,** with live video for many California highway cameras.

| Air threats over Ukraine | Link graph |
|---|---|
| ![Estimated drone tracks, regions under air-raid alert and the front line, with a threat selected](docs/air-threats.jpg) | ![Link graph exploring Iran and Israel and their linked events, zones and countries](docs/link-graph.jpg) |
| **Live webcam video** | **Ops wall** |
| ![Live Caltrans highway camera playing in the inspector beside the satellite map](docs/live-webcam.jpg) | ![Full-screen ops wall: world clocks, satellite globe, headline counts and the priority queue](docs/ops-wall.jpg) |

> **Not for safety decisions.** Warnings can be late, wrong or incomplete, and positions are estimates. Follow official alerts.

**How it's built:** a Python server (standard library only) collects and cleans the feeds, a plain JavaScript page draws them with MapLibre GL, and Electron wraps it as a desktop app.

## Download and install (Windows 10/11, 64-bit)

### Easiest: download the installer

1. Open the [latest release](https://github.com/Mrpoopybutt6601/Strategic-Monitor/releases/latest) and download **`StrategicMonitor-Setup.exe`** (about 120 MB).
2. *Optional, recommended:* check it is the genuine file. In PowerShell run
   `Get-FileHash "$env:USERPROFILE\Downloads\StrategicMonitor-Setup.exe"`
   and compare the result with the SHA-256 listed on the release page.
3. Run it. Because the installer is not code-signed yet, Windows will probably show **"Windows protected your PC"**: click **More info → Run anyway**. (If *Smart App Control* blocks it outright, there is no safe workaround until the app is code-signed; please don't turn that protection off.)
4. That's it: it installs for your user account, with no admin rights, Python, browser or API keys needed. The app opens by itself, and the live data fills in over about a minute.

### Or build it yourself from the source (for developers)

1. **Get the code:** click **Code → Download ZIP** on this page and unzip it, or run
   `git clone https://github.com/Mrpoopybutt6601/Strategic-Monitor.git`
2. **Install [Node.js](https://nodejs.org/)** (the LTS version). It's only needed to build the installer, not to run the app.
3. **Open PowerShell in the project folder:** open the folder in File Explorer, right-click an empty spot and choose **Open in Terminal** (on Windows 10: Shift + right-click → *Open PowerShell window here*).
4. **Build:** paste
   `powershell -ExecutionPolicy Bypass -File desktop/build.ps1`
   The first build downloads about 200 MB (Electron and a portable Python) and takes a minute or two.
5. **What you'll see:** npm prints some warnings, which PowerShell shows in **red**, and an audit summary such as *"7 moderate severity vulnerabilities"*. That's normal: those are in the build tools, not in the app itself, and the script stops on its own if it finds anything serious. It worked if the last line says **`Built in …\dist`**.
6. **Find the installer:** it's in your temp folder. Open it with
   `explorer "$env:TEMP\StrategicMonitor-build\dist"`
   and run **`StrategicMonitor-Setup.exe`** (same Windows warning as above).

### Notes

- Built with Electron plus a bundled portable Python that runs the server on a random port on this computer only. The server stops whenever the app stops.
- Server log: `%APPDATA%/Strategic Monitor/server.log`.
- **To update an installed app after changing the code:** close the app and run `powershell -ExecutionPolicy Bypass -File desktop/update.ps1`. It copies the script, page and data files into the installed app, with no new program involved.
- A full rebuild is only needed to change `desktop/main.js` or update Electron or Python. The bundled browser engine does not update itself: raise the `electron` version in `desktop/package.json` and rebuild now and then.

### Optional: Windy webcams

Adds webcams in Florida and around the conflict regions (Poland, Romania, Israel, Cyprus, Turkey, Taiwan…). Create a free **Webcams API** key at https://api.windy.com/keys and save it, on one line, in a file named `windy.key` in the project folder. Then run `desktop/update.ps1`, which copies it into this computer's installed app; the installer itself never includes it. The file is in `.gitignore`, and the key is only ever sent to `api.windy.com`, never to the page.

## Layers and sources

| Layer | Source | Refresh |
|---|---|---|
| Military aircraft (with trails) | adsb.lol `/v2/mil` (community ADS-B) | 30 s |
| US Navy deployments (carriers, amphibs, escorts) | USNI News Fleet Tracker, parsed to approximate sea-area positions | weekly (checked every 6 h) |
| Baltic warships and oil tankers | Digitraffic AIS (Finland), live; tankers on flags often used by Russia's shadow fleet are highlighted | 60 s |
| Armed clashes, military activity, interstate tension, protests | GDELT 2.0 event files (CAMEO codes, geolocated news) | 15 min |
| Ukraine front: Russian-held territory, grey zone, assault directions | DeepStateMap public history API (Ukrainian OSINT project) | 30 min |
| Ground captured / regained | Latest DeepStateMap map compared with the one 7 or 30 days earlier (scanline raster diff at ~550 m rows; slivers from redrawing dropped). Ground that left Russian control is split into "regained by Ukraine" and "now contested" | 15 min cache |
| Active fighting (war zones) | GDELT clash/military clusters in Ukraine, Russia, Israel, Palestine, Lebanon, Syria, Iran, Yemen, Iraq (2+ articles, located below country level) | 15 min |
| Country-to-country links (animated arcs) | GDELT actor countries: Actor 1's country acting on Actor 2's country, for clash / military / tension events. A link needs 3+ distinct source articles; top 60 drawn, top 28 animated | 15 min |
| Missiles and drones (Ukraine), live and replay | Public Telegram channel of the Ukrainian Air Force (t.me/kpszsu), interpreted by `attacks.py`. Paths are estimates between named places: "reported" (the warning gave a direction), "linked" (guessed from an earlier warning) or none | 40 s; keeps 14 days from first use |
| Air-raid alerts | Ukraine by region: ubilling.net.ua mirror. Israel by town: tzevaadom.co.il. Both unofficial | 20 s |
| Reported strikes | GDELT events coded as air, missile or drone strikes (CAMEO 195) in both war zones, placed at the named town | 15 min |
| Night tallies, time under alert | Ukrainian Air Force daily reports; Vadimkin's air-raid siren dataset (30 days) | hourly; daily |
| Internet outages | IODA, Georgia Tech | 10 min |
| News by continent | RSS from 41 major outlets across Africa, Asia, Europe, Middle East, North America, Latin America and Oceania, plus 4 specialist desks (Defense News, War on the Rocks, CNBC, OilPrice). Edit the `FEEDS` list in `server.py` to add or swap outlets | 10 min |
| Satellite imagery (Satellite / Hybrid basemaps) | Esri World Imagery tiles (no key; attribution shown on the map). Check Esri's terms before hosting publicly or commercially | on demand |
| Today's imagery ("Today (NASA)" basemap, follows the timeline's date) | NASA GIBS, VIIRS true colour from NOAA-20 and NOAA-21, ~375 m; yesterday's pass fills areas not imaged yet. Fades into the detailed Esri mosaic when zoomed in | daily (new passes through the day) |
| Live clouds (10-minute geostationary) | NASA GIBS: GOES-East and GOES-West GeoColor (Americas), Himawari infrared (Asia-Pacific). No equivalent over Europe / Middle East | ~10 min |
| Fire / heat detections | NASA FIRMS, VIIRS NOAA-20 / NOAA-21, last 24 h, merged into ~5 km cells. Objects in active war zones (linked to nearby strikes, events and facilities); everywhere else a background glow | 30 min |
| Public webcams (~7,000, clustered on the map; snapshot or video in the inspector). About 2,200 Caltrans cameras have live HLS video (red on the map; roughly a quarter are offline at any time, and the panel falls back to the snapshot), and the London JamCams have short motion clips | Cameras their operators publish openly: Fintraffic road-weather cameras (Finland), Transport for London JamCams, NYC DOT, Caltrans (California), Hong Kong Transport Department, Singapore LTA. No private or unsecured cameras | list 6 h; snapshots 30 s |
| Terrain relief and 3D terrain | AWS Terrain Tiles (public dataset, Terrarium encoding) | on demand |
| Bases, conflict zones, chokepoints, sanctions, risk baseline | Curated by hand in `data.js` (mid-2026 snapshot) | edit the file |

Country risk = 60% curated baseline + up to 35 points from live clash/military report volume + 6 points for critical internet outages.

## Caveats

- **Never use the attack layers for safety decisions.** Warnings can be late, wrong or incomplete, positions are estimates, and a warning doesn't mean a hit. Follow official alerts.
- GDELT is automated coding of news. It double-counts, mislocates and over-weights heavily covered countries (US, UK, India). Clashes are filtered to military-grade codes, armed or cross-border actors, and at least 2 mentions.
- ADS-B only shows aircraft broadcasting a transponder. Most combat and covert flights don't.
- The curated layers go out of date. Edit `data.js`.

## Security

- Listens on 127.0.0.1 only: nothing else on your network can reach it. There are no accounts or passwords; the only key is the optional Windy key, kept in an ignored local file. Don't change the bind address.
- Serves only the files listed in `STATIC` in `server.py`, plus `/api/*`. Everything else returns 404.
- Webcam snapshots go through `/api/camimg?id=…`. The proxy accepts only camera ids from the operators' own lists (never a URL), fetches only from each operator's image host (`CAM_HOSTS`), checks the address is on the public internet, caps the size, and returns the bytes only if they are a real JPEG or PNG. So it cannot be used as an open proxy or to reach this computer or the local network (SSRF).
- Live webcam video is the one thing the page loads from outside directly: the CSP allows only Caltrans' stream host and TfL's own JamCam bucket path (`CAM_MEDIA` in `server.py`), and the server passes on a stream link only if it is on that host (`cam_video`). hls.js is loaded on demand, only when a stream is first opened.
- Refuses requests with a foreign Host header (DNS rebinding) and API requests made by other websites.
- Content Security Policy: scripts, styles and fonts come only from the app itself (`vendor/` holds the libraries). The page may contact only the map tile, imagery and elevation hosts (`MAP` and `IMAGERY` in `server.py`).
- All feed data is untrusted: text is HTML-escaped, links must be http(s), XML entities are refused inside the parser, downloads and unpacked data are capped, map shapes are bounds-checked, and redirects to plain http, this computer or the local network are refused.
- Desktop app: sandboxed page with no Node access, no downloads or device permissions, outside links open in the normal browser, modified `app.asar` is refused, and the exe can't be used to run other scripts.
- Keep current: `npm audit` runs during every build. Update `electron`, the pinned Python in `desktop/build.ps1` and the files in `vendor/` every month or two.

## Files

- `server.py`: Python standard library only. Fetches, filters and caches the feeds; serves the page.
- `attacks.py`: interprets air-attack warnings. `places_ua.json` (town names, GeoNames.org, CC BY 4.0) and `oblasts.geojson` (Natural Earth) are its lookup data.
- `index.html`: page shell.
- `ui/core.js`: shared helpers, the object-type schema, geo lookups and icons.
- `ui/ontology.js`: turns every feed into typed objects (aircraft, vessels, events, threats, countries…) and typed links between them; search and time filtering.
- `ui/map.js`: MapLibre map, selection spider-lines, threat animation, watch areas.
- `ui/mapx.js`: satellite / hybrid / today (NASA) / dark basemaps, live clouds, relief and 3D terrain, day/night terminator, range rings, radius search, overview map, compass and camera toolbar, MGRS readout.
- `ui/graph.js`: force-directed link graph.
- `ui/app.js`: panels, inspector, timeline brush, search, table, investigations, alerts, feed loading.
- `ui/style.css`: the interface styles.
- `legacy/`: the previous dashboard, kept for reference (not served).
- `data.js`: curated reference layers.
- `desktop/`: the Electron desktop wrapper (`main.js`), its settings, and the build (`build.ps1`) and update (`update.ps1`) scripts.
- `icon.ico`, `icon.png`: app icon.
- `vendor/`: MapLibre GL JS 5.24.1, hls.js 1.5.20 and the Inter fonts, with licences.

## Credits and licences

The code is under the [MIT License](LICENSE). Bundled parts keep their own:

- [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause), [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0) and the [Inter](https://rsms.me/inter) fonts (SIL OFL 1.1). Licence texts are in `vendor/`.
- `places_ua.json`: [GeoNames](https://www.geonames.org), CC BY 4.0. `countries.geojson` and `oblasts.geojson`: [Natural Earth](https://www.naturalearthdata.com), public domain.

The MIT License doesn't cover the live data. It belongs to its providers, listed under "Layers and sources", and each has its own terms. Check them before hosting this publicly or using it commercially. This project isn't affiliated with any of them.
