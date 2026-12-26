$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $repo
try {
    $folder = New-Item -ItemType Directory -Path 'data' -Force
    # Windows accepts a PNG payload in a 256px ICO entry.
    & node --input-type=module -e "import sharp from 'sharp'; await sharp('public/icon.svg').resize(256,256).png().toFile('data/shortcut.png')"
    if ($LASTEXITCODE -ne 0) { throw 'Run npm ci before creating the shortcut.' }
    $png = [IO.File]::ReadAllBytes((Join-Path $folder.FullName 'shortcut.png'))
    $icon = Join-Path $folder.FullName 'wardrobe.ico'
    [byte[]]$header = 0,0,1,0,1,0,0,0,0,0,1,0,32,0
    [IO.File]::WriteAllBytes($icon, $header + [BitConverter]::GetBytes($png.Length) + [BitConverter]::GetBytes(22) + $png)

    $shell = New-Object -ComObject WScript.Shell
    $link = $shell.CreateShortcut((Join-Path $repo 'Открыть Wardrobe.lnk'))
    $link.TargetPath = (Get-Command powershell.exe).Source
    $link.Arguments = '-NoProfile -WindowStyle Hidden -File "' + (Join-Path $PSScriptRoot 'start-wardrobe.ps1') + '"'
    $link.WorkingDirectory = $repo
    $link.IconLocation = "$icon,0"
    $link.Description = 'Открыть гардероб и примерку'
    $link.Save()
} finally {
    Pop-Location
}
