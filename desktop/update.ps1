# Updates the installed Strategic Monitor with the dashboard files from this project.
# Only script, page and data files are copied; the program itself is not changed.
$ErrorActionPreference = 'Stop'
$root   = Split-Path $PSScriptRoot
$app    = Join-Path $env:LOCALAPPDATA 'Programs\strategic-monitor'
$target = Join-Path $app 'resources\server'
if (-not (Test-Path "$app\Strategic Monitor.exe")) { throw 'Strategic Monitor is not installed. Run StrategicMonitor-Setup.exe first.' }
if (Get-Process 'Strategic Monitor' -ErrorAction SilentlyContinue) { throw 'Close Strategic Monitor first, then run this again.' }
$files = 'server.py', 'attacks.py', 'places_ua.json', 'oblasts.geojson', 'index.html', 'data.js', 'countries.geojson', 'icon.ico', 'icon.png'
foreach ($f in $files) { Copy-Item (Join-Path $root $f) $target -Force }
Copy-Item (Join-Path $root 'vendor') $target -Recurse -Force
Copy-Item (Join-Path $root 'ui') $target -Recurse -Force
# optional Windy webcams key: copied to this computer's installed app only (never into the installer)
if (Test-Path (Join-Path $root 'windy.key')) { Copy-Item (Join-Path $root 'windy.key') $target -Force }
Remove-Item (Join-Path $target 'app.js') -ErrorAction SilentlyContinue
foreach ($f in $files) {
    if ((Get-FileHash (Join-Path $root $f)).Hash -ne (Get-FileHash (Join-Path $target $f)).Hash) { throw "Update incomplete: $f" }
}
'Strategic Monitor is up to date.'
