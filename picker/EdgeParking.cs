// For a Discord source the picker has already verified and the user has opted
// to place on the EDGE. This class never searches windows or reads their titles.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal sealed class EdgeParking : IDisposable {
    const int Width=960, Height=540;
    const uint ActivePaths=2;
    const int PathBytes=72, ModeBytes=64;
    const int NoActivate=0x10, NoOwnerZOrder=0x200;
    static readonly IntPtr Bottom=new IntPtr(1);
    [StructLayout(LayoutKind.Sequential)] struct Rect {public int left,top,right,bottom;}
    [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags,out uint paths,out uint modes);
    [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags,ref uint count,[Out]byte[] paths,
        ref uint modesCount,[Out]byte[] modes,IntPtr topology);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo([In,Out]byte[] request);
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

    sealed class Display {
        internal string name, source;
        internal Rectangle bounds;
        internal bool primary;
    }
    // DISPLAYCONFIG_DEVICE_INFO_HEADER = type, size, adapter LUID, identifier.
    // Query only source GDI name and target friendly name. Never persist IDs.
    static string Name(byte[] paths,int offset,bool target) {
        var buffer=new byte[target?420:84];
        buffer[0]=(byte)(target?2:1);
        Buffer.BlockCopy(BitConverter.GetBytes(buffer.Length),0,buffer,4,4);
        Buffer.BlockCopy(paths,offset,buffer,8,12);
        if(DisplayConfigGetDeviceInfo(buffer)!=0)return null;
        return Encoding.Unicode.GetString(buffer,target?36:20,target?128:64).TrimEnd('\0').Trim();
    }
    static Rectangle Choose(List<Display> paths) {
        Display edge=null;
        foreach(var path in paths) {
            if(!String.Equals(path.name,"XENEON EDGE",StringComparison.OrdinalIgnoreCase) &&
               !String.Equals(path.name,"CORSAIR XENEON EDGE",StringComparison.OrdinalIgnoreCase))continue;
            if(edge!=null)return Rectangle.Empty;
            edge=path;
        }
        if(edge==null || edge.primary || String.IsNullOrEmpty(edge.source) ||
            edge.bounds.Size!=new Size(2560,720))return Rectangle.Empty;
        // A mirrored path can share an adapter source or a desktop rectangle.
        foreach(var path in paths)
            if(path!=edge && (String.Equals(path.source,edge.source,StringComparison.OrdinalIgnoreCase) ||
                edge.bounds.IntersectsWith(path.bounds)))return Rectangle.Empty;
        return new Rectangle(edge.bounds.Left+(edge.bounds.Width-Width)/2,
            edge.bounds.Top+(edge.bounds.Height-Height)/2,Width,Height);
    }
    static Rectangle Destination() {
        // The picker is per-monitor DPI aware. Compare physical source mode
        // coordinates with WinForms, and fail closed if topology changed.
        for(int retry=0;retry<3;retry++) {
            uint np,nm;
            if(GetDisplayConfigBufferSizes(ActivePaths,out np,out nm)!=0 || np==0 || np>1024 || nm==0 || nm>4096)
                return Rectangle.Empty;
            var paths=new byte[np*PathBytes];
            var modes=new byte[nm*ModeBytes];
            int code=QueryDisplayConfig(ActivePaths,ref np,paths,ref nm,modes,IntPtr.Zero);
            if(code==122)continue; // ERROR_INSUFFICIENT_BUFFER during a display change
            if(code!=0)return Rectangle.Empty;
            var screens=Screen.AllScreens;
            var active=new List<Display>();
            for(int i=0;i<np;++i) {
                int p=i*PathBytes;
                int index=BitConverter.ToInt32(paths,p+12);
                if(index<0 || index>=nm)return Rectangle.Empty;
                int m=index*ModeBytes;
                if(BitConverter.ToInt32(modes,m)!=1)return Rectangle.Empty; // source mode
                var bounds=new Rectangle(BitConverter.ToInt32(modes,m+28),BitConverter.ToInt32(modes,m+32),
                    BitConverter.ToInt32(modes,m+16),BitConverter.ToInt32(modes,m+20));
                string source=Name(paths,p,false), name=Name(paths,p+20,true);
                if(String.IsNullOrEmpty(source) || name==null)return Rectangle.Empty;
                var screen=Array.Find(screens,s=>String.Equals(s.DeviceName,source,StringComparison.OrdinalIgnoreCase));
                if(screen==null || screen.Bounds!=bounds)return Rectangle.Empty;
                active.Add(new Display{name=name,source=source,bounds=bounds,primary=screen.Primary});
            }
            return Choose(active);
        }
        return Rectangle.Empty;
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
        var primary=new Display{name="Other",source="main",primary=true,bounds=new Rectangle(0,0,3840,2160)};
        var edge=new Display{name="XENEON EDGE",source="edge",bounds=new Rectangle(3840,0,2560,720)};
        var active=new List<Display>{primary,edge};
        if(Choose(active)!=new Rectangle(4640,90,Width,Height))return 140;
        edge.bounds=new Rectangle(-2560,-720,2560,720);
        if(Choose(active)!=new Rectangle(-1760,-630,Width,Height))return 141;
        edge.bounds=new Rectangle(-720,0,720,2560);
        if(!Choose(active).IsEmpty)return 142;
        edge.bounds=new Rectangle(-2560,0,2560,720);
        edge.primary=true;
        if(!Choose(active).IsEmpty)return 143;
        edge.primary=false;edge.source="main";
        if(!Choose(active).IsEmpty)return 144;
        edge.source="edge";edge.bounds=new Rectangle(0,0,2560,720);
        if(!Choose(active).IsEmpty)return 145;
        edge.bounds=new Rectangle(-2560,0,2560,720);
        active.Add(new Display{name="corsair xeneon edge",source="second",bounds=new Rectangle(3840,0,2560,720)});
        if(!Choose(active).IsEmpty)return 146;
        active.RemoveAt(2);edge.name="Unknown";
        if(!Choose(active).IsEmpty)return 147;
        if(!StyleOK(0x10000000,0) || StyleOK(0x50000000,0) || StyleOK(0x18000000,0) ||
            StyleOK(0x10000000,8) || StyleOK(0x10000000,128) || StyleOK(0x10000000,0x08000000))return 148;
        return 0;
    }
}
