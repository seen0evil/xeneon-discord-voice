// Test-only entry point, never compiled into StreamMirror.exe. It creates a
// disposable background color panel and captures only its own HWND. It does
// not enumerate windows, accept handles from callers, or save any images.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

sealed partial class WindowSource {
    public static WindowSource OwnPanel(IntPtr h) {
        using(var p=Process.GetCurrentProcess()) {
            int pid;
            uint tid=GetWindowThreadProcessId(h,out pid);
            if(tid==0 || pid!=p.Id)throw new InvalidOperationException();
            var source=new WindowSource{Handle=h,App=p.ProcessName,Pid=p.Id,started=p.StartTime,thread=tid};
            source.Title=source.Read(false);
            source.identity=Normalize(source.Title);
            source.windowClass=source.Read(true);
            source.Fingerprint=Digest(source.Title,source.windowClass,source.App,@"C:\Fixture\MirrorFixture.exe");
            return source;
        }
    }
}
sealed class MirrorFixture : Form {
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd,IntPtr z,int x,int y,int w,int h,uint flags);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd,int command);
    Color fill=Color.Empty;
    // Present a complete pattern at once. A faster reader may otherwise sample
    // the form's background erase between the two GDI paint operations.
    MirrorFixture(){DoubleBuffered=true;}
    protected override CreateParams CreateParams {
        get{var p=base.CreateParams;p.ExStyle|=0x08000080;return p;}
    }
    protected override bool ShowWithoutActivation{get{return true;}}
    protected override void OnPaint(PaintEventArgs e) {
        if(!fill.IsEmpty){e.Graphics.Clear(fill);return;}
        var g=e.Graphics;g.Clear(Color.FromArgb(20,60,218));
        using(var brush=new SolidBrush(Color.FromArgb(20,205,85)))g.FillRectangle(brush,Width/2,0,Width,Height);
    }
    static void Pump(Control form) {
        form.Invalidate();form.Update();Application.DoEvents();Thread.Sleep(15);
    }
    enum Scenario { Legacy, OneTime, Remember, Repeat, FrameMismatch }
    static SavedArea saved;
    static int Verify(MirrorFixture panel,Scenario scenario) {
        panel.Text="Fixture";
        var source=WindowSource.OwnPanel(panel.Handle);
        var request=AreaRequest.Read(new MemoryStream(Encoding.ASCII.GetBytes("AREA "+new string('e',64)+" new\n")));
        SavedArea reuse=null;
        if(scenario==Scenario.Repeat || scenario==Scenario.FrameMismatch) {
            if(saved==null || saved.Select(new[]{source})!=source ||
               saved.Select(new[]{source,source})!=null || saved.Select(new WindowSource[0])!=null)return 21;
            panel.Text="Unrelated title";
            if(saved.Select(new[]{WindowSource.OwnPanel(panel.Handle)})!=null)return 22;
            panel.Text="(27) Fixture";
            reuse=scenario==Scenario.Repeat?saved:
                new SavedArea(new Size(230,140),source.WindowSize,source.WindowDpi,saved.Crop,source.Fingerprint);
        }
        string reason=null;
        using(var bytes=new MemoryStream())
        using(var raw=new StreamWriter(bytes,Encoding.ASCII,65536){NewLine="\n",AutoFlush=true})
        using(var complete=new ManualResetEventSlim()) {
            var output=TextWriter.Synchronized(raw);
            var session=new MirrorSession(source,output,delegate(string result){
                reason=result; output.WriteLine("END "+result);complete.Set();
            },reuse);
            session.Start();
            try {
                var sw=Stopwatch.StartNew();bool preview=false;
                if(scenario==Scenario.FrameMismatch) {
                    while(sw.ElapsedMilliseconds<4500 && !complete.IsSet)Pump(panel);
                    if(!complete.IsSet || reason!="resized" || session.Sent ||
                       Encoding.ASCII.GetString(bytes.ToArray())!="END resized\n")return 23;
                    return 0;
                }
                while(reuse==null && sw.ElapsedMilliseconds<6000 && !complete.IsSet) {
                    Pump(panel);
                    using(var img=session.Take()) {
                        if(img==null)continue;
                        var left=img.GetPixel(img.Width/4,img.Height/2);
                        var right=img.GetPixel(3*img.Width/4,img.Height/2);
                        if(left.B>left.G+40 && right.G>right.B+40){preview=true;break;}
                    }
                }
                Rectangle crop;
                if(reuse==null) {
                    if(!preview)return 11;
                    lock(output)if(bytes.Length!=0)return 12;
                    panel.Text="(27) Fixture";
                    var fit=Frame.Fit(new Size(640,640),session.SourceSize,true);
                    crop=Frame.Crop(fit,session.SourceSize,new Point(fit.Left+fit.Width/2,fit.Top),new Point(fit.Right,fit.Bottom));
                    if(crop.IsEmpty)return 13;
                    if(scenario==Scenario.Remember) {
                        if(session.Publish(new Rectangle(Point.Empty,session.SourceSize),request,true))return 24;
                        if(session.Publish(Rectangle.Empty,request,true))return 25;
                        lock(output)if(bytes.Length!=0)return 26;
                    }
                    if(!session.Publish(crop,scenario==Scenario.Legacy?null:request,scenario==Scenario.Remember))return 27;
                } else crop=reuse.Crop;
                sw.Restart();
                while(sw.ElapsedMilliseconds<2800 && !complete.IsSet) {
                    Pump(panel);
                    if(session.Sent)break;
                }
                if(complete.IsSet || !session.Sent)return 14;
                if(reuse!=null && session.Take()!=null)return 28;
                panel.Text="Different content";
                sw.Restart();
                while(!complete.IsSet && sw.ElapsedMilliseconds<2500)Pump(panel);
                if(!complete.IsSet || reason!="changed")return 15;
                string protocol=Encoding.ASCII.GetString(bytes.ToArray());
                string[] lines=protocol.Split('\n');
                if(lines.Length<3 || lines[lines.Length-2]!="END changed" || lines[lines.Length-1]!="")return 16;
                int first=0;
                if(scenario==Scenario.OneTime) {
                    if(lines[0]!="AREA clear")return 29;
                    first=1;
                } else if(scenario==Scenario.Remember) {
                    if(!lines[0].StartsWith("AREA "))return 30;
                    var replay=AreaRequest.Read(new MemoryStream(Encoding.ASCII.GetBytes("AREA "+
                        new string('e',64)+" "+lines[0].Substring(5)+"\n")));
                    saved=replay.Saved;
                    if(saved==null || saved.Crop!=crop)return 31;
                    first=1;
                }
                if(first>=lines.Length-2)return 32;
                for(int i=first;i<lines.Length-2;i++) {
                    if(!lines[i].StartsWith("LIVE ",StringComparison.Ordinal))return 17;
                    using(var data=new MemoryStream(Convert.FromBase64String(lines[i].Substring(5))))
                    using(var jpeg=new Bitmap(data)) {
                        if(jpeg.Size!=crop.Size)return 18;
                        var c=jpeg.GetPixel(jpeg.Width/2,jpeg.Height/2);
                        if(c.G<c.B+45 || c.G<c.R+45)return 19;
                    }
                }
                return 0;
            } finally {
                session.Stop();
                var timeout=Stopwatch.StartNew();
                while(!complete.IsSet && timeout.ElapsedMilliseconds<2500)Pump(panel);
                if(!complete.IsSet)Environment.Exit(20);
            }
        }
    }
    // This test build replaces the external UIA helper with fixed geometry.
    // It never opens, queries or captures the supplied handle.
    static int Stub(bool follow) {
        for(int i=0;i<8;i++) {
            Console.WriteLine(i<4?"FOUND 240 0 240 270 480 270":"FOUND 0 0 240 270 480 270");
            Console.Out.Flush();
            if(!follow)return 0;
            Thread.Sleep(300);
        }
        Console.WriteLine("NONE");
        return 0;
    }
    sealed class FakePlacement : IDisposable {
        internal int closed;
        public void Dispose(){closed++;}
    }
    static int DetectFixture(MirrorFixture panel,int test,bool quick=false) {
        panel.Text="Player detection fixture";
        panel.ClientSize=test==1?new Size(490,270):new Size(480,270);
        Pump(panel);
        var source=WindowSource.OwnPanel(panel.Handle);
        var windows=test==0?new[]{source,source}:new[]{source};
        string result=null;
        using(var gone=new ManualResetEventSlim())
        using(var buffer=new StringWriter()) {
            var lease=new FakePlacement();
            int placed=0;
            Func<WindowSource,IDisposable> place=delegate(WindowSource w) {
                if(w!=source)throw new InvalidOperationException();
                ++placed;
                return lease;
            };
            var controller=new Thread(new ThreadStart(delegate{result=Detection.Run(windows,buffer,gone,quick?place:null);}));
            controller.IsBackground=true;controller.Start();
            var clock=Stopwatch.StartNew();
            while(controller.IsAlive && clock.ElapsedMilliseconds<8000)Pump(panel);
            if(controller.IsAlive){gone.Set();return 61;}
            if(placed!=(quick && test!=0?1:0) || lease.closed!=placed)return 69;
            if(test<2)return result=="notfound" && buffer.ToString().Length==0?0:62+test;
            if(result!="changed")return 64;
            int before=0,after=0;
            foreach(var line in buffer.ToString().Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries)) {
                if(!line.StartsWith("LIVE ",StringComparison.Ordinal))return 65;
                using(var data=new MemoryStream(Convert.FromBase64String(line.Substring(5))))
                using(var jpeg=new Bitmap(data)) {
                    if(jpeg.Size!=new Size(240,270))return 66;
                    var c=jpeg.GetPixel(120,135);
                    if(c.G>c.B+40 && after==0)before++;
                    else if(c.B>c.G+40)after++;
                    else {Console.WriteLine("Unexpected panel color {0} after {1} right and {2} left.",c,before,after);return 67;}
                }
            }
            // Eight 300 ms heartbeats at 30 Hz, with a small scheduling margin.
            if(before==0 || after==0 || before+after>74)return 68;
            Console.WriteLine("Confirmed right crop, then left crop. Frames: "+before+", "+after+".");
            return 0;
        }
    }
    static void Hold(MirrorFixture panel,RegionFeed feed,string heartbeat,int duration) {
        var clock=Stopwatch.StartNew();
        long next=0;
        while(clock.ElapsedMilliseconds<duration) {
            if(heartbeat!=null && clock.ElapsedMilliseconds>=next) {
                feed.Accept(heartbeat);next=clock.ElapsedMilliseconds+165;
            }
            Pump(panel);
        }
    }
    static string[] Drain(TextWriter sync,StringWriter buffer) {
        lock(sync) {
            string block=buffer.ToString();
            buffer.GetStringBuilder().Clear();
            return block.Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries);
        }
    }
    static bool HasOnlyVideo(string[] lines,Size size,Color color) {
        if(lines.Length==0){Console.WriteLine("No frames");return false;}
        foreach(var line in lines) {
            if(!line.StartsWith("LIVE ",StringComparison.Ordinal)){Console.WriteLine("Control: "+line.Split(' ')[0]);return false;}
            using(var data=new MemoryStream(Convert.FromBase64String(line.Substring(5))))
            using(var jpeg=new Bitmap(data)) {
                if(jpeg.Size!=size){Console.WriteLine("Unexpected size "+jpeg.Size);return false;}
                var c=jpeg.GetPixel(size.Width/2,size.Height/2);
                if(Math.Abs(c.R-color.R)>12 || Math.Abs(c.G-color.G)>12 || Math.Abs(c.B-color.B)>12){
                    Console.WriteLine("Expected "+color+" but got "+c);return false;
                }
            }
        }
        return true;
    }
    static bool PausedCleanly(string[] lines,string expected) {
        if(lines.Length==0 || lines[lines.Length-1]!=expected)return false;
        for(int i=0;i<lines.Length-1;i++)if(!lines[i].StartsWith("LIVE ",StringComparison.Ordinal))return false;
        return true;
    }
    // Drive real WGC with a simulated metadata feed for this process's panel.
    // A red image is displayed only while unconfirmed and may never be sent.
    static int RecoveryFixture(MirrorFixture panel) {
        const string a="FOUND 0 0 240 270 480 270",b="FOUND 0 0 260 300 520 300";
        var small=new Size(240,270);
        panel.Text="Recovery fixture";
        panel.ClientSize=new Size(480,270);
        panel.fill=Color.Blue;Pump(panel);
        var source=WindowSource.OwnPanel(panel.Handle);
        var feed=new RegionFeed();
        feed.Accept(a);
        using(var buffer=new StringWriter())
        using(var done=new ManualResetEventSlim()) {
            string reason=null;
            var output=TextWriter.Synchronized(buffer);
            var session=new MirrorSession(source,output,delegate(string result){reason=result;done.Set();},null,feed);
            session.Start();
            try {
                Hold(panel,feed,a,1400);
                if(!HasOnlyVideo(Drain(output,buffer),small,Color.Blue))return 81;
                panel.fill=Color.Red;
                Hold(panel,feed,"LOST",450);
                if(!PausedCleanly(Drain(output,buffer),"WAITING"))return 82;
                feed.Accept(a);
                Hold(panel,feed,null,300);
                if(Drain(output,buffer).Length!=0)return 83;
                panel.fill=Color.Lime;Pump(panel);
                Hold(panel,feed,a,1300);
                if(!HasOnlyVideo(Drain(output,buffer),small,Color.Lime)){Console.WriteLine("Ended: "+reason);return 84;}
                // Minimize only the fixture-owned window, without activating it.
                ShowWindow(panel.Handle,7);
                Hold(panel,feed,a,370);
                if(!source.Minimized || !PausedCleanly(Drain(output,buffer),"PAUSED"))return 85;
                Hold(panel,feed,"MINIMIZED",360);
                panel.fill=Color.Blue;
                ShowWindow(panel.Handle,4);
                SetWindowPos(panel.Handle,new IntPtr(1),0,0,0,0,0x0053);
                Hold(panel,feed,"MINIMIZED",370);
                if(source.Minimized || Drain(output,buffer).Length!=0)return 86;
                Hold(panel,feed,a,1350);
                var restored=Drain(output,buffer);
                if(restored.Length>0 && restored[0]=="WAITING")restored=Array.FindAll(restored,s=>s!="WAITING");
                if(!HasOnlyVideo(restored,small,Color.Blue))return 87;
                panel.ClientSize=new Size(520,300);
                panel.fill=Color.Red;
                Hold(panel,feed,"LOST",480);
                if(!PausedCleanly(Drain(output,buffer),"WAITING"))return 88;
                panel.fill=Color.Lime;Pump(panel);
                Hold(panel,feed,b,1300);
                if(!HasOnlyVideo(Drain(output,buffer),new Size(260,300),Color.Lime))return 89;
                feed.Accept("NONE");
                Hold(panel,feed,null,400);
                if(!done.IsSet || reason!="changed")return 90;
                return 0;
            } finally {
                session.Stop();
                var timeout=Stopwatch.StartNew();
                while(!done.IsSet && timeout.ElapsedMilliseconds<2500)Pump(panel);
                if(!done.IsSet)Environment.Exit(91);
                panel.fill=Color.Empty;
            }
        }
    }
    [STAThread] static int Main(string[] args) {
        if(args.Length==2 && (args[0]=="--window" || args[0]=="--follow"))return Stub(args[0]=="--follow");
        if(args.Length==2 && (args[0]=="--popout" || args[0]=="--follow-popout"))return Stub(args[0]=="--follow-popout");
        if(args.Length!=1 || args[0]!="--synthetic")return 64;
        SetProcessDPIAware();
        using(var panel=new MirrorFixture{Text="Fixture",FormBorderStyle=FormBorderStyle.None,ShowInTaskbar=false,
                 AutoScaleMode=AutoScaleMode.None,StartPosition=FormStartPosition.Manual,Bounds=new Rectangle(64,64,176,96)}) {
            if(!SetWindowPos(panel.Handle,new IntPtr(1),0,0,0,0,0x0053))return 10;
            Pump(panel);
            foreach(Scenario scenario in Enum.GetValues(typeof(Scenario))) {
                int result=Verify(panel,scenario);
                Console.WriteLine(scenario+(result==0?" PASS":" FAIL at check "+result));
                if(result!=0)return result;
            }
            for(int i=0;i<3;i++) {
                int status=DetectFixture(panel,i);
                Console.WriteLine(new[]{"Ambiguous player","Mismatched source","Detection and layout change"}[i]+
                    (status==0?" PASS":" FAIL at check "+status));
                if(status!=0)return status;
                status=DetectFixture(panel,i,true);
                Console.WriteLine("Quick Watch "+new[]{"ambiguous","size mismatch","confirmed video and lease cleanup"}[i]+
                    (status==0?" PASS":" FAIL at check "+status));
                if(status!=0)return status;
            }
            int recovery=RecoveryFixture(panel);
            Console.WriteLine("Temporary loss, minimize, restore, resize and frame isolation"+
                (recovery==0?" PASS":" FAIL at check "+recovery));
            return recovery;
        }
    }
}
