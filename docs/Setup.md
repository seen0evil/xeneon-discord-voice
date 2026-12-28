# Discord Voice for XENEON EDGE

**Version 0.2.0 · Windows · iCUE 5.54 or later**

## Already using the first release?

1. Open [Discord Voice.exe](Discord%20Voice.exe). It reuses the application ID and pairing key saved by the original launcher. Keep the full folder together.
2. If the original command window is running, close it **between calls**. The tray app waits for it to finish, then connects automatically. Check your microphone in Discord after the switch. Discord may restore earlier audio settings.
3. Tick **Start with Windows** if you’d like it to launch at sign-in. Close the window. The waveform icon stays in the system tray.

**Already paired in iCUE?** Keep your widget. You only need the [updated widget](Discord-Voice.icuewidget) to use the new Pair with PC button. If Discord asks you to approve access again, check the application name first.

## First-time setup

The direct connection uses Discord Desktop and Node.js 22 or newer. It needs your own application ID once. You can skip the developer app by using the Stream Deck controls described below.

1. Open [Discord Voice.exe](Discord%20Voice.exe) and select **Open Developer Portal**. Create an application in [Discord’s portal](https://discord.com/developers/applications). Save `http://127.0.0.1` as the first **OAuth2 → Redirects** entry, with no trailing slash.
2. Copy the **Application ID** and click **Use copied ID**, or drag in the developer app page link. Choose **Connect to Discord**. Use your own application and review the authorization prompt in Discord. Never paste a password, client secret or account token.
3. Click **Open iCUE widget** and review the permissions. Add **Discord Voice** to your EDGE. The leftmost medium slot leaves space for a 1280 × 720 stream on the right. [CORSAIR’s import guide](https://www.corsair.com/us/en/explorer/diy-builder/accessories/how-to-create-a-custom-widget-for-the-xeneon-edge/)
4. On the EDGE tap the gear, then **Pair with PC**. Compare the six digits in the widget and the Windows app. Choose **Codes match · Pair** only if you initiated the request and both numbers match. The request expires after one minute. There’s no code to type.
5. Join a voice channel in Discord Desktop. The panel should follow your active call. You can also try the [interactive preview](Discord-Voice-Preview.html) without connecting. Browser and iCUE pairings are separate.

## Everyday use

- **Start with Windows** is off by default. Turning it on adds a sign-in entry for the current Windows account. Uncheck it before moving or removing the folder. Close or minimize the window to leave the companion running quietly. Click its purple waveform icon to reopen it. Right-click and choose **Exit Discord Voice** to quit.
- **Waiting for Discord** means the companion is checking for the desktop app. After a temporary disconnect it tries again automatically. If Discord requires fresh authorization, select **Reconnect** in the app. The companion does not automatically retry a denial.
- **Reset pairing** disconnects previously paired widgets. On the widget choose **Forget this PC** before pairing again. For an old iCUE widget using a manual key, clear the old key first. **Copy pairing key** is available for older versions.
- If access is refused, check the application ID, first redirect, and tester eligibility. Discord limits desktop RPC access. [RPC authorization](https://docs.discord.com/developers/topics/rpc#authorize) · [OAuth2 scopes](https://docs.discord.com/developers/topics/oauth2)

## Local data

The app keeps the application ID, private pairing key and setup status in `%LOCALAPPDATA%\DiscordVoiceEdge\pairing.json`. The widget remembers its approved key in local storage for that instance. Keep these private. The local control connection uses `127.0.0.1:48632`. Discord authorization tokens and member lists stay in memory. You can revoke your app under **Discord → User Settings → Authorized Apps**. The Windows builds are unsigned. The companion code is included.

## In a call

| Control | What happens in Follow my call |
| --- | --- |
| Mute / Deafen | The companion requests a change from Discord and displays the returned state. Check your mic in Discord after disconnecting or closing the companion, since prior settings can return. |
| Share screen | The Windows helper tries to open Discord’s English-language source picker. Choose what to share and press **Go Live** in Discord. If the helper can’t find a unique button, open **Share Your Screen** in Discord yourself. Stop sharing in Discord. |
| Watch stream | Choose **Open Discord**, select a live person in your current call, choose **Watch Stream**, then **Pop Out**. Back on the widget, choose **Move pop-out**. Pick its window title and choose **Move selected window**. Enable **Stay On Top** in the pop-out. |
| Stream cards | A card opens Discord when the client reports a streamer. Discord may omit stream flags. **Check streams in Discord** remains available in that case. The video plays in Discord’s own window. |

The optional [Stream Window helper](StreamWindow/README.md) also works independently. It offers Undo while open. Both Windows helpers are unsigned, portable builds with C# source beside them. The picker helper requires an accessible Discord window in a standard install location. You can always select the source or move the window manually.

[Discord’s screen sharing and pop-out guide](https://support.discord.com/hc/en-us/articles/360040816151-Go-Live-and-Screen-Share) · [Voice setting behavior](https://docs.discord.com/developers/topics/rpc#set-voice-settings)

## Skip the developer app entirely

**Stream Deck controls.** If already paired, choose **Forget this PC** and clear any manual pairing key in iCUE. The tray companion can stay closed. Open Stream Deck for Windows, install [Elgato’s Discord plugin](https://marketplace.elgato.com/product/discord-e3559f36-d31d-4529-ab1f-739955e2ac7a), and authorize it in Discord. Select a new, dedicated virtual device in the iCUE widget settings. With **Current call tiles** off, it uses 4 × 1 keys. Assign the following in order.

| Key | Action |
| --- | --- |
| 1 | Discord → Mute |
| 2 | Discord → Deafen |
| 3 | Discord → Stream Toggle |
| 4 | System → Open → `StreamWindow\StreamWindow.exe` |

Check the assignments in Stream Deck before tapping. This mode sends the configured keys. The widget asks for confirmation before key 3 because the plugin may start or stop sharing immediately. The iCUE preview does not send presses. Use the physical display.

**Optional Stream Deck roster.** The third-party [PackRat Voice Deck](https://marketplace.elgato.com/product/packrat-voice-deck-for-discord-4057b0f7-8a34-4f11-86fe-b271fe9d4f98) is a paid plugin for Stream Deck 7.3 or later. It advertises automatic channel following. Turn on **Current call tiles (4 × 3)** in iCUE. Keep keys 1–4 as above. Assign **Current Voice Channel** to 5, **Speaker Spotlight** to 6, and six **Dynamic Member Slot** actions to 7–12. The lower two rows display key images only. This combination has not been verified against a live plugin installation.

**Public server browser.** Enter a server ID or copied Discord channel link in settings. This separate view refreshes every 30 seconds and shows public voice rooms and the members Discord lists in them. Selecting a room browses the list. It does not join a call or retarget your audio controls. The [public widget feed](https://docs.discord.com/developers/resources/guild#guild-widget-object) must be enabled by the server owner and can omit participants. You never need to make a private server public to use Follow my call.

## Verification

CORSAIR’s packaging tool validated the widget. Offline tests covered upgrading saved settings, the hidden process, waiting for a previous instance, pairing, automatic reconnection, simulated call controls and disconnects. No live Discord call, authorization request or Windows sign-in was used for these tests.
