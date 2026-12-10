# Registra (ou atualiza) a rotina agendada do WallStorm Vault no Agendador de Tarefas do Windows,
# lendo frequencia/horario/diaSemana do config.yml. Rodar de novo apos mudar o config.
# Uso: powershell -NoProfile -ExecutionPolicy Bypass -File sync/agendar.ps1          (registra/atualiza)
#      powershell -NoProfile -ExecutionPolicy Bypass -File sync/agendar.ps1 -Remover (remove a tarefa)
# Compativel com Windows PowerShell 5.1 e PowerShell 7+ (pwsh).
param([switch]$Remover)

$ErrorActionPreference = 'Stop'
$TaskName = 'WallStorm Vault Sync'
$SyncDir = $PSScriptRoot
$Root = Split-Path $SyncDir -Parent

if ($Remover) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "Tarefa '$TaskName' removida."
  return
}

# Leitura simples das chaves de topo do config.yml
$cfg = @{}
$arq = if ($env:WALLSTORM_CONFIG) {
  if ([System.IO.Path]::IsPathRooted($env:WALLSTORM_CONFIG)) { $env:WALLSTORM_CONFIG } else { Join-Path $Root $env:WALLSTORM_CONFIG }
} else {
  Join-Path $Root 'config.yml'
}
foreach ($l in Get-Content -Encoding UTF8 $arq) {
  if ($l -match '^([A-Za-z]\w*)\s*:\s*"?([^"#]*?)"?\s*(#.*)?$') { $cfg[$Matches[1]] = $Matches[2].Trim() }
}
$freq = if ($cfg.frequencia) { $cfg.frequencia } else { 'diaria' }
$hora = [datetime]::ParseExact($(if ($cfg.horario) { $cfg.horario } else { '06:30' }), 'HH:mm', $null)
$dias = @{ domingo = 'Sunday'; segunda = 'Monday'; terca = 'Tuesday'; quarta = 'Wednesday'; quinta = 'Thursday'; sexta = 'Friday'; sabado = 'Saturday' }

$trigger = switch ($freq) {
  'diaria'  { New-ScheduledTaskTrigger -Daily -At $hora }
  'semanal' {
    $d = if ($cfg.diaSemana) { $dias[$cfg.diaSemana] } else { 'Monday' }
    if (-not $d) { throw "diaSemana invalido no config.yml: $($cfg.diaSemana)" }
    New-ScheduledTaskTrigger -Weekly -DaysOfWeek $d -At $hora
  }
  default { throw "frequencia invalida no config.yml: $freq (use diaria ou semanal)" }
}

# Gatilho extra no logon (5 min depois): a tarefa so roda com sessao aberta, entao se o PC estava sem login
# no horario, o sync acontece ao entrar. --se-necessario evita rodar de novo se ja sincronizou no periodo.
$logon = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$logon.Delay = 'PT5M'
$trigger = @($trigger, $logon)

$node = (Get-Command node).Source
# conhost --headless: roda o node sem abrir janela de console
$conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
$action = New-ScheduledTaskAction -Execute $conhost -Argument "--headless `"$node`" sync.mjs --origem=agendado --se-necessario" -WorkingDirectory $SyncDir
# Roda como o usuario atual (precisa da autenticacao do sf CLI no perfil dele), so com sessao aberta.
# StartWhenAvailable: se o PC estava desligado no horario, roda assim que possivel.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
  -Description "WallStorm Vault: retrieve da org $($cfg.org) + atualizacao do vault ($freq, $($cfg.horario))" -Force | Out-Null

$info = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Host "Tarefa '$TaskName' registrada: $freq as $($hora.ToString('HH:mm')). Proxima execucao: $($info.NextRunTime)"
