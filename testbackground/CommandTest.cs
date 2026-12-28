using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
// Exercises only two small windows created by this test process.
static class TestCommands {
 [DllImport("user32.dll",CharSet=CharSet.Unicode)]static extern IntPtr CreateWindowEx(int style,string cls,string caption,uint flags,int x,int y,int w,int h,IntPtr parent,IntPtr menu,IntPtr instance,IntPtr param);
 [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr h);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int ht,uint flags);
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int mode);
 [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
 [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Box box);
 [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,int mode);
 [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
 [StructLayout(LayoutKind.Sequential)] struct Box {public int l,t,r,b;}
 static IntPtr Open(){
    IntPtr h=CreateWindowEx(0,"STATIC","",0x80000000,40,40,132,66,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero,IntPtr.Zero);
    if(h==IntPtr.Zero || !SetWindowPos(h,new IntPtr(1),0,0,0,0,0x53))throw new InvalidOperationException();
    return h;
 }
 static bool Send(IntPtr h,int pid){
    bool ok=false;
    Thread worker=new Thread(delegate(){ok=PlayerBehind.Send(h,pid);}){IsBackground=true};
    worker.Start();var clock=Stopwatch.StartNew();
    while(worker.IsAlive&&clock.ElapsedMilliseconds<2000){Application.DoEvents();Thread.Sleep(4);}
    return !worker.IsAlive&&ok;
 }
 [STAThread]static int Main(){
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    int pid=Process.GetCurrentProcess().Id;
    IntPtr h=Open(),cover=Open();
    try {
      Box before,after;
      if(!GetWindowRect(h,out before)||GetWindow(cover,3)!=h)return 1;
      if(Send(h,pid+1))return 2;
      if(!Send(h,pid)||GetWindow(h,3)!=cover)return 3;
      Console.WriteLine("PASS verified PID, sent source behind second test window");
      ShowWindow(h,7);
      if(!IsIconic(h))return 4;
      if(!Send(h,pid))return 5;
      if(IsIconic(h)||!IsWindowVisible(h)||GetWindow(h,3)!=cover)return 6;
      if(!GetWindowRect(h,out after)||!before.Equals(after))return 7;
      Console.WriteLine("PASS restored behind cover, preserved test source position and dimensions");
      return 0;
    }finally{DestroyWindow(h);DestroyWindow(cover);}
 }
}
