using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly:AssemblyTitle("Discord Voice · Stream Mirror")]
[assembly:AssemblyDescription("Mirror a selected Discord window in your XENEON EDGE widget")]
[assembly:AssemblyVersion("0.7.4.0")]
[assembly:AssemblyFileVersion("0.7.4.0")]

sealed class CropView : Control {
    Bitmap frame;
    Size source;
    Point anchor;
    bool tracking;
    Rectangle previous;
    public Rectangle Crop {get;private set;}
    public bool Ready {get{return frame!=null && !tracking;}}
    public event Action Changed;
    public CropView() {
        DoubleBuffered=true;Cursor=Cursors.Cross;
        BackColor=Color.FromArgb(11,11,19);
        AccessibleName="Drag over the preview to crop your video";
    }
    Rectangle Fit {get{return Frame.Fit(ClientSize,source,true);}}
    public void SetFrame(Bitmap image,Size pixels) {
        if(frame!=null)frame.Dispose();
        frame=image;source=pixels;
        if(image==null) {tracking=false;Capture=false;Crop=Rectangle.Empty;}
        Invalidate();
    }
    public void ResetCrop() {
        tracking=false;Capture=false;Crop=Rectangle.Empty;
        Invalidate();Changed();
    }
    protected override void Dispose(bool disposing) {
        if(disposing && frame!=null)frame.Dispose();
        base.Dispose(disposing);
    }
    protected override void OnMouseDown(MouseEventArgs e) {
        if(e.Button!=MouseButtons.Left || frame==null || !Fit.Contains(e.Location))return;
        previous=Crop;anchor=e.Location;tracking=true;Capture=true;Changed();
    }
    protected override void OnMouseMove(MouseEventArgs e) {
        if(!tracking)return;
        Rectangle area=Frame.Crop(Fit,source,anchor,e.Location);
        Crop=area.IsEmpty?previous:area;
        Invalidate();Changed();
    }
    protected override void OnMouseUp(MouseEventArgs e) {
        if(!tracking)return;
        OnMouseMove(e);tracking=false;Capture=false;Changed();
    }
    protected override void OnMouseCaptureChanged(EventArgs e) {
        if(tracking && !Capture){tracking=false;Crop=previous;Invalidate();Changed();}
        base.OnMouseCaptureChanged(e);
    }
    protected override void OnPaint(PaintEventArgs e) {
        var g=e.Graphics;
        if(frame==null) {
            TextRenderer.DrawText(g,"Waiting for the selected window…",Font,ClientRectangle,Picker.Muted,
                TextFormatFlags.VerticalCenter|TextFormatFlags.HorizontalCenter);
            return;
        }
        var fit=Fit;
        g.DrawImage(frame,fit);
        Rectangle shown=fit;
        if(!Crop.IsEmpty) {
            double sx=(double)fit.Width/source.Width,sy=(double)fit.Height/source.Height;
            shown=Rectangle.FromLTRB(fit.Left+(int)Math.Round(Crop.Left*sx),fit.Top+(int)Math.Round(Crop.Top*sy),
                fit.Left+(int)Math.Round(Crop.Right*sx),fit.Top+(int)Math.Round(Crop.Bottom*sy));
            using(var shaded=new Region(fit))
            using(var mask=new SolidBrush(Color.FromArgb(185,10,10,22))) {
                shaded.Exclude(shown);g.FillRegion(mask,shaded);
            }
        }
        var r=shown;r.Width--;r.Height--;
        using(var pen=new Pen(Crop.IsEmpty?Color.FromArgb(90,92,125):Picker.Mint,Crop.IsEmpty?1:2))g.DrawRectangle(pen,r);
    }
}

