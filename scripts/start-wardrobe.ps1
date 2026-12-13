param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repo

try {
    $siteHost = & node --input-type=module -e "import {loadEnv} from 'vite'; console.log(loadEnv('production', process.cwd(), 'WARDROBE_').WARDROBE_HOST || '127.0.0.1')"
    if ($LASTEXITCODE -ne 0) { throw 'Unable to read the Wardrobe configuration. Run npm ci in the project folder.' }
    if ($siteHost -eq '0.0.0.0') { $siteHost = '127.0.0.1' }
    if ($siteHost.Contains(':')) { $siteHost = "[$siteHost]" }
    $site = "http://${siteHost}:4173"

    function Test-WardrobeCatalog {
        try {
            $response = Invoke-WebRequest -Uri "$site/api/import/wardrobe" -UseBasicParsing -TimeoutSec 2
            return ($response.StatusCode -eq 200 -and $response.Content.TrimStart().StartsWith('['))
        } catch {
            return $false
        }
    }

    if (-not (Test-WardrobeCatalog)) {
        if (-not (Test-Path -LiteralPath 'dist/index.html')) {
            & npm.cmd run build
            if ($LASTEXITCODE -ne 0) { throw 'Wardrobe build failed.' }
        }
        $logs = New-Item -ItemType Directory -Path 'data' -Force
        $server = Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'node_modules/vite/bin/vite.js preview' -WorkingDirectory $repo -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logs.FullName 'launcher.log') -RedirectStandardError (Join-Path $logs.FullName 'launcher-error.log') -PassThru
        $deadline = (Get-Date).AddSeconds(15)
        do {
            Start-Sleep -Milliseconds 300
            $ready = Test-WardrobeCatalog
        } until ($ready -or $server.HasExited -or (Get-Date) -ge $deadline)
        if (-not $ready) { throw 'Wardrobe did not start. See data/launcher-error.log.' }
    }
    if (-not $NoBrowser) { Start-Process "$site/" }
    Write-Output "$site/"
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    if (-not $NoBrowser) { Read-Host 'Press Enter to close' | Out-Null }
    exit 1
}
