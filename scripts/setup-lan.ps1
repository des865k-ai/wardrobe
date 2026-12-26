param(
    [Parameter(Mandatory)][string]$Address
)
$ErrorActionPreference = 'Stop'
if ($Address -notmatch '^192\.168\.\d{1,3}\.\d{1,3}$' -or
    -not (Get-NetIPAddress -IPAddress $Address -AddressFamily IPv4 -PrefixLength 24 -ErrorAction SilentlyContinue)) {
    throw 'Use the current Wi-Fi IPv4 address on a 192.168.x.0/24 network.'
}
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    $data = & node --input-type=module -e "import {loadEnv} from 'vite'; import os from 'node:os'; import path from 'node:path'; console.log(path.resolve(loadEnv('production',process.cwd(),'WARDROBE_').WARDROBE_DATA_DIR || path.join(os.homedir(),'WardrobeData')))"
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $data -PathType Container)) { throw 'Check WARDROBE_DATA_DIR' }
    $dir = Join-Path $data 'lan'
    if (Test-Path -LiteralPath $dir) { throw 'Move the existing lan folder aside before replacing credentials.' }
    $rsa = [Security.Cryptography.RSA]::Create(3072)
    $request = [Security.Cryptography.X509Certificates.CertificateRequest]::new(
        "CN=$Address", $rsa, [Security.Cryptography.HashAlgorithmName]::SHA256,
        [Security.Cryptography.RSASignaturePadding]::Pkcs1)
    $san = [Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $san.AddIpAddress([Net.IPAddress]::Parse($Address))
    $request.CertificateExtensions.Add($san.Build())
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false,$false,0,$true))
    $eku = [Security.Cryptography.OidCollection]::new()
    [void]$eku.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
    $request.CertificateExtensions.Add([Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($eku,$true))
    $cert = $request.CreateSelfSigned([DateTimeOffset]::Now.AddMinutes(-10),[DateTimeOffset]::Now.AddDays(365))
    $password = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(10)).ToLowerInvariant()
    $pfx = $cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx, $password)
    $null = New-Item -ItemType Directory -Path $dir
    $acl = Get-Acl -LiteralPath $dir
    $acl.SetAccessRuleProtection($true,$false)
    $user = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($user,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
    Set-Acl -LiteralPath $dir -AclObject $acl
    [IO.File]::WriteAllBytes((Join-Path $dir 'server.pfx'),$pfx)
    [IO.File]::WriteAllBytes((Join-Path $dir 'wardrobe.cer'),$cert.RawData)
    [IO.File]::WriteAllText((Join-Path $dir 'password.txt'),$password)
    [IO.File]::WriteAllText((Join-Path $dir 'address.txt'),$Address)
    Write-Output "https://${Address}:4173/  user: wardrobe"
    Get-FileHash -LiteralPath (Join-Path $dir 'wardrobe.cer') | Format-List Hash
} finally {
    if ($cert) { $cert.Dispose() }
    if ($rsa) { $rsa.Dispose() }
    Pop-Location
}
