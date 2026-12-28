// Shared by the per-monitor DPI aware picker and tray. Never persist display IDs.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

internal static class EdgeDisplay {
    const uint ActivePaths=2;
    const int PathBytes=72, ModeBytes=64;
    const int Identity=1; // DISPLAYCONFIG_ROTATION_IDENTITY
    [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint flags,out uint paths,out uint modes);
    [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint flags,ref uint count,[Out]byte[] paths,
        ref uint modesCount,[Out]byte[] modes,IntPtr topology);
    [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo([In,Out]byte[] request);

    sealed class Display {
        internal string name, source;
        internal Rectangle bounds;
        internal bool primary;
        internal int rotation;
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
        if(edge==null || edge.primary || edge.rotation!=Identity || String.IsNullOrEmpty(edge.source) ||
            edge.bounds.Size!=new Size(2560,720))return Rectangle.Empty;
        // A mirrored path can share an adapter source or a desktop rectangle.
        foreach(var path in paths)
            if(path!=edge && (String.Equals(path.source,edge.source,StringComparison.OrdinalIgnoreCase) ||
                edge.bounds.IntersectsWith(path.bounds)))return Rectangle.Empty;
        return edge.bounds;
    }
    internal static Rectangle Bounds() {
        // Compare physical source mode coordinates with WinForms and fail closed
        // if the topology changed.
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
                // DISPLAYCONFIG_PATH_INFO.targetInfo starts at +20, with rotation at +20 inside it.
                active.Add(new Display{name=name,source=source,bounds=bounds,primary=screen.Primary,
                    rotation=BitConverter.ToInt32(paths,p+40)});
            }
            return Choose(active);
        }
        return Rectangle.Empty;
    }

    internal static int Test() {
        var primary=new Display{name="Other",source="main",primary=true,bounds=new Rectangle(0,0,3840,2160)};
        var edge=new Display{name="XENEON EDGE",source="edge",rotation=Identity,bounds=new Rectangle(3840,0,2560,720)};
        var active=new List<Display>{primary,edge};
        if(Choose(active)!=edge.bounds)return 140;
        edge.bounds=new Rectangle(-2560,-720,2560,720);
        if(Choose(active)!=edge.bounds)return 141;
        edge.bounds=new Rectangle(-720,0,720,2560);
        if(!Choose(active).IsEmpty)return 142;
        edge.bounds=new Rectangle(-2560,0,2560,720);
        edge.rotation=3; // A 180-degree rotation leaves the same width and height.
        if(!Choose(active).IsEmpty)return 149;
        edge.rotation=Identity;
        edge.primary=true;
        if(!Choose(active).IsEmpty)return 143;
        edge.primary=false;edge.source="main";
        if(!Choose(active).IsEmpty)return 144;
        edge.source="edge";edge.bounds=new Rectangle(0,0,2560,720);
        if(!Choose(active).IsEmpty)return 145;
        edge.bounds=new Rectangle(-2560,0,2560,720);
        active.Add(new Display{name="corsair xeneon edge",source="second",rotation=Identity,bounds=new Rectangle(3840,0,2560,720)});
        if(!Choose(active).IsEmpty)return 146;
        active.RemoveAt(2);edge.name="Unknown";
        if(!Choose(active).IsEmpty)return 147;
        return 0;
    }
}
