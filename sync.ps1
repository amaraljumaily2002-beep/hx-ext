# يعمل في الخلفية: يرفع أي تعديل إلى GitHub فوراً، ويسحب تحديثات الأجهزة الأخرى كل 5 دقائق
Set-Location $PSScriptRoot
git pull --rebase --autostash -q 2>$null
& .\build.ps1
$i = 0
while ($true) {
  & .\build.ps1
  if (git status --porcelain) {
    git add -A
    git commit -q -m "auto: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') from $env:COMPUTERNAME"
    git pull --rebase --autostash -q 2>$null
    git push -q 2>$null
  }
  $i++
  if ($i % 30 -eq 0) { git pull --rebase --autostash -q 2>$null; & .\build.ps1 }
  Start-Sleep 10
}
