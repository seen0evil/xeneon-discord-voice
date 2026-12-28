// Test-only. No external handles, window searches or files containing frames.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class ParkedVideoTest {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int l,t,r,b; }
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowEx(int ex,string cls,string title,
        int style,int x,int y,int w,int h,IntPtr owner,IntPtr menu,IntPtr instance,IntPtr args);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr z,int x,int y,int w,int height,int flags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect bounds);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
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
    static IntPtr Panel(string title,Rectangle r) {
        var h=CreateWindowEx(0,"STATIC",title,unchecked((int)0x80000000),r.Left,r.Top,r.Width,r.Height,
            IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
        if(h==IntPtr.Zero)throw new InvalidOperationException();
        if(!SetWindowPos(h,new IntPtr(1),0,0,0,0,0x253)) {
            DestroyWindow(h);throw new InvalidOperationException();
        }
        return h;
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
    static int Run() {
        main=Panel("Fixture main",new Rectangle(100,100,420,240));
        player=Panel("Fixture player",initial);
        Application.DoEvents();DwmFlush();
        for(int pass=0;pass<2;pass++) {
            var source=WindowSource.OwnPanel(player);
            var sibling=WindowSource.OwnPanel(main);
            if(Bounds(player)!=initial || source.Pid!=sibling.Pid || !EdgeParking.Eligible(player,source.Pid))return 31;
            int dpi=source.WindowDpi;
            if(pass==1 && (saved==null || saved.SelectBeforePark(new[]{source})!=null ||
                saved.SelectBeforePark(new[]{sibling,source})!=source || saved.Select(new[]{source,sibling})!=null))return 32;
            using(var lease=EdgeParking.TryPark(player,source.Pid)) {
                if(lease==null || Bounds(player).Size!=frame || Screen.FromHandle(player).Primary)return 33;
                int status=Video(source,sibling,dpi,pass==1);
                if(status!=0)return status;
            }
            Application.DoEvents();DwmFlush();
            if(Bounds(player)!=initial || source.WindowDpi!=dpi)return 34;
        }
        Console.WriteLine("PASS | exact 386x222 original bounds and DPI restored twice, saved area replay verified.");
        return 0;
    }
    [STAThread] static int Main(string[] args) {
        if(args.Length!=1 || args[0]!="--synthetic")return 64;
        if(!SetProcessDpiAwarenessContext(new IntPtr(-4)) || !EdgeParking.Available())return 65;
        try {
            int status=Run();
            if(status!=0)Console.WriteLine("FAIL at check "+status);
            return status;
        } finally {
            if(player!=IntPtr.Zero)DestroyWindow(player);
            if(main!=IntPtr.Zero)DestroyWindow(main);
        }
    }
}
