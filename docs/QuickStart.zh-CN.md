# Discord Voice 0.7.0 · XENEON EDGE 一键观看

## 升级

1. 建议等通话结束再更新。若旧版启用了 **Start with Windows**，先取消勾选，再从系统托盘退出旧版 Discord Voice。
2. 解压整个文件夹，保留 **Companion** 目录。双击 [Discord Voice.exe](Discord%20Voice.exe)。程序会沿用原来的应用 ID 和配对信息。可在新版重新勾选 **Start with Windows**。
3. 点击 **Open iCUE widget**，导入 [新版小组件](Discord-Voice.icuewidget)。程序和小组件都需要升级到 0.7.0。若进入演示模式，点齿轮，选择 **View call** 或 **Pair with PC**。配对时确认两边的六位数字一致。首次使用请参照 [Setup.md](Setup.md)。

## 一键观看

1. 在 Discord 桌面版开始观看想看的直播，点击 **Pop Out**，关闭图钉 **Stay On Top**。让弹窗保持普通窗口大小，主窗口先保持打开。[Discord 官方说明](https://support.discord.com/hc/en-us/articles/360040816151-Go-Live-and-Screen-Share)
2. 在 EDGE 点 **Watch stream** 或直播卡片。程序会尝试识别唯一的 Discord 视频弹窗，将它放在 iCUE 后面，自动框选视频并显示在 **Streams**。无法确认时会打开选择器。
3. 点击视频可在小组件内放大，再次点击即可缩回。画面正常后可以尝试最小化 Discord 主窗口。保持弹窗打开。如果 Discord 暂停后台播放，请恢复主窗口，再按 **Alt+Tab** 切回游戏。
4. 点击 **Stop** 或托盘的 **Stop stream preview**，程序会尝试把弹窗放回原位。你自己移动或调整过的弹窗会保留原状。可在 Discord 里单独停止播放。

如果按钮写着 **Watch saved area**，程序会优先复用该频道以前保存的裁切和位置。匹配失败后会尝试自动识别弹窗。想一直使用自动识别，可以在停止预览后点 **Options → Forget area**。

直播卡片都会显示当前打开的视频。程序无法通过卡片切换 Discord 中的主播，也无法判断外观相同的摄像头弹窗和直播弹窗。请先在 Discord 中选择要看的画面。

![观看选项及亮度开关](Find-stream.png)

## 亮度、帧率和其他选项

- **白色背景太亮**　停止预览，点 **Options → Dim video**，关闭选项后重新点 Watch。开关默认关闭，仅降低小组件预览的亮度并略微提高对比度，不影响他人收到的直播或整个显示器。文字较小时可点击视频放大。
- **帧率**　目标上限为 30 FPS，最大预览尺寸为 960 × 540。使用测试画面从 EDGE 经 Windows 捕获、伴随程序到 Chrome 小组件，测得约 29.8 FPS。实际帧率还取决于 Discord、iCUE 和系统负载。
- **主窗口里的直播**　在 Discord 主窗口放大一路直播，点 **Options → Find playing stream**。可用 **Send behind** 将主窗口放在游戏后面。误将播放窗口最小化时，尝试 **Restore behind**。
- **手动裁切**　选择 **Options → Choose window** 或 **Change area**，选中要捕获的窗口。直播弹窗可勾选 **Park behind iCUE**。在预览中拖框，勾选 **Remember this area**，点 **Show in widget**。保存的区域与当前语音频道关联。
- **弹窗位置**　自动放置需要 Windows 将一台横向 2560 × 720 的 XENEON EDGE 识别为独立的扩展副屏。如果放置失败，程序可能会直接从当前位置预览。要找回弹窗，可按 **Alt+Tab** 选中并恢复弹窗，再按 **Win+Shift+左箭头** 或 **Win+Shift+右箭头** 切换显示器。

关闭 iCUE 或切换窗口时，后面的弹窗可能会露出来。预览会显示框内后来出现的内容，包括消息和通知。切换到私密内容前请停止预览。程序只在本机内存中处理视频，不把直播保存到磁盘。
