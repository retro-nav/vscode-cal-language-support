#!/bin/bash
# Restores the CRONUS demo database inside this throwaway container and writes its object metadata as hex lines.
set -euo pipefail
export MSSQL_SA_PASSWORD="$(tr -dc A-Za-z0-9 </dev/urandom | head -c 24 || true)aA1!"
/opt/mssql/bin/sqlservr >/tmp/server.log 2>&1 &
sql() { /opt/mssql-tools18/bin/sqlcmd -C -b -S localhost -U sa -P "$MSSQL_SA_PASSWORD" "$@"; }
for _ in $(seq 60); do sql -Q 'select 1' >/dev/null 2>&1 && break; sleep 2; done
sql -Q "restore database nav from disk='/product/database/cronus.bak' with
  move 'Demo Database NAV (11-0)_Data' to '/var/opt/mssql/data/nav.mdf',
  move 'Demo Database NAV (11-0)_Log' to '/var/opt/mssql/data/nav.ldf'" | tail -1
sql -d nav -y 0 -Q "set nocount on;
  select concat([Object Type],'|',[Object ID],'|',
    convert(varchar(max),convert(varbinary(max),[User AL Code]),2),'|',
    convert(varchar(max),convert(varbinary(max),[Metadata]),2))
  from [Object Metadata] order by [Object Type],[Object ID]" >/product/database/objects.hex
sql -d nav -y 0 -Q "set nocount on;
  select concat([Object Type],'|',[Object ID],'|',convert(varchar(max),convert(varbinary(max),[User Code]),2))
  from [Object Metadata] where datalength([User Code])>0 order by [Object Type],[Object ID]" >/product/database/csharp.hex
wc -l /product/database/objects.hex /product/database/csharp.hex
