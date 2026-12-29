# Discord Voice for XENEON EDGE

A Windows companion and an interactive iCUE widget for Discord Desktop. Pick your preferred servers on the EDGE to see occupied channels, star people and join a call. In a call you can mute or deafen yourself, open screen sharing and watch a Discord video inside **Streams**.

[Download the latest Windows x64 release](https://github.com/seen0evil/xeneon-discord-voice/releases/latest). Extract the **Discord-Voice** ZIP, run **Discord Voice.exe** and select **Open iCUE widget**. Update both components together to use the voice activity feed and keep watching across EDGE pages.

[Setup and controls](docs/Setup.md) · [中文快速上手](docs/QuickStart.zh-CN.md) · [Development and tests](docs/Development.md) · [Version tags](https://github.com/seen0evil/xeneon-discord-voice/tags)

![Discord Voice showing a simulated call and sample video artwork](docs/Streams.png)

Using the XL layout on a second EDGE page? Pair each **Follow my call** widget with the same PC to [share your preferences](docs/Setup.md#shared-edge-preferences), including starred people, preferred servers, video dimming, saved stream areas and background settings. [Set up page swipes](docs/Setup.md#swipe-between-edge-pages) for iCUE’s slide animation or keyboard shortcuts. Drag your finger right on the scenery to go back or left to go forward.

## Watch a stream

1. Start watching in Discord Desktop. Click **Pop Out** and turn off **Stay On Top**.
2. Tap **Watch stream** on the EDGE. The companion checks for one detached player and tries to position it behind iCUE. A saved crop for this channel takes priority. Choose **Options → Forget area** to return to automatic selection.
3. Tap the video to expand it, or double-tap to fill the widget and hide the controls. Tap once to bring them back. Leave the pop-out open and playing in the background. Minimizing the video window can pause playback.

**Switching pages?** Start watching once on the EDGE. All paired **Follow my call** widgets on the EDGE in the same call share that preview. Tap **Stop** on any of those pages to end it everywhere. Capture also stops if no widget requests video for ten seconds.

The local preview targets up to 960 × 540 at 30 FPS. **Options → Dim video** adjusts preview brightness across paired EDGE pages. If automatic detection misses a window, **Options** also provides a manual picker and focused-player detection.

## Build on Windows

Use Windows x64, Node.js 22 or later, the .NET Framework 4.8 Developer Pack, Visual Studio Build Tools with MSVC x64 and a Windows SDK containing C++/WinRT. Run these commands in PowerShell from the repository root.

~~~powershell
npm ci
.\build.ps1
~~~

The build validates the widget, compiles the companion, and runs the helper self-tests. Open **Discord Voice.exe** in the versioned folder under `dist/` and choose **Open iCUE widget**. Keep the companion files together. The ZIP in `dist/` contains the same runnable package and setup guides.

For everyday use, install Discord Desktop and iCUE 5.54 or later and keep Node.js available. See the [first-time instructions](docs/Setup.md#first-time-setup) for the one-time Discord application ID and pairing.

## Develop

~~~powershell
npm test
npm run validate
npm run test:browser
~~~

The browser checks require Chrome and generate `dist/Discord-Voice-Preview.html`. Run `npm run preview` to build just the demo. The [test guide](docs/Development.md) covers Windows capture checks and optional frame rate measurements.

| Path | Contents |
| --- | --- |
| [widget](widget) | iCUE interface, playback and local assets |
| [local](local) | Windows tray app, Discord RPC and loopback bridge |
| [picker](picker) | Pop-out detection, window placement, crop selection and JPEG encoding |
| [capture](capture) | Native Windows Graphics Capture library |
| [tests/unit](tests/unit) | Discord RPC, bridge, pairing and Stream Deck controls |
| [tests/integration](tests/integration) | Browser flows, tray, window placement and capture |
| [tests/fixtures](tests/fixtures) | Simulated tray bridge and shared Windows test helpers |
| [benchmarks](benchmarks) | Optional playback speed and grayscale measurements |

## Privacy and history

Watch starts only when requested. The companion captures a Discord window in memory and sends the selected video area to paired widgets over an authenticated loopback connection. Anything in a manual crop can appear on the display. Stop the preview before changing to private content. Pairing data stays under `%LOCALAPPDATA%\DiscordVoiceEdge` and is excluded from version control.

The tags from `v0.1.0` through `v0.7.0` preserve source snapshots imported from the original release archives. The repository build script and development commands are on `main`. Third-party asset notices are in [licenses.txt](widget/assets/licenses.txt).
