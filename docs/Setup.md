# Discord Voice for XENEON EDGE

**0.8.2 · Windows x64 · iCUE 5.54 or later**  ·  [中文快速上手](QuickStart.zh-CN.md)

## In voice now

Update both the Windows companion and the widget. In **Follow my call**, the EDGE shows **In voice now** whenever you’re connected to Discord Desktop and outside a call.

1. Tap **Choose servers**, select up to eight servers, then **Save**. Use **Servers** to change the selection.
2. **All channels** lists occupied voice channels that Discord reports for those servers. Tap a row to see its members. Tap a person to star them, or use the star beside a member during a call. **Starred** shows channels containing a starred person.
3. Tap **Join** to connect through Discord Desktop. Tap **Leave call** to disconnect and return to the feed. Opening a row or saving a server selection never joins a call.

The feed checks channel rosters for selected servers while idle. Membership lists stay in memory. Starred people are your selections, independent of your Discord friends list.

## Shared EDGE preferences

Pair each EDGE widget with the same PC and choose **Follow my call**. Your preferred servers, starred people, **Dim video** setting and saved stream areas follow you between pages. The pages also share background layout and dimming. A background crop scales to fit another widget only when its image and iCUE framing match.

Each page keeps its own pairing, mode, widget slot, Stream Deck device and image file selection. The browser preview and widgets using older companions keep their settings separate.

The companion stores preferences for the current pairing in `%LOCALAPPDATA%\DiscordVoiceEdge\preferences.json`. This file includes Discord IDs and Windows-protected stream areas. It contains no names, avatars, image files or playback session IDs.

## Swipe between EDGE pages

Right-click the **Discord Voice** icon in the Windows system tray and open **EDGE page swipes**. Choose a mode for all paired widgets.

