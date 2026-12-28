using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

// The companion owns storage. Only a channel-bound DPAPI blob crosses stdout.
sealed class AreaRequest {
    public byte[] Entropy;
    public SavedArea Saved;
    public bool RestoreRequested;
    public static AreaRequest Read(Stream input) {
        var line=new StringBuilder();
        for(int n=0;n<4096;n++) {
            int b=input.ReadByte();
            if(b<0)return null;
            if(b=='\n') {
                var fields=line.ToString().TrimEnd('\r').Split(new[]{' '},3);
                if(fields.Length!=3 || fields[0]!="AREA" || !Regex.IsMatch(fields[1],@"\A[0-9a-fA-F]{64}\z"))
                    throw new InvalidDataException();
                var request=new AreaRequest{Entropy=Encoding.ASCII.GetBytes(fields[1]),RestoreRequested=fields[2]!="new"};
                if(request.RestoreRequested)request.Saved=SavedArea.Open(fields[2],request.Entropy);
                return request;
            }
            if(b>127)throw new InvalidDataException();
            line.Append((char)b);
        }
        throw new InvalidDataException();
    }
}

sealed class SavedArea {
    const int Version=1;
    readonly Size frame,window;
    readonly int dpi;
    readonly byte[] identity;
    public readonly Rectangle Crop;
    public SavedArea(Size frame,Size window,int dpi,Rectangle crop,byte[] identity) {
        this.frame=frame;this.window=window;this.dpi=dpi;Crop=crop;this.identity=identity;
    }
    public static bool ValidCrop(Size size,Rectangle crop) {
        return size.Width>0 && size.Height>0 && size.Width<=16384 && size.Height<=16384 &&
            crop.Width>=8 && crop.Height>=8 && crop.Left>=0 && crop.Top>=0 &&
            crop.Left<=size.Width-crop.Width && crop.Top<=size.Height-crop.Height && crop.Size!=size;
    }
    bool Valid() {
        return ValidCrop(frame,Crop) && identity!=null && identity.Length==32 && dpi>0 && dpi<=2048 &&
            window.Width>0 && window.Height>0 && window.Width<=32768 && window.Height<=32768;
    }
    public bool Matches(byte[] hash,Size bounds,int currentDpi,Size pixels) {
        return Valid() && hash!=null && identity.SequenceEqual(hash) && bounds==window && dpi==currentDpi && frame==pixels;
    }
    public WindowSource Select(IEnumerable<WindowSource> candidates) {
        if(!Valid())return null;
        WindowSource match=null;
        foreach(var source in candidates) {
            if(source.Fingerprint==null || !identity.SequenceEqual(source.Fingerprint) || source.Minimized)continue;
            // Even two identically titled windows with different geometry
            // are ambiguous. Do not infer which one contains the video.
            if(match!=null)return null;
            match=source;
        }
        if(match==null || !Matches(match.Fingerprint,match.WindowSize,match.WindowDpi,frame))return null;
        return match;
    }
    public string Seal(byte[] entropy) {
        if(!Valid() || entropy==null || entropy.Length!=64)return null;
        try {
            using(var bytes=new MemoryStream())
            using(var data=new BinaryWriter(bytes)) {
                data.Write(Version);data.Write(frame.Width);data.Write(frame.Height);
                data.Write(window.Width);data.Write(window.Height);data.Write(dpi);
                data.Write(Crop.X);data.Write(Crop.Y);data.Write(Crop.Width);data.Write(Crop.Height);
                data.Write(identity);data.Flush();
                string token=Convert.ToBase64String(ProtectedData.Protect(bytes.ToArray(),entropy,DataProtectionScope.CurrentUser));
                return token.Length<=2048?token:null;
            }
        } catch(CryptographicException){return null;}
    }
    public static SavedArea Open(string token,byte[] entropy) {
        if(String.IsNullOrEmpty(token) || token.Length>2048 || entropy==null || entropy.Length!=64)return null;
        try {
            byte[] encoded=Convert.FromBase64String(token);
            if(Convert.ToBase64String(encoded)!=token)return null;
            byte[] plain=ProtectedData.Unprotect(encoded,entropy,DataProtectionScope.CurrentUser);
            if(plain.Length!=72)return null;
            using(var data=new BinaryReader(new MemoryStream(plain))) {
                if(data.ReadInt32()!=Version)return null;
                var result=new SavedArea(new Size(data.ReadInt32(),data.ReadInt32()),new Size(data.ReadInt32(),data.ReadInt32()),
                    data.ReadInt32(),new Rectangle(data.ReadInt32(),data.ReadInt32(),data.ReadInt32(),data.ReadInt32()),data.ReadBytes(32));
                return result.Valid()?result:null;
            }
        } catch(FormatException){return null;} catch(CryptographicException){return null;}
    }
}

