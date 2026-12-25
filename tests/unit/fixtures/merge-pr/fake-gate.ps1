# Simulated secret gate (secret-scan.mjs --merge-gate) for tests/unit/merge-pr-preflight.test.mjs.
# LAERLIG-SIMULERET-KLIENT
# Exit code from $env:FAKE_GATE_EXIT (default 0). Every call is logged as one JSON line (argv) in $env:FAKE_GATE_LOG.
$ErrorActionPreference = 'Stop'
$argv = @($args | ForEach-Object { [string]$_ })
if ($env:FAKE_GATE_LOG) { Add-Content -LiteralPath $env:FAKE_GATE_LOG -Value (ConvertTo-Json -Compress -InputObject $argv) -Encoding UTF8 }
$code = 0
if ($env:FAKE_GATE_EXIT) { $code = [int]$env:FAKE_GATE_EXIT }
if ($code -eq 0) { Write-Output 'merge-gate: ok - simulated' } else { [Console]::Error.WriteLine("merge-gate: STOP - simulated exit $code") }
exit $code
