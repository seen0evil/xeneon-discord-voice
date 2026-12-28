// For a Discord source the picker has already verified and the user has opted
// to place on the EDGE. This class never searches windows or reads their titles.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal sealed class EdgeParking : IDisposable {
    const int Width=960, Height=540;
    const int NoActivate=0x10, NoOwnerZOrder=0x200;
    static readonly IntPtr Bottom=new IntPtr(1);
    [StructLayout(LayoutKind.Sequential)] struct Rect {public int left,top,right,bottom;}
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd,out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsHungAppWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr hwnd,uint flag);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr hwnd,uint flag);
    [DllImport("user32.dll",EntryPoint="GetWindowLongW")] static extern int GetWindowLong(IntPtr hwnd,int index);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd,StringBuilder text,int length);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd,out Rect rect);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd,IntPtr after,int x,int y,int w,int h,int flags);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd,int attribute,out int cloaked,int bytes);

    static Rectangle Center(Rectangle edge) {
        if(edge.IsEmpty)return Rectangle.Empty;
        return new Rectangle(edge.Left+(edge.Width-Width)/2,edge.Top+(edge.Height-Height)/2,Width,Height);
    }
    static Rectangle Destination() {
        return Center(EdgeDisplay.Bounds());
    }
    internal static bool Available() {
        try { return !Destination().IsEmpty; } catch(Exception) { return false; }
    }
    static bool StyleOK(int style,int exStyle) {
        const int Child=0x40000000, Disabled=0x08000000, Visible=0x10000000;
        const int Topmost=0x08, ToolWindow=0x80, NoActivateStyle=0x08000000;
        return (style&(Visible|Disabled|Child))==Visible &&
               (exStyle&(Topmost|ToolWindow|NoActivateStyle))==0;
    }
    internal static bool Eligible(IntPtr hwnd,int pid) {
        try {
            int actual,cloaked;
            return hwnd!=IntPtr.Zero && pid>0 && GetWindowThreadProcessId(hwnd,out actual)!=0 &&
                actual==pid && GetAncestor(hwnd,2)==hwnd && GetWindow(hwnd,4)==IntPtr.Zero &&
                IsWindowVisible(hwnd) && IsWindowEnabled(hwnd) && !IsIconic(hwnd) && !IsZoomed(hwnd) &&
                !IsHungAppWindow(hwnd) && StyleOK(GetWindowLong(hwnd,-16),GetWindowLong(hwnd,-20)) &&
                DwmGetWindowAttribute(hwnd,14,out cloaked,4)==0 && cloaked==0;
        } catch(Exception) { return false; }
    }
    readonly IntPtr hwnd;
    readonly int pid;
    readonly uint thread;
    readonly long started;
    readonly string windowClass;
    readonly Rectangle previous, parked;
    bool disposed;
    EdgeParking(IntPtr h,int processId,Rectangle dest) {
        hwnd=h;pid=processId;parked=dest;
        int actual;
        thread=GetWindowThreadProcessId(hwnd,out actual);
        using(var p=Process.GetProcessById(pid))started=p.StartTime.ToFileTimeUtc();
        windowClass=Class();
        previous=Bounds();
        if(thread==0 || actual!=pid || windowClass==null || previous.IsEmpty)
            throw new InvalidOperationException();
    }
    string Class() {
        var name=new StringBuilder(256);
        return GetClassName(hwnd,name,name.Capacity)>0?name.ToString():null;
    }
    bool SameWindow() {
        int actual;
        if(!Eligible(hwnd,pid) || GetWindowThreadProcessId(hwnd,out actual)!=thread || actual!=pid ||
           Class()!=windowClass)return false;
        using(var process=Process.GetProcessById(pid))
            return !process.HasExited && process.StartTime.ToFileTimeUtc()==started;
    }
    Rectangle Bounds() {
        Rect rect;
        if(!GetWindowRect(hwnd,out rect) || rect.right<=rect.left || rect.bottom<=rect.top)return Rectangle.Empty;
        return Rectangle.FromLTRB(rect.left,rect.top,rect.right,rect.bottom);
    }
    bool Place(Rectangle area) {
        // Crossing DPI boundaries may make the app resize itself in response
        // to WM_DPICHANGED. Retry once, without activating any window.
        for(int i=0;i<2;++i) {
            if(!SameWindow() || !SetWindowPos(hwnd,Bottom,area.X,area.Y,area.Width,area.Height,
                                             NoActivate|NoOwnerZOrder))return false;
            Thread.Sleep(75);
            if(SameWindow() && Bounds()==area) {
                Thread.Sleep(35);
                if(SameWindow() && Bounds()==area)return true;
            }
        }
        return false;
    }
    void Restore(bool rollback) {
        try {
            if(!SameWindow())return;
            var now=Bounds();
            if(now.IsEmpty || now==previous || (!rollback && now!=parked))return;
            // Do not return a window to a disconnected monitor.
            if(!Array.Exists(Screen.AllScreens,s=>s.Bounds.IntersectsWith(previous)))return;
            Place(previous);
        } catch(Exception) { /* Window or desktop may have disappeared. */ }
    }
    internal static EdgeParking TryPark(IntPtr hwnd,int pid) {
        EdgeParking lease=null;
        try {
            if(!Eligible(hwnd,pid))return null;
            var target=Destination();
            if(target.IsEmpty)return null;
            lease=new EdgeParking(hwnd,pid,target);
            if(lease.Place(target) && Destination()==target && lease.SameWindow() && lease.Bounds()==target)
                return lease;
        } catch(Exception) { /* Try to undo a partial move below. */ }
        if(lease!=null)lease.Restore(true);
        return null;
    }
    public void Dispose() {
        if(disposed)return;
        disposed=true;
        Restore(false);
    }
    internal static int Test() {
        int result=EdgeDisplay.Test();
        if(result!=0)return result;
        if(Center(new Rectangle(3840,0,2560,720))!=new Rectangle(4640,90,Width,Height) ||
           Center(new Rectangle(-2560,-720,2560,720))!=new Rectangle(-1760,-630,Width,Height) ||
           !Center(Rectangle.Empty).IsEmpty)return 150;
        if(!StyleOK(0x10000000,0) || StyleOK(0x50000000,0) || StyleOK(0x18000000,0) ||
            StyleOK(0x10000000,8) || StyleOK(0x10000000,128) || StyleOK(0x10000000,0x08000000))return 148;
        return 0;
    }
}
