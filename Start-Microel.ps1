param([switch]$Open)
$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:47831'
function Test-MicroelService {
  try { $health = Invoke-RestMethod "$base/api/health" -TimeoutSec 2 }
  catch { return $false }
  if ($health.service -ne 'microel' -or $health.api -ne 1) { throw 'Unexpected service on port 47831' }
  return $true
}
if (!(Test-MicroelService)) {
  $node = (Get-Command node.exe).Source
  $proc = Start-Process -FilePath $node -ArgumentList 'server.mjs' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
  for ($i=0; $i -lt 25; $i++) {
    Start-Sleep -Milliseconds 200
    if (Test-MicroelService) { break }
    if ($proc.HasExited) { break }
  }
  if (!(Test-MicroelService)) { throw "Microel failed to start. Run node server.mjs from $PSScriptRoot to see details." }
}
if ($Open) { Start-Process $base }
Write-Output $base
