# Discord Voice 0.5.0 source

Normal use needs the supplied files, Discord Desktop, iCUE and Node.js 22 or newer. **Setup.md** in the parent folder covers installation. The editable widget and artwork are under **widget**. The signed-in Discord account and user configuration are not needed for any of these tests.

## Rebuild

Run from the Source directory in PowerShell. Use the .NET Framework 4.8 developer pack, Visual Studio x64 C++ tools and a Windows SDK with C++/WinRT. The capture library is statically linked. Its README describes the interface.

~~~powershell
npm ci
npx icuewidget validate widget
npx icuewidget package widget --output ../Discord-Voice.icuewidget
node preview.cjs ../Discord-Voice-Preview.html
$framework = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
& "$framework\csc.exe" /target:winexe /nologo /optimize+ /codepage:65001 /win32icon:local\Voice.ico /resource:widget\assets\dusk.png,dusk.png '/out:..\Discord Voice.exe' /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll local\Tray.cs
& "$framework\csc.exe" /nologo /target:winexe /optimize+ /out:..\Companion\CallWindow.exe /reference:"$framework\WPF\UIAutomationClient.dll" /reference:"$framework\WPF\UIAutomationTypes.dll" /reference:"$framework\WPF\WindowsBase.dll" local\CallWindow.cs
.\capture\build.ps1 -BuildTest
.\picker\PlayerBuild.ps1
.\picker\build.ps1 -WithFixture
Copy-Item -LiteralPath picker\StreamMirror.exe,picker\PlayerProbe.exe,capture\StreamCapture.dll,local\bridge.cjs,local\mirror.cjs,local\rpc.cjs -Destination ..\Companion
~~~

## Verify

The browser checks use Google Chrome and synthetic call data. The loopback test replaces the companion URL with an ephemeral port, supplies a fake source and verifies actual rendered pixels. The two native synthetic tests each create and capture only their own disposable colored panel. They do not open Discord or accept a window handle.

~~~powershell
node --test deck.test.cjs local/bridge.test.cjs local/rpc.test.cjs
node behavior.cjs
node render.cjs
node integration.cjs ../Discord-Voice-Preview.html
.\picker\PlayerProbe.exe --self-test
.\capture\SelfTest.exe --synthetic
.\picker\MirrorFixture.exe --synthetic
~~~

## Data flow

**Focused player.** On an explicit Find playing stream request, the widget sends X-Mirror-Mode set to detect on the start request only. The Windows helper filters for Discord installations and launches PlayerProbe using a local handle. The probe reads visible group classes and bounds through UI Automation. It requires the focused video frame, video container, controls and stream quality indicator to agree. A unique target and two consistent readings are required at startup. This heuristic depends on the current desktop UI and can fail after a Discord update.

The detector uses physical pixels relative to the DWM extended frame, verifies the dimensions against Windows Graphics Capture and sends confirmed crop coordinates over redirected pipes. Pending images are held in memory until another sample agrees. A layout change discards unconfirmed frames. Missing or stale metadata ends the stream. A new request is required after window size changes. The test fixture uses its own simulated player metadata. It never starts the live probe.

The tray supplies settings to the Node child over redirected pipes. A paired widget begins a mirror session with a new per-view ID. On a manual request the user chooses a Discord window, previews it, then opts into saving a crop. On Show in widget the picker sends the result and JPEG frames through its pipe. The bridge retains the newest pending frame. The authenticated widget fetches and decodes one image at a time into a canvas.

**Remembered areas.** A current widget uses X-Mirror-Area on the start request with the value new for a manual selection or the saved Windows-protected record to try reuse. Older widgets use the manual path. The bridge supplies a context derived from the pairing and active channel over stdin. The picker protects crop metadata with Windows DPAPI for the current user. It can return an opaque record or clear it on the first delivered frame. The widget stores up to ten records by channel in local storage. On another Watch tap, a unique matching window with the required dimensions, DPI and identity can go straight to the saved crop. Ambiguous, stale and unrecognized sources fall back to manual selection. The helper does not determine who is playing in the rectangle.

The frame endpoint accepts the pairing key and session ID in headers. The app never puts them in a URL. On pause the bridge clears the pending image and the widget clears its canvas. The mirror ends on stop, lost ownership, source closure, substantive title or size changes, call changes, inactivity or companion exit. The widget uses its normal loopback permission. No display capture permission, external media server or FFmpeg is needed.
