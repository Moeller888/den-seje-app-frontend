# Simuleret mergevindue-kontrol (claim.mjs window-check) til tests/unit/merge-pr-preflight.test.mjs.
# LAERLIG-SIMULERET-KLIENT
# Scenariet ($env:FAKE_GH_SCENARIO) har windowExits: exitkoden for 1., 2., ... kald (det sidste gentages).
# Hvert kald logges som én JSON-linje (argv) i $env:FAKE_WINDOW_LOG.
$ErrorActionPreference = 'Stop'
$scenario = (Get-Content -LiteralPath $env:FAKE_GH_SCENARIO -Raw -Encoding UTF8) | ConvertFrom-Json
$logPath = $env:FAKE_WINDOW_LOG
$n = 0
if (Test-Path -LiteralPath $logPath) { $n = @(Get-Content -LiteralPath $logPath -Encoding UTF8).Count }
$argv = @($args | ForEach-Object { [string]$_ })
Add-Content -LiteralPath $logPath -Value (ConvertTo-Json -Compress -InputObject $argv) -Encoding UTF8
$exits = @($scenario.windowExits)
if ($n -ge $exits.Count) { $n = $exits.Count - 1 }
$code = [int]$exits[$n]
if ($code -eq 0) { Write-Output 'window-check: ok - simuleret gyldigt vindue' } else { [Console]::Error.WriteLine("window-check: STOP - simuleret exitkode $code") }
exit $code
