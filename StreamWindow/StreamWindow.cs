// Optional, offline Discord pop-out positioner for XENEON EDGE. Windows 10/11, .NET Framework.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using System.Reflection;

[assembly: AssemblyTitle("Stream Window")]
[assembly: AssemblyDescription("Move a selected Discord window to a XENEON EDGE display")]
[assembly: AssemblyVersion("0.1.0.0")]

static class NativeUI {
    public delegate bool EachWindow(IntPtr hwnd, IntPtr data);
    [StructLayout(LayoutKind.Sequential)]
    public struct Placement {
        public int length, flags, show, minX, minY, maxX, maxY, left, top, right, bottom;
    }
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool EnumWindows(EachWindow f, IntPtr p);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr w);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr w, out int pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr w, StringBuilder b, int n);
    [DllImport("user32.dll", SetLastError=true)] public static extern bool GetWindowPlacement(IntPtr w, ref Placement p);
    [DllImport("user32.dll", SetLastError=true)] public static extern bool SetWindowPlacement(IntPtr w, ref Placement p);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr w, int mode);
    [DllImport("user32.dll", SetLastError=true)] public static extern bool SetWindowPos(IntPtr w, IntPtr at, int x, int y, int width, int height, uint flags);
    [DllImport("dwmapi.dll")] public static extern int DwmSetWindowAttribute(IntPtr w, int attr, ref int value, int count);
    public static void Dpi() {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
        catch (EntryPointNotFoundException) { SetProcessDPIAware(); }
    }
}

sealed class DiscordWindow {
    public IntPtr Handle;
    public int Pid;
    public string Title;
    public override string ToString() { return Title; }
    public static bool IsDiscord(string name) {
        return name.Equals("Discord", StringComparison.OrdinalIgnoreCase) ||
               name.Equals("DiscordPTB", StringComparison.OrdinalIgnoreCase) ||
               name.Equals("DiscordCanary", StringComparison.OrdinalIgnoreCase);
    }
    public bool Valid() {
        int actual;
        if (!NativeUI.IsWindowVisible(Handle) || NativeUI.GetWindowThreadProcessId(Handle, out actual) == 0 || Pid != actual) return false;
        try { using (var p = Process.GetProcessById(Pid)) return IsDiscord(p.ProcessName); }
        catch (ArgumentException) { return false; }
        catch (InvalidOperationException) { return false; }
        catch (Win32Exception) { return false; }
    }
    public static List<DiscordWindow> Find() {
        var list = new List<DiscordWindow>();
        NativeUI.EnumWindows(delegate(IntPtr h, IntPtr unused) {
            if (!NativeUI.IsWindowVisible(h)) return true;
            int pid;
            NativeUI.GetWindowThreadProcessId(h, out pid);
            var w = new DiscordWindow { Handle=h, Pid=pid };
            if (!w.Valid()) return true;
            var b = new StringBuilder(512);
            if (NativeUI.GetWindowText(h, b, b.Capacity) > 0) {
                w.Title = b.ToString().Trim();
                if (w.Title.Length != 0) list.Add(w);
            }
            return true;
        }, IntPtr.Zero);
        return list;
    }
}

