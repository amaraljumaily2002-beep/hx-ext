# يولّد manifest.json و build.txt من الملفات الموجودة في مجلد scripts
$root = $PSScriptRoot
$files = @(Get-ChildItem "$root\scripts" -Filter *.js -ErrorAction SilentlyContinue)
$cs = @()
foreach ($f in $files) {
  $txt = Get-Content $f.FullName -Raw
  $m = @([regex]::Matches($txt, '(?m)^\s*//\s*@match\s+(\S+)') | ForEach-Object { $_.Groups[1].Value })
  if ($m.Count -eq 0) { $m = @('<all_urls>') }
  $w = [regex]::Match($txt, '(?m)^\s*//\s*@world\s+(\w+)')
  $world = if ($w.Success) { $w.Groups[1].Value.ToUpper() } else { 'ISOLATED' }
  $cs += [ordered]@{ matches = $m; js = @("scripts/$($f.Name)"); run_at = 'document_idle'; world = $world }
}
$manifest = [ordered]@{
  manifest_version = 3
  name = 'My Scripts'
  version = '1.0.0'
  description = 'Personal scripts synced via GitHub'
  permissions = @('alarms', 'storage')
  background = [ordered]@{ service_worker = 'background.js' }
  content_scripts = $cs
}
$utf8 = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText("$root\manifest.json", ($manifest | ConvertTo-Json -Depth 6), $utf8)
$hash = ($files | Sort-Object Name | ForEach-Object { (Get-FileHash $_.FullName).Hash }) -join ''
[IO.File]::WriteAllText("$root\build.txt", $hash, $utf8)
