# Fails unless every given Windows file carries Ground's details, the ones
# Explorer shows in Properties > Details: product name Ground, the bundle
# publisher as company, a description, the bundle copyright and this version.
# A Bun build without its Windows flags says "Bun" and "Oven" here, and
# Tauri's setup leaves the company empty.
#
# pwsh .github/scripts/windows-file-details.ps1 <file> [<file> ...]
param([Parameter(Mandatory, ValueFromRemainingArguments)][string[]]$Files)

$ErrorActionPreference = "Stop"
$root = Join-Path $PSScriptRoot "../.."
$conf = Get-Content (Join-Path $root "apps/web/src-tauri/tauri.conf.json") -Raw -Encoding utf8 | ConvertFrom-Json
$version = $conf.version
# Tauri writes 0.2.3, Bun writes 0.2.3.0.
$versionPattern = "^" + [regex]::Escape($version) + "(\.0)?$"

$failed = $false
foreach ($file in $Files) {
	if (-not (Test-Path $file)) {
		Write-Output "::error::$file is missing"
		$failed = $true
		continue
	}
	$info = (Get-Item $file).VersionInfo
	$name = Split-Path $file -Leaf
	Write-Output ("{0}: ProductName='{1}' FileDescription='{2}' CompanyName='{3}' LegalCopyright='{4}' ProductVersion='{5}' FileVersion='{6}'" -f
		$name, $info.ProductName, $info.FileDescription, $info.CompanyName, $info.LegalCopyright, $info.ProductVersion, $info.FileVersion)
	$problems = @()
	if ($info.ProductName -ne $conf.productName) { $problems += "product name is '$($info.ProductName)', not '$($conf.productName)'" }
	if ($info.CompanyName -ne $conf.bundle.publisher) { $problems += "company is '$($info.CompanyName)', not '$($conf.bundle.publisher)'" }
	if ([string]::IsNullOrWhiteSpace($info.FileDescription)) { $problems += "description is empty" }
	if ($info.LegalCopyright -ne $conf.bundle.copyright) { $problems += "copyright is '$($info.LegalCopyright)', not '$($conf.bundle.copyright)'" }
	if ($info.ProductVersion -notmatch $versionPattern) { $problems += "product version is '$($info.ProductVersion)', not $version" }
	if ($info.FileVersion -notmatch $versionPattern) { $problems += "file version is '$($info.FileVersion)', not $version" }
	foreach ($problem in $problems) {
		Write-Output "::error::${name}: $problem"
		$failed = $true
	}
}
if ($failed) { exit 1 }
