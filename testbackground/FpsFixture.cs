// Test-only WGC performance and luminance check. The sole source is an
// opaque, non-activating test panel created here. Nothing is written to disk.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

internal static class FpsFixture {
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowEx(int ex,string cls,string title,
        int style,int x,int y,int w,int h,IntPtr owner,IntPtr menu,IntPtr instance,IntPtr args);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr z,int x,int y,int w,int height,int flags);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
    static readonly int[] levels={0,16,64,128,192,216,224,232,240,244,248,250,252,254,255};
    static readonly Rectangle region=new Rectangle(16,16,928,508);
    static readonly Size frame=new Size(960,540);
    static Bitmap artwork,reference;
    static IntPtr panel;
    static int sequence;
    static void DrawPattern() {
        using(var g=Graphics.FromImage(artwork))
        using(var font=new Font("Segoe UI",19,FontStyle.Regular,GraphicsUnit.Pixel)) {
            g.Clear(Color.Red);g.FillRectangle(Brushes.White,region);
            for(int i=0;i<levels.Length;i++) {
                int k=levels[i];
                using(var brush=new SolidBrush(Color.FromArgb(k,k,k)))g.FillRectangle(brush,32+56*i,32,56,64);
            }
            g.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;
            int[] ink={224,232,240,248};
            for(int i=0;i<ink.Length;i++) {
                int k=ink[i];
                using(var brush=new SolidBrush(Color.FromArgb(k,k,k)))g.DrawString("Light text on white. 0123456789",font,brush,48,128+i*40);
            }
        }
    }
    static void Paint() {
        using(var g=Graphics.FromImage(artwork)) {
            ++sequence;
            for(int b=0;b<12;b++)g.FillRectangle((sequence&(1<<b))!=0?Brushes.Black:Brushes.White,40+b*32,352,32,32);
        }
        using(var g=Graphics.FromHwnd(panel))g.DrawImageUnscaled(artwork,0,0);
    }
    static bool Inspect(Bitmap image,int shift,string name) {
        var values=new int[levels.Length];int maxError=0;
        for(int i=0;i<levels.Length;i++) {
            Color c=image.GetPixel(60+i*56-shift,60-shift);
            values[i]=c.R;
            maxError=Math.Max(maxError,Math.Max(Math.Abs(c.R-levels[i]),Math.Max(Math.Abs(c.G-levels[i]),Math.Abs(c.B-levels[i]))));
        }
        double error=0;int count=0;
        int[] ink={224,232,240,248};
        double[] avg=new double[4];int[] totals=new int[4];
        for(int i=0;i<ink.Length;i++)for(int y=128+40*i;y<158+40*i;y++)for(int x=48;x<370;x++) {
            int desired=reference.GetPixel(x,y).R,actual=image.GetPixel(x-shift,y-shift).R;
            if(desired==ink[i]){avg[i]+=actual;totals[i]++;}
            if(desired<255){error+=Math.Abs(desired-actual);count++;}
        }
        for(int i=0;i<4;i++)avg[i]=Math.Round(avg[i]/totals[i],1);
        Console.WriteLine("{0}: gray [{1}], max error {2}, text cores [{3}], text MAE {4:F2}",name,
            String.Join(",",values),maxError,String.Join(",",avg),error/Math.Max(1,count));
        return maxError<=3 && count>200 && avg[3]<253 && avg[0]<avg[1] && avg[1]<avg[2] && avg[2]<avg[3];
    }
    sealed class Sink : StringWriter {
        readonly int shift;
        readonly string name;
        int previous;
        public int count,fresh,error;
        long first,last;
        int firstStamp,lastStamp;
        public Sink(int offset,string mode){shift=offset;name=mode;}
        public override void WriteLine(string line) {
            if(!line.StartsWith("LIVE ")){error=21;return;}
            long now=Stopwatch.GetTimestamp();
            using(var bytes=new MemoryStream(Convert.FromBase64String(line.Substring(5))))
            using(var image=new Bitmap(bytes)) {
                if(image.Size!=(shift==0?frame:region.Size)){error=22;return;}
                if(count==0 && !Inspect(image,shift,name)){error=23;return;}
                if(shift!=0 && image.GetPixel(3,3).G<220){error=24;return;}
                int id=0;
                for(int i=0;i<12;i++)if(image.GetPixel(56+32*i-shift,368-shift).G<120)id|=1<<i;
                if(count==0)firstStamp=id;
                lastStamp=id;
                if(id!=previous)fresh++;previous=id;
            }
            if(count++==0)first=now;
            last=now;
        }
        public int Result() {
            double seconds=(last-first)/(double)Stopwatch.Frequency;
            Console.WriteLine("{0}: {1} JPEGs, {2} distinct sequence updates in {3:F3}s, {4:F2} fps, {5:F2} fresh fps",
                name,count,fresh,seconds,(count-1)/seconds,(fresh-1)/seconds);
            Console.WriteLine("Synthetic input rate {0:F2}/s",(lastStamp-firstStamp)/seconds);
            return error!=0?error:fresh<45 || seconds<=0 || (count-1)/seconds>31?25:0;
        }
    }
    static int Test(int mode,bool pipe=false) {
        var source=WindowSource.OwnPanel(panel);
        var feed=mode==2?new RegionFeed():null;
        const string next="FOUND 16 16 928 508 960 540";
        if(feed!=null)feed.Accept(next);
        var saved=mode==1?new SavedArea(frame,frame,source.WindowDpi,region,source.Fingerprint):null;
        using(var sink=new Sink(mode==0?0:16,new[]{"Manual","Remembered","Detected"}[mode]))
        using(var done=new ManualResetEventSlim())
        using(var pump=new System.Windows.Forms.Timer{Interval=12}) {
            string reason=null;
            var session=new MirrorSession(source,pipe?Console.Out:sink,delegate(string code){reason=code;done.Set();},saved,feed);
            bool published=mode!=0,stopping=false;
            long start=0,heartbeat=300;
            var clock=Stopwatch.StartNew();
            int status=0;
            pump.Tick+=delegate {
                if(done.IsSet){pump.Stop();Application.ExitThread();return;}
                if(stopping)return;
                Paint();
                long elapsed=clock.ElapsedMilliseconds;
                if(feed!=null && elapsed>=heartbeat){feed.Accept(next);heartbeat+=300;}
                if(!published)using(var image=session.Take()) {
                    if(image!=null) {
                        if(!Inspect(image,0,"Raw preview"))status=26;
                        published=session.Publish(Rectangle.Empty);
                    }
                }
                if(session.Sent && start==0)start=elapsed;
                if(elapsed>=10000 || sink.error!=0 || status!=0 || (start!=0 && elapsed-start>=(pipe?5000:3300))) {
                    stopping=true;session.Stop();
                }
            };
            Paint();session.Start();pump.Start();Application.Run();
            if(pipe)return reason=="cancelled" && session.Sent?0:27;
            if(status!=0)return status;
            if(reason!="cancelled") {Console.WriteLine("Unexpected stop "+reason);return 27;}
            return sink.Result();
        }
    }
    [STAThread] static int Main(string[] args) {
        bool pipe=args.Length==1 && args[0]=="--synthetic-pipe";
        if(!pipe && (args.Length!=1 || args[0]!="--synthetic"))return 64;
        if(!SetProcessDpiAwarenessContext(new IntPtr(-4)))return 65;
        panel=CreateWindowEx(0,"STATIC","Video test",unchecked((int)0x80000000),80,80,480,270,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
        if(panel==IntPtr.Zero)return 66;
        try {
            if(!SetWindowPos(panel,new IntPtr(1),0,0,0,0,0x253))return 67;
            Application.DoEvents();
            using(var lease=EdgeParking.TryPark(panel,Process.GetCurrentProcess().Id))
            using(artwork=new Bitmap(frame.Width,frame.Height,PixelFormat.Format32bppRgb)) {
                if(lease==null)return 68;
                DrawPattern();
                if(pipe) {
                    Console.SetOut(new StreamWriter(Console.OpenStandardOutput(),System.Text.Encoding.ASCII,65536){AutoFlush=true,NewLine="\n"});
                    return Test(2,true);
                }
                using(reference=(Bitmap)artwork.Clone()) {
                using(var ms=new MemoryStream()) {
                    artwork.Save(ms,ImageFormat.Jpeg);ms.Position=0;
                    using(var old=new Bitmap(ms))Inspect(old,0,"Default JPEG reference");
                }
                for(int mode=0;mode<3;mode++) {
                    int status=Test(mode);
                    if(status!=0){Console.WriteLine("Failed at "+status);return status;}
                }
                }
            }
            return 0;
        } finally {DestroyWindow(panel);}
    }
}
