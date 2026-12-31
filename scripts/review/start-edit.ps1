param([ValidateSet('claude','codex')][string]$Provider,[ValidatePattern('^edit-[a-f0-9]{24}$')][string]$Job)
$ErrorActionPreference='Stop'
try {
    $studio = Split-Path (Split-Path $PSScriptRoot -Parent) -Parent
    $devShell = Join-Path $studio '.studio/Enter-Dev.ps1'
    if (Test-Path -LiteralPath $devShell) {
        . $devShell
        $studioConfig = Get-Content -Raw -LiteralPath $env:STUDIO_CONFIG | ConvertFrom-Json
    } else {
        . (Join-Path $studio 'Start-Video-Studio.ps1') -Shell
    }
    $file = if ($env:KVS_EDIT_BRIEF) { $env:KVS_EDIT_BRIEF } else { Join-Path $studio "out/$Job/intake.json" }
    $brief = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
    $skill = $brief.skill
    if ($skill -notin @('video-studio','vertical-short-black-broll','vertical-short-light-broll')) { throw 'Unknown editing skill.' }
    if ($Provider -eq 'claude') {
        $claude = if ($studioConfig.tools.claude) { $studioConfig.tools.claude } else { (Get-Command claude -ErrorAction Stop).Source }
        & $claude "/$skill Read `"$file`" and start the edit."
    }
    else { & (Get-Command codex -ErrorAction Stop).Source ('$'+$skill+' Read '+$file+' and start the edit.') }
    if ($LASTEXITCODE) { throw "Assistant exited with code $LASTEXITCODE" }
} catch { Write-Host $_.Exception.Message; Read-Host 'Press Enter to close' }
