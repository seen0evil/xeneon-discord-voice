using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
internal static class PlayerWindows
{
    static readonly string[] Editions = { "Discord", "DiscordPTB", "DiscordCanary" };
    static readonly StringComparison IgnoreCase = StringComparison.OrdinalIgnoreCase;
    delegate bool WindowVisitor(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor callback, IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    public static bool SameWindow(IntPtr h,int pid) {
        int check;
        return h!=IntPtr.Zero && GetWindowThreadProcessId(h,out check)!=0 && check==pid && IsWindowVisible(h);
    }
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attribute, out int value, int size);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, int relation);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr h, StringBuilder buffer, int size);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    static extern int GetWindowLong(IntPtr h, int index);
    static bool AllowedPath(string file, string root, string edition)
    {
        if (String.IsNullOrEmpty(root) || !Array.Exists(Editions, e => e.Equals(edition, IgnoreCase)))
            return false;
        if (!Path.GetFileName(file).Equals(edition + ".exe", IgnoreCase)) return false;
        string folder = Path.GetDirectoryName(file);
        string install = Path.Combine(root, edition);
        return folder.Equals(install, IgnoreCase) ||
            (String.Equals(Path.GetDirectoryName(folder), install, IgnoreCase) &&
             Regex.IsMatch(Path.GetFileName(folder), @"^(app|phoenix)-[0-9]+(\.[0-9]+){1,4}$",
                RegexOptions.CultureInvariant | RegexOptions.IgnoreCase));
    }

    static bool DiscordProcess(Process p)
    {
        using (var self = Process.GetCurrentProcess()) if (p.SessionId != self.SessionId) return false;
        string file = p.MainModule.FileName;
        foreach (var location in new[] { Environment.SpecialFolder.LocalApplicationData,
            Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 }) {
            if (!AllowedPath(file, Environment.GetFolderPath(location), p.ProcessName)) continue;
            string vendor = FileVersionInfo.GetVersionInfo(file).CompanyName;
            return String.Equals(vendor, "Discord Inc.", IgnoreCase) || String.Equals(vendor, "Discord Inc", IgnoreCase);
        }
        return false;
    }

    static bool RegularWindow(IntPtr h, int pid, bool allowMinimized)
    {
        int owner, cloaked;
        if (GetWindowThreadProcessId(h, out owner) == 0 || owner != pid ||
            (!allowMinimized && IsIconic(h)) || !IsWindowVisible(h) || !IsWindowEnabled(h) || GetWindow(h, 4) != IntPtr.Zero ||
            DwmGetWindowAttribute(h,14,out cloaked,4)!=0 || cloaked!=0) return false;
        // Exclude tools, always-on-top popouts and no-activate windows.
        const int Unwanted = 0x80 | 0x08 | 0x08000000;
        if ((GetWindowLong(h, -20) & Unwanted) != 0)
            return false;
        var name = new StringBuilder(128);
        return GetClassName(h, name, name.Capacity) > 0 && name.ToString() == "Chrome_WidgetWin_1";
    }
    public static bool RegularWindow(IntPtr h, int pid) { return RegularWindow(h,pid,false); }

    // A detached player must be distinct from the app's main Discord window.
    // A minimized main window is fine. Never inspect a sibling's UI or title.
    public static bool HasSibling(IntPtr h,int pid)
    {
        bool found=false;
        if(!EnumWindows(delegate(IntPtr other,IntPtr unused) {
            if(other!=h && !found && RegularWindow(other,pid,true))found=true;
            return true;
        },IntPtr.Zero))return false;
        return found;
    }

    public static Dictionary<IntPtr, int> Candidates()
    {
        var ids = new HashSet<int>();
        foreach (string edition in Editions) {
            foreach (var p in Process.GetProcessesByName(edition)) using (p) {
                try { if (DiscordProcess(p)) ids.Add(p.Id); }
                catch (Exception) { /* Exited, inaccessible or unverifiable process. */ }
            }
        }
        var found = new Dictionary<IntPtr, int>();
        if (!EnumWindows(delegate(IntPtr h, IntPtr data) {
            int pid;
            GetWindowThreadProcessId(h, out pid);
            if (ids.Contains(pid) && RegularWindow(h, pid)) found[h] = pid;
            return true;
        }, IntPtr.Zero)) found.Clear();
        return found;
    }

}
