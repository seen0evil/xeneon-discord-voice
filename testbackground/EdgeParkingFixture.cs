// Standalone geometry checks. Only --synthetic creates and moves test HWNDs.
// Accept no handles, no external apps and no capture APIs.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;
internal static class EdgeParkingFixture {
    [StructLayout(LayoutKind.Sequential)] struct Rect {public int l,t,r,b;}
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowEx(int ex,string cls,string title,
        int style,int x,int y,int w,int h,IntPtr owner,IntPtr menu,IntPtr instance,IntPtr args);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr z,int x,int y,int w,int height,int flags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect box);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
    [DllImport("dwmapi.dll")] static extern int DwmFlush();
    static Rectangle Read(IntPtr h) {
        Rect b;
        return GetWindowRect(h,out b)?Rectangle.FromLTRB(b.l,b.t,b.r,b.b):Rectangle.Empty;
    }
    static IntPtr Panel(int ex, Rectangle r) {
        IntPtr h=CreateWindowEx(ex,"STATIC","",unchecked((int)0x80000000),r.X,r.Y,r.Width,r.Height,
            IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
        if(h==IntPtr.Zero)throw new InvalidOperationException();
        if(!SetWindowPos(h,new IntPtr(1),0,0,0,0,0x53)){DestroyWindow(h);throw new InvalidOperationException();}
        return h;
    }
    static int Run() {
        IntPtr first=IntPtr.Zero,second=IntPtr.Zero;
        var source=new Rectangle(110,110,386,222);
        try {
            second=Panel(0x80,new Rectangle(90,90,450,260));
            first=Panel(0,source);
            Application.DoEvents();DwmFlush();
            int pid=Process.GetCurrentProcess().Id;
            if(!EdgeParking.Eligible(first,pid) || EdgeParking.Eligible(first,pid+1) ||
                EdgeParking.Eligible(second,pid) || Read(first)!=source)return 101;
            var edge=Array.Find(Screen.AllScreens,s=>!s.Primary && s.Bounds.Size==new Size(2560,720));
            if(edge==null)return 102;
            var target=new Rectangle(edge.Bounds.X+800,edge.Bounds.Y+90,960,540);
            using(var firstLease=EdgeParking.TryPark(first,pid)) {
                if(firstLease==null)return 103;
                if(Read(first)!=target)return 104;
                Console.WriteLine("Synthetic window parked at {0}",Read(first));
            }
            if(Read(first)!=source)return 105;
            using(var secondLease=EdgeParking.TryPark(first,pid)) {
                if(secondLease==null)return 106;
                target.Offset(20,0);
                if(!SetWindowPos(first,new IntPtr(1),target.X,target.Y,960,540,0x10))return 107;
            }
            if(Read(first)!=target)return 108;
            Console.WriteLine("Automatic restore and respect for a simulated user move passed.");
            return 0;
        } finally {
            if(first!=IntPtr.Zero)DestroyWindow(first);
            if(second!=IntPtr.Zero)DestroyWindow(second);
        }
    }
    [STAThread] static int Main(string[] args) {
        if(!SetProcessDpiAwarenessContext(new IntPtr(-4)))return 98;
        int code=EdgeParking.Test();
        if(code!=0)return code;
        bool ready=EdgeParking.Available();
        Console.WriteLine("Geometry tests passed. Unique extended EDGE target available: "+ready);
        if(!ready)return 99;
        if(args.Length==1 && args[0]=="--synthetic")return Run();
        return 0;
    }
}
