$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Test-Path -LiteralPath '.env')) {
    throw 'Create .env from .env.example and configure production credentials first.'
}
& docker compose config --quiet
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& docker compose up --build --wait --wait-timeout 600
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& docker compose ps
exit $LASTEXITCODE
