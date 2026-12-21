$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'RepoDeck\bin'
$root = Split-Path $PSScriptRoot -Parent
$node = (Get-Command node.exe).Source
$version = & $node -p "process.versions.node.split('.')[0]"
if ($LASTEXITCODE -ne 0 -or [int]$version -lt 22) { throw "Activate Node 22+ before installing." }
$entry = Join-Path $root 'dist\index.js'
if (!(Test-Path -LiteralPath $entry)) { throw 'Build the CLI first.' }
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$launcher = Join-Path $dir 'repodeck.cmd'
$content = "@echo off" + [Environment]::NewLine + '@"' + $node + '" "' + $entry + '" %*'
if (Test-Path -LiteralPath $launcher) {
 if ([IO.File]::ReadAllText($launcher).Trim() -ne $content) { throw 'Existing launcher differs. Review it before replacing.' }
} else { [IO.File]::WriteAllText($launcher,$content,[Text.Encoding]::ASCII) }
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment',$false)
try { $old = [string]$key.GetValue('Path','',[Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames) } finally { $key.Close() }
if ($dir -notin $old.Split(';')) {
 [Environment]::SetEnvironmentVariable('Path',"$dir;$old",'User')
}
Write-Output 'RepoDeck launcher ready. Restart terminal applications.'
