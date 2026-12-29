# Development and testing

Run these commands from the repository root. Install dependencies with `npm ci`. See the [Windows build prerequisites](../README.md#build-on-windows) for the native tools.

## Everyday checks

`npm test` runs the unit tests for Discord RPC, pairing, shared preferences, bridge requests, video ownership and Stream Deck controls. These tests use substitute services and require neither a Discord account nor an EDGE.

~~~powershell
npm test
npm run validate
npm run test:browser
~~~

The browser suite runs in headless Google Chrome. To run just one part, use `npm run test:widget` for controls, pairing and layout, or `npm run test:integration` for the preview and local bridge. The latter rebuilds the preview, starts a loopback server on a temporary port and checks rendered pixels with a simulated stream. It exercises overlapping EDGE pages, page teardown, freeze and resume, editor isolation and Stop from a different view. The settings test gives each page its own browser storage and checks that edits propagate in both directions.

## Windows integration tests

The build runs the companion's built-in checks. Adding `-WithFixtures` compiles the Windows test programs into `dist/tests/`. The runner tests the tray with a mock bridge, checks window placement and exercises the capture DLL and picker. It captures only its own disposable panels, which may briefly show the Windows capture indicator.

~~~powershell
.\build.ps1 -WithFixtures
.\tests\integration\windows\run.ps1
~~~

With a landscape EDGE connected as an extended 2560 × 720 display, add `-Edge` to the runner. This also checks placement on that display, cropped video while the main panel is minimized, saved area reuse, bounds and DPI restoration, and preservation of a manual move.

## Optional playback benchmarks

After running `.\build.ps1`, use a connected landscape EDGE in extended display mode to measure the 30 FPS path. The native benchmark reports fresh frames and grayscale accuracy for a generated test pattern. The last command measures the same pattern after it reaches the widget canvas in Chrome. The benchmark programs stay in `dist/benchmarks/` and are excluded from the release ZIP.

~~~powershell
.\benchmarks\build.ps1
.\dist\benchmarks\FpsFixture.exe --synthetic
npm run benchmark:playback
~~~

## Data flow

**Shared EDGE preferences.** The tray still owns pairing and startup. The companion saves a separate `%LOCALAPPDATA%\DiscordVoiceEdge\preferences.json` scoped to that pairing. Authenticated local `GET /state` replies include a `preferencesRevision` while connected. A device in Follow my call reads `GET /preferences` on the first connection or a revision change. A bounded JSON `POST /preferences` changes one setting and returns the current profile. Star edits identify one member and saved areas identify one channel, so simultaneous edits on different pages can coexist. Server selection and appearance are each saved together.

On first use each page imports its previous choices. The companion merges stars, up to eight servers and crops for up to ten channels. Explicit removals take precedence over late imports. Only the originating slot stores its pairing credentials, mode and public browsing choices. iCUE supplies each slot's media and Stream Deck configuration. Background crops apply only to matching image tags. No image paths or roster data enter the profile. The editor, standalone browser and older companions use slot-local settings.

**EDGE page swipes.** A paired device in Follow my call mode reads the tray's opt-in from `GET /state`, independently of Discord connectivity. Background gestures preserve vertical scrolling. On release, a rightward finger movement sends an empty authenticated `POST /swipe/right` for the previous page. A leftward movement sends `POST /swipe/left` for the next page. The bridge advertises `swipeDirections` in its state. Widgets 0.7.1 through 0.7.3 used `/page/next` for a rightward drag and `/page/previous` for a leftward one. The bridge translates these legacy requests to match the finger direction. The bridge checks the origin, permits one pending request and limits gestures to one per 800 ms. Each request has a private pipe ID and a 1.2 second deadline. The tray checks the local setting and expiry. HTTP 204 confirms Windows accepted the input. The companion cannot observe which page iCUE displays.

- **Animated swipe (experimental)** sends a fixed Windows touch gesture along the top margin of one extended, unrotated 2560 × 720 EDGE secondary display. The tray checks that full-screen iCUE 5 from the default Program Files installation owns the path. iCUE expects a rightward drag for the previous page and a leftward drag for the next. The widget supplies only the page direction. If the gesture fails, the tray never retries with a hotkey.
- In **Keyboard shortcuts** mode, the tray checks for iCUE in the current Windows session and for held shortcut keys before sending Ctrl+Alt+F9 or Ctrl+Alt+F10. The tray supplies matching scan codes for keydown and keyup. On iCUE 5.54.46, Windows accepted the earlier zero-scan-code shortcut without a page change.

The browser tests use emulated touch with a mock bridge. For a hardware check, choose **Animated swipe (experimental)** in the tray, start on page 2 and swipe right on the widget's landscape. Verify that page 1 slides into view on release. A rightward gesture on the top margin produced this transition on iCUE 5.54.46. To test the keyboard mode separately, [configure both shortcuts](Setup.md#swipe-between-edge-pages) and repeat the swipe. Expect an immediate page change.

**One-tap Watch.** A 0.7 widget and companion negotiate mirrorQuick. A paired /watch request carries X-Mirror-Mode set to quick and X-Mirror-Area set to new or an opaque saved record. The picker tries saved geometry first. If no valid match exists, it checks verified Discord windows with the dedicated --popout probe, rejects multiple positives or probe errors and tries to park one match. It checks again with --follow-popout after placement. This requires the independent sibling at startup and two matching readings. Identifying the video depends on window classes, geometry and equality comparisons against a fixed set of localized button labels. Arbitrary accessibility text is never requested. The helper falls back to the local picker before the first published frame. The window lease covers failed starts and normal teardown.

**Watching across EDGE pages.** The local authenticated `GET /state` advertises `mirrorPages` and reports `mirrorActive` for a shared preview in the current call. It never returns view IDs. When the companion supports it, a Watch tap on the device opts in by including the current channel ID in `X-Mirror-Pages` on `POST /watch`. Other paired device widgets in Follow my call use `POST /watch/follow` with that same channel and a fresh per-view `X-Mirror-Id`. Following cannot launch a helper, change the selected window or receive the initiating widget’s saved crop record. Browser previews, the iCUE editor and older clients keep individual sessions.

Page changes do not depend on a swipe notification. A widget that unloads or freezes clears its canvas and drops its local connection. The companion keeps the parked window in place while any view requests frames. Stop on any attached page, tray Stop, call changes and source loss still end the whole preview. Ten seconds without a frame request ends an abandoned session. To check on hardware, start Watch on page 2, switch to page 1 and back, then stop from either page. Confirm playback on both pages with the same pop-out and one window restoration at the end.

**Rendering.** The helper uses a 30 Hz clock, JPEG quality 96, and direct bitmap views for crops without resizing. Frames remain buffered until a later matching location sample. The queue is capped at 30 frames and expires after 850 ms. The bridge keeps only the latest image and tracks the last frame delivered to each view. A live GET /frame with X-Mirror-Wait set to 1 can wait up to 45 ms for fresh video and wakes immediately on source loss or closure. At most one request waits per view. The widget decodes sequentially and applies optional dimming only through CSS on its video canvas.

**Focused player.** On an explicit Find playing stream request, the widget sends X-Mirror-Mode set to detect on the start request only. The Windows helper filters for Discord installations and launches PlayerProbe using a local handle. The probe reads visible group classes and bounds through UI Automation. It requires the focused video frame, video container, controls and stream quality indicator to agree. A unique target and two consistent readings are required at startup. This heuristic depends on the current desktop UI and can fail after a Discord update.

The detector uses physical pixels relative to the DWM extended frame, verifies the dimensions against Windows Graphics Capture and sends confirmed crop coordinates over redirected pipes. Pending images are held in memory until another sample agrees. A layout change discards unconfirmed frames. Once live, the helper signals WAITING on a brief loss and PAUSED when minimized. It clears queued video and ends the capture session while waiting for validation of the same window. It can restart after a resize at the same DPI. The probe allows seven seconds for a temporary loss and two minutes for minimization. The test fixture uses simulated player metadata. It never starts the live probe.

**Send behind.** A paired POST to /watch/behind needs the current mirror ID and a delivered frame. The bridge sends the fixed command BEHIND on the existing child’s input pipe. The capture worker rechecks the session, process and selected window before lowering it without activation. If minimized, it tries to restore it in the background. The caller receives success only on a native acknowledgment. The command cannot address another window.

**Park behind iCUE.** The local picker offers this option for one extended, landscape XENEON EDGE. EdgeParking looks up the active monitor name, source and physical bounds. It rejects cloned displays and checks the selected window before moving it to the bottom of the window stack. Only the approved Discord window is captured. The lease restores the previous rectangle on normal teardown if the target is still valid and stationary. Closing the command pipe stops the helper before a delayed force-exit fallback. No window coordinates or handles are accepted from HTTP. Saved crop records use version 1 for ordinary areas and version 2 for an explicit parking choice with the original size and DPI. Reuse checks for exactly one match, a second verified window from the same process and matching pre-placement geometry. Cropping requires independent confirmation of the final window, DPI and WGC frame size.

The tray supplies settings to the Node child over redirected pipes. A paired widget begins a mirror session with a new per-view ID. On a manual request the user chooses a Discord window, previews it, then opts into saving a crop. On Show in widget the picker sends the result and JPEG frames through its pipe. The bridge retains the newest pending frame. The authenticated widget fetches and decodes one image at a time into a canvas.

**Remembered areas.** A current widget uses X-Mirror-Area on the start request with the value new for a manual selection or the saved Windows-protected record to try reuse. Older widgets use the manual path. The bridge supplies a context derived from the pairing and active channel over stdin. The picker protects crop metadata with Windows DPAPI for the current user. It can return an opaque record or clear it on the first frame delivered to the initiating widget. That widget updates the saved record through the preferences API. On another Watch tap, a unique matching window with the required dimensions, DPI and identity can go straight to the saved crop. Quick mode tries independent pop-out detection on a miss. Manual mode returns to the picker. The helper does not determine who is playing in the rectangle.

The frame endpoint accepts the pairing key and view ID in headers. The app never puts them in a URL. On pause the bridge clears the pending image and each widget clears its canvas. The mirror ends on stop, source closure, substantive title changes, manual crop size changes, call changes, inactivity or companion exit. The widget uses its normal loopback permission. No display capture permission, external media server or FFmpeg is needed.
