// Windows UI Automation geometry only. Detached-player buttons use native
// equality filters on fixed labels. No names, text, titles or pixels returned.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;
using System.Windows.Automation;
using System.Reflection;

[assembly: AssemblyVersion("0.7.4.0")]
[assembly: AssemblyFileVersion("0.7.4.0")]
[assembly: AssemblyTitle("Discord Voice · Stream area detection")]

internal sealed class PlayerLayout {
    public string Summary() {
        return "primary="+focused.Count+" frame="+frames.Count+" layer="+controls.Count+" badge="+quality.Count+" containers="+containers.Count;
    }
    readonly List<Rect> frames=new List<Rect>(), focused=new List<Rect>(), containers=new List<Rect>(),
        quality=new List<Rect>(), controls=new List<Rect>();
    static bool Has(string text,string term) {return text.IndexOf(term,StringComparison.OrdinalIgnoreCase)>=0;}
    public void Add(string role,Rect r) {
        if(String.IsNullOrEmpty(role)||r.IsEmpty||r.Width<1||r.Height<1||Double.IsInfinity(r.Width+r.Height))return;
        if(Has(role,"streamQuality")&&Has(role,"qualityIndicator"))quality.Add(r);
        if(Has(role,"videoControls"))controls.Add(r);
        if(Has(role,"videoFrame"))frames.Add(r);
        if(Has(role,"focusedVideo"))focused.Add(r);
        if(Has(role,"videoContainer"))containers.Add(r);
    }
    static bool Near(Rect a,Rect b) {
        return Math.Abs(a.Left-b.Left)<=2&&Math.Abs(a.Top-b.Top)<=2&&
               Math.Abs(a.Right-b.Right)<=2&&Math.Abs(a.Bottom-b.Bottom)<=2;
    }
    static bool Within(Rect outer,Rect inner){
        outer.Inflate(2,2);return outer.Contains(inner);
    }
    public string Match(Rect window) {
        if(window.IsEmpty || window.Width<220 || window.Height<124 || window.Width>16384 || window.Height>16384 ||
            frames.Count!=1 || focused.Count!=1 || quality.Count!=1 || controls.Count!=1)return "NONE";
        var player=frames[0];var layer=controls[0];var badge=quality[0];
        if(!Near(player,focused[0])||!containers.Exists(r=>Near(player,r))||
            !Within(window,layer)||!Within(layer,player)||!Within(layer,badge)||
            badge.Width<8||badge.Height<4||badge.Height>layer.Height/3 ||
            player.Width<layer.Width*.33 || player.Height<layer.Height*.20 ||
            player.Width*player.Height>window.Width*window.Height*.98)return "NONE";
        foreach(var other in containers) if(!Near(other,player)&&other.Width*other.Height>player.Width*player.Height*.60)return "NONE";
        // Only crop inside the confirmed overlap. Trim two edge pixels to avoid
        // fractional scaling and tile outlines being included in the preview.
        var clipped=Rect.Intersect(player,focused[0]);
        int x=(int)Math.Ceiling(clipped.Left-window.Left)+2, y=(int)Math.Ceiling(clipped.Top-window.Top)+2;
        int w=(int)Math.Floor(clipped.Right-window.Left)-2-x, h=(int)Math.Floor(clipped.Bottom-window.Top)-2-y;
        if(w<220||h<124||x<0||y<0||x+w>window.Width||y+h>window.Height)return "NONE";
        return String.Format(CultureInfo.InvariantCulture,"FOUND {0} {1} {2} {3} {4} {5}",x,y,w,h,(int)window.Width,(int)window.Height);
    }
}