sealed class StreamWindow : Form {
    static readonly Color BG = Color.FromArgb(21,23,34), Surface = Color.FromArgb(36,39,55),
        Accent = Color.FromArgb(83,93,229), Soft = Color.FromArgb(182,188,209),
        Bright = Color.FromArgb(242,243,251), Good = Color.FromArgb(110,231,195);
    readonly ListBox list = new ListBox();
    readonly List<Screen> displays = new List<Screen>();
    readonly Button[] positions = new Button[3];
    readonly Button display, move, undo;
    readonly Label status;
    int displayIndex, position = 2;
    DiscordWindow last;
    NativeUI.Placement original;
    sealed class TouchButton : Button {
        protected override void OnPaint(PaintEventArgs e) {
            if (Enabled) { base.OnPaint(e); return; }
            e.Graphics.Clear(Surface);
            TextRenderer.DrawText(e.Graphics,Text,Font,ClientRectangle,Color.FromArgb(155,159,181),
                TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.SingleLine);
        }
    }
    static bool IsEdge(Rectangle r) {
        return (r.Width == 2560 && r.Height == 720) || (r.Width == 720 && r.Height == 2560);
    }
    // Leave the other half of the landscape display clear for iCUE.
    static Rectangle Target(Rectangle work, int index) {
        int width = Math.Min(work.Width, work.Height * 16 / 9);
        int height = Math.Min(work.Height, (width * 9 + 8) / 16);
        int x = work.Width >= work.Height ? index : 1;
        int y = work.Width >= work.Height ? 1 : index;
        return new Rectangle(work.Left + (work.Width-width)*x/2, work.Top + (work.Height-height)*y/2, width, height);
    }
    Label Caption(string text, int y, int height, float points, Color color, bool bold) {
        var l = new Label { Text=text, ForeColor=color, Font=new Font("Segoe UI", points, bold?FontStyle.Bold:FontStyle.Regular),
            Location=new Point(24,y), Size=new Size(502,height), UseMnemonic=false, TextAlign=ContentAlignment.MiddleLeft };
        Controls.Add(l);
        return l;
    }
    Button Key(string title, int x, int y, int w, int h, EventHandler click) {
        var b = new TouchButton { Text=title, Location=new Point(x,y), Size=new Size(w,h), FlatStyle=FlatStyle.Flat,
            BackColor=Surface, ForeColor=Bright, Font=new Font("Segoe UI",10f,FontStyle.Bold), Cursor=Cursors.Hand };
        b.FlatAppearance.BorderSize=0;
        b.Click += click;
        Controls.Add(b);
        return b;
    }
    StreamWindow() {
        SuspendLayout();
        Text="Stream Window";
        Font=new Font("Segoe UI",10);
        AutoScaleDimensions=new SizeF(96,96);
        AutoScaleMode=AutoScaleMode.Dpi;
        FormBorderStyle=FormBorderStyle.FixedSingle;
        MaximizeBox=false;
        StartPosition=FormStartPosition.CenterScreen;
        ShowIcon=false;
        BackColor=BG; ForeColor=Bright;
        ClientSize=new Size(550,492);
        Caption("Move a Discord pop-out",16,40,19,Bright,true);
        Caption("In Discord, start watching a stream and choose Pop Out.\nSelect its window title below. The main Discord window may also appear.",59,48,10,Soft,false);
        Caption("DISCORD WINDOWS",119,30,9,Soft,true).Width=360;
        Key("Refresh",420,115,106,34,delegate { Scan(); });
        list.SetBounds(24,158,502,96);
        list.BorderStyle=BorderStyle.None;
        list.BackColor=Surface; list.ForeColor=Bright;
        list.DrawMode=DrawMode.OwnerDrawFixed;
        list.IntegralHeight=false;
        list.ItemHeight=32;
        list.DrawItem += delegate(object sender, DrawItemEventArgs e) {
            if (e.Index < 0 || e.Index >= list.Items.Count) return;
            using (var brush = new SolidBrush((e.State & DrawItemState.Selected) != 0 ? Accent:Surface)) e.Graphics.FillRectangle(brush, e.Bounds);
            var r=Rectangle.Inflate(e.Bounds,-10,0);
            TextRenderer.DrawText(e.Graphics,list.Items[e.Index].ToString(),list.Font,r,Bright,
                TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix);
        };
        list.SelectedIndexChanged += delegate { Ready(); };
        Controls.Add(list);
        display=Key("",24,267,502,38,delegate { if (displays.Count>1) { displayIndex=(displayIndex+1)%displays.Count; LayoutKeys(); } });
        for (int i=0; i<3; ++i) {
            int slot=i;
            positions[i]=Key("",24+170*i,315,162,40,delegate { position=slot; LayoutKeys(); });
        }
        status=Caption("",363,55,10,Soft,false);
        undo=Key("Undo move",24,428,162,42,delegate { Undo(); });
        undo.Enabled=false;
        move=Key("Move selected window",194,428,332,42,delegate { MoveSelected(); });
        move.BackColor=Accent;
        ResumeLayout(false);
        Shown += delegate { FitList(); Scan(); };
    }
    void FitList() {
        // ListBox may internally rescale its preferred height when its HWND is created.
        int space = display.Top-list.Top-Math.Max(6,display.Height/3);
        if (space>0) { list.Height=space; list.ItemHeight=Math.Max(18,space/3); }
    }
    protected override void OnLayout(LayoutEventArgs e) {
        base.OnLayout(e);
        if (display != null && list != null && list.IsHandleCreated && display.Top>list.Top) FitList();
    }
    protected override void OnHandleCreated(EventArgs e) {
        base.OnHandleCreated(e);
        int on=1;
        NativeUI.DwmSetWindowAttribute(Handle,20,ref on,sizeof(int));
    }
    void Note(string text, bool ok=false) { status.Text=text; status.ForeColor=ok?Good:Soft; }
    void Ready() { move.Enabled=list.SelectedIndex>=0 && displays.Count>0; }
    void LayoutKeys() {
        bool portrait=false;
        if (displays.Count>0) {
            var screen=displays[displayIndex];
            portrait=screen.Bounds.Width<screen.Bounds.Height;
            display.Text=String.Format("{0}   /   {1} × {2}{3}",screen.DeviceName.Replace(@"\\.\DISPLAY","Display "),
                screen.Bounds.Width,screen.Bounds.Height,displays.Count>1?"      ·      Switch display  →":"");
        } else display.Text="No XENEON EDGE display detected";
        display.Cursor=displays.Count>1?Cursors.Hand:Cursors.Default;
        display.TabStop=displays.Count>1;
        string[] labels=portrait?new[]{"Top","Center","Bottom"}:new[]{"Left","Center","Right"};
        for (int i=0;i<3;i++) {
            positions[i].Text=labels[i];
            positions[i].BackColor=i==position?Accent:Surface;
            positions[i].AccessibleName=labels[i]+(i==position?" selected":"");
        }
    }
    void Scan() {
        displays.Clear(); displayIndex=0;
        foreach (var s in Screen.AllScreens) if (IsEdge(s.Bounds)) displays.Add(s);
        list.Items.Clear();
        foreach (var w in DiscordWindow.Find()) list.Items.Add(w);
        list.SelectedIndex=-1;
        LayoutKeys(); Ready();
        if (displays.Count==0) Note("Extend your desktop to the EDGE at 2560 × 720 or 720 × 2560, then refresh.");
        else if (list.Items.Count==0) Note("No visible Discord windows. Open the desktop app, pop out a stream and refresh.");
        else if (list.Items.Count==1) Note("Only one Discord window found. If this is the main window, pop out your stream first and refresh.");
        else Note("Select the pop-out above. You can undo the move while this tool stays open.");
    }
    void MoveSelected() {
        var w=list.SelectedItem as DiscordWindow;
        if (w==null || displays.Count==0 || !w.Valid()) { Note("That window is unavailable. Refresh and select the pop-out again."); return; }
        Screen destination=null;
        foreach (var s in Screen.AllScreens)
            if (s.DeviceName==displays[displayIndex].DeviceName && s.Bounds==displays[displayIndex].Bounds) destination=s;
        if (destination==null) { Note("Your displays changed. Refresh and choose the destination again."); return; }
        var snapshot = new NativeUI.Placement { length=Marshal.SizeOf(typeof(NativeUI.Placement)) };
        if (!NativeUI.GetWindowPlacement(w.Handle,ref snapshot)) { Note("Could not get that window's position. Select a different window."); return; }
        if (last==null || last.Handle!=w.Handle || last.Pid!=w.Pid) original=snapshot;
        last=w; undo.Enabled=true;
        if (snapshot.show==2 || snapshot.show==3) NativeUI.ShowWindow(w.Handle,9);
        var r=Target(destination.WorkingArea,position);
        // Repeat once after the window processes a possible cross-monitor DPI change.
        for (int i=0;i<2;i++)
            if (!w.Valid() || !NativeUI.SetWindowPos(w.Handle,IntPtr.Zero,r.X,r.Y,r.Width,r.Height,0x0014)) {
                Note("Windows could not position this window. You can try Undo move."); return;
            }
        Note("Moved to the EDGE. Use Stay On Top in the Discord pop-out if another window covers it.",true);
    }
    void Undo() {
        if (last==null || !last.Valid() || !NativeUI.SetWindowPlacement(last.Handle,ref original)) {
            Note("Could not restore the window. It may have closed."); return;
        }
        undo.Enabled=false; last=null; Note("Original window position restored.",true);
    }
    static int Test() {
        var left=new Rectangle(-2560,-720,2560,720);
        var top=new Rectangle(170,-2560,720,2560);
        if (!IsEdge(left) || !IsEdge(top) || IsEdge(new Rectangle(0,0,2560,1440))) return 1;
        if (Target(left,2)!=new Rectangle(-1280,-720,1280,720)) return 2;
        if (Target(left,0).X!=-2560 || Target(left,1).X!=-1920) return 3;
        if (Target(top,2)!=new Rectangle(170,-405,720,405)) return 4;
        if (!DiscordWindow.IsDiscord("DiscordPTB") || !DiscordWindow.IsDiscord("discordcanary") ||
            !DiscordWindow.IsDiscord("Discord") || DiscordWindow.IsDiscord("DiscordHelper")) return 5;
        foreach (var area in new []{left,top,new Rectangle(0,0,2560,674),new Rectangle(0,10,680,2400)})
            for (int i=0;i<3;i++) if (!area.Contains(Target(area,i))) return 6;
        if (Marshal.SizeOf(typeof(NativeUI.Placement))!=44) return 7;
        Console.WriteLine("Geometry and process-name tests passed.");
        foreach (var s in Screen.AllScreens) if (IsEdge(s.Bounds))
            Console.WriteLine("Matching display: {0}. Default frame: {1}",s.Bounds,Target(s.WorkingArea,2));
        return 0;
    }
    [STAThread]
    static int Main(string[] args) {
        NativeUI.Dpi();
        if (args.Length==1 && args[0]=="--self-test") return Test();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new StreamWindow());
        return 0;
    }
}

