# Installs a released Ground on a Windows desktop session and screenshots each installer screen,
# then (with -Update) waits for the "Restart to update" prompt, takes it and shows the new version.
# Runs inside the VM's GUI session (C:\pool\gui-run.ps1). Shots go to $Out.
#   -Kind nsis|msi   which installer to walk through
#   -From 0.2.1      the version to install
#   -Update          after installing, wait for the update prompt and restart into the new version
param(
	[Parameter(Mandatory)][string]$From,
	[string]$Kind = "nsis",
	[string]$Out = "gui-out",
	[switch]$Update
)
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
New-Item -ItemType Directory -Force $Out | Out-Null
$Out = (Resolve-Path $Out).Path
$n = 0
function Shot([string]$name) {
	$script:n++
	$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
	$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
	$g = [System.Drawing.Graphics]::FromImage($bmp)
	$g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
	$file = Join-Path $Out ("{0:d2}-{1}.png" -f $script:n, $name)
	$bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
	$g.Dispose(); $bmp.Dispose()
	Write-Host "shot $file"
}
function Find([string]$name, [int]$seconds = 30) {
	$root = [System.Windows.Automation.AutomationElement]::RootElement
	$cond = New-Object System.Windows.Automation.PropertyCondition ([System.Windows.Automation.AutomationElement]::NameProperty), $name
	$end = (Get-Date).AddSeconds($seconds)
	while ((Get-Date) -lt $end) {
		$el = $root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
		if ($el) { return $el }
		Start-Sleep -Milliseconds 700
	}
	return $null
}
function Press([string]$name, [int]$seconds = 30) {
	$el = Find $name $seconds
	if (-not $el -and $name -match '^(.+?) ?>$') { $el = Find $Matches[1] 5 }
	if (-not $el) { Shot "missing-$($name -replace '\W','')"; throw "no '$name' on screen" }
	$el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
	Write-Host "pressed $name"
}
function Version {
	$exe = Get-ChildItem "$env:LOCALAPPDATA\Ground", "$env:ProgramFiles\Ground" -Filter *.exe -ErrorAction SilentlyContinue | Where-Object Name -notmatch 'uninstall' | Select-Object -First 1
	if ($exe) { "$($exe.FullName) $($exe.VersionInfo.ProductVersion)" } else { "not installed" }
}

# Start clean: no Ground running or installed from an earlier job.
Get-Process ground-desktop, Ground -ErrorAction SilentlyContinue | Stop-Process -Force
$un = "$env:LOCALAPPDATA\Ground\uninstall.exe"
if (Test-Path $un) { Start-Process $un -ArgumentList "/S" -Wait; Start-Sleep 3 }
Get-CimInstance Win32_Product -Filter "Name='Ground'" -ErrorAction SilentlyContinue | ForEach-Object { Start-Process msiexec -ArgumentList "/x $($_.IdentifyingNumber) /qn" -Wait }

$base = "https://github.com/jiaweing/ground/releases/download/v$From"
$file = if ($Kind -eq "msi") { "Ground_${From}_x64_en-US.msi" } else { "Ground_${From}_x64-setup.exe" }
$local = Join-Path $env:TEMP $file
Invoke-WebRequest "$base/$file" -OutFile $local -UseBasicParsing
Unblock-File $local
Write-Host "downloaded $file"

if ($Kind -eq "msi") {
	Start-Process msiexec -ArgumentList "/i `"$local`""
	Start-Sleep 6; Shot "msi-welcome"
	Press "Next"; Start-Sleep 2; Shot "msi-folder"
	Press "Next"; Start-Sleep 2; Shot "msi-ready"
	Press "Install"; Start-Sleep 25; Shot "msi-finished"
	Press "Finish" 120
} else {
	Start-Process $local
	Start-Sleep 6; Shot "nsis-welcome"
	Press "Next >"; Start-Sleep 2; Shot "nsis-folder"
	# Tauri's NSIS pages: folder, then Next > installs, then "Installation Complete", then Finish.
	# Press Next > (or Install) page by page until Finish shows.
	$fin = $null
	for ($i = 0; $i -lt 8; $i++) {
		$fin = Find "Finish" 2
		if ($fin) { break }
		$next = Find "Next >" 2
		if (-not $next) { $next = Find "Install" 2 }
		if ($next) {
			$next.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
			Start-Sleep 4; Shot "nsis-page"
		} else { Start-Sleep 5 }
	}
	if (-not $fin) { $fin = Find "Finish" 120 }
	if (-not $fin) { Shot "no-finish"; throw "the installer never reached Finish" }
	Start-Sleep 1; Shot "nsis-finished"
	$fin.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
}
Write-Host "installed: $(Version)"

# The app: started by the installer's last page, or by hand.
Start-Sleep 8
if (-not (Get-Process ground-desktop, Ground -ErrorAction SilentlyContinue)) {
	$exe = (Version).Split(" ")[0]
	Start-Process $exe
	Start-Sleep 10
}
Shot "app-first-start"

if ($Update) {
	# The first look for an update is 3 s after the start; the download takes a few seconds more.
	$prompt = Find "Restart to update" 180
	if (-not $prompt) { Shot "no-update-prompt"; throw "no update prompt within 3 minutes" }
	Start-Sleep 1; Shot "update-prompt"
	$prompt.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
	Write-Host "pressed Restart to update"
	Start-Sleep 5; Shot "update-installing"
	# The updater replaces the app and starts the new version.
	$end = (Get-Date).AddSeconds(180)
	do { Start-Sleep 3 } until ((Get-Process ground-desktop, Ground -ErrorAction SilentlyContinue) -or (Get-Date) -gt $end)
	Start-Sleep 12
	Write-Host "after update: $(Version)"
	# Settings, General shows the running version.
	[System.Windows.Forms.SendKeys]::SendWait("^k"); Start-Sleep 2
	[System.Windows.Forms.SendKeys]::SendWait("Settings"); Start-Sleep 2
	[System.Windows.Forms.SendKeys]::SendWait("{ENTER}"); Start-Sleep 4
	Shot "updated-version"
	if (-not (Find "Check for updates" 10)) { Write-Host "warning: Settings not open" }
}
Write-Host "DONE $(Version)"
