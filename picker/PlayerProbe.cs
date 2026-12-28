// Windows UI Automation geometry only. No pixel, Name, Value, keyboard, mouse,
// clipboard, window-title or text APIs. A matched UI class is a heuristic.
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

[assembly: AssemblyVersion("0.5.0.0")]
[assembly: AssemblyFileVersion("0.5.0.0")]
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
    sealed class Startup {
        string previous;
        int attempts;
        bool ready;
        public string Next(string result) {
            if(ready)return result;
            ++attempts;
            if(result!="NONE" && result==previous){ready=true;return result;}
            previous=result;
            return attempts>=5?"NONE":null;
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
    static string Read(IntPtr h,int pid,AutomationElement root) {
        if(!PlayerWindows.RegularWindow(h,pid))return "NONE";
        var w=Area(h);
        if(w.IsEmpty||root==null||root.Current.ProcessId!=pid)return "NONE";
        var layout=new PlayerLayout();
        var cache=new CacheRequest();
        cache.TreeFilter=Automation.RawViewCondition;
        cache.TreeScope=TreeScope.Element;
        cache.Add(AutomationElement.ClassNameProperty);
        cache.Add(AutomationElement.BoundingRectangleProperty);
        using(cache.Activate()){
            var all=root.FindAll(TreeScope.Descendants,VisibleGroups);
            foreach(AutomationElement group in all)layout.Add(group.Cached.ClassName,group.Cached.BoundingRectangle);
        }
        if(!PlayerWindows.RegularWindow(h,pid)||Area(h)!=w)return "NONE";
        if(diagnose)Console.Write(layout.Summary()+" ");
        return layout.Match(w);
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
        var warm=new Startup();
        if(warm.Next("A")!=null||warm.Next("NONE")!=null||warm.Next("B")!=null||
            warm.Next("B")!="B"||warm.Next("NONE")!="NONE")return 31;
        warm=new Startup();
        for(int trial=0;trial<5;trial++)if(warm.Next("NONE")!=(trial==4?"NONE":null))return 32;
        return 0;
    }
    static void Emit(string data) {Console.WriteLine(data); Console.Out.Flush();}
    static void Run(string[] args) {
        bool diagnostic=args.Length==1 && args[0]=="--check";
        diagnose=diagnostic;
        bool follow=args.Length==2 && args[0]=="--follow";
        long handle=0;
        if(!diagnostic && (args.Length!=2 || (!follow && args[0]!="--window") ||
            !Int64.TryParse(args[1],NumberStyles.None,CultureInfo.InvariantCulture,out handle) ||handle<=0)) {Emit("NONE");return;}
        var sources=PlayerWindows.Candidates();
        if(diagnostic) {
            if(sources.Count!=1){Emit("NONE");return;}
            foreach(var key in sources.Keys)handle=key.ToInt64();
        }
        var h=new IntPtr(handle);
        int pid;
        if(!sources.TryGetValue(h,out pid)){Emit("NONE");return;}
        if(follow){
            var lifetime=new Thread(delegate(){
                try {using(var input=Console.OpenStandardInput())while(input.ReadByte()>=0){}}
                catch(Exception){} finally{Environment.Exit(0);}
            });
            lifetime.IsBackground=true;lifetime.Start();
        }
        var root=AutomationElement.FromHandle(h);
        var startup=new Startup();
        int count=0;
        do {
            var timer=Stopwatch.StartNew();
            string result=Read(h,pid,root);
            if(follow && timer.ElapsedMilliseconds>1250)result="NONE";
            if(follow)result=startup.Next(result);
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
