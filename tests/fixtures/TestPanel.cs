// Only compiled into the synthetic capture tests and benchmark.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;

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

internal sealed class TestPanel : IDisposable {
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr CreateWindowEx(int ex,string cls,string title,
        int style,int x,int y,int w,int h,IntPtr owner,IntPtr menu,IntPtr instance,IntPtr args);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr z,int x,int y,int w,int height,int flags);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);

    internal readonly IntPtr Handle;
    internal static bool EnablePerMonitorDpi() { return SetProcessDpiAwarenessContext(new IntPtr(-4)); }

    internal TestPanel(string title,Rectangle r,int exStyle=0) {
        Handle=CreateWindowEx(exStyle,"STATIC",title,unchecked((int)0x80000000),r.Left,r.Top,r.Width,r.Height,
            IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
        if(Handle==IntPtr.Zero)throw new InvalidOperationException("Could not create the test panel.");
        // Show at HWND_BOTTOM, without activation or a change to owner ordering.
        if(!SetWindowPos(Handle,new IntPtr(1),0,0,0,0,0x253)) {
            Dispose();
            throw new InvalidOperationException("Could not show the test panel.");
        }
    }
    internal bool Move(Rectangle r) {
        return SetWindowPos(Handle,new IntPtr(1),r.X,r.Y,r.Width,r.Height,0x210);
    }
    public void Dispose() { DestroyWindow(Handle); }
}
