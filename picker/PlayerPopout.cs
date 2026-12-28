// Dedicated detached player layout. Name is used solely in native equality
// predicates for known buttons. No names, titles or text are returned.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Windows;
using System.Windows.Automation;

internal sealed class PlayerPopout {
    static readonly string[] Dock = {
        "Return to Discord","Pop In","Pop-In","Pop Back In","Pop In Video","Pop In Stream","Pop In Call",
        "Retour à Discord","Zurück zu Discord","Volver a Discord","Voltar para o Discord",
        "Torna a Discord","Discord に戻る","Discordに戻る","Discord로 돌아가기","返回 Discord"
    };
    static readonly string[] Pin = {
        "Stay On Top","Always On Top","Pin Window on Top","Keep Window on Top",
        "Rester au premier plan","Toujours au premier plan","Im Vordergrund bleiben",
        "Immer im Vordergrund","Mantener encima","Mantener en primer plano",
        "Sempre em primeiro plano","Sempre in primo piano","最前面に表示","常に手前に表示","항상 위에 표시","置顶","保持在最上层"
    };
    static Condition Labels(string[] names) {
        var terms=Array.ConvertAll(names,s=>(Condition)new PropertyCondition(
            AutomationElement.NameProperty,s,PropertyConditionFlags.IgnoreCase));
        return new AndCondition(new PropertyCondition(AutomationElement.ControlTypeProperty,ControlType.Button),
            new PropertyCondition(AutomationElement.IsOffscreenProperty,false),new OrCondition(terms));
    }
    static readonly Condition DockButton=Labels(Dock), PinButton=Labels(Pin);
    static readonly char[] spaces={' ','\t','\r','\n'};
    readonly List<Rect> videos=new List<Rect>();
    Rect container=Rect.Empty,titleBar=Rect.Empty;
    bool reject;
    static bool Valid(Rect r) {
        return !r.IsEmpty && r.Width>=1 && r.Height>=1 &&
            !Double.IsNaN(r.X+r.Y+r.Width+r.Height) && !Double.IsInfinity(r.X+r.Y+r.Width+r.Height);
    }
    internal void Group(string classes,Rect rect) {
        if(String.IsNullOrEmpty(classes))return;
        foreach(string token in classes.Split(spaces,StringSplitOptions.RemoveEmptyEntries)){
            int sep=token.IndexOf('_');
            string role=(sep<0?token:token.Substring(0,sep)).ToLowerInvariant();
            switch(role) {
                case "titlebar":
                    if(!titleBar.IsEmpty || !Valid(rect))reject=true;
                    titleBar=rect;break;
                case "videocontainer":
                    if(!container.IsEmpty || !Valid(rect))reject=true;
                    container=rect;break;
                case "video":
                    if(!Valid(rect))reject=true;
                    videos.Add(rect);break;
                // Ignore CSS hashes and unrelated groups. These visible
                // structures indicate the main app, chat, or a tiled call.
                case "guilds":case "guildswrapper":case "sidebarlist":case "privatechannels":
                case "sidebarlistrounded":case "sidebarregion":case "channeltextarea":
                case "chatcontent":case "messageswrapper":case "memberswrap":
                case "videogrid":case "videotile":case "streampreview":
                    reject=true;break;
            }
        }
    }
    static bool Near(double a,double b) {return Math.Abs(a-b)<=2;}
    bool VideoLayout(Rect win) {
        if(reject || !Valid(win) || win.Width>16384 || win.Height>16384 ||
           win.Width*win.Height>40000000 || !Valid(container) || !Valid(titleBar) ||
           videos.Count<1 || videos.Count>2 || container.Width<224 || container.Height<128 ||
           titleBar.Height<12 || titleBar.Height>Math.Min(128,win.Height*.25))return false;
        // Require one distinct video rectangle below the title bar. Nested
        // wrappers at the same coordinates are common for a single video.
        var padded=win;padded.Inflate(1,1);
        if(!padded.Contains(container)||!padded.Contains(titleBar) ||
           !Near(container.Left,titleBar.Left)||!Near(container.Right,titleBar.Right) ||
           !Near(container.Top,titleBar.Bottom) || titleBar.Top-win.Top>8 ||
           container.Left-win.Left>10 || win.Right-container.Right>10 || win.Bottom-container.Bottom>10)return false;
        foreach(var tile in videos)if(!Near(tile.Left,container.Left)||!Near(tile.Top,container.Top)||
            !Near(tile.Right,container.Right)||!Near(tile.Bottom,container.Bottom))return false;
        return true;
    }
    static Rect SingleButton(AutomationElement root,Condition cond) {
        var matches=root.FindAll(TreeScope.Descendants,cond);
        return matches.Count==1?matches[0].Cached.BoundingRectangle:Rect.Empty;
    }
    internal string Match(AutomationElement root,Rect win) {
        // Reject the main window before running either fixed label query.
        if(!VideoLayout(win))return "NONE";
        var cache=new CacheRequest{TreeFilter=Automation.RawViewCondition,TreeScope=TreeScope.Element,
            AutomationElementMode=AutomationElementMode.None};
        cache.Add(AutomationElement.BoundingRectangleProperty);
        using(cache.Activate()){
            var pin=SingleButton(root,PinButton);
            if(!Valid(pin))return "NONE";
            return Crop(win,pin,SingleButton(root,DockButton));
        }
    }
    bool PlayerButton(Rect r) {
        return Valid(r) && r.Width>=8 && r.Width<=128 && r.Height>=8 && r.Height<=128 &&
            container.Contains(r) && r.Top>container.Top+container.Height*.60 &&
            r.Left>container.Left+container.Width*.45;
    }
    string Crop(Rect win,Rect pin,Rect dock) {
        if(!VideoLayout(win) || !PlayerButton(pin) || !PlayerButton(dock) ||
           Rect.Intersect(pin,dock).Width>0 || Math.Abs(pin.Top-dock.Top)>4 ||
           Math.Abs(pin.Height-dock.Height)>4 || Math.Abs(pin.Left-dock.Left)>3*Math.Max(pin.Width,dock.Width))
            return "NONE";
        var clipped=container;
        foreach(var video in videos)clipped.Intersect(video);
        int x=(int)Math.Ceiling(clipped.Left-win.Left)+2,y=(int)Math.Ceiling(clipped.Top-win.Top)+2;
        int w=(int)Math.Floor(clipped.Right-win.Left)-2-x,h=(int)Math.Floor(clipped.Bottom-win.Top)-2-y;
        if(w<220||h<124||x<0||y<0||x+w>win.Width||y+h>win.Height)return "NONE";
        return String.Format(CultureInfo.InvariantCulture,"FOUND {0} {1} {2} {3} {4} {5}",x,y,w,h,(int)win.Width,(int)win.Height);
    }
    internal static int Test() {
        // Synthetic 800x500 frame at a negative desktop origin.
        var win=new Rect(-1200,100,800,500);
        var video=new Rect(-1198,130,796,468);
        for(int n=0;n<22;n++){
            var model=new PlayerPopout();
            var pin=new Rect(-490,550,32,32);
            var dock=new Rect(-452,550,32,32);
            if(n!=1)model.Group("titleBar_hash",new Rect(-1198,100,796,30));
            if(n!=2)model.Group("videoContainer_hash",video);
            if(n!=3)model.Group("shell video_hash",video);
            switch(n){
                case 4: model.Group("videoContainer_duplicate",video);break;
                case 5: model.Group("video_other",new Rect(-1100,200,300,190));break;
                case 6: model.Group("guilds_x",win);break;
                case 7: model.Group("a channelTextArea_abc",win);break;
                case 8: model.Group("videoGrid_hash",win);break;
                case 9: model.Group("titleBar_hash",video);break;
                case 10: pin=Rect.Empty;break;
                case 11: dock=Rect.Empty;break;
                case 12: pin=dock;break;
                case 13: dock=new Rect(0,0,32,32);break;
                case 14: pin=new Rect(-490,300,32,32);break;
                case 15: pin=new Rect(-800,550,32,32);break;
                case 16: model.Group("video_other",video);break;
                case 17: model.Group("video_other",video);model.Group("video_nested",video);break;
                case 18: model.Group("video_other",new Rect(-1196,131,794,467));break;
                case 19: model.Group("wrapper streamPreview_123",video);break;
                case 20: model.Group("videoContainerPreview previewVideo",video);break;
                case 21: pin=Rect.Empty;dock=Rect.Empty;break;
            }
            string expected=n==0||n==16||n==20?"FOUND 4 32 792 464 800 500":
                n==18?"FOUND 6 33 790 463 800 500":"NONE";
            if(model.Crop(win,pin,dock)!=expected)return 80+n;
            if(model.Crop(new Rect(-1200,100,920,500),pin,dock)!="NONE")return 110+n;
        }
        return 0;
    }
}
