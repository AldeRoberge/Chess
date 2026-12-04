[CmdletBinding()]
param(
  [switch]$Deploy
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repo = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repo

if (-not (Test-Path -LiteralPath (Join-Path $repo 'node_modules/.bin/wrangler.cmd'))) {
  throw 'Dependencies are missing. Run npm install first.'
}

$secureKey = Read-Host 'ElevenLabs API key (input hidden)' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureKey)
try { $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr).Trim() }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
if ($key -notmatch '^[A-Za-z0-9_-]+$') { throw 'The key is empty or contains unexpected characters.' }

# Keep any other locally configured Worker secrets intact.
$varsPath = Join-Path $repo '.dev.vars'
$lines = if (Test-Path -LiteralPath $varsPath) { @(Get-Content -LiteralPath $varsPath | Where-Object { $_ -notmatch '^\s*ELEVENLABS_API_KEY\s*=' }) } else { @() }
$lines += "ELEVENLABS_API_KEY=$key"
[IO.File]::WriteAllLines($varsPath, [string[]]$lines, [Text.UTF8Encoding]::new($false))
Write-Host 'Saved the local Worker key in .dev.vars.'

if ($Deploy) {
  Write-Host 'Saving the Cloudflare Worker secret (Wrangler may prompt you to sign in)...'
  $key | & (Join-Path $repo 'node_modules/.bin/wrangler.cmd') secret put ELEVENLABS_API_KEY
  if ($LASTEXITCODE -ne 0) { throw 'Wrangler could not save the Cloudflare secret. The local key is still saved.' }
  Write-Host 'Building and deploying the Worker and site...'
  & npm.cmd run build
  if ($LASTEXITCODE -ne 0) { throw 'Build failed; deployment was not run.' }
  & (Join-Path $repo 'node_modules/.bin/wrangler.cmd') deploy
  if ($LASTEXITCODE -ne 0) { throw 'Deployment failed.' }
  Write-Host 'Deployed. A key previously saved through the site in KV takes precedence over this secret.'
}
$key = $null
Write-Host 'To run the local Worker, build with npm run build, then run:'
Write-Host 'npx wrangler dev --var ALLOWED_ORIGINS:localhost,127.0.0.1'
Write-Host 'Open http://localhost:8787/chess/ (use localhost, not a LAN address).'
