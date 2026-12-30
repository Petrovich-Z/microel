$ErrorActionPreference='Stop'
$node = (Get-Command node.exe).Source
$ruleName='MicroelPhone47832'
if (-not (Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -Name $ruleName -DisplayName 'Microel phone uploads (private LAN)' -Program $node -Profile Private -Direction Inbound -Action Allow -Protocol TCP -LocalPort 47832 -RemoteAddress LocalSubnet -EdgeTraversalPolicy Block | Out-Null
}
Get-NetFirewallRule -Name $ruleName | Select-Object Name,Enabled,Profile,Action
