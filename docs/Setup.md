# Discord Voice for XENEON EDGE

**0.5.0 · Windows x64 · iCUE 5.54 or later**

**Find playing stream** locates one large, focused Go Live video in Discord Desktop. The preview appears inside **Streams** without moving any window. You decide when to start it. Joining a call alone never starts the mirror.

## Update from an earlier version

1. Between calls, exit the old Discord Voice from its tray menu or close the old command window. If the old app starts with Windows, uncheck that option before you exit. Check your mic after switching versions, since Discord may restore earlier audio settings.
2. Keep the new folder together and open [Discord Voice.exe](Discord%20Voice.exe). It uses your saved application ID and pairing key. Turn on **Start with Windows** again if you want it. No console window is needed.
3. Click **Open iCUE widget** to import the [new widget](Discord-Voice.icuewidget). Use the updated Discord Voice on your EDGE. If it starts in Demo, tap the gear and choose **View call** or **Pair with PC**. For a pairing request, approve only if the six digits match in both places.

Use version 0.5.0 of both the companion and widget to find a playing stream. Earlier versions still offer the controls they support.

## Find the video automatically

1. In the main Discord Desktop window, start watching a Go Live stream. Click the video to make it the large, focused player in your call. Leave it open. A tiny floating preview or a grid of several equal videos will not work.
2. Tap **Watch stream → Find playing stream** on the EDGE. If you have a saved crop, use **Saved area → Find playing stream** beside the Streams heading. The saved crop stays unchanged.
3. Tap the video to fill the widget or return to the call controls. **Stop** or **Stop stream preview** in the Windows tray ends the mirror. Stop playback in Discord separately.

[Preview the new Watch menu](Find-stream.png) · [See the widget with sample video artwork](Streams.png)

**How detection works.** The companion looks for matching video, focus and stream-quality controls using Windows accessibility information. It checks that the player is inside the Discord window and waits for matching positions before starting. Windows captures the Discord window locally in memory. The companion sends just the detected rectangle to the widget. Overlays and any other content inside that area can appear on the EDGE. The stream’s audio stays in Discord.

**When detection stops.** The companion stops if the view becomes ambiguous, the player disappears, Discord is minimized, the call changes or the outer window is resized. Repeat **Find playing stream** after resizing. Inside a fixed-size window it can follow the video as Discord adjusts its layout. If it refuses to start, make sure you’re in the large call view, wait a moment and try again. The feature is experimental and depends on Discord’s layout. **Choose window** remains available for manual selection.

**What was tested.** A live Discord player was located at two different sizes, and a brief local capture returned cropped video frames. The widget’s display and controls were tested separately with simulated frames. The physical EDGE has not been verified with the new build.

## Optional manual crop

1. Open your current call on your regular monitor in Discord Desktop. Select the person sharing and start **Watch Stream** in Discord. Set the window to the size you want to keep.
2. On the EDGE tap **Watch stream** or the tile under **Streams**, then **Choose window**. This works even if Discord does not report a streamer’s name.
3. On your regular monitor select the Discord window and click **Preview window**. Drag a box around the video, leaving out the channel list and chat. Check **Remember this area** and click **Show in widget**. Wait for the picture to appear. The option only works with a crop smaller than the full window and a recognized Discord installation.
4. Tap the video to fill the widget. Tap it again to return to the call controls. **Stop** or the tray menu’s **Stop stream preview** ends the mirror and keeps your saved crop. To stop watching or change the stream itself, use Discord.

## Reuse a manual crop

Start the stream in Discord. Check that the video is in the same spot, then tap **Watch saved area** or the stream tile. Tapping a tile mirrors the saved area regardless of whose name is on the tile. To switch streamers, switch the video in Discord.

- After stopping, tap **Saved area** beside **Streams**. Choose **Change area** to replace the crop or **Forget area** to remove it. When replacing a crop, check **Remember this area** again to save the new one. Leaving it unchecked and showing a new picture clears the previous selection for this channel.
- If the companion cannot identify exactly one matching Discord window, it opens the picker. Changes to the window title, size, display scaling or Discord edition can require a new selection. For best results, keep the Discord window maximized on the same monitor, with the same panels open.
- This widget remembers up to ten recently used voice channels on this PC. Local storage holds each channel ID and an encrypted record of the crop, dimensions and window identity. Windows protects each record for your user account. The app also checks the pairing and current channel. Saved areas contain no video frames. **Forget this PC** clears the widget’s saved areas along with its pairing.

