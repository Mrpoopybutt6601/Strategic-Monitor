# Strategic Monitor

A Windows desktop app that puts live military, geopolitical and economic data on one 3D globe.

![Globe with live conflict, aircraft and naval data](docs/globe.png)

**What it shows**

- **Air attacks on Ukraine, live and as a replay.** Public Air Force warnings, posted in Ukrainian, are interpreted into moving threats on the map. Paths are estimates and labelled that way.
- **The Ukraine front line,** with ground captured and regained over 7 or 30 days.
- **Military aircraft, US Navy deployments and Baltic ships.**
- **Conflict news** from GDELT, with animated links between the countries involved.
- **Markets, currencies, shipping chokepoints, sanctions and internet outages.**
- **Headlines from 45 news outlets** by continent, plus live TV news.

| Air attacks | Front line |
|---|---|
| ![Estimated drone paths and regions under air-raid alert](docs/attacks.png) | ![Ukraine front line with recent changes](docs/front.png) |

> **Not for safety decisions.** Warnings can be late, wrong or incomplete, and positions are estimates. Follow official alerts.

**How it's built:** a Python server (standard library only) collects and cleans the feeds, a plain JavaScript page draws them with MapLibre GL, and Electron wraps it as a desktop app.

## Quick start

Needs a recent Python (tested on 3.15) and an internet connection. No API keys.

```
python server.py
```

Then open http://localhost:8765. The first 24 hours of events take about a minute to fill.

## Desktop app (Windows)

Build the installer with Node.js installed: `powershell -ExecutionPolicy Bypass -File desktop/build.ps1`. It prints the folder that holds `StrategicMonitor-Setup.exe`, which installs for the current user with no admin rights, Python or browser needed.

- Built with Electron plus a bundled portable Python that runs `server.py` on a random local port. The server stops whenever the app stops.
- Server log: `%APPDATA%/Strategic Monitor/server.log`.
- **To update the installed app after changing the dashboard:** close the app and run `powershell -ExecutionPolicy Bypass -File desktop/update.ps1`. It copies the script, page and data files into the installed app, with no new program involved.
- A full rebuild is only needed to change `desktop/main.js` or update Electron or Python. Smart App Control may refuse a newly built, unsigned installer (it did for 1.1.0). Don't turn it off for this; code signing is the real fix.
- The bundled browser engine does not update itself. Raise the `electron` version in `desktop/package.json` and rebuild now and then.
- The app is not code-signed, so Windows may warn about or block it on other PCs.

## Links to a view

The URL keeps the view, so links like this work:
`http://localhost:8765/?view=mena&lat=27&lon=42&zoom=3.8&timeRange=24h&layers=flights,conflict,bases,chokepoints`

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
| Markets (oil, gas, gold, wheat, VIX, defense, shipping) | Yahoo Finance chart API, delayed | 5 min |
| Currencies | ECB reference rates via Frankfurter | 1 h |
| Live TV (North America, Europe) | Broadcasters' own free HLS streams: CBS News 24/7, ABC News Live, Bloomberg TV US/Europe, LiveNOW from FOX, Fox News Radio, DW News, France 24 English, Euronews English, TRT World. Played with hls.js; edit `LIVE_TV` in `server.py` | health check every 10 min |
| News by continent | RSS from 41 major outlets across Africa, Asia, Europe, Middle East, North America, Latin America and Oceania, plus 4 specialist desks (Defense News, War on the Rocks, CNBC, OilPrice). Edit the `FEEDS` list in `server.py` to add or swap outlets | 10 min |
| Bases, conflict zones, chokepoints, sanctions, risk baseline | Curated by hand in `data.js` (mid-2026 snapshot) | edit the file |

Country risk = 60% curated baseline + up to 35 points from live clash/military report volume + 6 points for critical internet outages.

## Caveats

- **Never use the attack layers for safety decisions.** Warnings can be late, wrong or incomplete, positions are estimates, and a warning doesn't mean a hit. Follow official alerts.
- GDELT is automated coding of news. It double-counts, mislocates and over-weights heavily covered countries (US, UK, India). Clashes are filtered to military-grade codes, armed or cross-border actors, and at least 2 mentions.
- ADS-B only shows aircraft broadcasting a transponder. Most combat and covert flights don't.
- The curated layers go out of date. Edit `data.js`.

## Security

- Listens on 127.0.0.1 only: nothing else on your network can reach it. There are no accounts, passwords or keys. Don't change the bind address.
- Serves only the files listed in `STATIC` in `server.py`, plus `/api/*`. Everything else returns 404.
- Refuses requests with a foreign Host header (DNS rebinding) and API requests made by other websites.
- Content Security Policy: scripts, styles and fonts come only from the app itself (`vendor/` holds the libraries). The page may contact only the map tiles and the TV stream hosts. Adding a TV channel on a new host? Add it to `STREAMS` too.
- All feed data is untrusted: text is HTML-escaped, links must be http(s), XML entities are refused inside the parser, downloads and unpacked data are capped, map shapes are bounds-checked, and redirects to plain http, this computer or the local network are refused.
- Desktop app: sandboxed page with no Node access, no downloads or device permissions, outside links open in the normal browser, modified `app.asar` is refused, and the exe can't be used to run other scripts.
- Keep current: `npm audit` runs during every build. Update `electron`, the pinned Python in `desktop/build.ps1` and the files in `vendor/` every month or two.

## Files

- `server.py`: Python standard library only. Fetches, filters and caches the feeds; serves the page.
- `attacks.py`: interprets air-attack warnings. `places_ua.json` (town names, GeoNames.org, CC BY 4.0) and `oblasts.geojson` (Natural Earth) are its lookup data.
- `index.html`: page layout and styles.
- `app.js`: MapLibre map, layer panel, Brief / Markets / News panel, live TV player.
- `data.js`: curated reference layers.
- `desktop/`: the Electron app (`main.js`), its settings and the build script.
- `icon.ico`, `icon.png`: app icon.
- `vendor/`: MapLibre GL JS 5.24.1, hls.js 1.5.20 and the Inter fonts, with licences.

## Credits and licences

The code is under the [MIT License](LICENSE). Bundled parts keep their own:

- [MapLibre GL JS](https://maplibre.org) (BSD-3-Clause), [hls.js](https://github.com/video-dev/hls.js) (Apache-2.0) and the [Inter](https://rsms.me/inter) fonts (SIL OFL 1.1). Licence texts are in `vendor/`.
- `places_ua.json`: [GeoNames](https://www.geonames.org), CC BY 4.0. `countries.geojson` and `oblasts.geojson`: [Natural Earth](https://www.naturalearthdata.com), public domain.

The MIT License doesn't cover the live data. It belongs to its providers, listed under "Layers and sources", and each has its own terms. Check them before hosting this publicly or using it commercially. This project isn't affiliated with any of them.