sealed partial class WindowSource {
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd,int attr,out int value,int size);
    public int WindowDpi {
        get {try{return (int)GetDpiForWindow(Handle);}catch(EntryPointNotFoundException){return 0;}}
    }
    public Size WindowSize {get{return Dimensions();}}
    public byte[] Fingerprint {get;private set;}
    public static byte[] Digest(string title,string windowClass,string app,string path) {
        using(var sha=SHA256.Create())return sha.ComputeHash(Encoding.UTF8.GetBytes(
            Normalize(title)+"\0"+windowClass+"\0"+app.ToUpperInvariant()+"\0"+path.ToUpperInvariant()));
    }
    public static bool AllowedPath(string file,string root,string app) {
        if(String.IsNullOrEmpty(root) || String.IsNullOrEmpty(file) || !Discord(app))return false;
        var comparison=StringComparison.OrdinalIgnoreCase;
        if(!String.Equals(Path.GetFileName(file),app+".exe",comparison))return false;
        string folder=Path.GetDirectoryName(file),install=Path.Combine(root,app);
        return String.Equals(folder,install,comparison) ||
            (String.Equals(Path.GetDirectoryName(folder),install,comparison) &&
             Regex.IsMatch(Path.GetFileName(folder),@"\A(app|phoenix)-[0-9]+(\.[0-9]+){1,4}\z",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant));
    }
    public static string Installation(string file,string root,string app) {
        if(!AllowedPath(file,root,app))return null;
        string folder=Path.GetDirectoryName(file),install=Path.Combine(root,app);
        string family=String.Equals(folder,install,StringComparison.OrdinalIgnoreCase)
            ?"direct":Path.GetFileName(folder).Split('-')[0];
        return Path.Combine(install,family,app+".exe").ToUpperInvariant();
    }
    void VerifyForReuse(Process p) {
        try {
            using(var self=Process.GetCurrentProcess())if(p.SessionId!=self.SessionId)return;
            int cloaked;
            if(windowClass!="Chrome_WidgetWin_1" || !IsWindowEnabled(Handle) ||
               DwmGetWindowAttribute(Handle,14,out cloaked,4)!=0 || cloaked!=0)return;
            string file=Path.GetFullPath(p.MainModule.FileName);
            foreach(var folder in new[]{Environment.SpecialFolder.LocalApplicationData,
                Environment.SpecialFolder.ProgramFiles,Environment.SpecialFolder.ProgramFilesX86}) {
                string identityPath=Installation(file,Environment.GetFolderPath(folder),App);
                if(identityPath==null)continue;
                string vendor=FileVersionInfo.GetVersionInfo(file).CompanyName;
                if(String.Equals(vendor,"Discord Inc.",StringComparison.OrdinalIgnoreCase) ||
                   String.Equals(vendor,"Discord Inc",StringComparison.OrdinalIgnoreCase))
                    Fingerprint=Digest(Title,windowClass,App,identityPath);
                return;
            }
        } catch(Exception){Fingerprint=null;}
    }
}

static class AreaTests {
    public static int Run() {
        string context=new string('a',64), other=new string('b',64);
        var request=AreaRequest.Read(new MemoryStream(Encoding.ASCII.GetBytes("AREA "+context+" new\n")));
        if(request==null || request.Saved!=null || request.RestoreRequested)return 41;
        Size image=new Size(1280,720),bounds=new Size(1296,728);
        var crop=new Rectangle(120,64,854,480);
        string root=@"C:\Example",file=root+@"\Discord\app-1.2.3\Discord.exe";
        var hash=WindowSource.Digest("(8) Fixture","Chrome_WidgetWin_1","Discord",file);
        var data=new SavedArea(image,bounds,144,crop,hash);
        string token=data.Seal(request.Entropy);
        if(String.IsNullOrEmpty(token) || token.Length>2048)return 42;
        var restored=AreaRequest.Read(new MemoryStream(Encoding.ASCII.GetBytes("AREA "+context+" "+token+"\r\n"))).Saved;
        if(restored==null || restored.Crop!=crop || !restored.Matches(WindowSource.Digest("Fixture","Chrome_WidgetWin_1","Discord",file),bounds,144,image))return 43;
        if(restored.Matches(hash,bounds,96,image) || restored.Matches(hash,new Size(1200,700),144,image) ||
           restored.Matches(hash,bounds,144,new Size(1281,720)) || restored.Matches(new byte[32],bounds,144,image))return 44;
        if(SavedArea.Open(token,Encoding.ASCII.GetBytes(other))!=null || SavedArea.Open("not-base64",request.Entropy)!=null ||
           SavedArea.Open(new string('a',2052),request.Entropy)!=null)return 45;
        byte[] altered=Convert.FromBase64String(token);altered[altered.Length-3]^=1;
        if(SavedArea.Open(Convert.ToBase64String(altered),request.Entropy)!=null)return 46;
        foreach(var invalid in new[]{Rectangle.Empty,new Rectangle(Point.Empty,image),new Rectangle(0,0,1290,700),
              new Rectangle(-1,5,100,80),new Rectangle(Int32.MaxValue,0,200,200),new Rectangle(0,0,1,400)})
            if(new SavedArea(image,bounds,144,invalid,hash).Seal(request.Entropy)!=null)return 47;
        if(!WindowSource.AllowedPath(file,root,"Discord") || WindowSource.AllowedPath(file,root+"Fake","Discord") ||
            WindowSource.AllowedPath(file,root,"DiscordCanary") || WindowSource.AllowedPath(root+@"\Discord\bad\Discord.exe",root,"Discord"))return 48;
        if(hash.SequenceEqual(WindowSource.Digest("Other","Chrome_WidgetWin_1","Discord",file)) ||
           hash.SequenceEqual(WindowSource.Digest("Fixture","Other","Discord",file)) ||
           hash.SequenceEqual(WindowSource.Digest("Fixture","Chrome_WidgetWin_1","Discord",file+"2")))return 49;
        string install=WindowSource.Installation(file,root,"Discord");
        if(install==null || install!=WindowSource.Installation(root+@"\Discord\app-1.9.482\Discord.exe",root,"Discord") ||
           install==WindowSource.Installation(root+@"\Discord\phoenix-1.9.482\Discord.exe",root,"Discord") ||
           install==WindowSource.Installation(root+@"\Discord\Discord.exe",root,"Discord") ||
           WindowSource.Installation(root+@"\Discord\app-1.2.3-fake\Discord.exe",root,"Discord")!=null)return 50;
        return 0;
    }
}
