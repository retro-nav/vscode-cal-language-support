# NAV 2018 as local evidence

Microsoft publishes NAV 2018 in the package feed that its own [BcContainerHelper](https://github.com/microsoft/navcontainerhelper) uses. These tools fetch the parts that help us and store them in `.cache/nav2018-product/`.

**That folder must never be committed or shared.** The NAV licence allows internal use but forbids publishing or distributing the software. From it we keep only names, numbers and yes/no answers, in [`product.json`](../catalog/product.json). No Microsoft code or message text.

```
docker compose --profile tools run --rm product-fetch                  # 126 MB download
ACCEPT_EULA=Y docker compose --profile tools run --rm product-dump     # SQL Server Developer; restores CRONUS, about 20 s
docker compose --profile tools run --rm product-facts
docker compose --profile tools run --rm product-evidence                # does CRONUS still prove our rules?
docker compose --profile tools run --rm catalog-build
```

| What | Used for |
| --- | --- |
| `platform/fin.stx`, `fin.etx` | C/SIDE's built-in functions, option members, messages |
| `exports/` | 41 text exports shipped with the merge tools (from NAV 2013 R2, W1 and ES) |
| `database/objects/*.code` | the code of 4,656 CRONUS objects, as the debugger shows it |
| `database/csharp/*.cs` | the same objects as C#, made by NAV's compiler: how names, operators and types were really understood |
| `database/objects/*.xml` | their metadata, including system tables |

## What CRONUS does not give us

The database holds no text exports. Listings have no `VAR` sections, and metadata names fields by number. Only `finsql.exe` writes real exports, and it needs **Windows**. On a Windows machine with Docker and BcContainerHelper:

```powershell
$url = Get-NavArtifactUrl -nav 2018 -country w1
New-BcContainer -accept_eula -containerName nav18 -artifactUrl $url -auth Windows -includeCSide
# erases the target folder first
Export-NavContainerObjects -containerName nav18 -objectsFolder C:\ProgramData\BcContainerHelper\nav18-objects -exportTo 'txt folder'
```

This also gives a C/SIDE client for the [open questions](../../docs/language/open-questions.md). These commands are from Microsoft's documentation; we have not run them.
