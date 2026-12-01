$ErrorActionPreference = 'Stop'
$taskName = 'HaninePrivateSync'
try {
    $python = & py -3 -c 'import sys; print(sys.executable)'
    if ($LASTEXITCODE -ne 0 -or -not $python) { throw 'Python launcher not available.' }
    $pythonw = Join-Path (Split-Path -Parent ($python | Select-Object -Last 1)) 'pythonw.exe'
    if (-not (Test-Path -LiteralPath $pythonw -PathType Leaf)) { throw 'pythonw.exe not found.' }
    $dir = Join-Path $env:LOCALAPPDATA 'HanineDesktop\DirectSync'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    foreach ($name in @('hanine-sync.py','hanine-sync-supervisor.py')) {
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $name) -Destination (Join-Path $dir $name) -Force
    }
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
    $script = Join-Path $dir 'hanine-sync-supervisor.py'
    $action = New-ScheduledTaskAction -Execute $pythonw -Argument ('"' + $script + '"') -WorkingDirectory $dir
    $trigger = New-ScheduledTaskTrigger -AtLogOn -User $identity
    $principal = New-ScheduledTaskPrincipal -UserId $identity -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    }
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Hanine private loopback sync server' -Force | Out-Null
    Start-ScheduledTask -TaskName $taskName
    Start-Sleep -Seconds 2
    if ((Get-ScheduledTask -TaskName $taskName).State -ne 'Running') { throw 'Task did not stay running. Check Task Scheduler and sync.log.' }
    Write-Host 'SUCCESS: Hanine private sync automatic startup installed.' -ForegroundColor Green
    Write-Host 'You can now close the OLD Hanine-Sync-Start window. The background server will take over.'
    Write-Host 'Tailscale and pairing settings were not changed.'
    exit 0
} catch {
    Write-Host ('INSTALL FAILED: ' + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
