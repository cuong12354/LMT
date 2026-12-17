# Script khoi chay LMT Meeting Server de ket noi tu nhieu may vat ly trong mang LAN
$ErrorActionPreference = "Stop"
$Port = 5080
$RuleName = "LMT Meeting LAN $Port"

Write-Host "=====================================================" -ForegroundColor Cyan
Write-Host "  LMT MEETING - KHOI CHAY SERVER LAN (PORT $Port)" -ForegroundColor Cyan
Write-Host "=====================================================" -ForegroundColor Cyan

# 1. Kiem tra .NET SDK (uu tien thu muc user neu co)
$UserDotnet = Join-Path $env:USERPROFILE ".dotnet\dotnet.exe"
$DotnetExe = if (Test-Path $UserDotnet) { $UserDotnet } else { "dotnet" }
$sdks = & $DotnetExe --list-sdks 2>$null
if (-not $sdks) {
    Write-Host "[LOI] May nay chua cai dat .NET 10 SDK (chi co Runtime)." -ForegroundColor Red
    Write-Host "Vui long cai .NET 10 SDK tai: https://dotnet.microsoft.com/download/dotnet/10.0" -ForegroundColor Yellow
    exit 1
}
Write-Host "[OK] .NET SDK ($DotnetExe): $($sdks -join ', ')" -ForegroundColor Green

# 2. Kiem tra / mo Windows Firewall cho cong 5080
$ruleExists = Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue
if (-not $ruleExists) {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if ($isAdmin) {
        New-NetFirewallRule -DisplayName $RuleName -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow | Out-Null
        Write-Host "[OK] Da tu dong mo Windows Firewall cho TCP port $Port." -ForegroundColor Green
    } else {
        Write-Host "[CANH BAO] Chua co Firewall rule '$RuleName'." -ForegroundColor Yellow
        Write-Host "Neu May 2 khong truy cap duoc, hay mo PowerShell (Run as Administrator) va chay lenh:" -ForegroundColor Yellow
        Write-Host "  New-NetFirewallRule -DisplayName `"$RuleName`" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow" -ForegroundColor White
    }
} else {
    Write-Host "[OK] Windows Firewall da mo cong $Port." -ForegroundColor Green
}

# 3. Liet ke cac dia chi IP LAN kha dung
$ips = Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object {
        $_.IPAddress -ne "127.0.0.1" -and
        $_.IPAddress -notlike "169.254.*" -and
        $_.InterfaceAlias -notmatch "vEthernet|WSL|Virtual|VMware|Loopback"
    } |
    Select-Object -ExpandProperty IPAddress -Unique

Write-Host ""
Write-Host "Dia chi truy cap tren May 1 (Server): http://localhost:$Port" -ForegroundColor White
if ($ips) {
    Write-Host "Dia chi mo tren May 2 / Dien thoai (cung Wi-Fi/LAN):" -ForegroundColor Green
    foreach ($ip in $ips) {
        Write-Host "  >>>  http://$($ip):$Port  <<<" -ForegroundColor Yellow
    }
} else {
    Write-Host "[CANH BAO] Khong tim thay IP Wi-Fi/Ethernet. Hay kiem tra ket noi mang!" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "Dang khoi dong Server tai http://0.0.0.0:$Port ..." -ForegroundColor Cyan

Set-Location $PSScriptRoot
& $DotnetExe run --urls "http://0.0.0.0:$Port"