sealed class Picker : Form {
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll")] static extern uint GetDpiForSystem();
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd,int key,ref int value,int bytes);
    public static readonly Color Muted=Color.FromArgb(193,194,217),Mint=Color.FromArgb(98,230,183);
    static readonly Color Bg=Color.FromArgb(23,23,34),Card=Color.FromArgb(46,46,64),
        Purple=Color.FromArgb(94,90,218), White=Color.FromArgb(247,247,254);
    readonly float scale;
    readonly ListBox list=new ListBox();
    readonly CropView preview=new CropView();
    readonly System.Windows.Forms.Timer timer=new System.Windows.Forms.Timer{Interval=65};
    readonly Button next,back,extra;
    readonly Label headline,hint,caption,note,step;
    readonly TextWriter output;
    readonly AreaRequest areaRequest;
    readonly bool quickFallback;
    readonly CheckBox remember,park;
    EdgeParking placement;
    Size beforePark;
    int beforeDpi;
    MirrorSession session;
    bool goingBack,quitting,live,saveFailed;
    string reason="cancelled";
    int U(float x){return (int)Math.Round(x*scale);}
    Font Face(int px,bool bold){return new Font("Segoe UI",U(px),bold?FontStyle.Bold:FontStyle.Regular,GraphicsUnit.Pixel);}
    T Place<T>(T control,int x,int y,int w,int h) where T:Control {
        control.SetBounds(U(x),U(y),U(w),U(h));
        Controls.Add(control);return control;
    }
    Label TextAt(string text,int x,int y,int w,int h,int font,bool bold,Color color) {
        return Place(new Label{Text=text,AutoSize=false,UseMnemonic=false,AutoEllipsis=true,TextAlign=ContentAlignment.MiddleLeft,
            Font=Face(font,bold),ForeColor=color},x,y,w,h);
    }
    Button Key(string label,int x,int y,int w,int h,bool primary,Action action) {
        var b=Place(new Button{Text=label,FlatStyle=FlatStyle.Flat,UseVisualStyleBackColor=false,
            BackColor=primary?Purple:Card,ForeColor=White,Font=Face(14,true),Cursor=Cursors.Hand},x,y,w,h);
        b.FlatAppearance.BorderSize=0;
        b.FlatAppearance.MouseOverBackColor=primary?Color.FromArgb(113,110,240):Color.FromArgb(65,65,87);
        b.Click+=delegate{action();};return b;
    }
    static bool Edge(Screen screen) {
        return (screen.Bounds.Width==2560 && screen.Bounds.Height==720) || (screen.Bounds.Width==720 && screen.Bounds.Height==2560);
    }
    Picker(TextWriter pipe,AreaRequest request,bool quick) {
        output=pipe;
        areaRequest=request;
        quickFallback=quick;
        Screen screen=Screen.PrimaryScreen;
        if(Edge(screen))foreach(var s in Screen.AllScreens)if(!Edge(s)){screen=s;break;}
        var area=screen.WorkingArea;
        float dpi=1f;
        try{dpi=Math.Max(1f,GetDpiForSystem()/96f);}catch(EntryPointNotFoundException){}
        scale=Math.Min(dpi,Math.Min((area.Width-32)/704f,(area.Height-85)/596f));
        AutoScaleMode=AutoScaleMode.None;
        Text="Discord Voice  ·  Stream mirror";
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        Font=Face(14,false);BackColor=Bg;ForeColor=White;
        FormBorderStyle=FormBorderStyle.FixedSingle;
        MaximizeBox=false;MinimizeBox=false;
        StartPosition=FormStartPosition.Manual;
        ClientSize=new Size(U(704),U(596));
        Location=new Point(area.Left+(area.Width-Width)/2,area.Top+(area.Height-Height)/2);
        KeyPreview=true;
        KeyDown+=delegate(object sender,KeyEventArgs e){
            if(e.KeyCode==Keys.Escape){e.Handled=true;if(session!=null && !live)Back();else Close();}
        };
        TextAt("DISCORD VOICE     /     XENEON EDGE",26,16,540,20,12,true,Mint);
        step=TextAt("",542,16,136,20,12,true,Muted);step.TextAlign=ContentAlignment.MiddleRight;
        headline=TextAt("",25,40,655,39,26,true,White);
        hint=TextAt("",27,79,650,28,14,false,Muted);
        caption=TextAt("",27,115,512,32,14,true,White);
        extra=Key("Refresh",554,112,124,34,false,delegate{if(session==null)Scan();else preview.ResetCrop();});
        Place(list,26,156,652,310);
        list.DrawMode=DrawMode.OwnerDrawFixed;
        list.BorderStyle=BorderStyle.None;list.IntegralHeight=false;
        list.BackColor=Card;list.ForeColor=White;
        list.ItemHeight=U(61);list.AccessibleName="Discord desktop windows";
        list.DrawItem+=DrawWindow;
        list.SelectedIndexChanged+=delegate{if(session==null){park.Checked=false;RefreshChoice();}};
        Place(preview,26,156,652,310);preview.Changed+=UpdateButtons;
        note=TextAt("",27,474,650,48,14,false,Muted);
        back=Key("Cancel",26,530,136,44,false,Back);
        remember=Place(new CheckBox{Text="Remember this area",Visible=false,Checked=false,Cursor=Cursors.Hand,
            Font=Face(14,true),ForeColor=White,FlatStyle=FlatStyle.Standard},184,530,254,44);
        remember.CheckedChanged+=delegate{saveFailed=false;UpdateButtons();};
        park=Place(new CheckBox{Text="Park behind iCUE",Visible=false,Checked=false,Cursor=Cursors.Hand,
            Font=Face(14,true),ForeColor=White,FlatStyle=FlatStyle.Standard},184,530,254,44);
        park.CheckedChanged+=delegate{if(session==null)RefreshChoice();};
        next=Key("Preview window",451,530,227,44,true,Advance);
        timer.Tick+=delegate{
            if(session==null || live)return;
            var pic=session.Take();
            if(pic!=null)preview.SetFrame(pic,session.SourceSize);
            UpdateButtons();
        };
        Shown+=delegate{
            int one=1;DwmSetWindowAttribute(Handle,20,ref one,4);
            Scan();Activate();
        };
        FormClosing+=delegate(object sender,FormClosingEventArgs e){
            if(session!=null){quitting=true;e.Cancel=true;Enabled=false;session.Stop();}
        };
    }
    void DrawWindow(object sender,DrawItemEventArgs e) {
        if(e.Index<0 || e.Index>=list.Items.Count)return;
        var item=(WindowSource)list.Items[e.Index];
        var g=e.Graphics;var rect=e.Bounds;
        bool chosen=(e.State&DrawItemState.Selected)!=0;
        using(var fill=new SolidBrush(chosen?Color.FromArgb(63,61,112):Card))g.FillRectangle(fill,rect);
        if(chosen)using(var bar=new SolidBrush(Mint))g.FillRectangle(bar,0,rect.Y,U(4),rect.Height);
        var flags=TextFormatFlags.VerticalCenter|TextFormatFlags.EndEllipsis|TextFormatFlags.SingleLine|TextFormatFlags.NoPrefix;
        using(var font=Face(15,true))TextRenderer.DrawText(g,item.Title,font,
            new Rectangle(U(17),rect.Y+U(6),rect.Width-U(36),U(26)),White,flags);
        using(var font=Face(13,false))TextRenderer.DrawText(g,item.App+(item.Minimized?"   ·   Minimized":"   ·   Window "+(e.Index+1)),font,
            new Rectangle(U(17),rect.Y+U(31),rect.Width-U(36),U(22)),Muted,flags);
        using(var pen=new Pen(Bg))g.DrawLine(pen,0,rect.Bottom-1,rect.Width,rect.Bottom-1);
    }
    void Scan() {
        if(session!=null)return;
        step.Text="1  OF  2";
        headline.Text="Choose a Discord window";
        hint.Text="Play the stream in Discord first. You can crop out the chat in the next step.";
        if(areaRequest!=null && areaRequest.RestoreRequested)
            hint.Text="The saved area no longer matches one window. Choose the stream window again.";
        if(quickFallback)hint.Text="Couldn’t confirm one playing pop-out. Choose a window to preview and crop.";
        caption.Text="Discord desktop windows";
        extra.Text="Refresh";extra.Enabled=true;
        back.Text="Cancel";next.Text="Preview window";
        list.Visible=true;preview.Visible=false;remember.Visible=false;remember.Checked=false;
        park.Checked=false;park.Visible=areaRequest!=null && EdgeParking.Available();
        list.Items.Clear();
        foreach(var window in WindowSource.Find(true))list.Items.Add(window);
        list.SelectedIndex=list.Items.Count==1?0:-1;
        RefreshChoice();
    }
    void RefreshChoice() {
        var w=list.SelectedItem as WindowSource;
        next.Enabled=w!=null && !w.Minimized;
        park.Enabled=park.Visible && next.Enabled && w.Fingerprint!=null && EdgeParking.Eligible(w.Handle,w.Pid);
        next.Text=park.Checked?"Park and preview":"Preview window";
        if(park.Checked && !park.Enabled)next.Enabled=false;
        note.ForeColor=Muted;
        if(list.Items.Count==0)note.Text="No Discord window found. Open the Discord desktop app, then select Refresh.";
        else if(w==null)note.Text="Select a window above. You can check the picture and crop it before it appears in the widget.";
        else if(w.Minimized)note.Text="Restore the Discord window, then select Refresh.";
        else if(park.Visible && !park.Enabled)note.Text="For parking, select a verified Discord pop-out. Turn off Stay On Top and exit full screen or maximized mode, then refresh.";
        else if(park.Checked)note.Text="Check that you selected the pop-out. It moves behind the widgets and returns on Stop. It may show if you hide iCUE.";
        else if(park.Visible)note.Text="Using a pop-out? Turn off Stay On Top and check Park behind iCUE to keep it on the EDGE under the widgets.";
        else note.Text="Preview stays on this PC. The widget only receives video after you choose Show in widget.";
    }
    // Placement is opt-in in the local window picker. No remote coordinates,
    // HWND or title are accepted. Recheck the exact chosen window before moving.
    static EdgeParking ParkSelected(WindowSource w) {
        if(w==null || w.Fingerprint==null || !EdgeParking.Eligible(w.Handle,w.Pid))return null;
        try {
            using(var process=Process.GetProcessById(w.Pid)) {
                if(w.Check(process)!=null)return null;
                return EdgeParking.TryPark(w.Handle,w.Pid);
            }
        }catch(Exception){return null;}
    }
    void ReturnWindow() {
        if(placement!=null){placement.Dispose();placement=null;}
        beforePark=Size.Empty;beforeDpi=0;
    }
    void Advance() {
        if(session==null) {
            var w=list.SelectedItem as WindowSource;
            if(w==null || w.Minimized){RefreshChoice();return;}
            if(park.Visible && park.Checked) {
                beforePark=w.WindowSize;beforeDpi=w.WindowDpi;
                placement=ParkSelected(w);
                if(placement==null) {
                    ReturnWindow();park.Checked=false;
                    note.Text="Could not park this window. Unpin and restore the pop-out, then refresh. You can also preview it on this monitor.";
                    note.ForeColor=Color.FromArgb(255,204,161);
                    return;
                }
            }
            step.Text="2  OF  2";headline.Text="Check the picture";
            hint.Text="Drag across the video to crop it, or leave the full window visible.";
            caption.Text=w.Title;
            list.Visible=false;preview.Visible=true;park.Visible=false;
            if(placement!=null)hint.Text="Pop-out on the EDGE. Drag over just the video to save a crop. Back returns the window.";
            saveFailed=false;remember.Checked=false;remember.Visible=areaRequest!=null;
            back.Text="Back";next.Text="Show in widget";extra.Text="Reset crop";
            session=new MirrorSession(w,output,delegate(string result){
                Post(delegate{Finished(result);});
            });
            UpdateButtons();timer.Start();session.Start();return;
        }
        if(!preview.Ready || session.Paused || goingBack || live)return;
        if(!session.Publish(preview.Crop,areaRequest,remember.Checked,beforePark,beforeDpi)) {
            saveFailed=true;UpdateButtons();return;
        }
        live=true;timer.Stop();
        preview.SetFrame(null,Size.Empty);
        Hide();
    }
    void UpdateButtons() {
        if(session==null || goingBack || quitting || live)return;
        next.Enabled=preview.Ready && !session.Paused;
        extra.Enabled=!preview.Crop.IsEmpty;
        bool eligible=areaRequest!=null && session.CanRemember && SavedArea.ValidCrop(session.SourceSize,preview.Crop);
        if(!eligible)remember.Checked=false;
        remember.Enabled=eligible && next.Enabled;
        note.ForeColor=Color.FromArgb(255,204,161);
        note.Text=session.Paused?"Restore the Discord window to continue.":
            saveFailed?"Windows could not save this area. Uncheck Remember this area to show it once.":
            remember.Checked && placement!=null?"Future Watch taps can move this matching window behind iCUE again. Anything in the crop, including messages, will appear in the widget.":
            remember.Checked?"Future Watch taps in this channel will show whatever is in this area, including private messages. Audio stays in Discord.":
            areaRequest!=null && preview.Ready && !session.CanRemember?"This window cannot be verified for reuse. You can show it once. Anything visible in the selected area will appear in the widget.":
            areaRequest!=null && !eligible?"Drag to crop before remembering an area. Anything in the picture, including private messages, will appear in the widget.":
            areaRequest!=null?"Anything visible here will appear in the widget. Check Remember this area to reuse the same crop on future Watch taps.":
            "Anything in the selected area will appear in the widget, including private messages. Audio stays in Discord.";
    }
    void Back() {
        if(session==null){Close();return;}
        if(live || goingBack)return;
        goingBack=true;timer.Stop();Enabled=false;session.Stop();
    }
    void Finished(string result) {
        timer.Stop();session=null;preview.SetFrame(null,Size.Empty);
        ReturnWindow();
        if(goingBack && !quitting) {
            goingBack=false;Enabled=true;Scan();return;
        }
        reason=quitting?"cancelled":result;
        Close();
    }
    void Post(Action action) {
        try {BeginInvoke(action);} catch(InvalidOperationException){}
    }
    protected override void Dispose(bool disposing) {
        if(disposing){timer.Dispose();ReturnWindow();}
        base.Dispose(disposing);
    }
    static int Test() {
        var src=new Size(1920,1080);
        var fit=Frame.Fit(new Size(800,600),src,true);
        if(fit!=new Rectangle(0,75,800,450))return 1;
        if(Frame.Crop(fit,src,new Point(600,525),new Point(200,0))!=new Rectangle(480,0,960,1080))return 2;
        var portrait=Frame.Fit(new Size(800,600),new Size(600,1200),true);
        if(portrait!=new Rectangle(250,0,300,600))return 3;
        if(Frame.Crop(portrait,new Size(600,1200),new Point(200,50),new Point(600,350))!=new Rectangle(0,100,600,600))return 4;
        if(!Frame.Crop(fit,src,new Point(2,2),new Point(10,10)).IsEmpty)return 5;
        if(WindowSource.Normalize("(21) Discord")!="Discord" || WindowSource.Normalize("(99+) Stream")!="Stream")return 6;
        if(!WindowSource.Discord("DiscordPTB") || WindowSource.Discord("DiscordHelper"))return 7;
        using(var input=new Bitmap(1920,1080,PixelFormat.Format32bppRgb)) {
            using(var g=Graphics.FromImage(input)) {
                g.Clear(Color.Red);g.FillRectangle(Brushes.Blue,480,0,960,1080);
            }
            string encoded=Frame.Jpeg(input,new Rectangle(480,0,960,1080));
            using(var bytes=new MemoryStream(Convert.FromBase64String(encoded)))
            using(var decoded=new Bitmap(bytes)) {
                if(decoded.Size!=new Size(480,540))return 8;
                if(decoded.GetPixel(0,0).B<220 || decoded.GetPixel(479,539).B<220)return 9;
            }
            using(var scaled=Frame.Scale(input,new Rectangle(0,0,1920,1080),new Size(960,540)))
                if(scaled.Size!=new Size(960,540))return 10;
        }
        int areaResult=AreaTests.Run();
        if(areaResult!=0)return areaResult;
        int edgeResult=EdgeParking.Test();
        return edgeResult==0?Detection.Test():edgeResult;
    }
    // Only a saved parking opt-in can reposition a matching pop-out on reuse.
    // A validation failure returns to the local picker without sending a frame.
    static string TryReuse(AreaRequest request,TextWriter output,ManualResetEventSlim gone) {
        if(request==null || request.Saved==null)return null;
        var candidates=WindowSource.Find(true);
        var source=request.Saved.Parked?request.Saved.SelectBeforePark(candidates):request.Saved.Select(candidates);
        if(source==null || gone.IsSet)return null;
        using(var lease=request.Saved.Parked?ParkSelected(source):null) {
            if((request.Saved.Parked && lease==null) || gone.IsSet)return null;
            using(var finished=new ManualResetEventSlim()) {
                string reason=null;
                var running=new MirrorSession(source,output,delegate(string result){reason=result;finished.Set();},request.Saved);
                running.Start();
                if(WaitHandle.WaitAny(new[]{finished.WaitHandle,gone.WaitHandle})==1) {
                    running.Stop();finished.Wait();
                }
                return gone.IsSet?"cancelled":running.Sent?reason:null;
            }
        }
    }
    static string Run(TextWriter output,bool areaMode,bool detectMode,bool quick) {
        var input=Console.OpenStandardInput();
        AreaRequest request=areaMode?AreaRequest.Read(input):null;
        if(areaMode && request==null)return "cancelled";
        var gone=new ManualResetEventSlim();
        var parent=new Thread(new ThreadStart(delegate{
            try {
                // The first area request has already been consumed. Only accept
                // a complete, fixed command, never an argument or a target.
                int b;
                var line=new StringBuilder(8);
                while((b=input.ReadByte())>=0) {
                    if(b=='\n') {
                        if(line.ToString()=="BEHIND" || line.ToString()=="BEHIND\r")MirrorSession.RequestBehind();
                        line.Clear();
                    } else if(line.Length<8)line.Append((char)b);
                }
            }
            catch(IOException){}
            gone.Set();
            // Allow normal teardown, even if a native call is slow or stdout stalls.
            Thread.Sleep(1500);Environment.Exit(0);
        })){IsBackground=true,Name="Voice companion lifetime"};
        parent.Start();
        if(detectMode)return Detection.Run(WindowSource.Find(true),output,gone);
        string result=TryReuse(request,output,gone);
        if(result!=null)return result;
        if(gone.IsSet)return "cancelled";
        if(quick) {
            // Saved crops take precedence. For a new or changed window the
            // pop-out detector must confirm a single video twice after placement.
            // No window handle or placement instructions come from the widget.
            result=Detection.Run(WindowSource.Find(true),output,gone,delegate(WindowSource source){
                return gone.IsSet?null:ParkSelected(source);
            });
            if(result!="notfound" || gone.IsSet)return gone.IsSet?"cancelled":result;
        }
        if(areaMode)output.WriteLine("PICKING");
        using(var picker=new Picker(output,request,quick))
        using(var lifetime=new System.Windows.Forms.Timer{Interval=120}) {
            lifetime.Tick+=delegate{if(gone.IsSet){lifetime.Stop();picker.Close();}};
            lifetime.Start();
            if(gone.IsSet)return "cancelled";
            Application.Run(picker);
            return picker.reason;
        }
    }
    [STAThread]
    static int Main(string[] args) {
        if(args.Length==1 && args[0]=="--self-test")return Test();
        bool quick=args.Length==1 && args[0]=="--quick";
        bool areaMode=quick || (args.Length==1 && args[0]=="--area");
        bool detectMode=args.Length==1 && args[0]=="--detect";
        if(args.Length!=0 && !areaMode && !detectMode)return 64;
        string end="failed";
        try {
            using(var writer=new StreamWriter(Console.OpenStandardOutput(),Encoding.ASCII,65536){AutoFlush=true,NewLine="\n"}) {
                try {
                    try{SetProcessDpiAwarenessContext(new IntPtr(-4));}catch(EntryPointNotFoundException){}
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);
                    Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
                    end=Run(writer,areaMode,detectMode,quick);
                } finally {writer.WriteLine("END "+end);}
            }
            return 0;
        } catch(Exception){return 1;}
    }
}
