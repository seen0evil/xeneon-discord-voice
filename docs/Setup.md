# Discord Voice for XENEON EDGE

**First draft · Windows · iCUE 5.54 or later**

Open [the interactive preview](Discord-Voice-Preview.html) and tap **Mute**, **Deafen**, **Share screen** or **Watch stream**. Try **Channels** to browse the sample server. The four buttons in **Demo** affect only the preview. The racing image is sample artwork.

## Put it on the EDGE

1. Double-click [Discord-Voice.icuewidget](Discord-Voice.icuewidget), or import it with **+** in iCUE’s Widgets panel. Review the permissions for local connections, Discord and Stream Deck.
2. Add **Discord Voice** to the **leftmost medium slot**. This uses 840 × 696 and leaves room on the right for a 1280 × 720 Discord pop-out.
3. Start with the demo. To follow the call you join in Discord Desktop, use the companion below. You can leave the server ID and virtual device blank.

[CORSAIR’s widget import guide](https://www.corsair.com/us/en/explorer/diy-builder/accessories/how-to-create-a-custom-widget-for-the-xeneon-edge/)

## Follow my call

This experimental connection uses Discord Desktop on Windows and Node.js 22 or later. Both were present on the development PC. Keep the **Companion** and **StreamWindow** folders together. If you downloaded the ZIP, extract it first.

1. Sign in to **Discord Desktop**. In the [Discord Developer Portal](https://discord.com/developers/applications), create a personal application, for example **EDGE Voice**. Copy its numeric **Application ID** from General Information.
2. In **OAuth2 → Redirects**, make `http://127.0.0.1` the first redirect and save. Use that exact address, with no trailing slash. Use your own app and an account permitted to test it. You don’t need a bot or a server invite.
3. Run [Start Discord Voice.cmd](Companion/Start%20Discord%20Voice.cmd). On the first run, paste the application ID into the console. Review the authorization prompt in Discord for your app. Keep the console open.
4. Copy the **20-character pairing key** from the console into **Follow my call** in the iCUE widget settings. Alternatively, tap the widget’s gear and enter it there for this session. Allow the connection to `127.0.0.1:48632` if prompted.
5. Join a voice channel. The panel should show its name and members. Switch channels in Discord to check that the list follows you. Leaving a call clears the roster.

**Keep the pairing key private.** It authorizes local access to the widget’s voice controls. Never enter a Discord account token, bot token, password or client secret. The companion stores only the application ID and local pairing key in `%LOCALAPPDATA%\DiscordVoiceEdge\pairing.json`. Discord authorization data and the roster stay in memory. iCUE may save the pairing key with your profile, so clear the field before sharing a profile. The in-widget pairing field lasts for the session.

**If Discord declines access**, confirm the app ID, the first redirect and tester eligibility, then restart the companion. Discord restricts desktop RPC access. The developer route may not be available to your account. The Stream Deck option below provides another way to use the controls. [Discord RPC authorization](https://docs.discord.com/developers/topics/rpc#authorize) · [OAuth2 scope restrictions](https://docs.discord.com/developers/topics/oauth2)

## In a call

| Control | What happens in Follow my call |
| --- | --- |
| Mute / Deafen | The companion requests a change from Discord and displays the returned state. Check your mic in Discord after disconnecting or closing the companion, since prior settings can return. |
| Share screen | The Windows helper tries to open Discord’s English-language source picker. Choose what to share and press **Go Live** in Discord. If the helper can’t find a unique button, open **Share Your Screen** in Discord yourself. Stop sharing in Discord. |
| Watch stream | Choose **Open Discord**, select a live person in your current call, choose **Watch Stream**, then **Pop Out**. Back on the widget, choose **Move pop-out**. Pick its window title and choose **Move selected window**. Enable **Stay On Top** in the pop-out. |
| Stream cards | A card opens Discord when the client reports a streamer. Discord may omit stream flags. **Check streams in Discord** remains available in that case. The video plays in Discord’s own window. |

The optional [Stream Window helper](StreamWindow/README.md) also works independently. It offers Undo while open. Both Windows helpers are unsigned, portable builds with C# source beside them. The picker helper requires an accessible Discord window in a standard install location. You can always select the source or move the window manually.

[Discord’s screen sharing and pop-out guide](https://support.discord.com/hc/en-us/articles/360040816151-Go-Live-and-Screen-Share) · [Voice setting behavior](https://docs.discord.com/developers/topics/rpc#set-voice-settings)

## Optional alternatives

**Stream Deck controls.** Clear the pairing key in iCUE. Open Stream Deck for Windows, install [Elgato’s Discord plugin](https://marketplace.elgato.com/product/discord-e3559f36-d31d-4529-ab1f-739955e2ac7a), and authorize it in Discord. Select a new, dedicated virtual device in the iCUE widget settings. With **Current call tiles** off, it uses 4 × 1 keys. Assign the following in order.

| Key | Action |
| --- | --- |
| 1 | Discord → Mute |
| 2 | Discord → Deafen |
| 3 | Discord → Stream Toggle |
| 4 | System → Open → `StreamWindow\StreamWindow.exe` |

Check the assignments in Stream Deck before tapping. This mode sends the configured keys. The widget asks for confirmation before key 3 because the plugin may start or stop sharing immediately. The iCUE preview does not send presses. Use the physical display.

**Optional Stream Deck roster.** The third-party [PackRat Voice Deck](https://marketplace.elgato.com/product/packrat-voice-deck-for-discord-4057b0f7-8a34-4f11-86fe-b271fe9d4f98) is a paid plugin for Stream Deck 7.3 or later. It advertises automatic channel following. Turn on **Current call tiles (4 × 3)** in iCUE. Keep keys 1–4 as above. Assign **Current Voice Channel** to 5, **Speaker Spotlight** to 6, and six **Dynamic Member Slot** actions to 7–12. The lower two rows display key images only. This combination has not been verified against a live plugin installation.

**Public server browser.** Enter a server ID or copied Discord channel link in settings. This separate view refreshes every 30 seconds and shows public voice rooms and the members Discord lists in them. Selecting a room browses the list. It does not join a call or retarget your audio controls. The [public widget feed](https://docs.discord.com/developers/resources/guild#guild-widget-object) must be enabled by the server owner and can omit participants. You never need to make a private server public to use Follow my call.

## Stop or reset

Press **Ctrl+C** in the companion console to stop it. Check your Discord mic state. To change application ID or replace the pairing key, stop the companion and run `".\Start Discord Voice.cmd" --reset` in Command Prompt from the Companion folder. Update the widget with the new key. Revoke the app under **Discord → User Settings → Authorized Apps** whenever you want.

## Verification

The widget passed CORSAIR’s CLI validator and was rendered at all eight standard EDGE slot sizes. Automated checks exercised simulated Discord sessions, channel changes, disconnected states, the local HTTP connection, Stream Deck key routing and Windows display placement math. The iCUE installation, signed-in Discord session and live stream still need an on-device test.
