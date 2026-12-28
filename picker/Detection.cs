using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;

// Explicit focused player or quick pop-out detection. All geometry is in WGC
// source pixels. Each newly positioned player must be validated again.
sealed class PlayerRegion {
    public readonly Size Frame;
    public readonly Rectangle Crop;
    public readonly long Revision,Layout,Segment;
    public PlayerRegion(Size frame,Rectangle crop,long revision,long layout,long segment) {
        Frame=frame;Crop=crop;Revision=revision;Layout=layout;Segment=segment;
    }
    public static bool Parse(string line,out Size frame,out Rectangle crop) {
        frame=Size.Empty;crop=Rectangle.Empty;
        if(line==null || line.Length>100)return false;
        string[] fields=line.Split(' ');
        if(fields.Length!=7 || fields[0]!="FOUND")return false;
        var values=new int[6];
        for(int i=0;i<6;i++) {
            string s=fields[i+1];
            if(s.Length<1 || s.Length>5 || s.Any(c=>c<'0' || c>'9'))return false;
            values[i]=Int32.Parse(s,CultureInfo.InvariantCulture);
        }
        crop=new Rectangle(values[0],values[1],values[2],values[3]);
        frame=new Size(values[4],values[5]);
        return crop.Width>=220 && crop.Height>=124 && (long)frame.Width*frame.Height<=40000000L &&
            SavedArea.ValidCrop(frame,crop);
    }
}

sealed class RegionFeed {
    const int MaxGapMs=2000;
    readonly object gate=new object();
    readonly Stopwatch clock=Stopwatch.StartNew();
    PlayerRegion last;
    long received,serial,segment,pauseStart;
    string pause;
    bool ended;
    public bool Ended {get{lock(gate){Expire(clock.ElapsedMilliseconds);return ended;}}}
    public bool Minimized {get{lock(gate)return pause=="MINIMIZED";}}
    public long Revision {get{lock(gate)return serial;}}
    void Suspend(string state,long now) {
        if(last!=null || state!=pause) {
            segment++;
            pauseStart=now;
        }
        last=null;pause=state;
    }
    void Expire(long now) {
        if(ended || serial==0)return;
        if(now-received>=7000 || (pause!=null && now-pauseStart>=(pause=="MINIMIZED"?122000:8000))) {
            ended=true;last=null;
        } else if(now-received>=MaxGapMs && last!=null)Suspend("LOST",now);
    }
    public bool Accept(string line){return Accept(line,clock.ElapsedMilliseconds);}
    public bool Accept(string line,long now) {
        Size frame;Rectangle area;
        lock(gate) {
            Expire(now);
            if(ended)return false;
            long id=++serial;
            received=now;
            if(line=="LOST" || line=="MINIMIZED") {
                Suspend(line,now);return true;
            }
            if(!PlayerRegion.Parse(line,out frame,out area)) {
                ended=true;last=null;return false;
            }
            if(last!=null && last.Frame!=frame)Suspend("LOST",now);
            long layout=last!=null && last.Crop==area?last.Layout:id;
            last=new PlayerRegion(frame,area,id,layout,segment);
            pause=null;
            return true;
        }
    }
    public void End(){lock(gate)ended=true;}
    public PlayerRegion Current {get{return Read(clock.ElapsedMilliseconds);}}
    public PlayerRegion Read(long now) {
        lock(gate) {
            Expire(now);
            return ended?null:last;
        }
    }
}

// Wait for a later matching probe before publishing. Drop the entire old layout
// even if a brief layout change was reversed between two capture ticks.
sealed class ConfirmedFrames {
    sealed class Item {
        public string Jpeg;
        public PlayerRegion Region;
        public long At;
    }
    readonly Stopwatch clock=Stopwatch.StartNew();
    readonly Queue<Item> pending=new Queue<Item>();
    public void Store(PlayerRegion tag,string jpeg) {
        Store(tag,jpeg,clock.ElapsedMilliseconds);
    }
    internal void Store(PlayerRegion tag,string jpeg,long now) {
        while(pending.Count>=30)pending.Dequeue();
        pending.Enqueue(new Item{Region=tag,Jpeg=jpeg,At=now});
    }
    public string Take(PlayerRegion current) {
        return Take(current,clock.ElapsedMilliseconds);
    }
    internal string Take(PlayerRegion current,long now) {
        if(current==null){pending.Clear();return null;}
        while(pending.Count>0 && (pending.Peek().Region.Layout!=current.Layout ||
              pending.Peek().Region.Segment!=current.Segment || now-pending.Peek().At>850))pending.Dequeue();
        if(pending.Count==0 || pending.Peek().Region.Revision>=current.Revision)return null;
        return pending.Dequeue().Jpeg;
    }
}

