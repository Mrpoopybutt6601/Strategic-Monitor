# Builds the standalone Windows app. Needs Node.js on the build machine only.
#   powershell -ExecutionPolicy Bypass -File desktop\build.ps1
param([string]$Work = (Join-Path $env:TEMP 'StrategicMonitor-build'))
$ErrorActionPreference = 'Stop'
$root   = Split-Path $PSScriptRoot
$pyVer  = '3.15.3'
$pyHash = '7A81E95E5D28752C0A22B3EB6511738CE22749C78D58785BCD41678477B1BE50'

if (Test-Path "$Work\stage") { Remove-Item -LiteralPath "$Work\stage" -Recurse -Force }
New-Item -ItemType Directory -Force "$Work\stage\server", "$Work\stage\python" | Out-Null
Copy-Item "$PSScriptRoot\main.js", "$PSScriptRoot\package.json" $Work -Force
if (Test-Path "$PSScriptRoot\package-lock.json") { Copy-Item "$PSScriptRoot\package-lock.json" $Work -Force }
foreach ($f in 'server.py', 'attacks.py', 'places_ua.json', 'oblasts.geojson', 'index.html', 'data.js', 'countries.geojson', 'icon.ico', 'icon.png') {
    Copy-Item (Join-Path $root $f) "$Work\stage\server" -Force
}

Copy-Item (Join-Path $root 'vendor') "$Work\stage\server" -Recurse -Force
Copy-Item (Join-Path $root 'ui') "$Work\stage\server" -Recurse -Force

# Official portable Python, pinned by hash
$zip = "$Work\python-$pyVer.zip"
if (-not (Test-Path $zip)) {
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -UseBasicParsing "https://www.python.org/ftp/python/$pyVer/python-$pyVer-embed-amd64.zip" -OutFile $zip
}
if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $pyHash) { throw "Python download does not match the expected hash: $zip" }
Expand-Archive $zip "$Work\stage\python" -Force

Push-Location $Work
try {
    $ErrorActionPreference = 'Continue'     # npm writes notices to stderr
    npm install --ignore-scripts --no-audit --no-fund     # build tools get no install-time code
    if ($LASTEXITCODE) { throw 'npm install failed' }
    npm audit --audit-level=high
    if ($LASTEXITCODE) { throw 'A build tool has a serious known vulnerability. Run "npm audit fix" in desktop\ first.' }
    npm run build
    if ($LASTEXITCODE) { throw 'electron-builder failed' }
} finally { Pop-Location }
Copy-Item "$Work\package-lock.json" $PSScriptRoot -Force
"Built in $Work\dist"
