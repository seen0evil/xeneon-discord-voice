# Discord Voice 0.6.0 · XENEON EDGE 直播预览

可以把独立的 Discord 直播弹窗放到 XENEON EDGE 上，藏在 iCUE 面板后面。小组件只捕获你选择的弹窗，画面显示在 **Streams** 区域。声音继续由 Discord 播放。

## 升级

1. 建议等通话结束再更新。如果旧版勾选了 **Start with Windows**，请先取消勾选，再从系统托盘退出旧版 Discord Voice。
2. 解压整个文件夹，保留 **Companion** 目录。双击 [Discord Voice.exe](Discord%20Voice.exe)。程序会沿用原来的应用 ID 和配对信息。可以在新版重新勾选 **Start with Windows**。
3. 点击 **Open iCUE widget**，导入 [Discord-Voice.icuewidget](Discord-Voice.icuewidget)，并在 EDGE 上使用新版小组件。若进入演示模式，点齿轮，选择 **View call** 或 **Pair with PC**。配对时确认两边的六位数字一致。首次使用可参照 [Setup.md](Setup.md)。

## 第一次把直播藏在 iCUE 后面

1. 在 Discord 桌面版开始观看直播，点击 **Pop Out** 弹出独立窗口。关闭图钉 **Stay On Top**，退出全屏或最大化，保持弹窗正常播放。[Discord 官方操作说明](https://support.discord.com/hc/en-us/articles/360040816151-Go-Live-and-Screen-Share)
2. 在小组件点 **Watch stream → Choose window**。如果之前保存过区域，请点 **Saved area → Change area**。
3. 在电脑上的选择器里选中**直播弹窗**。列表里还可能有 Discord 主窗口，请核对。勾选 **Park behind iCUE**，点击 **Park and preview**。弹窗会缩放为 960 × 540，放到 EDGE 的 iCUE 面板后面。选错了可点 **Back** 将窗口放回原位。
4. 在预览里拖框，圈出视频，再勾选 **Remember this area**，点击 **Show in widget**。若只想临时看完整弹窗，可直接点击 **Show in widget**。
5. 确认 **Streams** 里的画面在动，再尝试**只最小化 Discord 主窗口**。播放直播的弹窗要保持打开。点击视频可在小组件内放大和缩回。

![小组件中的模拟画面](Streams.png)

## 下次观看

先在 Discord 打开直播弹窗，再点 **Watch saved area**。同一语音频道里，如果窗口身份、大小和缩放比例一致，且能识别到另一个同进程的 Discord 窗口，程序会自动摆放弹窗并复用裁切区域。无法唯一匹配时会重新打开选择器。要更换保存的区域，点 **Saved area → Change area**。

点击 **Stop** 或托盘里的 **Stop stream preview**，程序会尝试把弹窗放回原位。如果你自己移动或调整过弹窗，程序会保留你的位置。要结束 Discord 里的播放，请在 Discord 内操作。

## 如果画面卡住

- **主窗口一最小化就停**　恢复 Discord 主窗口，按 **Alt+Tab** 切回游戏。部分情况下 Discord 会连带隐藏弹窗，或停止渲染被遮挡的视频。如果仍然冻结，先把播放窗口切回可见状态。
- **播放窗口被最小化**　试试 **Restore behind**，让窗口在后台恢复。窗口真正处于最小化状态时可能没有新画面。
- **没有 Park behind iCUE**　检查新版程序和小组件是否都已更新。需要 Windows 把一台横向 2560 × 720 的 XENEON EDGE 识别为独立的扩展副屏。取消弹窗的置顶和最大化后点 **Refresh**。某些附属于主窗口的弹窗不支持独立放置。
- **无法移动弹窗**　也可以不勾选 **Park behind iCUE**，直接在主屏选择弹窗，预览开始后点 **Send behind**，让它留在游戏后面。
- **找不到弹窗**　在 Windows 中按 **Alt+Tab** 选中弹窗，将它恢复到普通窗口，再按 **Win+Shift+左箭头** 或 **Win+Shift+右箭头** 切换显示器。

关闭 iCUE 或切换窗口时，后面的弹窗可能会露出来。手动裁切会显示框内后来出现的任何内容，包括消息和通知。切换到私密内容前请先停止预览。程序仅在本机内存中处理画面，不将视频保存到磁盘。

这版已在连接的 EDGE 上用临时测试窗口验证摆放、裁切、主窗口最小化、复用和还原。实际 Discord 是否持续渲染，以及 iCUE 能否一直盖住弹窗，仍需在真实通话中确认。
