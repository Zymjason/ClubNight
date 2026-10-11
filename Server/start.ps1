$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = Split-Path -Parent $scriptDir
$serverFile = Join-Path $projectRoot 'Server\server.js'
$dataFile = Join-Path $projectRoot 'Data\data.json'
$portValue = if ($env:PORT) { $env:PORT } else { '4000' }

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js was not found. Install Node.js 18 or newer.'
}

if (-not (Test-Path $serverFile -PathType Leaf)) {
    throw "Server file not found: $serverFile"
}

if (-not (Test-Path $dataFile -PathType Leaf)) {
    throw "Data file not found: $dataFile"
}

$port = 0
if (-not [int]::TryParse($portValue, [ref]$port) -or $port -lt 1 -or $port -gt 65535) {
    throw "PORT must be a number from 1 to 65535. Current value: $portValue"
}

Set-Location $projectRoot
Write-Host "Clubnight server starting on http://localhost:$port"
$env:PORT = [string]$port
& node $serverFile
exit $LASTEXITCODE
