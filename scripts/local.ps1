$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
$env:Path = "C:\Program Files\PostgreSQL\18\bin;$env:Path"
if (!(Test-Path .local/data/PG_VERSION)) {
 if (Test-Path .env) {throw "Existing .env, use your own database"}
 New-Item -ItemType Directory -Force .local | Out-Null
 $password = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
 $password | Set-Content .local/init -Encoding ascii
 try {
  initdb -D .local/data -U pilot --pwfile=.local/init -A scram-sha-256 -E UTF8 --locale=C
  if ($LASTEXITCODE) {throw 'initdb failed'}
 } finally {Remove-Item -LiteralPath .local/init}
 "DATABASE_URL=postgres://pilot:$password@127.0.0.1:55438/postgres`nPILOT_LOCAL=1" | Set-Content .env -Encoding ascii
}
pg_ctl status -D .local/data
if ($LASTEXITCODE) {
 pg_ctl start -D .local/data -o "-p 55438 -h 127.0.0.1" -l .local/db.log
 if ($LASTEXITCODE) {throw 'start failed'}
}
