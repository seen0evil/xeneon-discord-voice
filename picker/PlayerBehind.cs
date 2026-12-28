// Called only from an already approved live mirror, on the capture thread.
// Never change focus, screen, size, ownership, topmost mode or pin settings.
using System;
using System.Runtime.InteropServices;
using System.Threading;
internal static class PlayerBehind {
    [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out int pid);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,uint flag);
    [DllImport("user32.dll",EntryPoint="GetWindowLongW")] static extern int GetWindowLong(IntPtr h,int field);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int command);
    static bool Eligible(IntPtr hwnd,int pid) {
        int owner;
        const int reject=0x8|0x80|0x08000000; // topmost, tool or no-activate window
        return hwnd!=IntPtr.Zero && pid>0 && IsWindow(hwnd) && IsWindowVisible(hwnd) && IsWindowEnabled(hwnd) &&
          GetAncestor(hwnd,2)==hwnd && GetWindowThreadProcessId(hwnd,out owner)!=0 && owner==pid &&
          (GetWindowLong(hwnd,-20)&reject)==0;
    }
    static bool Lower(IntPtr hwnd) {
        // HWND_BOTTOM, SWP_NOSIZE, NOMOVE, NOACTIVATE, NOOWNERZORDER.
        return SetWindowPos(hwnd,new IntPtr(1),0,0,0,0,0x1|0x2|0x10|0x200);
    }
    internal static bool Send(IntPtr hwnd,int pid){
        if(!Eligible(hwnd,pid))return false;
        if(IsIconic(hwnd)){
            if(!Lower(hwnd)||!Eligible(hwnd,pid)||!ShowWindowAsync(hwnd,4))return false;
            for(int n=0;n<24&&IsIconic(hwnd);n++)Thread.Sleep(20);
        }
        return Eligible(hwnd,pid) && !IsIconic(hwnd) && Lower(hwnd);
    }
}
