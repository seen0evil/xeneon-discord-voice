using System;
using System.IO;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
using System.Text;
using System.Text.RegularExpressions;
using System.Security.Cryptography;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using Microsoft.Win32;
using System.Threading;
using System.Threading.Tasks;
using System.Reflection;

[assembly: AssemblyTitle("Discord Voice for XENEON EDGE")]
[assembly: AssemblyDescription("Personal call companion")]
[assembly: AssemblyVersion("0.8.2.0")]
[assembly: AssemblyFileVersion("0.8.2.0")]

sealed class Setup {
    public string clientId {get;set;}
    public string key {get;set;}
    public bool approved {get;set;}
    public bool paired {get;set;}
    public bool pageSwipes {get;set;}
    public bool animatedPageSwipes {get;set;}
    internal bool legacy;

    public static string Id(string text) {
        string value=(text??"").Trim();
        var m=Regex.Match(value,@"^(?:https://(?:www\.)?discord\.com/developers/applications/)?([1-9][0-9]{15,19})(?:/(?:information|oauth2(?:/general)?)?)?/?$", RegexOptions.IgnoreCase);
        return m.Success?m.Groups[1].Value:"";
    }
    public static string GenerateKey() {
        var bytes=new byte[10];
        using(var rng=RandomNumberGenerator.Create())rng.GetBytes(bytes);
        return BitConverter.ToString(bytes).Replace("-","").ToLowerInvariant();
    }
    public static Setup Parse(string text) {
        var obj=new JavaScriptSerializer().Deserialize<Setup>(text);
        if(obj==null || String.IsNullOrEmpty(obj.clientId) || Id(obj.clientId)!=obj.clientId ||
           !Regex.IsMatch(obj.key??"", @"\A[0-9a-f]{20}\z")) throw new InvalidDataException();
        obj.legacy=!new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(text).ContainsKey("approved");
        return obj;
    }
    public void Save(string file) {
        string dir=Path.GetDirectoryName(file);
        Directory.CreateDirectory(dir);
        string temp=Path.Combine(dir,Guid.NewGuid().ToString("N")+".tmp");
        try {
            File.WriteAllText(temp,new JavaScriptSerializer().Serialize(this),new UTF8Encoding(false));
            if(File.Exists(file)) File.Replace(temp,file,null);
            else File.Move(temp,file);
        } finally { if(File.Exists(temp)) File.Delete(temp); }
    }
}

// Decisions and settings changes run on the UI thread. Only the timed drag
// runs in the background. It is cancelled on shutdown, disconnect or mode change.
sealed class EdgePages {
    readonly Stopwatch cooldown=new Stopwatch();
    CancellationTokenSource gesture;
    public void Cancel() {if(gesture!=null)gesture.Cancel();}
    const uint Keyboard=1, KeyUp=2;
    [StructLayout(LayoutKind.Sequential)]
    struct KeyEvent {
        public ushort key,scan;
        public uint flags,time;
        public UIntPtr extra;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct Input {
        public uint type;
        public KeyEvent keyboard;
        // Windows INPUT's union also fits MOUSEINPUT, 8 bytes larger on both x86 and x64.
        public uint padding1,padding2;
    }
    [DllImport("user32.dll")] static extern uint SendInput(uint count,Input[] events,int size);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int key);
    [DllImport("user32.dll",ExactSpelling=true)] static extern uint MapVirtualKeyW(uint key,uint mode);

