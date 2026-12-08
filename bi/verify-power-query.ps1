param([Parameter(Mandatory)][string]$PqTestPath)

$ErrorActionPreference = 'Stop'
$pqtest = (Resolve-Path -LiteralPath $PqTestPath).Path
$tableFile = Join-Path $PSScriptRoot 'Supplier Follow-up.SemanticModel/definition/tables/Shipments.tmdl'
$model = Get-Content -LiteralPath $tableFile -Raw
$match = [regex]::Match($model, '(?ms)^\t\tsource =\r?\n(?<query>.+)\z')
if (!$match.Success) { throw 'Could not locate the Power Query partition in Shipments.tmdl.' }
$query = $match.Groups['query'].Value -replace '(?m)^\t{4}', ''

$checks = @'
),
    Golden = Table.SelectRows(Data, each [Supplier] = "Golden Oven Bakery" and [Included in OTD]),
    Committed = Table.SelectRows(Golden, each [Date basis] = "Supplier commitment"),
    Requested = Table.SelectRows(Golden, each [Date basis] = "PO request"),
    Overdue = Table.SelectRows(Data, each [Supplier] = "Ribbon & Box Packaging" and [Outcome] = "Overdue in transit"
        and Text.StartsWith([Shipment], "190f9f52") and [ETA] = "2026-12-10" and [Delivered] = null),
    Results = #table(type table [Check = text, Actual = Int64.Type, Expected = Int64.Type], {
        {"Rows for both bases", Table.RowCount(Data), 3554},
        {"Golden Oven Bakery, committed, delivered", Table.RowCount(Committed), 292},
        {"Golden Oven Bakery, committed, on time", Table.RowCount(Table.SelectRows(Committed, each [On time])), 165},
        {"Golden Oven Bakery, requested, delivered", Table.RowCount(Requested), 292},
        {"Golden Oven Bakery, requested, on time", Table.RowCount(Table.SelectRows(Requested, each [On time])), 186},
        {"Overdue shipment 190f9f52, both bases", Table.RowCount(Overdue), 2}
    })
in
    if Table.IsEmpty(Table.SelectRows(Results, each [Actual] <> [Expected])) then Results
    else error "The SCO report query did not match the expected shipment counts."
'@

$scratch = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../.local'))
[void][IO.Directory]::CreateDirectory($scratch)
$stem = Join-Path $scratch ('pq-verify-' + [guid]::NewGuid().ToString('N'))
$queryFile = "$stem.m"
$credentialFile = "$stem.cache"
try {
    [IO.File]::WriteAllText($queryFile, "let`n    Data = (`n$query`n$checks", [Text.UTF8Encoding]::new($false))
    $anonymous = '{"AuthenticationKind":"Anonymous","AuthenticationProperties":{},"PrivacySetting":"None","Permissions":[]}'
    $credential = $anonymous | & $pqtest set-credential -dsk Web -dsp 'http://127.0.0.1:58174/' -cfp $credentialFile
    if ($LASTEXITCODE -ne 0) { throw ($credential -join "`n") }
    $result = & $pqtest run-test --queryFile $queryFile -cfp $credentialFile | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $result.Status -notin @('Passed', 'Success') -or $result.RowCount -ne 6) {
        throw "Power Query verification failed. $($result.Details)"
    }
    Write-Output 'PASS Power Query: 3,554 shipment/basis rows, both Golden Oven Bakery rates, and overdue shipment 190f9f52.'
}
finally {
    foreach ($path in @($queryFile, $credentialFile)) {
        if (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path }
    }
}
