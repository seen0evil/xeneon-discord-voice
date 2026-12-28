# Editing Discord Voice

The editable iCUE project is in **widget**. Each asset required at runtime is local. The two helpers include their source in **Companion** and **StreamWindow**. The Node companion uses only built-in Node 22 modules.

## Rebuild the iCUE package

From this Source folder in PowerShell, run the following commands. Only the CLI and tests need installed packages.

~~~powershell
npm ci
npx icuewidget validate widget
npx icuewidget package widget --output ../Discord-Voice.icuewidget
node --test deck.test.cjs ../Companion/bridge.test.cjs ../Companion/rpc.test.cjs
node behavior.cjs
node render.cjs
~~~

The browser tests need an installed Google Chrome. The CLI embeds **widget/assets** in the package. The original artwork is in dusk.png and race.png. Font and icon notices are in assets/licenses.txt.

To regenerate the standalone browser preview, create a sibling directory named **outputs** alongside **Source**, then run **node preview.cjs** in Source. For the optional integration test, copy Companion into Source as **local**, stop the live companion to free the loopback port and run **node integration.cjs**. This test substitutes a fictional Discord call and fake Windows launchers.

## Rebuild the Windows helper

From the Companion folder, use a Windows .NET Framework developer command prompt or PowerShell with .NET Framework 4.8 installed.

~~~powershell
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
& "$framework\csc.exe" /nologo /target:winexe /optimize+ /out:CallWindow.exe /reference:"$framework\WPF\UIAutomationClient.dll" /reference:"$framework\WPF\UIAutomationTypes.dll" /reference:"$framework\WPF\WindowsBase.dll" CallWindow.cs
~~~

The window mover has its own build command under **StreamWindow/README.md**. Both utilities support **--self-test** without activating Discord.
