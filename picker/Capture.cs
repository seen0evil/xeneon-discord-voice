using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

// Never capture a display. Only a manual choice or an unambiguous match to
// a previously approved crop reaches Windows Graphics Capture on the MTA.
sealed partial class WindowSource {
    delegate bool EnumProc(IntPtr hwnd,IntPtr arg);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb,IntPtr arg);
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd,StringBuilder dst,int n);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,StringBuilder dst,int n);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd,out Bounds r);
    [StructLayout(LayoutKind.Sequential)] struct Bounds { public int l,t,r,b; }
    static readonly Regex Counts=new Regex(@"^\s*\(\d+\+?\)\s*",RegexOptions.CultureInvariant);
    public static string Normalize(string title) {return Counts.Replace(title,"").Trim();}
    public static bool Discord(string app) {
        return String.Equals(app,"Discord",StringComparison.OrdinalIgnoreCase)
            || String.Equals(app,"DiscordPTB",StringComparison.OrdinalIgnoreCase)
            || String.Equals(app,"DiscordCanary",StringComparison.OrdinalIgnoreCase);
    }
    public IntPtr Handle {get;private set;}
    public string Title {get;private set;}
    public string App {get;private set;}
    public int Pid {get;private set;}
    public bool Minimized {get{return IsIconic(Handle);}}
    public override string ToString(){return Title;}
    string windowClass, identity;
    uint thread;
    DateTime started;
    Size originalSize;
    int originalDpi;
    string Read(bool name) {
        var text=new StringBuilder(2048);
        int n=name?GetClassName(Handle,text,text.Capacity):GetWindowText(Handle,text,text.Capacity);
        return n<=0 || n>=text.Capacity-1 ? "" : text.ToString().Trim();
    }
    Size Dimensions() {
        Bounds r;
        return GetWindowRect(Handle,out r)?new Size(r.r-r.l,r.b-r.t):Size.Empty;
    }
    public static List<WindowSource> Find(bool verify=false) {
        var found=new List<WindowSource>();
        bool complete=EnumWindows(delegate(IntPtr hwnd,IntPtr unused){
            if(!IsWindowVisible(hwnd))return true;
            int pid;
            uint threadId=GetWindowThreadProcessId(hwnd,out pid);
            if(threadId==0 || pid<=0)return true;
            try {
                using(var p=Process.GetProcessById(pid)) {
                    string app=p.ProcessName;
                    if(!Discord(app))return true;
                    var row=new WindowSource{Handle=hwnd,Pid=pid,thread=threadId,App=app,started=p.StartTime};
                    row.Title=row.Read(false);
                    row.identity=Normalize(row.Title);
                    row.windowClass=row.Read(true);
                    if(row.identity.Length>0 && row.windowClass.Length>0) {
                        if(verify)row.VerifyForReuse(p);
                        found.Add(row);
                    }
                }
            } catch(ArgumentException){} catch(InvalidOperationException){} catch(System.ComponentModel.Win32Exception){}
            return true;
        },IntPtr.Zero);
        if(!complete)found.Clear();
        return found;
    }
    public string Check(Process process) {
        int pid;
        if(!IsWindow(Handle) || process.HasExited || !IsWindowVisible(Handle))return "closed";
        if(GetWindowThreadProcessId(Handle,out pid)!=thread || pid!=Pid || process.StartTime!=started
            || process.ProcessName!=App || Read(true)!=windowClass || Normalize(Read(false))!=identity)return "changed";
        if(Minimized)return "paused";
        Size size=Dimensions();
        if(size.Width<=0 || size.Height<=0)return "closed";
        int dpi=WindowDpi;
        if(originalSize.IsEmpty){originalSize=size;originalDpi=dpi;}
        return originalSize!=size || originalDpi!=dpi?"resized":null;
    }
    public void ResetSize(){originalSize=Size.Empty;}
    public Size InitialSize{get{return originalSize;}}
    public int InitialDpi{get{return originalDpi;}}
}

