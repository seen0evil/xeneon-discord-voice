// Windows .NET Framework 4.8. Build as /target:winexe with references to
// WPF\UIAutomationClient.dll, WPF\UIAutomationTypes.dll and WPF\WindowsBase.dll.
// --call focuses Discord. --share only requests its native source picker.
// No key injection, pointer simulation, source selection, submission or retries.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;

internal static class CallWindow
{
    const int Success = 0, Usage = 2, Missing = 3, Ambiguous = 4, Background = 5,
              Manual = 6, Unavailable = 7, Busy = 8;
    static readonly string[] Editions = { "Discord", "DiscordPTB", "DiscordCanary" };
    static readonly string[] PickerButtons = { "Share Your Screen", "Share Screen" };
    static readonly string[] CallButtons = {
        "Disconnect", "Disconnect from Voice", "End Call", "Leave Call",
        "Turn On Camera", "Turn Off Camera", "Turn On Video", "Turn Off Video"
    };
    static readonly string[] BlockingButtons = {
        "Go Live", "Start Streaming", "Stop Streaming", "Stop Sharing", "Stop Stream",
        "Stop Sharing Your Screen", "Stop Sharing Screen", "Stop Screen Share", "Stop Screenshare",
        "Stop Screen Sharing", "Change Windows", "Change Screen", "Change Stream", "Stream Settings"
    };
    static readonly Stopwatch Clock = new Stopwatch();
    static readonly StringComparison IgnoreCase = StringComparison.OrdinalIgnoreCase;
    const int TimeLimitMs = 3900;

