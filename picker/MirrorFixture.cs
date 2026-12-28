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
    protected override CreateParams CreateParams {
        get{var p=base.CreateParams;p.ExStyle|=0x08000080;return p;}
    }
    protected override bool ShowWithoutActivation{get{return true;}}
    protected override void OnPaint(PaintEventArgs e) {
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
    [STAThread] static int Main(string[] args) {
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
            return 0;
        }
    }
}