static class Frame {
    public static Rectangle Fit(Size bounds,Size image,bool enlarge) {
        if(bounds.Width<=0 || bounds.Height<=0 || image.Width<=0 || image.Height<=0)return Rectangle.Empty;
        double k=Math.Min((double)bounds.Width/image.Width,(double)bounds.Height/image.Height);
        if(!enlarge)k=Math.Min(1,k);
        int w=Math.Max(1,(int)Math.Round(image.Width*k)), h=Math.Max(1,(int)Math.Round(image.Height*k));
        return new Rectangle((bounds.Width-w)/2,(bounds.Height-h)/2,w,h);
    }
    public static Rectangle Crop(Rectangle fit,Size image,Point first,Point last) {
        var area=Rectangle.Intersect(fit,Rectangle.FromLTRB(Math.Min(first.X,last.X),Math.Min(first.Y,last.Y),
                      Math.Max(first.X,last.X),Math.Max(first.Y,last.Y)));
        if(area.Width<8 || area.Height<8 || fit.Width<=0 || fit.Height<=0)return Rectangle.Empty;
        // Round inward so an adjacent chat column never leaks into the crop.
        int l=(int)Math.Ceiling((area.Left-fit.Left)*(double)image.Width/fit.Width);
        int t=(int)Math.Ceiling((area.Top-fit.Top)*(double)image.Height/fit.Height);
        int r=(int)Math.Floor((area.Right-fit.Left)*(double)image.Width/fit.Width);
        int b=(int)Math.Floor((area.Bottom-fit.Top)*(double)image.Height/fit.Height);
        return r-l>=8 && b-t>=8?Rectangle.FromLTRB(l,t,r,b):Rectangle.Empty;
    }
    public static Bitmap Scale(Bitmap source,Rectangle crop,Size limit) {
        var size=Fit(limit,crop.Size,false).Size;
        var result=new Bitmap(size.Width,size.Height,PixelFormat.Format32bppRgb);
        try {
            using(var g=Graphics.FromImage(result))
            using(var attr=new ImageAttributes()) {
                g.CompositingMode=CompositingMode.SourceCopy;
                g.InterpolationMode=InterpolationMode.Bilinear;
                g.PixelOffsetMode=PixelOffsetMode.Half;
                attr.SetWrapMode(WrapMode.TileFlipXY);
                g.DrawImage(source,new Rectangle(Point.Empty,size),crop.X,crop.Y,crop.Width,crop.Height,GraphicsUnit.Pixel,attr);
            }
            return result;
        } catch {result.Dispose();throw;}
    }
    public static string Jpeg(Bitmap source,Rectangle crop) {
        using(var result=Scale(source,crop,new Size(960,540)))
        using(var buffer=new MemoryStream()) {
            result.Save(buffer,ImageFormat.Jpeg);
            return Convert.ToBase64String(buffer.GetBuffer(),0,(int)buffer.Length);
        }
    }
}

