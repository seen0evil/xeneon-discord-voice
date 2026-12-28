# Discord Voice 0.7.0 source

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

The browser checks use Google Chrome and synthetic call data. The loopback test replaces the companion URL with an ephemeral port, supplies a fake source and verifies actual rendered pixels. The native synthetic tests create their own disposable windows. They do not open Discord or accept a capture target from the command line.

~~~powershell
node --test deck.test.cjs local/bridge.test.cjs local/rpc.test.cjs
node behavior.cjs
node render.cjs
node integration.cjs ../Discord-Voice-Preview.html
.\picker\PlayerProbe.exe --self-test
.\capture\SelfTest.exe --synthetic
.\picker\MirrorFixture.exe --synthetic
.\testbackground\build.ps1
.\testbackground\BackgroundTest.exe
~~~

With a connected landscape EDGE in extended display mode, run `.\testbackground\test-park.ps1 -RunSynthetic` to check actual placement, cropped frame colors while a separate window is minimized, saved area reuse and restoration. It creates two disposable windows and captures only the one it parks.

To check the 30 FPS path on a connected landscape EDGE, run these from Source after building the capture library. The last command measures the synthetic pattern on the actual widget canvas in Chrome. Only the disposable test panel is used as a capture source.

~~~powershell
.\testbackground\compile-fps.ps1
.\testbackground\FpsFixture.exe --synthetic
node integration.cjs ../Discord-Voice-Preview.html --native-fps
~~~

## Data flow

**One-tap Watch.** A 0.7 widget and companion negotiate mirrorQuick. A paired /watch request carries X-Mirror-Mode set to quick and X-Mirror-Area set to new or an opaque saved record. The picker tries saved geometry first. If no valid match exists, it checks verified Discord windows with the dedicated --popout probe, rejects multiple positives or probe errors and tries to park one match. It checks again with --follow-popout after placement. This requires the independent sibling at startup and two matching readings. Identifying the video depends on window classes, geometry and equality comparisons against a fixed set of localized button labels. Arbitrary accessibility text is never requested. The helper falls back to the local picker before the first published frame. The window lease covers failed starts and normal teardown.

**Rendering.** The helper uses a 30 Hz clock, JPEG quality 96, and direct bitmap views for crops without resizing. Frames remain buffered until a later matching location sample. The queue is capped at 30 frames and expires after 850 ms. The bridge keeps only the latest image. A live GET /frame with X-Mirror-Wait set to 1 can wait up to 45 ms for fresh video and wakes immediately on source loss or closure. At most one request waits. The widget decodes sequentially and applies optional dimming only through CSS on its video canvas.


**Focused player.** On an explicit Find playing stream request, the widget sends X-Mirror-Mode set to detect on the start request only. The Windows helper filters for Discord installations and launches PlayerProbe using a local handle. The probe reads visible group classes and bounds through UI Automation. It requires the focused video frame, video container, controls and stream quality indicator to agree. A unique target and two consistent readings are required at startup. This heuristic depends on the current desktop UI and can fail after a Discord update.

The detector uses physical pixels relative to the DWM extended frame, verifies the dimensions against Windows Graphics Capture and sends confirmed crop coordinates over redirected pipes. Pending images are held in memory until another sample agrees. A layout change discards unconfirmed frames. Once live, the helper signals WAITING on a brief loss and PAUSED when minimized. It clears queued video and ends the capture session while waiting for validation of the same window. It can restart after a resize at the same DPI. The probe allows seven seconds for a temporary loss and two minutes for minimization. The test fixture uses simulated player metadata. It never starts the live probe.

**Send behind.** A paired POST to /watch/behind needs the current mirror ID and a delivered frame. The bridge sends the fixed command BEHIND on the existing child’s input pipe. The capture worker rechecks the session, process and selected window before lowering it without activation. If minimized, it tries to restore it in the background. The caller receives success only on a native acknowledgment. The command cannot address another window.

**Park behind iCUE.** The local picker offers this option for one extended, landscape XENEON EDGE. EdgeParking looks up the active monitor name, source and physical bounds. It rejects cloned displays and checks the selected window before moving it to the bottom of the window stack. Only the approved Discord window is captured. The lease restores the previous rectangle on normal teardown if the target is still valid and stationary. Closing the command pipe stops the helper before a delayed force-exit fallback. No window coordinates or handles are accepted from HTTP. Saved crop records use version 1 for ordinary areas and version 2 for an explicit parking choice with the original size and DPI. Reuse checks for exactly one match, a second verified window from the same process and matching pre-placement geometry. Cropping requires independent confirmation of the final window, DPI and WGC frame size.

The tray supplies settings to the Node child over redirected pipes. A paired widget begins a mirror session with a new per-view ID. On a manual request the user chooses a Discord window, previews it, then opts into saving a crop. On Show in widget the picker sends the result and JPEG frames through its pipe. The bridge retains the newest pending frame. The authenticated widget fetches and decodes one image at a time into a canvas.

**Remembered areas.** A current widget uses X-Mirror-Area on the start request with the value new for a manual selection or the saved Windows-protected record to try reuse. Older widgets use the manual path. The bridge supplies a context derived from the pairing and active channel over stdin. The picker protects crop metadata with Windows DPAPI for the current user. It can return an opaque record or clear it on the first delivered frame. The widget stores up to ten records by channel in local storage. On another Watch tap, a unique matching window with the required dimensions, DPI and identity can go straight to the saved crop. Quick mode tries independent pop-out detection on a miss. Manual mode returns to the picker. The helper does not determine who is playing in the rectangle.

The frame endpoint accepts the pairing key and session ID in headers. The app never puts them in a URL. On pause the bridge clears the pending image and the widget clears its canvas. The mirror ends on stop, lost ownership, source closure, substantive title changes, manual crop size changes, call changes, inactivity or companion exit. The widget uses its normal loopback permission. No display capture permission, external media server or FFmpeg is needed.