internal static class PlayerProbe {
    static bool diagnose;
    // Discord can be between layouts on the first accessibility read.
    // Require two equal readings before starting capture. After this first
    // agreement, any loss is immediately reported to the frame buffer.
    sealed class Tracking {
        string previous,confirmed;
        int attempts;
        long uncertainSince=-1,minimizedSince=-1;
        bool started;
        public string Next(string result,long now) {
            if(!started && ++attempts>7)return "NONE";
            if(result=="MINIMIZED"){
                if(!started)return "NONE";
                previous=confirmed=null;
                if(minimizedSince<0)minimizedSince=now;
                uncertainSince=-1;
                return now-minimizedSince>=120000?"NONE":"MINIMIZED";
            }
            if(minimizedSince>=0 && now-minimizedSince>=120000)return "NONE";
            minimizedSince=-1;
            if(uncertainSince>=0 && now-uncertainSince>=7000)return "NONE";
            if(result!="NONE" && (result==confirmed || result==previous)){
                started=true;
                previous=confirmed=result;
                uncertainSince=-1;
                return result;
            }
            // The very first miss invalidates the active crop. Never reuse it
            // until two new positive observations agree on the same location.
            confirmed=null;
            previous=result;
            if(!started)return attempts>=7?"NONE":null;
            if(uncertainSince<0)uncertainSince=now;
            return "LOST";
        }
    }
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [StructLayout(LayoutKind.Sequential)] struct Bounds {public int left,top,right,bottom;}
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h,int attr,out Bounds rect,int size);
    static Rect Area(IntPtr hwnd) {
        Bounds b;
        if(DwmGetWindowAttribute(hwnd,9,out b,16)!=0 || b.right<=b.left || b.bottom<=b.top)return Rect.Empty;
        return new Rect(b.left,b.top,b.right-b.left,b.bottom-b.top);
    }
    static readonly Condition VisibleGroups=new AndCondition(
        new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Group),
        new PropertyCondition(AutomationElement.IsOffscreenProperty,false));
    static string Read(IntPtr h,int pid,AutomationElement root,bool popout) {
        if(!PlayerWindows.RegularWindow(h,pid))return "NONE";
        var w=Area(h);
        if(w.IsEmpty||root==null||root.Current.ProcessId!=pid)return "NONE";
        var layout=new PlayerLayout();
        var detached=popout?new PlayerPopout():null;
        var cache=new CacheRequest();
        cache.TreeFilter=Automation.RawViewCondition;
        cache.TreeScope=TreeScope.Element;
        cache.AutomationElementMode=AutomationElementMode.None;
        cache.Add(AutomationElement.ClassNameProperty);
        cache.Add(AutomationElement.BoundingRectangleProperty);
        using(cache.Activate()){
            var all=root.FindAll(TreeScope.Descendants,VisibleGroups);
            foreach(AutomationElement group in all){
                if(popout)detached.Group(group.Cached.ClassName,group.Cached.BoundingRectangle);
                else layout.Add(group.Cached.ClassName,group.Cached.BoundingRectangle);
            }
        }
        string match=popout?detached.Match(root,w):layout.Match(w);
        if(!PlayerWindows.RegularWindow(h,pid)||Area(h)!=w)return "NONE";
        if(diagnose)Console.Write(layout.Summary()+" ");
        return match;
    }
    static int SelfTest() {
        var window=new Rect(-2048,160,1787,1361);
        var r=new Rect(-1484,428,1222,691);
        var layer=new Rect(-1484,208,1222,1311);
        for(int i=0;i<12;i++){
            var m=new PlayerLayout();
            if(i!=1)m.Add("streamQualityIndicatorButton_01",new Rect(-583,232,237,25));
            if(i!=2)m.Add("videoFrame_hash",r);
            if(i!=3)m.Add("focusedVideo_123 wrapper",r);
            if(i!=4)m.Add("videoContainer_cc",r);
            if(i!=5)m.Add("videoControls_001",layer);
            m.Add("streamPreview",new Rect(-1172,1130,293,169));
            m.Add("videoTileBackgroundImage",new Rect(-867,1130,293,169));
            if(i==6)m.Add("videoFrame_hash",new Rect(30,0,350,260));
            if(i==7)m.Add("focusedVideo",r);
            if(i==8)m.Add("streamQualityIndicator",r);
            if(i==9)m.Add("videoContainer",window);
            if(i==10)m.Add("videoControls",window);
            string expected=i==0?"FOUND 566 270 1218 687 1787 1361":"NONE";
            if(m.Match(i==11?new Rect(0,0,640,480):window)!=expected)return 10+i;
        }
        var resized=new PlayerLayout();
        Rect second=new Rect(565,228,2656,1499);
        resized.Add("videoFrame",second);resized.Add("focusedVideo",second);
        resized.Add("videoContainer",second);resized.Add("streamQualityIndicator",new Rect(2900,60,237,25));
        resized.Add("videoControls",new Rect(565,48,2656,2039));
        if(resized.Match(new Rect(0,0,3221,2088))!="FOUND 567 230 2652 1495 3221 2088")return 30;
        var warm=new Tracking();
        if(warm.Next("A",0)!=null||warm.Next("NONE",300)!=null||warm.Next("B",600)!=null||
            warm.Next("B",900)!="B"||warm.Next("NONE",1200)!="LOST"||
            warm.Next("B",1500)!="LOST"||warm.Next("B",1800)!="B")return 31;
        if(warm.Next("C",2100)!="LOST"||warm.Next("C",2400)!="C"||
            warm.Next("MINIMIZED",2700)!="MINIMIZED"||warm.Next("MINIMIZED",121000)!="MINIMIZED"||
            warm.Next("C",121300)!="LOST"||warm.Next("C",121600)!="C")return 32;
        if(warm.Next("NONE",122000)!="LOST"||warm.Next("C",128800)!="LOST"||
            warm.Next("C",129000)!="NONE")return 33;
        warm=new Tracking();
        for(int trial=0;trial<7;trial++)if(warm.Next("NONE",trial*300)!=(trial==6?"NONE":null))return 34;
        warm=new Tracking();
        warm.Next("A",0);warm.Next("A",300);
        if(warm.Next("MINIMIZED",900)!="MINIMIZED"||warm.Next("MINIMIZED",120900)!="NONE")return 35;
        return PlayerPopout.Test();
    }
    static void Emit(string data) {Console.WriteLine(data); Console.Out.Flush();}
    static void Run(string[] args) {
        bool diagnostic=args.Length==1 && args[0]=="--check";
        diagnose=diagnostic;
        bool popout=args.Length==2 && (args[0]=="--popout"||args[0]=="--follow-popout");
        bool follow=args.Length==2 && (args[0]=="--follow"||args[0]=="--follow-popout");
        long handle=0;
        if(!diagnostic && (args.Length!=2 || (!follow && !popout && args[0]!="--window") ||
            !Int64.TryParse(args[1],NumberStyles.None,CultureInfo.InvariantCulture,out handle) ||handle<=0)) {Emit("NONE");return;}
        var sources=PlayerWindows.Candidates();
        if(diagnostic) {
            if(sources.Count!=1){Emit("NONE");return;}
            foreach(var key in sources.Keys)handle=key.ToInt64();
        }
        var h=new IntPtr(handle);
        int pid;
        if(!sources.TryGetValue(h,out pid)){Emit("NONE");return;}
        // Require an independent Discord window for selection and again at
        // follow startup. The main window may later disappear into the tray.
        // Continue to verify this exact source and its video controls each tick.
        if(popout&&!PlayerWindows.HasSibling(h,pid)){Emit("NONE");return;}
        if(follow){
            var lifetime=new Thread(delegate(){
                try {using(var input=Console.OpenStandardInput())while(input.ReadByte()>=0){}}
                catch(Exception){} finally{Environment.Exit(0);}
            });
            lifetime.IsBackground=true;lifetime.Start();
        }
        AutomationElement root=null;
        var tracking=new Tracking();
        var elapsed=Stopwatch.StartNew();
        int count=0;
        do {
            var timer=Stopwatch.StartNew();
            if(!PlayerWindows.SameWindow(h,pid)){Emit("NONE");return;}
            string result="NONE";
            if(follow && PlayerWindows.IsIconic(h)) {
                root=null;result="MINIMIZED";
            } else {
                try {
                    if(root==null)root=AutomationElement.FromHandle(h);
                    result=Read(h,pid,root,popout);
                }catch(ElementNotAvailableException){}catch(COMException){}catch(InvalidOperationException){}
                if(follow && timer.ElapsedMilliseconds>1250)result="NONE";
                if(result=="NONE")root=null;
            }
            if(follow)result=tracking.Next(result,elapsed.ElapsedMilliseconds);
            if(result!=null)Emit(result);
            if(diagnostic){if(++count>=8)return;}
            else if(result=="NONE"||!follow)return;
            Thread.Sleep((int)Math.Max(20,300-timer.ElapsedMilliseconds));
        }while(true);
    }
    [MTAThread] static int Main(string[] args) {
        if(args.Length==1&&args[0]=="--self-test")return SelfTest();
        try {
            if(!SetProcessDpiAwarenessContext(new IntPtr(-4))){Emit("NONE");return 0;}
            Run(args);
        } catch(Exception){try{Emit("NONE");}catch(Exception){}}
        return 0;
    }
}
