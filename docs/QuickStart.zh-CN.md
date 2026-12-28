# Discord Voice 0.8.0 · XENEON EDGE 语音动态与一键观看

## 升级

1. 建议等通话结束再更新。若旧版启用了 **Start with Windows**，先取消勾选，再从系统托盘退出旧版 Discord Voice。
2. 解压整个文件夹，保留 **Companion** 目录。双击 **Discord Voice.exe**。程序会沿用原来的应用 ID 和配对信息。可在新版重新勾选 **Start with Windows**。
3. 点击 **Open iCUE widget**，导入配套的 **Discord-Voice.icuewidget** 并更新现有小组件。无需删除页面上的小组件。若进入演示模式，点齿轮，选择 **View call** 或 **Pair with PC**。配对时确认两边的六位数字一致。首次使用请参照 [Setup.md](Setup.md)。

## 语音动态

在 **Follow my call** 模式下，未加入通话时会看到 **In voice now**。点击 **Choose servers**，选择最多八个服务器并保存。小组件只查询所选服务器的语音频道。点击频道展开成员名单，再点成员即可标星。**Starred** 仅显示有星标成员的频道。点击 **Join** 加入通话，点击 **Leave call** 离开。每个小组件单独保存在本机选择的服务器和星标成员 ID，成员名单只保留在内存中。

双击正在播放的视频即可隐藏控件并铺满小组件，单击可重新显示控件。若 Discord 明确报告最后一个远程直播结束，程序会等待八秒再停止预览并尝试恢复弹窗位置。未收到直播状态或仍有其他直播时，请手动点击 **Stop**。

## 滑动翻页

右键点击 Windows 系统托盘里的 **Discord Voice** 图标，打开 **EDGE page swipes** 子菜单。所选模式对所有已配对的小组件生效。

- **Animated swipe (experimental)** 使用 iCUE 自带的滑动动画。松手后，Windows 端程序会沿屏幕上边缘模拟一次短距离滑动，无需设置快捷键。
- **Keyboard shortcuts** 可立即切换页面。先在 iCUE 的 XENEON EDGE 设备设置中，将 **Previous Page** 设为 **Ctrl+Alt+F9**，将 **Next Page** 设为 **Ctrl+Alt+F10**，再用键盘测试。这两个快捷键是全局的，若 iCUE 未接收，其他应用也可能响应。改键前请先选择 **Off**。
- **Off** 关闭翻页。首次安装和重置配对后默认关闭。旧版已开启翻页的用户升级后会沿用 **Keyboard shortcuts**，可在此手动切换到动画模式。

在 **Follow my call** 模式下，从风景图、成员名称、标题或空白处开始滑动，**右滑**返回上一页，**左滑**前往下一页，松手时翻页。未加入语音频道时也能用。列表仍可上下滚动。按钮、直播卡片、视频、弹窗和 iCUE 编辑器预览不会触发翻页。全屏观看时先轻触视频缩回。滑动时请松开键盘上的修饰键。

**动画模式无法翻页时**，请确认 Windows 将唯一一台 XENEON EDGE 设为扩展副屏，分辨率为 2560 × 720，方向为横向且未旋转。iCUE 5 需安装在 Program Files 下的默认位置，并在 EDGE 上全屏显示，避免其他窗口遮挡。如果无法发送滑动手势，程序会跳过本次翻页。需要时可手动切换到 **Keyboard shortcuts**。

## 自定义背景

在 EDGE 上使用此功能前，请先导入新版小组件。独立浏览器预览中选择的图片仅在本次会话中有效。

1. 在 iCUE 的小组件属性中打开 **Appearance → Background image**，选择本地 PNG 或 JPEG 图片。可以在 **Image Settings** 里拖动、缩放或旋转。选框对应整个小组件，风景面板取选框的中间部分。更改 iCUE 选框或角度会重置两种布局的裁剪起点。
2. 在 EDGE 上点击小组件的设置齿轮，打开 **Appearance**。默认的 **Landscape panel** 只替换风景图，**Full backdrop** 则铺满整个小组件。两种布局分别记住裁剪区域。
3. 拖动选框可移动取景位置，拖动边角或调整 **Zoom** 可缩放。选框会保持当前布局的宽高比。点 **Reset crop** 重置选框，点 **Use original landscape** 恢复自带风景图。
4. 调整 **Image dimming** 后，点 **Save** 保存或 **Cancel** 放弃修改。背景设置不会改变直播画面的亮度或滑动翻页的方向。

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
