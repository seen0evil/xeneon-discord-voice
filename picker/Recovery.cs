using System;
using System.Diagnostics;
using System.Drawing;
using System.Threading;

sealed partial class MirrorSession {
    // The command pipe conveys no HWND, application ID or process ID. Bind it to
    // the session which actually produced video. Only its MTA thread can act.
    static MirrorSession publishing;
    long behindRequested,segment,frameCount;
    static readonly long CommandWindow=Stopwatch.Frequency;
    public static void RequestBehind() {
        var active=Interlocked.CompareExchange(ref publishing,null,null);
        if(active!=null && active.sent && !active.cancel.IsSet)
            Interlocked.CompareExchange(ref active.behindRequested,Stopwatch.GetTimestamp(),0);
    }
    void OutputFrame(string jpeg) {
        if(cancel.IsSet)return;
        output.WriteLine("LIVE "+jpeg);
        frameCount++;
        sent=true;
        Interlocked.Exchange(ref publishing,this);
    }
    bool ServiceCommand(Process process,string state,bool liveLayout) {
        long issued=Interlocked.Exchange(ref behindRequested,0);
        if(issued==0)return false;
        bool success=false;
        try {
            var current=detection==null?null:detection.Current;
            bool available=state=="paused" || (state==null && liveLayout &&
                (detection==null || (current!=null && current.Segment==segment && current.Crop==crop)));
            if(available && sent && !cancel.IsSet && source.Fingerprint!=null &&
               Stopwatch.GetTimestamp()-issued<=CommandWindow && source.Check(process)==state) {
#if MIRROR_TEST
                // No window-management calls are linked into this test harness.
                success=false;
#else
                success=PlayerBehind.Send(source.Handle,source.Pid);
#endif
            }
        } catch(Exception){success=false;}
        output.WriteLine(success?"BEHIND ok":"BEHIND denied");
        return true;
    }

    // Every interruption ends the WGC session on its own MTA thread, releases
    // all source bitmaps and abandons queued JPEGs. Only the same window can
    // resume, after fresh stable metadata and a new WGC frame-size check.
    string Follow(Process process) {
        int dpi=source.InitialDpi;
        if(dpi<=0)return "notfound";
        var outage=new Stopwatch();
        var phase=new Stopwatch();
        string signal=null;
        while(!cancel.IsSet) {
            long before=frameCount;
            string result=Capture(process);
            if(cancel.IsSet)return "cancelled";
            if(result=="changed" || detection.Ended)return "changed";
            if(result=="notfound" || !sent)return result;
            if(result!="paused" && result!="waiting" && result!="resized" &&
               result!="closed" && result!="unavailable")return result;
            if(frameCount>before || !outage.IsRunning) {
                outage.Restart();signal=null;
            }
            long floor=detection.Revision;
            Size observed=Size.Empty;
            do {
                if(detection.Ended)return "changed";
                string state=source.Check(process);
                if(state=="closed" || state=="changed")return state;
                bool minimized=state=="paused" || detection.Minimized;
                string nextSignal=minimized?"PAUSED":"WAITING";
                if(nextSignal!=signal) {
                    signal=nextSignal;phase.Restart();
                    output.WriteLine(signal);
                }
                if(outage.ElapsedMilliseconds>130000 ||
                   phase.ElapsedMilliseconds>(minimized?122000:8000))return "changed";
                if(ServiceCommand(process,state,false)) {
                    floor=detection.Revision;
                    observed=Size.Empty;
                    continue;
                }
                var found=detection.Current;
                if(minimized || found==null) {
                    floor=detection.Revision;observed=Size.Empty;continue;
                }
                if(source.WindowDpi!=dpi)return "resized";
                Size actual=source.WindowSize;
                if(actual.Width<=0 || actual.Height<=0)return "closed";
                if(!observed.IsEmpty && observed!=actual)floor=detection.Revision;
                observed=actual;
                // Two distinct matching heartbeats after restore, resize, or
                // loss. A previous positive sample can never reopen capture.
                if(found.Revision<=floor+1 || found.Revision<=found.Layout)continue;
                source.ResetSize();
                state=source.Check(process);
                if(state=="closed" || state=="changed")return state;
                if(state==null && source.InitialDpi==dpi && source.InitialSize==observed)break;
                floor=detection.Revision;
            } while(!cancel.Wait(55));
        }
        return "cancelled";
    }
}
