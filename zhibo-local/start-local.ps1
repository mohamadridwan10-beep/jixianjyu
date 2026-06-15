$ErrorActionPreference = 'Stop'

Set-Location $PSScriptRoot

if ($env:JIXIAN_OFFLINE -eq '1') {
  node server.js
  exit
}

if (-not $env:UPSTREAM_USERNAME) {
  $env:UPSTREAM_USERNAME = Read-Host 'Original backend username for data sync'
}

if (-not $env:UPSTREAM_PASSWORD) {
  $securePassword = Read-Host 'Original backend password for data sync' -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
  try {
    $env:UPSTREAM_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  }
}

node server.js
