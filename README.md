# Rebuilding Discord Voice

The editable HTML widget and local artwork are under **widget**. The two C# helpers, tray source and Node companion are in **Companion** and **StreamWindow**. Normal use needs no npm packages.

Build from this Source folder in PowerShell with Node 22 or later and the Windows .NET Framework 4.8 compiler.

~~~powershell
npm ci
npx icuewidget validate widget
npx icuewidget package widget --output ../Discord-Voice.icuewidget
node preview.cjs ../Discord-Voice-Preview.html
node --test deck.test.cjs ../Companion/bridge.test.cjs ../Companion/rpc.test.cjs
node behavior.cjs
node render.cjs
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
& "$framework\csc.exe" /target:winexe /nologo /optimize+ /codepage:65001 /win32icon:..\Companion\Voice.ico /resource:widget\assets\dusk.png,dusk.png '/out:..\Discord Voice.exe' /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll ..\Companion\Tray.cs
& "$framework\csc.exe" /nologo /target:winexe /optimize+ /out:..\Companion\CallWindow.exe /reference:"$framework\WPF\UIAutomationClient.dll" /reference:"$framework\WPF\UIAutomationTypes.dll" /reference:"$framework\WPF\WindowsBase.dll" ..\Companion\CallWindow.cs
~~~

Browser tests need Google Chrome. For the optional integration test copy Companion into Source as **local**, then run **node integration.cjs ../Discord-Voice-Preview.html**. The test uses an ephemeral port, simulated call and dummy helper actions. The StreamWindow folder has its own build instructions. All Windows utilities support **--self-test**.
