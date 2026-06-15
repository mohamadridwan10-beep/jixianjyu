$ErrorActionPreference = 'Stop'

Set-Location $PSScriptRoot

$env:HOST = '0.0.0.0'
if (-not $env:PORT) {
  $env:PORT = '47278'
}

if ($env:JIXIAN_OFFLINE -ne '1' -and -not $env:UPSTREAM_USERNAME) {
  $env:UPSTREAM_USERNAME = Read-Host 'Original backend username for data sync'
}

if ($env:JIXIAN_OFFLINE -ne '1' -and -not $env:UPSTREAM_PASSWORD) {
  $securePassword = Read-Host 'Original backend password for data sync' -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
  try {
    $env:UPSTREAM_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  }
}

$addresses = Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object {
    $_.IPAddress -notlike '127.*' -and
    $_.IPAddress -notlike '169.254.*' -and
    $_.PrefixOrigin -ne 'WellKnown'
  }

Write-Host ''
Write-Host 'Open one of these URLs on the tablet:'
foreach ($address in $addresses) {
  Write-Host "http://$($address.IPAddress):$env:PORT/login"
}
Write-Host ''
if ($env:JIXIAN_OFFLINE -eq '1') {
  Write-Host 'Running in local offline mode. School full-data query is available.'
}

node server.js