    static Input[] Shortcut(string direction) {
        if(direction!="previous" && direction!="next")return null;
        var keys=new[]{Keys.ControlKey,Keys.Menu,direction=="previous"?Keys.F9:Keys.F10};
        var events=new Input[keys.Length*2];
        for(int i=0;i<keys.Length;i++){
            // Some shortcut handlers look at the keyboard scan code even in virtual-key mode.
            ushort scan=(ushort)MapVirtualKeyW((uint)keys[i],0);
            if(scan==0)return null;
            var down=new Input{type=Keyboard,keyboard=new KeyEvent{key=(ushort)keys[i],scan=scan}};
            events[i]=down;
            down.keyboard.flags=KeyUp;
            events[events.Length-1-i]=down;
        }
        return events;
    }
    static bool Running() {
        int session;
        using(var self=Process.GetCurrentProcess())session=self.SessionId;
        bool found=false;
        foreach(var p in Process.GetProcessesByName("iCUE"))using(p){
            try {if(p.SessionId==session && !p.HasExited)found=true;}
            catch(InvalidOperationException){} // iCUE exited during the check.
        }
        return found;
    }
    static bool Fresh(long deadline,long now) {return deadline>now && deadline<=now+2000;}
    static Input[] Unreleased(Input[] events,int sent) {
        // Only release keys left down by the accepted prefix of this batch.
        int count=Math.Min(sent,events.Length-sent);
        var release=new Input[count];
        Array.Copy(events,events.Length-count,release,0,count);
        return release;
    }
    public async Task<string> Request(bool enabled,bool animated,string direction,string expires) {
        if(!enabled)return "disabled";
        if(gesture!=null || (cooldown.IsRunning && cooldown.ElapsedMilliseconds<700))return "busy";
        long deadline;
        if((direction!="previous" && direction!="next") || !long.TryParse(expires,out deadline) ||
            !Fresh(deadline,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))return "unavailable";
        try {
            foreach(Keys key in new[]{Keys.ShiftKey,Keys.ControlKey,Keys.Menu,Keys.LWin,Keys.RWin,Keys.F9,Keys.F10})
                if(GetAsyncKeyState((int)key)<0)return "busy";
            if(animated) {
                cooldown.Restart();
                using(var pending=new CancellationTokenSource()) {
                    gesture=pending;
                    try {
                        bool done=await Task.Run(()=>EdgeGesture.TrySwipe(direction,()=>!pending.IsCancellationRequested &&
                            Fresh(deadline,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())));
                        return done?"sent":"unavailable";
                    } finally {gesture=null;}
                }
            }
            var events=Shortcut(direction);
            if(events==null || !Running())return "unavailable";
            if(!Fresh(deadline,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))return "unavailable";
            cooldown.Restart();
            int size=Marshal.SizeOf(typeof(Input));
            int sent=(int)SendInput((uint)events.Length,events,size);
            if(sent==events.Length)return "sent";
            if(sent>0) {
                var release=Unreleased(events,sent);
                SendInput((uint)release.Length,release,size);
            }
        } catch { /* Never repeat a page action if input may already have been delivered. */ }
        return "unavailable";
    }
    public static bool SelfTest() {
        if(Marshal.SizeOf(typeof(Input))!=(IntPtr.Size==8?40:28) || Shortcut("other")!=null ||
            Fresh(999,1000) || Fresh(1000,1000) || Fresh(3001,1000) || !Fresh(1500,1000))return false;
        foreach(string direction in new[]{"previous","next"}) {
            var events=Shortcut(direction);
            if(events==null || events.Length!=6 || events[0].keyboard.key!=(ushort)Keys.ControlKey ||
               events[1].keyboard.key!=(ushort)Keys.Menu ||
               events[2].keyboard.key!=(ushort)(direction=="previous"?Keys.F9:Keys.F10))return false;
            for(int i=0;i<3;i++)
                if(events[i].keyboard.scan==0 || events[i].keyboard.scan!=events[5-i].keyboard.scan)return false;
            for(int sent=0;sent<=events.Length;sent++) {
                var held=new Stack<ushort>();
                var batch=new List<Input>(events).GetRange(0,sent);
                batch.AddRange(Unreleased(events,sent));
                foreach(var e in batch) {
                    if(e.type!=Keyboard)return false;
                    if(e.keyboard.flags==0)held.Push(e.keyboard.key);
                    else if(e.keyboard.flags!=KeyUp || held.Count==0 || held.Pop()!=e.keyboard.key)return false;
                }
                if(held.Count!=0)return false;
            }
        }
        return EdgeGesture.SelfTest();
    }
}

sealed class Banner : Panel {
    Image landscape;
    public Banner() {
        DoubleBuffered=true;
        using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("dusk.png"))
        using(var pic=Image.FromStream(stream)) landscape=new Bitmap(pic);
    }
    protected override void Dispose(bool disposing) {
        if(disposing && landscape!=null)landscape.Dispose();
        base.Dispose(disposing);
    }
    protected override void OnPaintBackground(PaintEventArgs e) {
        var g=e.Graphics;
        int w=Width,h=Height;
        int height=w*landscape.Height/landscape.Width;
        g.DrawImage(landscape,0,(h-height)*55/100,w,height);
        using(var b=new LinearGradientBrush(ClientRectangle,Color.FromArgb(215,13,12,34),Color.Transparent,0f))
            g.FillRectangle(b,ClientRectangle);
    }
}