You can keep iCUE on the entire EDGE. No other window needs to be placed over the widget. Discord handles the original stream and its audio. This version sends a local preview up to 960 × 540 at about 10 frames per second. [Discord’s RPC commands](https://docs.discord.com/developers/topics/rpc#commands-and-events) expose no documented playback URL. Its optional [voice state flag](https://docs.discord.com/developers/resources/voice#voice-state-object) only indicates that someone is streaming.

**What is visible** — Windows captures the selected Discord window for the local preview. Only the area you approve goes to the widget. Anything that later appears inside that rectangle can show up, including messages, notifications and overlays. The crop stays in one place. It cannot recognize when the video ends. Stop the preview before switching views or opening private content. Nothing is recorded to disk by the mirror. Windows may outline the source window during capture.

- Leave the source window open and playing. You can try placing your game in front of it. Minimizing Discord pauses the preview. If Discord stops rendering in the background, bring it back into view.
- Leaving the call, changing voice channels, closing or resizing the source window, or a significant window title change ends the preview. If polling stops for 10 seconds, the companion ends capture.
- If the picker shows no windows, restore Discord Desktop and press **Refresh**. On a blank or frozen picture, check that video is playing in the selected area. Stop and reselect the area. Protected content, restricted Windows sessions or GPU limitations can prevent capture. The picker uses [Windows Graphics Capture](https://learn.microsoft.com/en-us/windows/apps/develop/media-authoring-processing/screen-capture) on Windows 10 version 2004 or newer or Windows 11. It needs a D3D11 graphics device.

## First-time setup

If you already see your call, skip this section. A new direct connection requires Discord Desktop, Node.js 22 or newer and a personal application ID once.

1. Open **Discord Voice.exe** and select **Open Developer Portal**. Create an application in [Discord’s developer portal](https://discord.com/developers/applications). Set its first **OAuth2 → Redirects** entry to **http://127.0.0.1** without a trailing slash and save.
2. Copy the Application ID and choose **Use copied ID**, or drag in the developer application page link. Choose **Connect to Discord** and review the authorization in Discord. Never enter a password, account token or client secret.
3. Choose **Open iCUE widget**. Review its permissions and add Discord Voice to your EDGE. [CORSAIR’s import guide](https://www.corsair.com/us/en/explorer/diy-builder/accessories/how-to-create-a-custom-widget-for-the-xeneon-edge/)
4. Tap the widget gear, then **Pair with PC**. Compare the six digits with the Windows app. If you initiated the request and both numbers match, select **Codes match · Pair**. The request expires after one minute. No ID or key needs typing.
5. Join a Discord voice channel. The widget follows your active call. You can also open the [browser demo](Discord-Voice-Preview.html). The demo uses sample artwork and simulated controls. Browser and iCUE pairing are separate.

## Everyday use

- **Mute** and **Deafen** request changes from Discord and show the returned settings. Check your mic in Discord after disconnecting. [Discord’s voice setting behavior](https://docs.discord.com/developers/topics/rpc#set-voice-settings)
- **Share screen** tries to open the English-language Discord source picker. Choose your source and press **Go Live** in Discord. If needed, open **Share Your Screen** in Discord manually. Stop sharing there too. [Discord’s screen sharing guide](https://support.discord.com/hc/en-us/articles/360040816151-Go-Live-and-Screen-Share)
- **Start with Windows** is optional. It creates a sign-in entry for the current account. Uncheck it before moving or removing this folder. Close the app to hide it in the tray. Click the waveform icon to reopen it, or right-click to exit.
- **Waiting for Discord** means the app is looking for Discord Desktop. It retries temporary disconnects automatically. Choose **Reconnect** for a fresh authorization request. If authorization fails, check the application ID, first redirect and tester eligibility. [RPC authorization](https://docs.discord.com/developers/topics/rpc#authorize)
- **Reset pairing** invalidates previously paired widgets. Use **Forget this PC** on the widget before pairing again and clear any old manual key in iCUE. The app stores the application ID, pairing key and setup status in %LOCALAPPDATA%\DiscordVoiceEdge\pairing.json. Your approved widget stores its private key for that instance. Discord access tokens and member lists remain in memory. You can revoke access in Discord under **User Settings → Authorized Apps**.
- Frames go through an authenticated connection on **127.0.0.1:48632**, with a fresh ID per viewing session. Only one widget can own the preview at a time. The app does not upload the captured picture or open a port on your network. The Windows builds are unsigned. Source code is included in the ZIP.

## Other modes

**Public server browser** accepts a server ID or Discord channel link. It shows members listed by the server’s [public widget feed](https://docs.discord.com/developers/resources/guild#guild-widget-object) every 30 seconds. Browsing channels does not join them. A private server can stay private in Follow my call mode.

**Stream Deck controls** use a separate virtual device selected in iCUE and the [Discord plugin](https://marketplace.elgato.com/product/discord-e3559f36-d31d-4529-ab1f-739955e2ac7a). In the 4 × 1 grid, assign Mute, Deafen and Stream Toggle in order. Leave key 4 empty. The widget asks before sending Stream Toggle because it can start broadcasting immediately. If you already use a 4 × 3 roster, keep your display tiles in slots 5–12. The fourth button now opens settings for **Follow my call**. The embedded player requires that direct connection.
