# Stream Window

Move a Discord stream you’re already watching onto your XENEON EDGE. The default puts the pop-out on the right half, leaving room for the voice widget on the left.

1. In Discord for Windows, watch a stream and choose **Pop Out**.
2. Run **StreamWindow.exe**. To launch it from the widget, assign **System → Open** in Stream Deck to this file.
3. Select the pop-out title and choose **Move selected window**. The list can also include your main Discord window. Use **Refresh** after opening a new pop-out.
4. If another window covers the video, use **Stay On Top** in the Discord pop-out. **Undo move** restores the last selected window to its original position while the helper stays open.

The helper checks for a display running at **2560 × 720** or **720 × 2560** on an extended Windows desktop. If several match, click the display name to switch. The 16∶9 frame fits in the available desktop area. A taskbar, window borders, or Discord’s minimum window size may affect the final video size.

This unsigned, portable utility needs no installation or sign-in. It lists visible Discord, Discord PTB, and Discord Canary desktop window titles. It keeps the last position in memory, makes no network requests, and never captures, starts, or shares a stream. Browser tabs are unsupported. If both windows have the same title, close the pop-out, refresh, then open it and refresh to identify the new window. You can also drag the pop-out to the EDGE manually.

## Optional source build

Run in PowerShell from this folder with the Windows .NET Framework 4.x compiler.

```powershell
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize+ /target:winexe /out:StreamWindow.exe /reference:System.Windows.Forms.dll /reference:System.Drawing.dll StreamWindow.cs
```

Run `StreamWindow.exe --self-test` to check display geometry and process-name filtering without moving windows. Exit code 0 means all tests passed.
