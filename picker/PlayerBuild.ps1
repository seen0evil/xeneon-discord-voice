$ErrorActionPreference='Stop'
Push-Location -LiteralPath $PSScriptRoot
try {
    $fx = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
    $wpf = "$fx\WPF"
    & "$fx\csc.exe" /target:exe /nologo /optimize+ /warnaserror+ /codepage:65001 /platform:x64 /out:PlayerProbe.exe /reference:"$wpf\UIAutomationClient.dll" /reference:"$wpf\UIAutomationTypes.dll" /reference:"$wpf\WindowsBase.dll" PlayerWindows.cs PlayerPopout.cs PlayerProbe.cs
    if ($LASTEXITCODE) {throw 'PlayerProbe build failed'}
    & .\PlayerProbe.exe --self-test
    if ($LASTEXITCODE) {throw "Layout self-test failed at check $LASTEXITCODE"}
    Write-Output 'PlayerProbe in-app and detached layout tests passed.'
} finally {Pop-Location}