sealed partial class MirrorSession {
    [DllImport("StreamCapture.dll",ExactSpelling=true,CallingConvention=CallingConvention.Cdecl)]
    static extern IntPtr BeginCapture(IntPtr hwnd);
    [DllImport("StreamCapture.dll",ExactSpelling=true,CallingConvention=CallingConvention.Cdecl)]
    static extern int FrameSize(IntPtr ctx,out int width,out int height);
    [DllImport("StreamCapture.dll",ExactSpelling=true,CallingConvention=CallingConvention.Cdecl)]
    static extern int ReadFrame(IntPtr ctx,IntPtr dst,int stride,int width,int height);
    [DllImport("StreamCapture.dll",ExactSpelling=true,CallingConvention=CallingConvention.Cdecl)]
    static extern void EndCapture(IntPtr ctx);
    readonly WindowSource source;
    readonly TextWriter output;
    readonly Action<string> completed;
    readonly SavedArea reuse;
    readonly RegionFeed detection;
    readonly object gate=new object();
    readonly ManualResetEventSlim cancel=new ManualResetEventSlim(false);
    Bitmap next;
    Rectangle crop;
    volatile bool live, paused, sent;
    public bool Sent {get{return sent;}}
    public bool Paused {get{return paused;}}
    public Size SourceSize {get;private set;}
    public bool CanRemember {get{return source.Fingerprint!=null && source.InitialDpi>0;}}
    public MirrorSession(WindowSource selection,TextWriter pipe,Action<string> callback,SavedArea saved=null,RegionFeed player=null) {
        source=selection;output=pipe;completed=callback;reuse=saved;detection=player;
    }
    public void Start() {
        var thread=new Thread(Run){IsBackground=true,Name="Discord window preview"};
        thread.SetApartmentState(ApartmentState.MTA);
        thread.Start();
    }
    public bool Publish(Rectangle selection,AreaRequest request=null,bool remember=false,
                        Size beforePark=default(Size),int beforeDpi=0) {
        if(live || cancel.IsSet || reuse!=null || detection!=null || SourceSize.IsEmpty)return false;
        if(request!=null) {
            string value="clear";
            if(remember) {
                if(!CanRemember || !SavedArea.ValidCrop(SourceSize,selection))return false;
                value=new SavedArea(SourceSize,source.InitialSize,source.InitialDpi,selection,source.Fingerprint,
                                    beforePark,beforeDpi).Seal(request.Entropy);
                if(value==null)return false;
            }
            output.WriteLine("AREA "+value);
        }
        crop=selection.IsEmpty?new Rectangle(Point.Empty,SourceSize):selection;
        live=true;
        return true;
    }
    public void Stop(){cancel.Set();}
    public Bitmap Take() {
        lock(gate){var item=next;next=null;return item;}
    }
    void Put(Bitmap item) {
        lock(gate){if(next!=null)next.Dispose();next=item;}
    }
    void Run() {
        string reason="failed";
        try {
            using(var p=Process.GetProcessById(source.Pid)) {
                source.ResetSize();
                string state=source.Check(p);
                if(state!=null)reason=state=="paused"?"unavailable":state;
                else if(cancel.IsSet)reason="cancelled";
                else if(detection!=null && (detection.Current==null || source.Fingerprint==null))reason="notfound";
                else reason=detection==null?Capture(p):Follow(p);
            }
        } catch(ArgumentException){reason="closed";}
          catch(DllNotFoundException){reason="unavailable";}
          catch(EntryPointNotFoundException){reason="unavailable";}
          catch(BadImageFormatException){reason="unavailable";}
          catch(Exception){reason="failed";}
        Interlocked.CompareExchange(ref publishing,null,this);
        Put(null);
        completed(reason);
    }
    string Capture(Process process) {
        IntPtr ctx=BeginCapture(source.Handle);
        if(ctx==IntPtr.Zero)return "unavailable";
        try {
            int w,h;
            if(FrameSize(ctx,out w,out h)!=1 || w<=0 || h<=0 || (long)w*h>40000000L)return "unavailable";
            SourceSize=new Size(w,h);
            if(reuse!=null) {
                if(!reuse.Matches(source.Fingerprint,source.InitialSize,source.InitialDpi,SourceSize))return "resized";
                crop=reuse.Crop;
                live=true;
            }
            if(detection!=null) {
                var found=detection.Current;
                if(found==null || found.Frame!=SourceSize)return sent?"waiting":"notfound";
                segment=found.Segment;
                live=true;
            }
            var full=new Rectangle(0,0,w,h);
            using(var raw=new Bitmap(w,h,PixelFormat.Format32bppRgb)) {
                var clock=Stopwatch.StartNew();
                long due=0,firstDeadline=10000;
                long layout=0;
                var confirmed=detection==null?null:new ConfirmedFrames();
                bool gotFrame=false,streaming=false;
                while(!cancel.IsSet) {
                    if(cancel.Wait((int)Math.Max(0,due-clock.ElapsedMilliseconds)))break;
                    due=clock.ElapsedMilliseconds+85;
                    string state=source.Check(process);
                    if(state=="paused") {
                        if(detection!=null)return "paused";
                        if(reuse!=null && !sent)return "unavailable";
                        if(!paused && live)output.WriteLine("PAUSED");
                        paused=true;
                        ServiceCommand(process,state,false);
                        firstDeadline=clock.ElapsedMilliseconds+10000;
                        continue;
                    }
                    if(state!=null)return state;
                    if(ServiceCommand(process,state,true))continue;
                    PlayerRegion location=null;
                    if(detection!=null) {
                        location=detection.Current;
                        if(location==null || location.Frame!=SourceSize || location.Segment!=segment)return "waiting";
                        if(location.Layout!=layout) {
                            layout=location.Layout;streaming=false;crop=location.Crop;
                        }
                        // One frame per tick at most. New video stays buffered
                        // until a second reading confirms the same crop.
                        string ready=confirmed.Take(location);
                        if(ready!=null && !cancel.IsSet) {
                            var check=detection.Current;
                            if(check==null || check.Segment!=segment)return "waiting";
                            if(check.Layout==layout) {
                                OutputFrame(ready);
                                due=clock.ElapsedMilliseconds+85;
                            }
                        }
                        if(!sent && clock.ElapsedMilliseconds>=10000)return "notfound";
                    }
                    bool publish=live;
                    int result;
                    var bits=raw.LockBits(full,ImageLockMode.WriteOnly,PixelFormat.Format32bppRgb);
                    try {
                        if(bits.Stride<=0)return "failed";
                        result=ReadFrame(ctx,bits.Scan0,bits.Stride,w,h);
                    } finally {raw.UnlockBits(bits);}
                    if(source.Minimized){if(detection!=null)return "paused";continue;}
                    if(result==-2)return "resized";
                    if(result<0)return "closed";
                    // Drop pooled frames on approval and on resume. Only a new
                    // frame, captured after the transition, may reach stdout.
                    if(publish && (!streaming || paused)) {
                        streaming=true;paused=false;gotFrame=false;
                        firstDeadline=clock.ElapsedMilliseconds+10000;
                        continue;
                    }
                    if(result==0) {
                        if((!gotFrame || paused) && clock.ElapsedMilliseconds>=firstDeadline)return "unavailable";
                        continue;
                    }
                    gotFrame=true;
                    paused=false;
                    if(publish) {
                        string jpg=Frame.Jpeg(raw,crop);
                        state=source.Check(process);
                        if(state=="paused"){if(detection!=null)return "paused";continue;}
                        if(state!=null)return state;
                        if(detection!=null) {
                            var check=detection.Current;
                            if(check==null || check.Segment!=segment)return "waiting";
                            if(check.Layout==location.Layout)confirmed.Store(check,jpg);
                        } else {
                            if(!cancel.IsSet)OutputFrame(jpg);
                            due=clock.ElapsedMilliseconds+85;
                        }
                    } else {
                        Put(Frame.Scale(raw,full,new Size(960,540)));
                    }
                }
            }
            return "cancelled";
        } finally {EndCapture(ctx);}
    }
}
