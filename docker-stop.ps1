$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
# Keep production database, uploads, secrets and TLS certificates.
& docker compose down
exit $LASTEXITCODE
