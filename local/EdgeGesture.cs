// Native page turns use one fixed horizontal drag inside iCUE's top margin.
// No window handles, coordinates or timing come from the widget.
using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

internal static class EdgeGesture {
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point p);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr win,uint flag);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr win,out int pid);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr win,out Rect r);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr win);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr win);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr win);
    [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr win);
    [DllImport("user32.dll")] static extern IntPtr GetThreadDpiAwarenessContext();
    [DllImport("user32.dll")] static extern bool AreDpiAwarenessContextsEqual(IntPtr a,IntPtr b);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd,int attribute,out int cloaked,int bytes);
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int l,t,r,b; }
    static bool Covers(IntPtr root,Rectangle edge,int owner) {
        Rect r;int cloaked,pid;
        return GetWindowThreadProcessId(root,out pid)!=0 && pid==owner && GetAncestor(root,2)==root &&
            GetWindowRect(root,out r) && Rectangle.FromLTRB(r.l,r.t,r.r,r.b)==edge &&
            IsWindowVisible(root) && IsWindowEnabled(root) && !IsIconic(root) && !IsHungAppWindow(root) &&
            DwmGetWindowAttribute(root,14,out cloaked,4)==0 && cloaked==0;
    }

    // Win32 POINTER_INFO and POINTER_TOUCH_INFO, including the unused fields for ABI alignment.
    [StructLayout(LayoutKind.Sequential)] struct Pointer {
        public uint type,id,frame,flags;
        public IntPtr device,target;
        public Point position,himetric,raw,himetricRaw;
        public uint time,history;
        public int data;
        public uint keys;
        public ulong performance;
        public uint change;
    }
    [StructLayout(LayoutKind.Sequential)] struct Touch {
        public Pointer pointer;
        public uint flags,mask;
        public Rect contact,raw;
        public uint orientation,pressure;
    }
    [DllImport("user32.dll",SetLastError=true)] static extern bool InitializeTouchInjection(uint count,uint feedback);
    [DllImport("user32.dll",SetLastError=true)] static extern bool InjectTouchInput(uint count,ref Touch touch);
    const uint InRangeAndContact=0x6, Down=0x10000|InRangeAndContact, Update=0x20000|InRangeAndContact;
    const uint Up=0x40000, Cancel=0x8000, TouchType=2, AreaOrientationPressure=7;
    static bool Frame(Point p,uint flags) {
        var touch=new Touch{pointer=new Pointer{type=TouchType,id=0,flags=flags,position=p},
            mask=AreaOrientationPressure,orientation=90,pressure=512,contact=new Rect{l=p.X-2,t=p.Y-2,r=p.X+2,b=p.Y+2}};
        for(int i=0;i<3;i++){
            if(InjectTouchInput(1,ref touch))return true;
            int error=Marshal.GetLastWin32Error();
            if(error!=21 || i==2)return false; // Retry only ERROR_NOT_READY, on the same frame.
            Thread.Sleep(2);
        }
        return false;
    }

    const int Steps=16, StepPixels=60, MarginY=6;
    // Native iCUE moves the previous page into view when dragged to the right.
    static bool Rightward(string direction) {return direction=="previous";}
    static Point Position(Rectangle bounds,bool right,int i) {
        int offset=(i-Steps/2)*StepPixels;
        return new Point(bounds.Left+1280+(right?offset:-offset),bounds.Top+MarginY);
    }
    static bool Drag(Rectangle bounds,bool right,Func<Point,bool> ready,Func<Point,uint,bool> send,Action delay) {
        var last=Position(bounds,right,0);
        if(!ready(last) || !send(last,Down))return false;
        bool released=false;
        try {
            for(int i=1;i<=Steps;i++) {
                delay();
                var p=Position(bounds,right,i);
                if(!ready(p) || !send(p,Update))return false;
                last=p;
            }
            delay();
            released=ready(last) && send(last,Up);
            return released;
        } finally {
            // Windows requires UP at the last accepted coordinates, even on cancellation.
            if(!released)send(last,Cancel|Up);
        }
    }

    static bool initialized;
    internal static bool TrySwipe(string direction,Func<bool> active) {
        if(direction!="previous" && direction!="next")return false;
        if(!AreDpiAwarenessContextsEqual(GetThreadDpiAwarenessContext(),new IntPtr(-4)))return false;
        var edge=EdgeDisplay.Bounds();
        if(edge.Size!=new Size(2560,720))return false;
        bool right=Rightward(direction);
        var surface=WindowFromPoint(Position(edge,right,0));
        int pid;
        if(surface==IntPtr.Zero || GetWindowThreadProcessId(surface,out pid)==0 || !Covers(surface,edge,pid))return false;
        using(var app=Process.GetProcessById(pid))
        using(var self=Process.GetCurrentProcess()) {
            string cue=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
                "Corsair","Corsair iCUE5 Software","iCUE.exe");
            if(app.SessionId!=self.SessionId || !String.Equals(app.MainModule.FileName,cue,StringComparison.OrdinalIgnoreCase))
                return false;
            var start=Position(edge,true,0);
            int end=Position(edge,true,Steps).X;
            for(int x=start.X;x<=end;x+=4)
                if(WindowFromPoint(new Point(x,start.Y))!=surface)return false;
            if(!initialized)initialized=InitializeTouchInjection(1,3); // One contact, no visual feedback.
            if(!initialized || EdgeDisplay.Bounds()!=edge)return false;
            var timer=Stopwatch.StartNew();
            return Drag(edge,right,p=>active() && timer.ElapsedMilliseconds<600 && !app.HasExited &&
                Covers(surface,edge,pid) && WindowFromPoint(p)==surface,Frame,()=>Thread.Sleep(11));
        }
    }
    internal static bool SelfTest() {
        if(Marshal.SizeOf(typeof(Touch))!=(IntPtr.Size==8?144:136) ||
           !Rightward("previous") || Rightward("next") || TrySwipe("other",()=>true))return false;
        var edge=new Rectangle(-2560,-720,2560,720);
        foreach(bool right in new[]{true,false}) {
            int n=0;
            Point last=Point.Empty;
            if(!Drag(edge,right,p=>true,delegate(Point p,uint flags){
                if(p.Y!=edge.Top+6 || p.X<edge.Left+800 || p.X>edge.Left+1760)return false;
                if(n==0 && (flags!=Down || p.X!=edge.Left+(right?800:1760)))return false;
                if(n>0 && n<=Steps && (flags!=Update || p.X-last.X!=(right?60:-60)))return false;
                if(n>Steps && (p!=last || flags!=Up))return false;
                n++;last=p;return true;
            },delegate{}) || n!=Steps+2)return false;
            n=0;bool cancelled=false;
            if(Drag(edge,right,p=>n<3,delegate(Point p,uint flags){
                if(n==3)cancelled=p==last && flags==(Cancel|Up);
                n++;last=p;return true;
            },delegate{}) || n!=4 || !cancelled)return false;
            n=0;cancelled=false;
            if(Drag(edge,right,p=>true,delegate(Point p,uint flags){
                if(++n==3)return false; // A rejected UPDATE does not move the contact.
                if(n==4)cancelled=p==last && flags==(Cancel|Up);
                last=p;return true;
            },delegate{}) || n!=4 || !cancelled)return false;
            n=0;
            if(Drag(edge,right,p=>false,(p,f)=>++n>0,delegate{}) || n!=0)return false;
        }
        return true;
    }
}
