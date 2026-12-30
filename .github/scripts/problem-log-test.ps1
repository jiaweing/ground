# Installs a Ground setup without questions, starts the app with GROUND_TEST_PROBLEM set and
# checks ground.log: the start line with the version, the page error with its id, and the panic
# with its place. Takes a picture of the error screen.
param(
	[Parameter(Mandatory)][string]$Setup,
	[Parameter(Mandatory)][string]$Out
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
New-Item -ItemType Directory -Force $Out | Out-Null

$install = Start-Process $Setup -ArgumentList "/S" -PassThru -Wait
if ($install.ExitCode) { Write-Output "FAIL the setup ended with $($install.ExitCode)"; exit 1 }
$version = (Split-Path $Setup -Leaf) -replace '^Ground_(.+)_x64-setup\.exe$', '$1'

$env:GROUND_TEST_PROBLEM = "1"
$app = Start-Process "$env:LOCALAPPDATA\Ground\ground-desktop.exe" -PassThru
$log = "$env:LOCALAPPDATA\ai.amajor.ground\logs\ground.log"
$wanted = [ordered]@{
	"the start line has the version" = "Ground $([regex]::Escape($version)) \([0-9a-f]{7}\) started on windows"
	"the page error has an id" = "Error [A-Z0-9]{6}, "
	"the page error has its text" = "A test problem, made on purpose"
	"the page error has places in our scripts" = "/_next/static/chunks/\S+\.js:\d+:\d+"
	"the panic has its place and text" = "Panic in Ground .+ at .*problem\.rs:\d+: a test problem, made on purpose"
}
$text = ""
# The first start on a new machine waits for WebView2, which took over 30 seconds on a runner.
foreach ($try in 1..240) {
	Start-Sleep -Milliseconds 750
	if (Test-Path $log) { $text = Get-Content $log -Raw }
	if (-not ($wanted.Values | Where-Object { $text -notmatch $_ })) { break }
}
Start-Sleep -Seconds 1

$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$picture = [System.Drawing.Bitmap]::new($bounds.Width, $bounds.Height)
$graphics = [System.Drawing.Graphics]::FromImage($picture)
$graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $picture.Size)
$picture.Save("$Out\error-screen.png")
$graphics.Dispose()
$picture.Dispose()

$failed = 0
foreach ($check in $wanted.GetEnumerator()) {
	$passed = $text -match $check.Value
	if (-not $passed) { $failed++ }
	Write-Output "$($passed ? 'PASS' : 'FAIL') $($check.Key)"
}
if ($app.HasExited) { $failed++; Write-Output "FAIL the app closed" } else { Write-Output "PASS the app is still open" }
Write-Output "--- ground.log"
Write-Output $text
if (Test-Path $log) { Copy-Item $log $Out }
Get-Process ground-desktop -ErrorAction SilentlyContinue | Stop-Process -Force
exit $failed