sealed class VoiceTray : Form {
    const string RunPath=@"Software\Microsoft\Windows\CurrentVersion\Run";
    const string RunName="DiscordVoiceEdge";
    const string Apps="https://discord.com/developers/applications";
    static Color Bg=Color.FromArgb(23,23,34), Card=Color.FromArgb(46,46,64), Bright=Color.FromArgb(247,247,254),
        Muted=Color.FromArgb(193,194,217), Purple=Color.FromArgb(95,91,219), Mint=Color.FromArgb(96,228,180),
        Lilac=Color.FromArgb(181,179,255), Warn=Color.FromArgb(255,184,145);
    readonly string root=AppDomain.CurrentDomain.BaseDirectory;
    readonly string configFile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DiscordVoiceEdge","pairing.json");
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    readonly EdgePages edgePages=new EdgePages();
    readonly bool test;
    readonly float scale;
    NotifyIcon icon;
    ToolStripItem stopMirror;
    Panel content;
    CheckBox startup;
    Label note, statusTitle, statusBody, pairingHint;
    TextBox appId;
    Setup saved;
    Process bridge;
    bool quitting, seen;
    string phase="waiting", detail="Open Discord Desktop to connect.", page="", requestId="";
    DateTime expires;
    readonly System.Windows.Forms.Timer tick=new System.Windows.Forms.Timer();
    int P(float n) {return (int)Math.Round(n*scale);}
    Font F(float n,bool bold) {return new Font("Segoe UI",n*scale,bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);}
    T Put<T>(Control parent,T c,int x,int y,int w,int h) where T:Control {
        c.SetBounds(P(x),P(y),P(w),P(h));
        parent.Controls.Add(c);
        return c;
    }
    Label L(Control parent,string text,int x,int y,int w,int h,float size,bool bold,Color color) {
        return Put(parent,new Label{Text=text,Font=F(size,bold),ForeColor=color,BackColor=Color.Transparent,
          UseMnemonic=false,AutoSize=false,TextAlign=ContentAlignment.MiddleLeft},x,y,w,h);
    }
    Button B(Control parent,string title,int x,int y,int w,int h,Action action,bool primary=false) {
        var b=new Button{Text=title,Font=F(14,true),BackColor=primary?Purple:Card,ForeColor=Bright,FlatStyle=FlatStyle.Flat,
            TabStop=true,Cursor=Cursors.Hand,UseVisualStyleBackColor=false,UseMnemonic=false};
        b.FlatAppearance.BorderSize=0;b.FlatAppearance.MouseOverBackColor=primary?Color.FromArgb(113,110,240):Color.FromArgb(63,63,85);
        b.Click+=delegate {action();};
        return Put(parent,b,x,y,w,h);
    }
    void Link(string text,int x,int y,int w,Action action) {
        var b=B(content,text,x,y,w,30,action);
        b.ForeColor=Lilac;b.BackColor=Bg;b.TextAlign=ContentAlignment.MiddleLeft;
    }
    void Replace(string next) {
        page=next;
        while(content.Controls.Count>0)content.Controls[0].Dispose();
    }
    string LaunchCommand(){return "\""+Application.ExecutablePath+"\" --background";}
    bool Auto() {
        if(test)return false;
        try {using(var k=Registry.CurrentUser.OpenSubKey(RunPath))
            return k!=null && String.Equals(k.GetValue(RunName) as string,LaunchCommand(),StringComparison.OrdinalIgnoreCase);}
        catch{return false;}
    }
    void SaveStartup() {
        if(test)return;
        try {using(var k=Registry.CurrentUser.CreateSubKey(RunPath)) {
            if(startup.Checked)k.SetValue(RunName,LaunchCommand(),RegistryValueKind.String);
            else if(String.Equals(k.GetValue(RunName) as string,LaunchCommand(),StringComparison.OrdinalIgnoreCase)) k.DeleteValue(RunName,false);
        }} catch {
            startup.Checked=Auto();
            MessageBox.Show(this,"Windows could not save that startup preference. You can still open Discord Voice manually.",Text);
        }
    }
    enum PageMode { Off, Animated, Shortcuts }
    PageMode CurrentMode() {
        if(saved==null || !saved.pageSwipes)return PageMode.Off;
        return saved.animatedPageSwipes?PageMode.Animated:PageMode.Shortcuts;
    }
    void SetPageMode(PageMode mode) {
        var config=saved;
        if(test || config==null || mode==CurrentMode())return;
        if(mode==PageMode.Animated && MessageBox.Show(
            "After you lift your finger, Discord Voice will simulate a short swipe along the top edge of iCUE.\n\n"+
            "All paired widgets can trigger this gesture, even outside a call. Keep iCUE full-screen on one extended XENEON EDGE (2560 × 720).\n\n"+
            "Enable animated page swipes?",Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question,
            MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
        if(mode==PageMode.Shortcuts && MessageBox.Show(
            "First set these global shortcuts in iCUE for your XENEON EDGE.\n\n"+
            "Previous Page    Ctrl+Alt+F9    (swipe right)\nNext Page          Ctrl+Alt+F10  (swipe left)\n\n"+
            "Paired widgets can send these shortcuts even outside a call. If iCUE isn't configured to handle them, another app could receive them.\n\n"+
            "Use keyboard shortcuts for page swipes?",Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question,
            MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
        if(config!=saved || quitting)return;
        edgePages.Cancel();
        config.pageSwipes=mode!=PageMode.Off;
        config.animatedPageSwipes=mode==PageMode.Animated;
        try {config.Save(configFile);}
        catch {
            config.pageSwipes=config.animatedPageSwipes=false;
            MessageBox.Show("Page swipes are off for this session. Windows could not save this setting for next time.",Text);
        }
        Send(new{cmd="pageSwipes",enabled=config.pageSwipes});
    }
    public VoiceTray(bool testing,float testScale=1f) {
        test=testing;
        using(var g=CreateGraphics()) scale=test?testScale:Math.Max(1f,g.DpiX/96f);
        AutoScaleMode=AutoScaleMode.None;
        ClientSize=new Size(P(526),P(554));StartPosition=FormStartPosition.CenterScreen;
        Text="Discord Voice";BackColor=Bg;ForeColor=Bright;MaximizeBox=false;
        FormBorderStyle=FormBorderStyle.FixedSingle;DoubleBuffered=true;
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        var banner=Put(this,new Banner(),0,0,526,121);
        L(banner,"X E N E O N   E D G E",24,22,320,22,12,true,Color.FromArgb(217,215,255));
        L(banner,"Discord Voice",22,42,391,53,34,true,Bright);
        content=Put(this,new Panel{BackColor=Bg},0,121,526,365);
        Put(this,new Panel{BackColor=Card},0,486,526,1);
        startup=Put(this,new CheckBox{Font=F(14,false),Text="Start with Windows",Checked=Auto(),Cursor=Cursors.Hand},26,501,255,35);
        startup.Click+=delegate{SaveStartup();};
        B(this,"Hide to tray",362,501,138,37,HideToTray);
        if(test)return;
        var menu=new ContextMenuStrip();
        menu.Items.Add("Open Discord Voice",null,delegate{Reveal();});
        stopMirror=menu.Items.Add("Stop stream preview",null,delegate{Send(new{cmd="stopMirror"});});
        stopMirror.Enabled=false;
        var swipes=new ToolStripMenuItem("EDGE page swipes");
        var off=new ToolStripMenuItem("Off",null,delegate{SetPageMode(PageMode.Off);});
        var animated=new ToolStripMenuItem("Animated swipe (experimental)",null,delegate{SetPageMode(PageMode.Animated);});
        var shortcuts=new ToolStripMenuItem("Keyboard shortcuts",null,delegate{SetPageMode(PageMode.Shortcuts);});
        swipes.DropDownItems.AddRange(new ToolStripItem[]{off,animated,shortcuts});
        menu.Items.Add(swipes);
        menu.Opening+=delegate{
            swipes.Enabled=saved!=null;
            var mode=CurrentMode();
            off.Checked=mode==PageMode.Off;
            animated.Checked=mode==PageMode.Animated;
            shortcuts.Checked=mode==PageMode.Shortcuts;
        };
        menu.Items.Add("Reconnect",null,delegate{Retry();});
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Exit Discord Voice",null,delegate{Quit();});
        icon=new NotifyIcon{Icon=Icon,Text="Discord Voice",ContextMenuStrip=menu,Visible=true};
        icon.MouseClick+=delegate(object sender,MouseEventArgs e){if(e.Button==MouseButtons.Left)Reveal();};
        icon.BalloonTipClicked+=delegate{Reveal();};
        tick.Interval=350;
        tick.Tick+=delegate {
            if(Wake.WaitOne(0)) Reveal();
            if(page=="pair" && DateTime.UtcNow>=expires)EndPair(false);
        };
        tick.Start();
    }
    void Reveal() {
        if(test || quitting)return;
        if(!Visible) Show();
        if(WindowState==FormWindowState.Minimized)WindowState=FormWindowState.Normal;
        BringToFront();Activate();
    }
    void HideToTray() {
        if(test)return;
        if(page=="pair")EndPair(false);
        Hide();
        if(!seen) {
            icon.ShowBalloonTip(2500,"Discord Voice","Still running in the system tray. Right-click the waveform to exit.",ToolTipIcon.Info);
            seen=true;
        }
    }
    protected override void OnFormClosing(FormClosingEventArgs e) {
        if(!quitting && !test && e.CloseReason==CloseReason.UserClosing) {
            e.Cancel=true; HideToTray();return;
        }
        Shutdown();
        base.OnFormClosing(e);
    }
    protected override void OnResize(EventArgs e) {
        base.OnResize(e);
        if(!test && icon!=null && WindowState==FormWindowState.Minimized) HideToTray();
    }
    void Shutdown() {
        if(quitting)return;
        quitting=true;tick.Stop();StopChild();
        if(icon!=null) {icon.Visible=false;icon.Dispose();}
    }
    void Quit() { Shutdown(); Application.ExitThread(); }
    public void Launch(bool background) {
        var handle=Handle;
        bool damaged=false;
        if(File.Exists(configFile)) {
            try {saved=Setup.Parse(File.ReadAllText(configFile));} catch {damaged=true;}
        }
        if(saved==null) SetupPage(damaged?"The previous settings could not be read. Reconnect to replace them.":"");
        else {Home();StartChild(saved.approved || saved.legacy);}
        if(!background || saved==null) Reveal();
    }
    void Open(string target) {
        if(test)return;
        try {Process.Start(new ProcessStartInfo(target){UseShellExecute=true});}
        catch {MessageBox.Show(this,"Windows could not open this item. See Setup.md in the Discord Voice folder.",Text);}
    }
    void SetupPage(string explanation) {
        Replace("setup");
        L(content,"Connect Discord Desktop",24,15,472,38,23,true,Bright);
        L(content,"Create a personal app in the Discord Developer Portal. Save http://127.0.0.1 as its first OAuth2 redirect.",25,57,475,53,15,false,Muted);
        Link("Open Developer Portal  ↗",23,114,232,delegate{Open(Apps);});
        L(content,"Application ID or app page link",25,156,471,26,14,true,Bright);
        var border=Put(content,new Panel{BackColor=Card},26,188,330,41);
        appId=Put(border,new TextBox{Font=F(16,false),ForeColor=Bright,BackColor=Card,MaxLength=240,BorderStyle=BorderStyle.None},11,9,306,24);
        appId.AccessibleName="Discord application ID or developer page link";
        if(saved!=null)appId.Text=saved.clientId;
        appId.KeyDown+=delegate(object sender,KeyEventArgs e){if(e.KeyCode==Keys.Enter){e.SuppressKeyPress=true;ConnectForm();}};
        if(!test) {
            appId.AllowDrop=true;
            appId.DragEnter+=delegate(object sender,DragEventArgs e){if(e.Data.GetDataPresent(DataFormats.Text))e.Effect=DragDropEffects.Copy;};
            appId.DragDrop+=delegate(object sender,DragEventArgs e){SetCopied(e.Data.GetData(DataFormats.Text) as string);};
        }
        B(content,"Use copied ID",365,188,135,41,delegate {
            try {SetCopied(Clipboard.GetText());} catch {Explain("Windows could not read the clipboard. Enter the ID above.");}
        });
        note=L(content,"Only needed once. Never enter a password or token.",25,232,473,46,14,false,Muted);
        if(explanation!="")Explain(explanation);
        B(content,"Connect to Discord",26,293,saved==null?474:309,48,ConnectForm,true);
        if(saved!=null)B(content,"Cancel",347,293,153,48,Home);
    }
    void SetCopied(string s) {
        string id=Setup.Id(s);
        if(id=="") {Explain("Copy the numeric application ID or the Discord app page link.");return;}
        appId.Text=id;note.Text="Ready to connect. Review the request in Discord Desktop.";note.ForeColor=Mint;
    }
    void Explain(string s) {note.Text=s;note.ForeColor=Warn;}
    void ConnectForm() {
        var id=Setup.Id(appId.Text);
        if(id.Length==0){Explain("Use the application ID or the developer app page link.");appId.Focus();return;}
        if(test)return;
        var next=saved!=null && saved.clientId==id?saved:new Setup{clientId=id,key=Setup.GenerateKey()};
        try {next.Save(configFile);} catch {Explain("Could not save the setup in your Windows account.");return;}
        saved=next;Home();StartChild(false);
    }
    void Home() {
        Replace("home");
        statusTitle=L(content,"",24,14,480,40,23,true,Bright);
        statusBody=L(content,"",25,55,474,59,15,false,Muted);
        B(content,"Reconnect",26,125,149,40,Retry);
        B(content,"Change app",183,125,150,40,delegate{SetupPage("");});
        B(content,"Reset pairing",341,125,159,40,ResetPair);
        Put(content,new Panel{BackColor=Card},26,188,474,1);
        L(content,"XENEON widget",25,201,464,32,18,true,Bright);
        pairingHint=L(content,"",25,233,475,51,14,false,Muted);
        B(content,"Open iCUE widget",26,295,274,46,delegate{Open(Path.Combine(root,"Discord-Voice.icuewidget"));},true);
        B(content,"Copy pairing key",310,295,190,46,delegate{
            try {Clipboard.SetText(saved.key);pairingHint.Text="Key copied. Keep it private. Paste it in the older widget’s pairing field.";}
            catch {pairingHint.Text="Could not copy. Use Pair with PC on the updated widget.";}
        });
        UpdateHome();
    }
    void UpdateHome() {
        if(page!="home")return;
        statusTitle.Text=phase=="connected"?"Connected to Discord":phase=="waiting"?"Waiting for Discord":phase=="connecting"?"Connecting to Discord":phase=="busy"?"Companion already running":"Connection needs attention";
        statusTitle.ForeColor=phase=="connected"?Mint:phase=="waiting"||phase=="connecting"?Bright:Warn;
        statusBody.Text=phase=="connected"?"On the EDGE, choose servers to see who’s in voice. The widget follows your call when you join. You can close this window.":detail;
        pairingHint.Text=saved!=null && saved.paired?"Widget paired. Use the gear on another widget to pair it with this PC.":saved!=null && saved.legacy?"Your saved setup is in use. Keep the existing widget if it’s already paired, or import the update to use Pair with PC.":"Import the widget in iCUE once. On the EDGE, tap the gear, then Pair with PC. Confirm the matching code here.";
    }
    void ResetPair() {
        if(test || saved==null)return;
        if(MessageBox.Show(this,"Disconnect all paired widgets? You will need to pair them again.",Text,MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
        var next=new Setup{clientId=saved.clientId,key=Setup.GenerateKey(),approved=saved.approved};
        try{next.Save(configFile);}catch{MessageBox.Show(this,"The pairing could not be reset.",Text);return;}
        saved=next;Home();StartChild(next.approved);
    }
    void PairPage(string id,string code) {
        if(!Regex.IsMatch(id??"",@"\A[a-f0-9]{32}\z") || !Regex.IsMatch(code??"",@"\A[0-9]{6}\z"))return;
        requestId=id;expires=DateTime.UtcNow.AddSeconds(60);
        Replace("pair");
        L(content,"Pair this widget?",24,15,477,42,24,true,Bright);
        L(content,"Approve only if you tapped Pair with PC and the same six digits are showing on your widget.",25,62,475,58,15,false,Muted);
        var codeBox=Put(content,new Panel{BackColor=Card},26,133,474,80);
        var digits=L(codeBox,code.Substring(0,3)+" "+code.Substring(3),0,0,474,80,40,true,Mint);
        digits.TextAlign=ContentAlignment.MiddleCenter;
        L(content,saved!=null && saved.pageSwipes?
            "This widget can see your call, control audio, mirror and move Discord video, and "+
                (saved.animatedPageSwipes?"swipe the EDGE screen.":"send EDGE page hotkeys."):
            "This widget can see your call, control audio and show Discord video. Watch can move a pop-out behind iCUE.",25,222,470,51,14,false,Muted);
        var deny=B(content,"Decline",26,293,157,48,delegate{EndPair(false);});
        B(content,"Codes match · Pair",193,293,307,48,delegate{EndPair(true);},true);
        Reveal();deny.Focus();
    }
    void EndPair(bool accept) {
        if(page!="pair")return;
        string id=requestId;requestId="";
        accept=accept && DateTime.UtcNow<expires;
        bool sent=Send(new{cmd=accept?"approve":"deny",id=id});
        Home();
        if(accept && sent)pairingHint.Text="Approved. Waiting for the widget to finish pairing.";
    }
    void Retry() {
        if(saved==null){Reveal();return;}
        if(page=="pair")return;
        if(page!="home")Home();
        if(!Send(new {cmd="retry"})) StartChild(false);
    }
    bool Send(object data) {
        try {
            if(bridge==null || bridge.HasExited)return false;
            bridge.StandardInput.WriteLine(json.Serialize(data));bridge.StandardInput.Flush();return true;
        } catch {return false;}
    }
    void Status(string state,string message) {
        phase=state;detail=message;
        if(state=="connected" && saved!=null && !saved.approved) {saved.approved=true;Persist();}
        if(state!="connected" && stopMirror!=null)stopMirror.Enabled=false;
        if(icon!=null)icon.Text="Discord Voice · "+state;
        UpdateHome();
    }
    void Persist() {if(test)return;try{saved.Save(configFile);}catch{if(icon!=null)icon.ShowBalloonTip(3000,Text,"Could not remember that setting for next time.",ToolTipIcon.Warning);}}
    async void Receive(string line) {
        if(String.IsNullOrEmpty(line)||line.Length>1800)return;
        try {
            var data=json.Deserialize<Dictionary<string,string>>(line);
            string type=data["type"];
            if(type=="status")Status(data["state"],data["message"]);
            if(type=="page" && Regex.IsMatch(data["id"]??"",@"\A[0-9a-f]{32}\z")){
                var child=bridge;
                var mode=CurrentMode();
                string result=await edgePages.Request(!test && !quitting && mode!=PageMode.Off,
                    mode==PageMode.Animated,data["direction"],data["expires"]);
                if(bridge==child && !quitting)Send(new{cmd="pageResult",id=data["id"],result});
                return;
            }
            if(type=="mirror" && stopMirror!=null){
                var value=data["state"];
                stopMirror.Enabled=value!="off";
                icon.Text="Discord Voice · "+(value=="off"?phase:
                    value=="matching"?"Finding stream area":value=="choosing"?"Choosing stream area":value=="searching"?"Reconnecting preview":value=="paused"?"Preview paused":"Stream preview active");
            }
            if(type=="pair")PairPage(data["id"],data["code"]);
            if(type=="pairEnded") {
                string outcome;
                if(data.TryGetValue("reason",out outcome) && (outcome=="consumed" || outcome=="approved" || outcome=="paired")) {
                    if(saved!=null){saved.paired=true;Persist();}
                }
                if(page=="pair" && data["id"]==requestId){requestId="";Home();}
                UpdateHome();
            }
        } catch { /* Only documented child messages are displayed. */ }
    }
    static string Node() {
        foreach(string entry in (Environment.GetEnvironmentVariable("PATH")??"").Split(';')) {
            try {
                string dir=Environment.ExpandEnvironmentVariables(entry.Trim().Trim('"'));
                if(!Regex.IsMatch(dir,@"^[A-Za-z]:\\"))continue;
                var exe=Path.Combine(dir,"node.exe");
                if(File.Exists(exe))return exe;
            } catch {}
        }
        return "";
    }
    void Ui(Action action) {
        if(quitting || IsDisposed)return;
        try{BeginInvoke(action);}catch(InvalidOperationException){}
    }
    void StartChild(bool silent) {
        if(test || saved==null)return;
        RunWorker(silent);
    }
    void RunWorker(bool silent) {
        StopChild();
        string node=Node(), file=Path.Combine(root,"Companion","bridge.cjs");
        if(node==""){Status("error","Install Node.js 22 or newer, then open Discord Voice again.");return;}
        if(!File.Exists(file)){Status("error","Extract the complete ZIP. Keep Discord Voice.exe beside the Companion folder.");return;}
        var info=new ProcessStartInfo(node,"\""+file+"\" --tray"){
            UseShellExecute=false, CreateNoWindow=true, WorkingDirectory=Path.GetDirectoryName(file),
            RedirectStandardInput=true,RedirectStandardOutput=true,RedirectStandardError=true,
            StandardOutputEncoding=Encoding.UTF8,StandardErrorEncoding=Encoding.UTF8
        };
        var child=new Process{StartInfo=info,EnableRaisingEvents=true};
        child.OutputDataReceived+=delegate(object sender,DataReceivedEventArgs e){
            var line=e.Data;if(line!=null)Ui(delegate{if(bridge==child)Receive(line);});
        };
        child.ErrorDataReceived+=delegate{};
        child.Exited+=delegate{Ui(delegate {
            if(bridge!=child)return;
            edgePages.Cancel();
            child.WaitForExit();
            Ui(delegate {
                if(bridge!=child)return;
                bridge=null;child.Dispose();
                if(page=="pair"){requestId="";Home();}
                if(phase!="busy" && phase!="error") Status("error","The companion stopped. Check that Node.js 22 or newer is installed, then reconnect.");
            });
        });};
        Status("connecting","Open Discord Desktop and review the access request if prompted.");
        try {
            if(!child.Start())throw new IOException();
            bridge=child;child.BeginOutputReadLine();child.BeginErrorReadLine();
            if(!Send(new{clientId=saved.clientId,key=saved.key,silent=silent,pageSwipes=saved.pageSwipes}))throw new IOException();
        } catch {StopChild();child.Dispose();Status("error","Could not start the companion. Check the extracted files and Node.js installation.");}
    }
    void StopChild() {
        edgePages.Cancel();
        var child=bridge;
        if(child==null)return;
        Send(new{cmd="stop"});bridge=null;
        try{child.StandardInput.Close();if(!child.WaitForExit(1700) && !child.HasExited)child.Kill();}catch{}
        child.Dispose();
    }
    public void TestRender(string folder) {
        if(!test)throw new InvalidOperationException();
        var handle=Handle;
        SetupPage("");Render(folder,"setup");
        saved=new Setup{clientId="123456789012345678",key=Setup.GenerateKey()};
        Home();Status("connected","");Render(folder,"home");
        PairPage(new string('0',32),"037461");Render(folder,"pair");
    }
    void Render(string folder,string name) {
        if(!Directory.Exists(folder))return;
        using(var b=new Bitmap(ClientSize.Width,ClientSize.Height)){
            using(var g=Graphics.FromImage(b))g.Clear(Bg);
            foreach(Control c in Controls) RenderControl(c,b,Point.Empty);
            b.Save(Path.Combine(folder,name+".png"),System.Drawing.Imaging.ImageFormat.Png);
        }
    }
    static void RenderControl(Control c,Bitmap b,Point origin) {
        var handle=c.Handle;
        Rectangle r=c.Bounds;r.Offset(origin);
        c.DrawToBitmap(b,r);
        foreach(Control nested in c.Controls)RenderControl(nested,b,r.Location);
    }
    public static EventWaitHandle Wake;
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr awareness);
    [STAThread] static int Main(string[] args) {
        try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch{SetProcessDPIAware();}
        Application.EnableVisualStyles();Application.SetCompatibleTextRenderingDefault(false);
        if(args.Length>0 && args[0]=="--self-test") {
            if(Setup.Id(" https://discord.com/developers/applications/123456789012345678/oauth2/general ")!="123456789012345678" ||
                Setup.Id("https://evil.invalid/developers/applications/123456789012345678")!="" || Setup.Id("token")!="" || Setup.Id("00000000000000000")!="")return 1;
            var key=Setup.GenerateKey();
            var old=Setup.Parse("{\"clientId\":\"123456789012345678\",\"key\":\""+key+"\"}");
            if(old.key!=key || old.approved || old.paired || old.pageSwipes || old.animatedPageSwipes ||
                !old.legacy || Setup.GenerateKey()==key)return 2;
            old.pageSwipes=true;
            var shortcuts=Setup.Parse(new JavaScriptSerializer().Serialize(old));
            if(!shortcuts.pageSwipes || shortcuts.animatedPageSwipes || !EdgePages.SelfTest())return 3;
            old.animatedPageSwipes=true;
            if(!Setup.Parse(new JavaScriptSerializer().Serialize(old)).animatedPageSwipes)return 4;
            if(args.Length==2)using(var form=new VoiceTray(true,1.25f))form.TestRender(args[1]);
            return 0;
        }
        bool created;
        using(var guard=new Mutex(true,@"Local\DiscordVoiceEdgeTray-v2",out created))
        using(Wake=new EventWaitHandle(false,EventResetMode.AutoReset,@"Local\DiscordVoiceEdgeOpen-v2")){
            if(!created){Wake.Set();return 0;}
            using(var form=new VoiceTray(false)){
                form.Launch(args.Length>0 && args[0]=="--background");
                Application.Run();
                form.Shutdown();
            }
            guard.ReleaseMutex();
        }
        return 0;
    }
}
