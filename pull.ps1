# سحب التحديثات مرة واحدة (للمهمة اليومية)
Set-Location $PSScriptRoot
git pull --rebase --autostash -q 2>$null
& .\build.ps1
