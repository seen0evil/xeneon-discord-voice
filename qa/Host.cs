using System;
using System.IO;
using System.Reflection;
using System.Windows.Forms;
using System.Threading;
using System.Diagnostics;
class FakeTray {
 const BindingFlags Flags=BindingFlags.NonPublic|BindingFlags.Instance;
 static VoiceTray form;
 static object Get(string field){return typeof(VoiceTray).GetField(field,Flags).GetValue(form);}
 static void Call(string method,params object[] args){typeof(VoiceTray).GetMethod(method,Flags).Invoke(form,args);}
 static bool WaitFor(string field,string value) {
    for(int i=0;i<175;i++){Application.DoEvents();if((string)Get(field)==value)return true;Thread.Sleep(25);}
    return false;
 }
 [STAThread] public static int Main(){
   Application.EnableVisualStyles();
   if(!File.ReadAllText("Companion/bridge.cjs").StartsWith("// TEST HARNESS"))return 8;
   form=new VoiceTray(true,1f);
   try{
     var h=form.Handle;
     var cfg=Setup.Parse("{\"clientId\":\"123456789012345678\",\"key\":\"1234567890abcdef1234\"}");
     cfg.Save(Path.Combine(Environment.CurrentDirectory,"sample-settings.json"));cfg.Save(Path.Combine(Environment.CurrentDirectory,"sample-settings.json"));
     if(!cfg.legacy || Setup.Parse(File.ReadAllText("sample-settings.json")).key!=cfg.key)return 9;
     typeof(VoiceTray).GetField("saved",Flags).SetValue(form,cfg);
     Call("Home");Call("RunWorker",true);
     if(!WaitFor("page","pair")){Console.WriteLine("No pair event "+Get("phase")+" "+Get("detail"));return 1;}
     var child=(Process)Get("bridge");
     if(child==null || !child.StartInfo.CreateNoWindow || child.StartInfo.Arguments.Contains(cfg.key))return 2;
     Call("EndPair",true);
     if(!WaitFor("phase","connected") || !cfg.paired || !cfg.approved || form.Visible)return 3;
     int id=child.Id;
     Call("StopChild");
     try{using(var p=Process.GetProcessById(id)){ if(!p.HasExited)return 4; }}catch(ArgumentException){}
     Console.WriteLine("PASS legacy config, silent mode, no console, tray approval, paired response and child cleanup");
     return 0;
   }finally {Call("StopChild");form.Dispose();}
 }
}