- **Animated swipe (experimental)** uses iCUE’s own slide animation. When you lift your finger, the companion sends a short touch gesture along the top edge of the display. No shortcuts are needed.
- **Keyboard shortcuts** let you switch pages instantly. First open the [XENEON EDGE device settings in iCUE](https://www.corsair.com/ca/en/explorer/gamer/monitors/corsair-xeneon-edge/). Assign **Previous Page** to **Ctrl+Alt+F9** and **Next Page** to **Ctrl+Alt+F10**. Test both on your keyboard. These global shortcuts can reach other apps if iCUE stops handling them. Select **Off** before reassigning either one.
- **Off** is the default for a new setup. Resetting pairing also turns swipes off. If you enabled swipes in an earlier version, **Keyboard shortcuts** stays selected until you change it.

In **Follow my call**, drag your finger **right** across the landscape to go back one page or **left** to go forward. The page changes on release, even outside a call. You can also start on member names, headings and empty space. Lists still scroll vertically. Buttons, stream tiles, the video player, open dialogs and iCUE's editor preview do not trigger page changes. Collapse expanded video and release any held modifier keys first.

**If the animation doesn’t work**, check that Windows sees one XENEON EDGE as an extended secondary display at 2560 × 720 in landscape orientation, with no rotation. Use iCUE 5 in its default Program Files location and keep its full-screen dashboard unobstructed. If the companion cannot send the gesture, it skips the page change. You can select **Keyboard shortcuts** manually.

## Customize the background

Import the updated widget in iCUE to customize the EDGE. In the standalone browser preview, image selections last only for the current session.

1. In iCUE, open the widget properties and choose a local PNG or JPEG under **Appearance → Background image**. Drag, zoom and rotate in **Image Settings**. Its rectangle matches the full widget. The narrower landscape panel shows the center of that crop.
2. On the EDGE, tap the widget’s **Settings** gear, then **Appearance**. Choose **Landscape panel** (default) for the scenery alone or **Full backdrop** for the whole widget. Each layout remembers its own crop.
3. Drag the frame to move it. Drag a corner or adjust **Zoom** to resize it. The frame keeps the layout’s proportions. **Reset crop** returns to the iCUE framing. Changing the crop or rotation in iCUE sets a new starting point for both layouts. **Use original landscape** brings back the bundled image.
4. Adjust **Image dimming**, then tap **Save** to apply or **Cancel** to discard your edits. Stream brightness and page swipe directions stay unchanged.

## Watch with one tap

Tap a playing video to expand it. Double-tap to fill the widget without controls, then tap once to reveal them. **XL** uses the largest iCUE slot. Smaller widgets stay inside their slots.

When Discord reports the last remote stream has ended, the companion waits eight seconds for it to return before stopping the preview and releasing a parked window. If Discord omits the stream status or another broadcast continues, use **Stop** when you finish watching.

1. Start watching a stream in Discord Desktop on your PC. Click **Pop Out**, unpin **Stay On Top** and leave the pop-out in a normal window. Keep the main Discord window open for detection. [Discord’s Go Live guide](https://support.discord.com/hc/en-us/articles/360040816151-Go-Live-and-Screen-Share)
2. Tap **Watch stream** or a stream tile on the EDGE. The companion looks for one detached Discord video, places the pop-out behind iCUE when possible, and shows the video area inside **Streams**. The picker opens if the companion cannot identify a single eligible player.
3. Tap the video to expand it inside the widget. Tap again to return to the controls. Try minimizing the main Discord window once video is live. Keep the pop-out playing. If Discord freezes it, restore the main window and use **Alt+Tab** to return to your game.
4. Tap **Stop** or choose **Stop stream preview** in the Windows tray. The app tries to restore the pop-out’s previous size and position. If you moved or resized it yourself, it leaves your change in place. Stop watching in Discord separately.

**Switching EDGE pages?** Update both the Windows companion and the iCUE widget. Pair the widget on each page with the same PC and select **Follow my call**. Tap **Watch stream** once on the EDGE. The other pages in the same call pick up that preview automatically, so you can leave the Discord pop-out open. **Stop** on any of those pages ends the preview on all of them.

**Already have a saved crop?** The button says **Watch saved area**. That crop takes priority. If the saved window no longer matches, Watch tries automatic pop-out detection. To switch to automatic detection permanently, choose **Options → Forget area** for this channel.

**Which video will I see?** Open the video you want in Discord first. Any Watch tile starts the same local preview, regardless of the name on the tile. The detector can identify a detached player, including a similarly arranged webcam, but cannot identify the broadcaster or start a stream inside Discord. Joining a call alone never starts capture.

[Watch options](Find-stream.png) · [Video in Streams](Streams.png) · [Saved area](Saved-area.png) · [Restore behind](Restore-behind.png)

## Update from an earlier version

1. Between calls, uncheck **Start with Windows** in the old app if enabled, then exit Discord Voice from its tray menu. Check your mic after switching versions because Discord may restore earlier audio settings.
2. Extract the new folder and keep **Companion** beside **Discord Voice.exe**. Open the new app. It reuses your application ID and pairing key. Turn **Start with Windows** back on if desired.
3. Select **Open iCUE widget** to import the matching **Discord-Voice.icuewidget** over your existing version. Keep the widgets already on your pages. If a widget opens in Demo, tap the gear and choose **View call** or **Pair with PC**. Approve a pairing request only when the six digits match.

The first time each updated EDGE widget connects, the companion combines existing stars, up to eight preferred servers and saved stream areas for up to ten channels. If pages disagree on a setting or a crop for the same channel, the first saved value received wins. You can change it afterward from any paired page.

## Video settings and alternatives

**Bright documents.** With the preview stopped, tap **Options** beside **Streams** and enable **Dim video**. Close Options and tap Watch. The switch is off by default. It slightly raises contrast and reduces brightness on the preview alone, leaving Discord’s outgoing stream and the rest of the display unchanged. A compact tile shrinks fine text. Tap the video to enlarge it.

**Keep Discord on your main screen.** Focus one large Go Live video in the main call view, then choose **Options → Find playing stream**. The small picture-in-picture view and grids of similar videos do not qualify. Tap **Send behind** to keep Discord behind your game or **Restore behind** to restore a minimized source in the background.

**Choose your own crop.** Use **Options → Choose window** or **Options → Change area**. Select the desired window on the PC. For a pop-out, you can check **Park behind iCUE** and click **Park and preview**. Otherwise click **Preview window**. Drag a rectangle around just the video and select **Show in widget**. Back cancels the preview and tries to return a parked window.

**Remember this area.** Check this in the PC picker after drawing a crop to save it, including optional placement. An uncropped full window can be shown once. Saving works with a verified Discord installation. A saved parked window must match the original identity, size and DPI, with a second verified window in the same process. Unchecking the box when replacing a selection clears the previous crop after the first frame. **Options → Forget area** removes the channel’s saved crop across paired EDGE pages.

## Reliability and privacy

- **Frame rate** targets up to 30 FPS at up to 960 × 540. A synthetic moving pattern on an EDGE reached 29.8 distinct frames per second through Windows capture, the local companion and the widget in Chrome. All 15 grayscale patches survived the round trip. Live Discord rendering, system load and iCUE can change the rate. Audio stays in Discord.
- **Source checks** use Windows accessibility controls and geometry. A separate verified Discord window is required when starting pop-out detection. The companion checks the title bar, one video rectangle and the player buttons, rejects ambiguous candidates, then confirms the crop after placement. A Discord update can change these controls. Manual selection remains available.
- **Interruptions** clear the preview and trigger a check of the same source. Automatic mode allows around seven seconds for layout changes and up to two minutes for a minimized window. A changed title or scaling, closed window, changed call, or a resize during manual capture can end a session. If no widget requests video for ten seconds, the companion shuts down capture.
- **Parking** requires one extended, landscape 2560 × 720 XENEON EDGE as a secondary display. The pop-out is placed at 960 × 540 behind the widgets. If placement is unavailable, Watch may preview the verified pop-out in its current position. A pinned, maximized, minimized or owned window may need to be restored or manually selected. If iCUE hides or you activate the pop-out, the window can become visible. To retrieve a stranded pop-out, select it with **Alt+Tab**, restore it and press **Win+Shift+Left/Right**.
- **What is visible** includes any controls, messages or notifications inside the displayed rectangle. A saved crop cannot tell when the video ends. Stop the preview before switching to private content. The companion uses [Windows Graphics Capture](https://learn.microsoft.com/en-us/windows/apps/develop/media-authoring-processing/screen-capture) on a single window and stores no recordings. Windows may show a capture border. This requires Windows 10 version 2004 or newer or Windows 11 and a D3D11 graphics device.

## First-time setup

If you already see your call, skip this section. A new direct connection requires Discord Desktop, Node.js 22 or newer and a personal application ID once.

1. Open **Discord Voice.exe** and select **Open Developer Portal**. Create an application in [Discord’s developer portal](https://discord.com/developers/applications). Set its first **OAuth2 → Redirects** entry to **http://127.0.0.1** without a trailing slash and save.
2. Copy the Application ID and choose **Use copied ID**, or drag in the developer application page link. Choose **Connect to Discord** and review the authorization in Discord. Never enter a password, account token or client secret.
3. Choose **Open iCUE widget**. Review its permissions and add Discord Voice to your EDGE. [CORSAIR’s import guide](https://www.corsair.com/us/en/explorer/diy-builder/accessories/how-to-create-a-custom-widget-for-the-xeneon-edge/)
4. Tap the widget gear, then **Pair with PC**. Compare the six digits with the Windows app. If you initiated the request and both numbers match, select **Codes match · Pair**. The request expires after one minute. No ID or key needs typing.
5. Join a Discord voice channel. The widget follows your active call. You can also open the **browser demo** (Discord-Voice-Preview.html). The demo uses sample artwork and simulated controls. Browser and iCUE pairing are separate.

## Everyday use

- **Mute** and **Deafen** request changes from Discord and show the returned settings. Check your mic in Discord after disconnecting. [Discord’s voice setting behavior](https://docs.discord.com/developers/topics/rpc#set-voice-settings)
- **Share screen** tries to open the English-language Discord source picker. Choose your source and press **Go Live** in Discord. If needed, open **Share Your Screen** in Discord manually. Stop sharing there too. [Discord’s screen sharing guide](https://support.discord.com/hc/en-us/articles/360040816151-Go-Live-and-Screen-Share)
- **Start with Windows** is optional. It creates a sign-in entry for the current account. Uncheck it before moving or removing this folder. Close the app to hide it in the tray. Click the waveform icon to reopen it, or right-click to exit.
- **Waiting for Discord** means the app is looking for Discord Desktop. It retries temporary disconnects automatically. Choose **Reconnect** for a fresh authorization request. If authorization fails, check the application ID, first redirect and tester eligibility. [RPC authorization](https://docs.discord.com/developers/topics/rpc#authorize)
- **Forget this PC** removes the saved pairing from that widget. Other paired pages keep their shared preferences. **Reset pairing** in the Windows app disconnects all widgets and starts a new pairing with separate preferences. Clear any old manual key in iCUE before pairing again. The app stores the application ID, pairing key and setup status in `%LOCALAPPDATA%\DiscordVoiceEdge\pairing.json`. Discord access tokens and member lists remain in memory. You can revoke access in Discord under **User Settings → Authorized Apps**.
- Frames go through an authenticated connection on **127.0.0.1:48632**, with a fresh ID per viewing session. The app does not upload the captured picture or open a port on your network. The Windows builds are unsigned. GitHub provides separate [source archives for each release](https://github.com/seen0evil/xeneon-discord-voice/releases).

## Other modes

**Public server browser** accepts a server ID or Discord channel link. It shows members listed by the server’s [public widget feed](https://docs.discord.com/developers/resources/guild#guild-widget-object) every 30 seconds. Browsing channels does not join them. A private server can stay private in Follow my call mode.

**Stream Deck controls** use a separate virtual device selected in iCUE and the [Discord plugin](https://marketplace.elgato.com/product/discord-e3559f36-d31d-4529-ab1f-739955e2ac7a). In the 4 × 1 grid, assign Mute, Deafen and Stream Toggle in order. Leave key 4 empty. The widget asks before sending Stream Toggle because it can start broadcasting immediately. If you already use a 4 × 3 roster, keep your display tiles in slots 5–12. The fourth button now opens settings for **Follow my call**. The embedded player requires that direct connection.
