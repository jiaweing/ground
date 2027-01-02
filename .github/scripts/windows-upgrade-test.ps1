# Upgrades older Ground releases with the new setup on a throwaway Windows machine,
# the way people do it: through the wizard with the choice it offers, and with /P and /S.
# A clean install cannot show a setup that fails over an older copy (jiaweing/ground#13).
#
# The first -From version is upgraded through the wizard (Finish pressed), with /P and with /S,
# both in the default folder and in a folder of its own; the others through the wizard.
# Fails on any error box, when the setup does not end, when the app in the folder it was in
# is not the new version, when the old Software\amajor\Ground key is left, when the notes
# folder setting or the notes change, when the new version does not start, or when a model
# server stays after the app was ended by force. In the wizard also
# when the setup window stays after Finish or the app does not come to the front (jiaweing/ground#17).
#
# It removes the Ground that is on the machine, with its settings, so it runs only in CI
# or with -Disposable.
#
# pwsh .github/scripts/windows-upgrade-test.ps1 -Setup <setup.exe> -Version 0.2.7 -Shots <folder> [-From 0.2.0,0.2.6]
param(
	[Parameter(Mandatory)][string]$Setup,
	[Parameter(Mandatory)][string]$Version,
	[Parameter(Mandatory)][string]$Shots,
	[string]$From = "0.2.0",
	[switch]$Disposable
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
if (-not $env:CI -and -not $Disposable) { throw "This removes the installed Ground. Pass -Disposable on a throwaway machine." }

Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Win {
  public delegate bool Each(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, Each f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  public static string Text(IntPtr h) { var s = new StringBuilder(1024); GetWindowText(h, s, 1024); return s.ToString(); }
  public static string Class(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static IntPtr[] Dialogs() {
    var list = new List<IntPtr>();
    EnumWindows(delegate(IntPtr h, IntPtr l) { if (IsWindowVisible(h) && Class(h) == "#32770") list.Add(h); return true; }, IntPtr.Zero);
    return list.ToArray();
  }
  public static string[] Texts(IntPtr parent) {
    var list = new List<string>();
    EnumChildWindows(parent, delegate(IntPtr h, IntPtr l) { string t = Text(h); if (IsWindowVisible(h) && t.Trim() != "") list.Add(t.Trim()); return true; }, IntPtr.Zero);
    return list.ToArray();
  }
}
'@
[void][Win]::SetProcessDPIAware()

$appData = "$env:APPDATA\ai.amajor.ground"
$appsKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Ground"
$oldKey = "HKCU:\Software\amajor\Ground"
$newKey = "HKCU:\Software\A Major Pte. Ltd.\Ground"
$work = Join-Path ([IO.Path]::GetTempPath()) "ground-upgrade"
$notes = Join-Path $work "My notes"
$page = "# Kept`n`nThis page was here before the upgrade.`n"
New-Item -ItemType Directory -Force $Shots, $work | Out-Null
$Shots = (Resolve-Path $Shots).Path
$Setup = (Resolve-Path $Setup).Path

function Save-Shot([IntPtr]$Window, [string]$Name) {
	try {
		$r = New-Object Win+Rect
		[void][Win]::GetWindowRect($Window, [ref]$r)
		$bmp = New-Object System.Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
		$g = [System.Drawing.Graphics]::FromImage($bmp)
		$g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size)
		$bmp.Save((Join-Path $Shots "$Name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
		$g.Dispose(); $bmp.Dispose()
	} catch { Write-Output "  no screenshot of ${Name}: $_" }
}

function Save-Screen([string]$Name) {
	try {
		$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
		$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
		$g = [System.Drawing.Graphics]::FromImage($bmp)
		$g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)
		$bmp.Save((Join-Path $Shots "$Name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
		$g.Dispose(); $bmp.Dispose()
	} catch { Write-Output "  no screenshot of ${Name}: $_" }
}

function Get-Value($Key) { if (Test-Path $Key) { (Get-Item $Key).GetValue("") } }

function Stop-Ground { Get-Process ground-desktop -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep -Milliseconds 800 }

# A setup that finds a copy from the .msi asks Windows Installer to remove that one, and never
# gets to the copy under test.
function Remove-MsiCopies {
	$roots = "HKLM:\Software", "HKLM:\Software\WOW6432Node" | ForEach-Object { "$_\Microsoft\Windows\CurrentVersion\Uninstall" }
	foreach ($key in Get-ChildItem $roots -ErrorAction SilentlyContinue) {
		if ($key.GetValue("DisplayName") -ne "Ground" -or $key.PSChildName -notmatch "^\{.+\}$") { continue }
		$done = Start-Process msiexec.exe -ArgumentList "/x", $key.PSChildName, "/qn", "/norestart" -Wait -PassThru
		Write-Output "  removed the .msi copy $($key.GetValue("DisplayVersion")) (msiexec $($done.ExitCode))"
		if ($done.ExitCode -notin 0, 3010) { throw "the .msi copy could not be removed: msiexec $($done.ExitCode)" }
	}
}

# The app's web view processes end a moment after the app and hold their cache files until then.
function Remove-Path([string]$Path) {
	for ($try = 1; $try -le 20 -and (Test-Path $Path); $try++) {
		try { Remove-Item $Path -Recurse -Force -ErrorAction Stop } catch {
			if ($try -eq 20) { throw }
			Start-Sleep -Milliseconds 500
		}
	}
}

function Remove-Ground {
	Stop-Ground
	$at = if (Test-Path $appsKey) { "$((Get-ItemProperty $appsKey).InstallLocation)".Trim('"') }
	if ($at -and (Test-Path "$at\uninstall.exe")) { Start-Process "$at\uninstall.exe" -ArgumentList "/S _?=$at" -Wait }
	foreach ($path in $at, "$env:LOCALAPPDATA\Ground", $appsKey, $oldKey, $newKey, $appData, "$env:LOCALAPPDATA\ai.amajor.ground", $notes) {
		if ($path) { Remove-Path $path }
	}
}

# The setup's and the old uninstaller's windows. The uninstaller can run as a copy named Un.
function Get-SetupWindow {
	$names = "^($([regex]::Escape([IO.Path]::GetFileNameWithoutExtension($Setup)))|uninstall|Un(_.+)?|Au_)$"
	foreach ($h in [Win]::Dialogs()) {
		$p = Get-Process -Id ([Win]::Pid($h)) -ErrorAction SilentlyContinue
		if ($p -and $p.ProcessName -match $names) { $h }
	}
}

# An error box is a dialog without the wizard's page frame (control 1018). It can open behind
# the wizard, so every window counts.
function Assert-NoErrorBox([string]$Case) {
	foreach ($h in Get-SetupWindow) {
		if ([Win]::GetDlgItem($h, 1018) -ne [IntPtr]::Zero) { continue }
		[void][Win]::SetForegroundWindow($h)
		Start-Sleep -Milliseconds 500
		$text = "$([Win]::Text($h)): $([Win]::Texts($h) -join ' ')"
		Save-Shot $h "$Case-error"
		Get-SetupWindow | ForEach-Object { Stop-Process -Id ([Win]::Pid($_)) -Force -ErrorAction SilentlyContinue }
		throw "error box: $text"
	}
}

# Presses the wizard's main button on every page, nothing else.
function Step-Wizard([string]$Case) {
	$process = Start-Process $Setup -PassThru
	$null = $process.Handle
	$seen = ""; $n = 0; $pages = @(); $until = (Get-Date).AddMinutes(4)
	while (-not $process.HasExited) {
		if ((Get-Date) -gt $until) {
			Save-Screen "$Case-stuck"
			$process.Kill()
			throw "the wizard stopped at: $seen. Open dialogs: $(([Win]::Dialogs() | ForEach-Object { "$((Get-Process -Id ([Win]::Pid($_))).ProcessName) '$([Win]::Text($_))'" }) -join ', ')"
		}
		Start-Sleep -Milliseconds 250
		Assert-NoErrorBox $Case
		$window = @(Get-SetupWindow)[0]
		if (-not $window) { continue }
		$texts = [Win]::Texts($window)
		$button = [Win]::GetDlgItem($window, 1)
		if (-not [Win]::IsWindowEnabled($button) -or -not [Win]::IsWindowVisible($button)) { continue }
		$now = "$window $($texts -join '|')"
		if ($now -eq $seen) { continue }
		# One more look, so a page that is still being drawn is not pressed.
		Start-Sleep -Milliseconds 500
		if ("$window $([Win]::Texts($window) -join '|')" -ne $now) { continue }
		$seen = $now; $n++
		$label = [Win]::Text($button).Replace("&", "")
		[void][Win]::SetForegroundWindow($window)
		Start-Sleep -Milliseconds 300
		Save-Shot $window ("{0}-{1:d2}" -f $Case, $n)
		$pages += "$([Win]::Text($window)) [$label]"
		# WM_COMMAND with the button's id, as a click on it sends. Unlike BM_CLICK it does not
		# depend on the window being active.
		[void][Win]::PostMessage($window, 0x0111, [IntPtr]1, $button)
		if ($label -eq "Finish") {
			$clock = [Diagnostics.Stopwatch]::StartNew()
			while ([Win]::IsWindowVisible($window) -and $clock.ElapsedMilliseconds -lt 15000) { Start-Sleep -Milliseconds 20 }
			if ([Win]::IsWindowVisible($window)) {
				Save-Screen "$Case-finish-not-taken"
				$process.Kill()
				throw "the setup is still on the Finish page 15 s after Finish was pressed"
			}
			$script:finishMs = $clock.ElapsedMilliseconds
			if (-not $process.WaitForExit(60000)) {
				Save-Screen "$Case-after-finish"
				$process.Kill()
				throw "the setup closed its window but did not end within 60 s of Finish"
			}
		}
	}
	$pages | ForEach-Object { Write-Output "  page: $_" }
	if ($pages[-1] -notmatch "\[Finish\]$") { throw "the wizard ended without its Finish page: $($pages[-1])" }
	$script:exitCode = $process.ExitCode
}

function Test-Upgrade([string]$Old, [string]$How, [string]$Folder) {
	$case = "$Old-$How" + $(if ($Folder) { "-own-folder" } else { "" })
	Write-Output "== Ground $Old to $Version, $How$(if ($Folder) { ", installed in $Folder" })"
	Remove-Ground
	$oldSetup = Join-Path $work "Ground_$Old.exe"
	if (-not (Test-Path $oldSetup)) {
		Invoke-WebRequest "https://github.com/jiaweing/ground/releases/download/v$Old/Ground_${Old}_x64-setup.exe" -OutFile $oldSetup -UseBasicParsing
	}
	$arguments = @("/S"); if ($Folder) { $arguments += "/D=$Folder" }
	Start-Process $oldSetup -ArgumentList $arguments -Wait
	$at = if ($Folder) { $Folder } else { "$env:LOCALAPPDATA\Ground" }
	$exe = "$at\ground-desktop.exe"
	if ((Get-Item $exe).VersionInfo.ProductVersion -ne $Old) { throw "Ground $Old is not in $at" }
	New-Item -ItemType Directory -Force $notes, $appData | Out-Null
	[IO.File]::WriteAllText("$notes\Kept.md", $page)
	[IO.File]::WriteAllText("$appData\folder.txt", $notes)
	Write-Output "  before: folder keys amajor='$(Get-Value $oldKey)' publisher='$(Get-Value $newKey)'"

	$script:finishMs = $null
	if ($How -eq "wizard") { Step-Wizard $case }
	else {
		$flag = if ($How -eq "passive") { "/P" } else { "/S" }
		$process = Start-Process $Setup -ArgumentList $flag, "/R" -PassThru
		$null = $process.Handle
		$until = (Get-Date).AddMinutes(2)
		while (-not $process.WaitForExit(250)) {
			Assert-NoErrorBox $case
			if ((Get-Date) -gt $until) { $process.Kill(); throw "the setup did not end with $flag" }
		}
		$script:exitCode = $process.ExitCode
	}
	if ($exitCode -ne 0) { throw "the setup ended with $exitCode" }

	if (-not (Test-Path $exe)) { throw "the app is gone from $at" }
	$now = (Get-Item $exe).VersionInfo.ProductVersion
	if ($now -ne $Version) { throw "the app in $at is $now" }
	if ($Folder -and (Test-Path "$env:LOCALAPPDATA\Ground")) { throw "a second copy is in $env:LOCALAPPDATA\Ground" }
	if ((Get-Value $newKey) -ne $at) { throw "the setup remembers '$(Get-Value $newKey)', not $at" }
	if (Test-Path $oldKey) { throw "the old folder key is still there" }
	if ((Get-ItemProperty $appsKey).DisplayVersion -ne $Version) { throw "Windows lists $((Get-ItemProperty $appsKey).DisplayVersion)" }

	$app = $null
	foreach ($i in 1..60) {
		$app = Get-Process ground-desktop -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1
		if ($app) { break }
		Start-Sleep -Milliseconds 500
	}
	if (-not $app) { throw "Ground did not start after the setup" }
	if ($app.Path -ne $exe) { throw "the running app is $($app.Path)" }
	$front = $false
	foreach ($i in 1..10) {
		$front = [Win]::Pid([Win]::GetForegroundWindow()) -eq $app.Id
		if ($front) { break }
		Start-Sleep -Milliseconds 500
	}
	Start-Sleep 8
	Save-Shot $app.MainWindowHandle "$case-app"
	# Ending the app by force, as Task Manager does, must take its model servers along
	# (src-tauri/src/tie.rs): one that stays keeps its files locked.
	$servers = @(Get-Process llama-server -ErrorAction SilentlyContinue)
	Stop-Ground
	foreach ($i in 1..10) {
		if (-not (Get-Process llama-server -ErrorAction SilentlyContinue)) { break }
		if ($i -eq 10) { throw "a model server still runs after the app was ended" }
		Start-Sleep -Milliseconds 500
	}
	Write-Output "  model servers running before the app was ended: $($servers.Count), after: 0"
	$saved = Get-ChildItem $appData -Filter "folder*" | ForEach-Object { [IO.File]::ReadAllText($_.FullName).Replace("\\", "\") }
	if (-not ("$saved".Contains($notes))) { throw "the notes folder setting is now: $saved" }
	if ([IO.File]::ReadAllText("$notes\Kept.md") -ne $page) { throw "the page changed" }
	if ($How -eq "wizard" -and $finishMs -gt 1000) { throw "the setup window stayed $finishMs ms after Finish" }
	if ($How -eq "wizard" -and -not $front) { throw "the app did not come to the front after Finish" }
	$finish = if ($null -ne $finishMs) { "; setup window gone $finishMs ms after Finish" }
	Write-Output "  PASS: $now in $at, notes folder kept, app started$(if ($front) { ' in front' })$finish"
}

$failed = $false
$own = "$env:LOCALAPPDATA\Programs\Own Ground"
$cases = @()
$results = @()
Remove-MsiCopies
# The first older version in every mode, in the default folder and in a folder of its own;
# the others through the wizard.
$versions = $From.Split(",") | Where-Object { $_ }
foreach ($folder in "", $own) {
	foreach ($how in "wizard", "passive", "silent") { $cases += , @($versions[0], $how, $folder) }
}
foreach ($old in $versions | Select-Object -Skip 1) { $cases += , @($old, "wizard", "") }
foreach ($c in $cases) {
	$name = "$($c[0]) to $Version, $($c[1]), $(if ($c[2]) { 'own folder' } else { 'default folder' })"
	try {
		Test-Upgrade $c[0] $c[1] $c[2]
		$results += "| $name | PASS |"
	} catch {
		Write-Output "::error::Upgrade from Ground $name`: $($_.Exception.Message)"
		$results += "| $name | FAIL: $($_.Exception.Message) |"
		$failed = $true
	}
}
Remove-Ground
if ($env:GITHUB_STEP_SUMMARY) {
	@("### Windows upgrade test: $([IO.Path]::GetFileName($Setup))", "", "| Upgrade | Result |", "| --- | --- |") + $results |
		Add-Content $env:GITHUB_STEP_SUMMARY -Encoding utf8
}
if ($failed) { exit 1 }