sealed class ProbeChild : IDisposable {
    readonly Process child;
    readonly Thread reader;
    readonly bool follow;
    readonly ManualResetEvent first=new ManualResetEvent(false);
    public readonly RegionFeed Feed=new RegionFeed();
    int answer=-1;
    public ProbeChild(WindowSource window,bool followMode,bool popout=false) {
        follow=followMode;
        string dir=AppDomain.CurrentDomain.BaseDirectory;
#if MIRROR_TEST
        // The fixture never launches the real metadata helper.
        string file=Path.Combine(dir,"MirrorFixture.exe");
#else
        string file=Path.Combine(dir,"PlayerProbe.exe");
#endif
        string mode=popout?(follow?"--follow-popout ":"--popout "):(follow?"--follow ":"--window ");
        string arg=mode+window.Handle.ToInt64().ToString(CultureInfo.InvariantCulture);
        child=Process.Start(new ProcessStartInfo(file,arg) {
            UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=dir,
            RedirectStandardInput=true,RedirectStandardOutput=true
        });
        reader=new Thread(Receive){IsBackground=true,Name="Player location"};
        reader.Start();
    }
    void Receive() {
        try {
            var output=child.StandardOutput;
            if(!follow) {
                string line=output.ReadLine();
                Size size;Rectangle crop;
                answer=line=="NONE"?0:PlayerRegion.Parse(line,out size,out crop)?1:-1;
                return;
            }
            while(Feed.Accept(output.ReadLine())) {
                if(Feed.Current!=null){answer=1;first.Set();}
            }
        } catch(Exception) {answer=-1;}
        finally {
            if(follow)Feed.End();
            first.Set();
        }
    }
    public int Wait(ManualResetEventSlim gone,int milliseconds) {
        if(milliseconds<=0 || gone.IsSet ||
           WaitHandle.WaitAny(new[]{first,gone.WaitHandle},milliseconds)!=0)return -1;
        return follow && Feed.Current==null?-1:answer;
    }
    public void Dispose() {
        Feed.End();
        try{child.StandardInput.Close();}catch(Exception){}
        try{if(!child.WaitForExit(180))child.Kill();}catch(Exception){}
        if(reader.Join(250))first.Dispose();
        child.Dispose();
    }
}