    delegate bool WindowVisitor(IntPtr window, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowVisitor callback, IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, int relation);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetClassName(IntPtr h, StringBuilder buffer, int size);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
    static extern int GetWindowLong(IntPtr h, int index);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h, int command);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();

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
        if (p.SessionId != Process.GetCurrentProcess().SessionId) return false;
        string file = p.MainModule.FileName;
        foreach (var location in new[] { Environment.SpecialFolder.LocalApplicationData,
            Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86 }) {
            if (!AllowedPath(file, Environment.GetFolderPath(location), p.ProcessName)) continue;
            string vendor = FileVersionInfo.GetVersionInfo(file).CompanyName;
            return String.Equals(vendor, "Discord Inc.", IgnoreCase) || String.Equals(vendor, "Discord Inc", IgnoreCase);
        }
        return false;
    }

    static bool RegularWindow(IntPtr h, int pid)
    {
        int owner;
        if (GetWindowThreadProcessId(h, out owner) == 0 || owner != pid ||
            !IsWindowVisible(h) || !IsWindowEnabled(h) || GetWindow(h, 4) != IntPtr.Zero) return false;
        // Exclude tools, always-on-top popouts, no-activate windows and fixed-size dialogs.
        const int Unwanted = 0x80 | 0x08 | 0x08000000;
        if ((GetWindowLong(h, -20) & Unwanted) != 0 || (GetWindowLong(h, -16) & 0x40000) == 0)
            return false;
        var name = new StringBuilder(128);
        return GetClassName(h, name, name.Capacity) > 0 && name.ToString() == "Chrome_WidgetWin_1";
    }

    static Dictionary<IntPtr, int> Candidates()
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

    // Use native UIA property filters. Do not enumerate channel names, messages,
    // document text, window titles or other user-provided content.
    static Condition NamedButtons(string[] names)
    {
        var options = Array.ConvertAll(names, label => (Condition)new PropertyCondition(
            AutomationElement.NameProperty, label, PropertyConditionFlags.IgnoreCase));
        return new AndCondition(
            new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button),
            new PropertyCondition(AutomationElement.IsOffscreenProperty, false),
            new OrCondition(options));
    }

    static bool InCallControls(AutomationElement button, AutomationElement root)
    {
        AutomationElement item = button;
        Condition peer = NamedButtons(CallButtons);
        bool found = false;
        for (int depth = 1; depth <= 18; depth++) {
            item = TreeWalker.ControlViewWalker.GetParent(item);
            if (item == null) return false;
            if (Automation.Compare(item, root)) return found;
            ControlType type = item.Current.ControlType;
            if (type == ControlType.Window || type == ControlType.Menu || type == ControlType.List ||
                type == ControlType.ListItem || type == ControlType.DataItem || type == ControlType.TreeItem)
                return false;
            if (type == ControlType.Document) return found;
            if (!found && depth <= 4 && item.FindFirst(TreeScope.Descendants, peer) != null) found = true;
        }
        return false;
    }

    static bool SafeAction(int matches, bool blocked, bool enabled, bool toggle, bool inCall)
    {
        return matches == 1 && !blocked && enabled && !toggle && inCall;
    }

    static bool Focused(IntPtr h, int pid)
    {
        return GetForegroundWindow() == h && !IsIconic(h) && RegularWindow(h, pid);
    }

    static int Run(bool share)
    {
        var windows = Candidates();
        if (windows.Count == 0) return Missing;
        if (windows.Count != 1) return Ambiguous;
        foreach (var pair in windows) {
            IntPtr h = pair.Key;
            int pid = pair.Value;
            if (IsIconic(h)) {
                ShowWindowAsync(h, 9); // SW_RESTORE
                for (int i = 0; i < 12 && IsIconic(h); i++) Thread.Sleep(25);
            }
            if (!RegularWindow(h, pid)) return Missing;
            if (!Focused(h, pid)) SetForegroundWindow(h);
            for (int i = 0; i < 12 && !Focused(h, pid); i++) Thread.Sleep(25);
            if (!Focused(h, pid)) return Background;
            if (!share) return Success;

            var root = AutomationElement.FromHandle(h);
            if (root == null || root.Current.ProcessId != pid) return Manual;
            var allowed = NamedButtons(PickerButtons);
            var matches = root.FindAll(TreeScope.Descendants, allowed);
            if (matches.Count != 1) return Manual;
            var button = matches[0];
            if (button.Current.ProcessId != pid || !InCallControls(button, root)) return Manual;
            object pattern;
            if (!button.TryGetCurrentPattern(InvokePattern.Pattern, out pattern) || !(pattern is InvokePattern))
                return Manual;
            // Reject menus, existing dialogs, active-share controls, and any change
            // in the identity of the single matching button before invoking it.
            var blocked = new OrCondition(NamedButtons(BlockingButtons),
                new AndCondition(new PropertyCondition(AutomationElement.IsOffscreenProperty, false),
                    new OrCondition(new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Window),
                                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Menu))));
            if (root.FindFirst(TreeScope.Descendants, blocked) != null) return Manual;
            var fresh = root.FindAll(TreeScope.Descendants, allowed);
            if (fresh.Count != 1 || !Automation.Compare(fresh[0], button)) return Manual;
            object toggle;
            if (!SafeAction(fresh.Count, button.Current.IsOffscreen, button.Current.IsEnabled,
                button.TryGetCurrentPattern(TogglePattern.Pattern, out toggle), true)) return Manual;
            if (Clock.ElapsedMilliseconds >= TimeLimitMs - 200 || !Focused(h, pid)) return Background;
            ((InvokePattern)pattern).Invoke();
            return Success;
        }
        return Missing;
    }

    static int SelfTest()
    {
        // Pure policy and synthetic path tests. This path never enumerates
        // processes, windows or the UI Automation tree.
        string root = @"C:\Fixture";
        if (!AllowedPath(root + @"\Discord\phoenix-2.0.102170\Discord.exe", root, "Discord") ||
            !AllowedPath(root + @"\DiscordPTB\app-1.2.3\DiscordPTB.exe", root, "DiscordPTB") ||
            !AllowedPath(root + @"\DiscordCanary\DiscordCanary.exe", root, "DiscordCanary") ||
            AllowedPath(root + @"\DiscordX\Discord.exe", root, "Discord") ||
            AllowedPath(root + @"\Discord\app-1.2\chrome.exe", root, "Discord") ||
            AllowedPath(root + @"\Discord\Downloads\Discord.exe", root, "Discord") ||
            AllowedPath(root + @"\Chrome\Chrome.exe", root, "Chrome")) return 1;
        foreach (string label in BlockingButtons)
            if (Array.Exists(PickerButtons, n => n.Equals(label, IgnoreCase))) return 1;
        foreach (string reject in new[] { "Share", "Share Screen Now", "Go Live", "Share Your Screen " })
            if (Array.Exists(PickerButtons, n => n.Equals(reject, IgnoreCase))) return 1;
        for (int count = 0; count <= 3; count++)
            for (int mask = 0; mask < 16; mask++)
                if (SafeAction(count, (mask & 1) != 0, (mask & 2) != 0, (mask & 4) != 0,
                    (mask & 8) != 0) != (count == 1 && mask == 10)) return 1;
        Console.WriteLine("CallWindow synthetic tests passed.");
        return 0;
    }

    static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--self-test") return SelfTest();
        if (args.Length != 1 || (args[0] != "--call" && args[0] != "--share")) {
            Console.WriteLine("Usage: CallWindow.exe --call | --share");
            return Usage;
        }
        bool share = args[0] == "--share";
        int result = Unavailable;
        try {
            using (var gate = new Mutex(false, @"Local\DiscordVoice.CallWindow")) {
                try { if (!gate.WaitOne(0)) return Busy; }
                catch (AbandonedMutexException) { /* This instance owns the lock. */ }
                try {
                    Clock.Start();
                    var worker = new Thread(delegate() {
                        try { result = Run(share); }
                        catch (Exception) { result = Unavailable; }
                    });
                    worker.IsBackground = true;
                    worker.SetApartmentState(ApartmentState.MTA);
                    worker.Start();
                    if (!worker.Join(TimeLimitMs)) return Unavailable;
                } finally { gate.ReleaseMutex(); }
            }
        } catch (Exception) { return Unavailable; }
        Console.WriteLine(result == Success ? (share ? "Requested Discord's screen picker." : "Focused Discord.")
            : (share ? "In Discord, choose Share Your Screen in your call." : "Open the Discord desktop window."));
        return result;
    }
}
