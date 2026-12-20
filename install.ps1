# شغّله مرة واحدة على كل لابتوب (PowerShell عادي)
$dir = $PSScriptRoot
$set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero)

$a1 = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$dir\sync.ps1`""
Register-ScheduledTask -TaskName 'MyExt-Sync' -Action $a1 -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME) -Settings $set -Force | Out-Null

$a2 = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-WindowStyle Hidden -ExecutionPolicy Bypass -File `"$dir\pull.ps1`""
Register-ScheduledTask -TaskName 'MyExt-DailyPull' -Action $a2 -Trigger (New-ScheduledTaskTrigger -Daily -At 9am) -Settings $set -Force | Out-Null

Start-ScheduledTask -TaskName 'MyExt-Sync'
Write-Host 'Done. Tasks installed and started.'