static class Detection {
    static WindowSource Choose(WindowSource[] candidates,ManualResetEventSlim gone,bool popout) {
        // Quick mode verifies even a lone non-minimized candidate before any
        // positioning. A recognizable window style or title alone is insufficient.
        if(!popout && candidates.Length==1)return candidates[0];
        if(candidates.Length==0 || candidates.Length>8)return null;
        var scans=new List<ProbeChild>();
        var clock=Stopwatch.StartNew();
        try {
            foreach(var source in candidates) {
                if(gone.IsSet)return null;
                scans.Add(new ProbeChild(source,false,popout));
            }
            WindowSource selected=null;
            for(int i=0;i<scans.Count;i++) {
                int result=scans[i].Wait(gone,4000-(int)clock.ElapsedMilliseconds);
                if(result<0 || (result>0 && selected!=null))return null;
                if(result>0)selected=candidates[i];
            }
            return selected;
        } finally {foreach(var scan in scans)scan.Dispose();}
    }
    public static string Run(IEnumerable<WindowSource> windows,TextWriter output,ManualResetEventSlim gone,
                             Func<WindowSource,IDisposable> park=null) {
        bool popout=park!=null;
        bool published=false;
        try {
            var possible=windows.Where(w=>w.Fingerprint!=null && !w.Minimized && w.WindowDpi>0).ToArray();
            var source=Choose(possible,gone,popout);
            if(gone.IsSet)return "cancelled";
            if(source==null || source.Minimized)return "notfound";
            using(var placement=popout?park(source):null)
            using(var probe=new ProbeChild(source,true,popout))
            using(var finished=new ManualResetEventSlim()) {
                int result=probe.Wait(gone,5000);
                if(gone.IsSet)return "cancelled";
                if(result!=1 || probe.Feed.Current==null)return "notfound";
                string reason=null;
                var session=new MirrorSession(source,output,delegate(string code){reason=code;finished.Set();},null,probe.Feed);
                session.Start();
                if(WaitHandle.WaitAny(new[]{finished.WaitHandle,gone.WaitHandle})==1) {
                    session.Stop();finished.Wait();
                }
                published=session.Sent;
                return gone.IsSet?"cancelled":published && reason!="notfound"?reason:published?"changed":"notfound";
            }
        } catch(Exception){return gone.IsSet?"cancelled":published?"changed":"notfound";}
    }
    public static int Test() {
        Size size;Rectangle crop;
        const string a="FOUND 20 14 300 180 800 600",b="FOUND 120 60 520 310 800 600";
        if(!PlayerRegion.Parse(a,out size,out crop) || size!=new Size(800,600) || crop!=new Rectangle(20,14,300,180))return 51;
        foreach(var bad in new[]{null,"NONE","FOUND","FOUND -2 0 300 180 800 600","FOUND 0 0 800 600 800 600",
               "FOUND 0 0 219 140 800 600","FOUND 0 0 440 123 800 600","FOUND 601 14 300 180 800 600",
               "FOUND 0 0 300 180 800 600 extra","FOUND 0 0 440 280 99999 99999"})
            if(PlayerRegion.Parse(bad,out size,out crop))return 52;
        var feed=new RegionFeed();
        var queue=new ConfirmedFrames();
        if(!feed.Accept(a,0))return 53;
        queue.Store(feed.Read(1),"a");
        if(queue.Take(feed.Read(100))!=null)return 54;
        feed.Accept(a,300);
        if(queue.Take(feed.Read(301))!="a")return 55;
        queue.Store(feed.Read(302),"old");
        feed.Accept(b,600);feed.Accept(a,900);
        if(queue.Take(feed.Read(901))!=null)return 56;
        feed.Accept(b,1200);
        if(feed.Read(3199)==null || feed.Read(3200)!=null || !feed.Accept(b,3320))return 57;
        feed=new RegionFeed();feed.Accept(a,0);
        if(feed.Accept("NONE",100) || feed.Read(110)!=null || feed.Accept(a,300))return 58;
        feed=new RegionFeed();feed.Accept(a,0);
        long old=feed.Read(0).Segment;
        if(!feed.Accept("FOUND 20 14 300 180 810 600",240) || feed.Read(300).Segment==old)return 59;
        foreach(string state in new[]{"LOST","MINIMIZED"}) {
            feed=new RegionFeed();feed.Accept(a,0);
            var start=feed.Read(5);queue.Store(start,"old");
            if(!feed.Accept(state,200) || feed.Read(220)!=null)return 71;
            if(!feed.Accept(a,700) || !feed.Accept(a,1000))return 72;
            var fresh=feed.Read(1001);
            if(fresh.Segment==start.Segment || fresh.Layout==start.Layout || queue.Take(fresh)!=null)return 73;
            if(!feed.Accept(state,1300))return 74;
            int limit=state=="LOST"?8000:122000;
            for(int i=1000;i<limit;i+=1000)if(!feed.Accept(state,1300+i))return 75;
            if(feed.Accept(a,1300+limit))return 76;
        }
        feed=new RegionFeed();feed.Accept(a,0);
        if(feed.Read(2200)!=null || feed.Accept(a,7100))return 77;
        feed=new RegionFeed();feed.Accept(a,0);
        queue=new ConfirmedFrames();
        var tag=feed.Read(1);
        for(int i=0;i<33;i++)queue.Store(tag,i.ToString(),i*10);
        feed.Accept(a,350);
        if(queue.Take(feed.Read(350),350)!="3" || queue.Take(feed.Read(900),900)!="5" ||
           queue.Take(feed.Read(1200),1200)!=null)return 78;
        return 0;
    }
}
