// Test-only. No external handles, window searches or files containing frames.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class WindowTests {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int l,t,r,b; }
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,int mode);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect bounds);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int command);
    [DllImport("dwmapi.dll")] static extern int DwmFlush();
    static readonly Rectangle initial=new Rectangle(110,110,386,222);
    static readonly Rectangle crop=new Rectangle(80,45,800,450);
    static readonly Size frame=new Size(960,540);
    static readonly AreaRequest request=AreaRequest.Read(new MemoryStream(Encoding.ASCII.GetBytes("AREA "+new string('d',64)+" new\n")));
    static SavedArea saved;
    static IntPtr main,player;
    static Rectangle Bounds(IntPtr h) {
        Rect r;
        return GetWindowRect(h,out r)?Rectangle.FromLTRB(r.l,r.t,r.r,r.b):Rectangle.Empty;
    }
    // PlayerBehind runs on the capture thread. Pump the window thread so
    // ShowWindowAsync can restore the minimized source while Send waits.
    static bool Send(int pid) {
        bool sent=false;
        var worker=new Thread(delegate(){sent=PlayerBehind.Send(player,pid);}){IsBackground=true};
        worker.Start();
        var clock=Stopwatch.StartNew();
        while(worker.IsAlive && clock.ElapsedMilliseconds<2000){Application.DoEvents();Thread.Sleep(4);}
        return !worker.IsAlive && sent;
    }
    static int Behind() {
        const int Previous=3; // GW_HWNDPREV
        int pid=WindowSource.OwnPanel(player).Pid;
        if(Bounds(player)!=initial || GetWindow(main,Previous)!=player)return 1;
        if(Send(pid+1) || EdgeParking.Eligible(player,pid+1) || !EdgeParking.Eligible(player,pid))return 2;
        if(!Send(pid) || GetWindow(player,Previous)!=main)return 3;
        ShowWindow(player,7); // SW_SHOWMINNOACTIVE
        if(!IsIconic(player))return 4;
        if(!Send(pid))return 5;
        if(IsIconic(player) || !IsWindowVisible(player) || GetWindow(player,Previous)!=main)return 6;
        if(Bounds(player)!=initial)return 7;
        using(var tool=new TestPanel("Fixture tool",initial,0x80)) {
            if(EdgeParking.Eligible(tool.Handle,pid))return 8;
        }
        Console.WriteLine("PASS | PID and window eligibility, send behind, restore behind and original bounds.");
        return 0;
    }
    static void Paint(Color color) {
        Application.DoEvents();
        using(var g=Graphics.FromHwnd(player))
        using(var brush=new SolidBrush(color)) {
            g.Clear(Color.Red);
            g.FillRectangle(brush,crop);
        }
        Thread.Sleep(16);
    }
    sealed class Check : StringWriter {
        public int blue,green,error;
        public override void WriteLine(string line) {
            if(line.StartsWith("AREA ") && saved==null) {
                saved=SavedArea.Open(line.Substring(5),request.Entropy);
                if(saved==null || !saved.Parked || saved.Crop!=crop)error=11;
                return;
            }
            if(!line.StartsWith("LIVE ") || saved==null){error=12;return;}
            using(var bytes=new MemoryStream(Convert.FromBase64String(line.Substring(5))))
            using(var jpeg=new Bitmap(bytes)) {
                if(jpeg.Size!=crop.Size){error=13;return;}
                var center=jpeg.GetPixel(jpeg.Width/2,jpeg.Height/2);
                bool isBlue=center.B>210 && center.G<40 && center.R<40;
                bool isGreen=center.G>210 && center.B<40 && center.R<40;
                if(!isBlue && !isGreen){error=14;return;}
                // A scaled full-window image would include the red border.
                foreach(int x in new[]{8,jpeg.Width-9})foreach(int y in new[]{8,jpeg.Height-9}) {
                    var c=jpeg.GetPixel(x,y);
                    if(c.R>45 || (isBlue?c.B:c.G)<205){error=15;return;}
                }
                if(isBlue)Interlocked.Increment(ref blue);
                else Interlocked.Increment(ref green);
            }
        }
    }
    static bool Fresh(Check check,Color color) {
        var clock=Stopwatch.StartNew();
        int n=color==Color.Blue?check.blue:check.green;
        do {
            Paint(color);
            if(check.error!=0)return false;
            if((color==Color.Blue?check.blue:check.green)>=n+3)return true;
        } while(clock.ElapsedMilliseconds<3500);
        return false;
    }
    static int Video(WindowSource source,WindowSource sibling,int dpi,bool repeat) {
        using(var done=new ManualResetEventSlim())
        using(var check=new Check()) {
            string reason=null;
            var session=new MirrorSession(source,TextWriter.Synchronized(check),delegate(string result){reason=result;done.Set();},saved);
            for(int i=0;i<4;i++)Paint(Color.Blue);
            session.Start();
            try {
                if(!repeat) {
                    var clock=Stopwatch.StartNew();
                    bool shown=false;
                    while(!done.IsSet && clock.ElapsedMilliseconds<5000) {
                        Paint(Color.Blue);
                        using(var preview=session.Take()) {
                            if(preview==null || preview.Size!=frame || preview.GetPixel(480,270).B<220)continue;
                            if(preview.GetPixel(15,15).R<220 || check.blue+check.green!=0)return 16;
                            shown=session.Publish(crop,request,true,initial.Size,dpi);
                            break;
                        }
                    }
                    if(!shown)return 17;
                }
                if(!Fresh(check,Color.Blue))return check.error!=0?check.error:18;
                if(session.SourceSize!=frame || !saved.Matches(source.Fingerprint,source.WindowSize,source.WindowDpi,frame))return 19;
                if(!repeat)ShowWindow(main,7); // SW_SHOWMINNOACTIVE, fixture sibling only
                Application.DoEvents();DwmFlush();
                if(!sibling.Minimized || source.Minimized)return 20;
                if(!Fresh(check,Color.Lime) || !Fresh(check,Color.Blue) || !Fresh(check,Color.Lime))
                    return check.error!=0?check.error:21;
                if(!sibling.Minimized || source.Minimized || session.Paused || done.IsSet)return 22;
            } finally {
                session.Stop();
                var limit=Stopwatch.StartNew();
                while(!done.IsSet && limit.ElapsedMilliseconds<2500){Application.DoEvents();Thread.Sleep(12);}
            }
            if(!done.IsSet || reason!="cancelled")return 23;
            if(check.error!=0)return check.error;
            Console.WriteLine("{0} | WGC 960x540, JPEG 800x450 | blue {1}, green {2}, total {3} | main minimized",
                repeat?"Replay":"Manual",check.blue,check.green,check.blue+check.green);
            return 0;
        }
    }
    static int ParkedVideo(TestPanel panel) {
        if(!EdgeParking.Available()) {
            Console.WriteLine("Connect a single XENEON EDGE as an extended 2560x720 display.");
            return 65;
        }
        int pid=WindowSource.OwnPanel(player).Pid;
        for(int pass=0;pass<2;pass++) {
            var source=WindowSource.OwnPanel(player);
            var sibling=WindowSource.OwnPanel(main);
            if(Bounds(player)!=initial || source.Pid!=sibling.Pid || !EdgeParking.Eligible(player,source.Pid))return 31;
            int dpi=source.WindowDpi;
            if(pass==1 && (saved==null || saved.SelectBeforePark(new[]{source})!=null ||
                saved.SelectBeforePark(new[]{sibling,source})!=source || saved.Select(new[]{source,sibling})!=null))return 32;
            using(var lease=EdgeParking.TryPark(player,source.Pid)) {
                var screen=Screen.FromHandle(player);
                var target=new Rectangle(screen.Bounds.X+800,screen.Bounds.Y+90,frame.Width,frame.Height);
                if(lease==null || screen.Primary || screen.Bounds.Size!=new Size(2560,720) || Bounds(player)!=target)return 33;
                int status=Video(source,sibling,dpi,pass==1);
                if(status!=0)return status;
            }
            Application.DoEvents();DwmFlush();
            if(Bounds(player)!=initial || source.WindowDpi!=dpi)return 34;
        }
        // Simulate moving the player after parking. Releasing the lease must
        // preserve the user's new position instead of restoring the old one.
        Rectangle moved;
        using(var lease=EdgeParking.TryPark(player,pid)) {
            if(lease==null)return 35;
            moved=Bounds(player);
            moved.Offset(20,0);
            if(!panel.Move(moved))return 36;
        }
        if(Bounds(player)!=moved)return 37;
        Console.WriteLine("PASS | centered placement, saved area replay, bounds and DPI restoration, user move preserved.");
        return 0;
    }
    [STAThread] static int Main(string[] args) {
        if(args.Length!=1 || (args[0]!="--synthetic" && args[0]!="--edge"))return 64;
        if(!TestPanel.EnablePerMonitorDpi())return 65;
        using(var panel=new TestPanel("Fixture player",initial))
        using(var cover=new TestPanel("Fixture main",new Rectangle(100,100,420,240))) {
            player=panel.Handle;
            main=cover.Handle;
            Application.DoEvents();DwmFlush();
            int status=args[0]=="--edge"?ParkedVideo(panel):Behind();
            if(status!=0)Console.WriteLine("FAIL at check "+status);
            return status;
        }
    }
}
