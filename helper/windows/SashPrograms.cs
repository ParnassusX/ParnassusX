// Sash Programs, the small Windows program that goes with the extension. It puts the
// windows of other programs in place and starts the ones that are missing.
//
// Chrome starts it when the extension asks something, and it ends once it has
// answered: nothing stays running. It never uses the network. It keeps one file,
// programs.json next to itself: the programs the user has chosen, and how to start
// each of them.
//
// It starts only what is in that file, and the only way into it is a window that is
// open on this computer when the user picks it. The extension never says what to
// start, only which of those. So a layout that comes from somebody else cannot make
// it start anything new.
//
// Opened by hand it installs itself for this user, without administrator rights:
//   SashPrograms.exe            install, and say so in a window
//   SashPrograms.exe /quiet     install without a word
//   SashPrograms.exe /remove    remove everything it has put on the computer
//
// Every Windows 10 and 11 has the compiler for it:
//   %WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe /target:winexe
//     /r:System.Web.Extensions.dll SashPrograms.cs
// That compiler knows C# 5, so newer syntax is out.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;

[assembly: AssemblyTitle("Sash Programs")]
[assembly: AssemblyProduct("Sash")]
[assembly: AssemblyDescription("Reopens programs in their place, for the Sash extension")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace Sash {

static class Program {
  public const string Version = "1.0";

  [STAThread]
  static int Main(string[] args) {
    Native.SeeRealPixels();
    try {
      if (args.Any(arg => arg.StartsWith("chrome-extension://", StringComparison.Ordinal))) return Host.Run();
      return Setup.Run(args);
    } catch (Exception error) {
      Trace.WriteLine(error);
      return 1;
    }
  }
}

// ---- Talking with the extension -------------------------------------------------

// A message is its length in four bytes, then JSON.
static class Host {
  const int Longest = 4 * 1024 * 1024;

  public static int Run() {
    using (Stream input = Console.OpenStandardInput())
    using (Stream output = Console.OpenStandardOutput()) {
      for (;;) {
        byte[] length = Read(input, 4);
        if (length == null) return 0; // Chrome has closed the conversation
        int size = BitConverter.ToInt32(length, 0);
        if (size <= 0 || size > Longest) return 1;
        byte[] body = Read(input, size);
        if (body == null) return 1;
        byte[] answer = Encoding.UTF8.GetBytes(Json.Write(Answer(Encoding.UTF8.GetString(body))));
        output.Write(BitConverter.GetBytes(answer.Length), 0, 4);
        output.Write(answer, 0, answer.Length);
        output.Flush();
      }
    }
  }

  static byte[] Read(Stream input, int count) {
    var buffer = new byte[count];
    for (int at = 0; at < count;) {
      int n = input.Read(buffer, at, count - at);
      if (n == 0) return null;
      at += n;
    }
    return buffer;
  }

  static IDictionary<string, object> Answer(string text) {
    try {
      var message = new Message(Json.Read(text));
      switch (message.Text("do")) {
        case "hello": return Reply("version", Program.Version, "monitors", Screens.Describe());
        case "list": return Reply("monitors", Screens.Describe(), "windows", Desk.List());
        case "choose": return Reply("programs", Desk.Choose(message.List("windows")));
        case "open": return Reply("programs", Desk.Open(message.Items("programs"), message.Flag("raise"), message.Number("seconds", 40)));
        case "put": return Reply("moved", Desk.PutBack(message.Items("windows")));
        default: return Failure("unknown request");
      }
    } catch (Exception error) {
      return Failure(error.Message);
    }
  }

  static IDictionary<string, object> Reply(params object[] pairs) {
    var reply = new Dictionary<string, object> { { "ok", true } };
    for (int i = 0; i < pairs.Length; i += 2) reply[(string)pairs[i]] = pairs[i + 1];
    return reply;
  }

  static IDictionary<string, object> Failure(string why) {
    return new Dictionary<string, object> { { "ok", false }, { "error", why } };
  }
}

static class Json {
  static JavaScriptSerializer Serializer() { return new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 20 }; }
  public static string Write(object value) { return Serializer().Serialize(value); }
  public static IDictionary<string, object> Read(string text) {
    return Serializer().DeserializeObject(text) as IDictionary<string, object> ?? new Dictionary<string, object>();
  }
}

// Reads what came in without trusting it: a missing or odd value counts as nothing.
class Message {
  readonly IDictionary<string, object> values;
  public Message(IDictionary<string, object> values) { this.values = values; }
  object Get(string key) { object value; return values.TryGetValue(key, out value) ? value : null; }
  public string Text(string key) { return Get(key) as string ?? ""; }
  public bool Flag(string key) { return Get(key) as bool? == true; }
  public double Number(string key, double otherwise) {
    object value = Get(key);
    if (!(value is int || value is long || value is decimal || value is double)) return otherwise;
    double number = Convert.ToDouble(value, CultureInfo.InvariantCulture);
    return double.IsNaN(number) || double.IsInfinity(number) ? otherwise : number;
  }
  public List<string> List(string key) {
    var list = Get(key) as IEnumerable;
    return list == null || Get(key) is string ? new List<string>() : list.OfType<string>().Take(200).ToList();
  }
  public List<Message> Items(string key) {
    var list = Get(key) as IEnumerable;
    return list == null ? new List<Message>() : list.OfType<IDictionary<string, object>>().Take(100).Select(item => new Message(item)).ToList();
  }
}

// ---- Screens ----------------------------------------------------------------------

class Monitor {
  public string Name;
  public bool Primary;
  public Rect Bounds, Work;
  public double Scale;
}

static class Screens {
  public static List<Monitor> All() {
    var found = new List<Monitor>();
    Native.EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr handle, IntPtr dc, ref Rect area, IntPtr data) => {
      found.Add(Of(handle));
      return true;
    }, IntPtr.Zero);
    return found;
  }

  public static Monitor Of(IntPtr handle) {
    var info = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
    Native.GetMonitorInfo(handle, ref info);
    uint x = 96, y = 96;
    try { Native.GetDpiForMonitor(handle, 0, out x, out y); } catch (EntryPointNotFoundException) { } catch (DllNotFoundException) { }
    return new Monitor { Name = info.Device, Primary = (info.Flags & 1) != 0, Bounds = info.Bounds, Work = info.Work, Scale = x / 96.0 };
  }

  // In real pixels. The extension finds out which of Chrome's screens each one is.
  public static object Describe() {
    return All().Select(monitor => new Dictionary<string, object> {
      { "name", monitor.Name }, { "primary", monitor.Primary }, { "scale", monitor.Scale },
      { "left", monitor.Bounds.Left }, { "top", monitor.Bounds.Top }, { "width", monitor.Bounds.Width }, { "height", monitor.Bounds.Height },
    }).ToList();
  }
}

// ---- Windows ----------------------------------------------------------------------

// Where a window is: on which monitor, as parts of the space the taskbar leaves free.
class Place {
  public string Monitor;
  public double X, Y, W, H;
  public bool Maximized;

  public static Place From(Message message) {
    return new Place {
      Monitor = message.Text("monitor"), Maximized = message.Text("state") == "maximized",
      X = Part(message.Number("x", 0)), Y = Part(message.Number("y", 0)), W = Part(message.Number("w", 1)), H = Part(message.Number("h", 1)),
    };
  }
  static double Part(double value) { return Math.Max(0, Math.Min(1, value)); }

  public void Describe(IDictionary<string, object> into) {
    into["monitor"] = Monitor;
    into["x"] = Math.Round(X, 5); into["y"] = Math.Round(Y, 5); into["w"] = Math.Round(W, 5); into["h"] = Math.Round(H, 5);
    into["state"] = Maximized ? "maximized" : "normal";
  }
}

class Window {
  public IntPtr Handle;
  public string Title;
  public How How; // how to start its program, null when nobody can tell
  public bool Away; // on another virtual desktop
  public List<string> Behind; // folders in its other tabs
}

// Windows hides what is on another virtual desktop and what it keeps ready for later in
// the same way. Only the first is a window for the user, and only this can tell.
static class Desktops {
  static IVirtualDesktopManager manager;
  public static bool IsOnAnother(IntPtr window) {
    if (Native.Cloaked(window) != Native.DWM_CLOAKED_SHELL) return false;
    try {
      if (manager == null) manager = (IVirtualDesktopManager)new VirtualDesktopManager();
      int here;
      Guid desktop;
      return manager.IsWindowOnCurrentVirtualDesktop(window, out here) == 0 && here == 0 && manager.GetWindowDesktopId(window, out desktop) == 0 && desktop != Guid.Empty;
    } catch (COMException) { return false; }
  }
}

static class Windows {
  // What a window belongs to does not change, and finding out takes time. But a browser
  // shows its window a moment before it says of which profile it is: a new one is asked again.
  static readonly Dictionary<string, How> Known = new Dictionary<string, How>();
  static readonly Dictionary<string, DateTime> AskUntil = new Dictionary<string, DateTime>();
  static How WhatIs(IntPtr handle, uint process, string title, bool isNew) {
    string which = handle + " " + process;
    How how;
    if (!Known.TryGetValue(which, out how)) AskUntil[which] = isNew ? DateTime.UtcNow.AddSeconds(10) : DateTime.MinValue;
    else if ((how != null && how.Kind == "command") || DateTime.UtcNow > AskUntil[which]) return how;
    return Known[which] = How.Of(handle, process, title);
  }

  // What people call a window: what Alt+Tab shows. Not the pieces of the desktop, not
  // the ones that a packaged program keeps ready out of sight.
  // elsewhere: also those minimized or on another virtual desktop.
  public static List<Window> Open(bool elsewhere, bool withFolders) {
    var found = new List<Window>();
    bool again = Known.Count > 0; // at the first look nothing is new
    uint me = (uint)Process.GetCurrentProcess().Id;
    var folders = withFolders ? Folders.Open() : new Dictionary<IntPtr, List<string>>();
    Native.EnumWindows((handle, data) => {
      if (!Native.IsWindowVisible(handle)) return true;
      int style = Native.GetWindowLong(handle, Native.GWL_EXSTYLE);
      bool wanted = (style & Native.WS_EX_APPWINDOW) != 0;
      if (!wanted && ((style & (Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE)) != 0 || BelongsToAnother(handle))) return true;
      bool away = Native.Cloaked(handle) != 0;
      if (away && !(elsewhere && Desktops.IsOnAnother(handle))) return true;
      if (!elsewhere && Native.IsIconic(handle)) return true;
      string kind = Native.ClassOf(handle);
      if (NotWindows.Contains(kind)) return true;
      string title = Native.TitleOf(handle);
      if (title.Length == 0) return true;

      uint process;
      Native.GetWindowThreadProcessId(handle, out process);
      if (kind == "ApplicationFrameWindow") process = Native.ProcessInside(handle, process);
      if (process == me) return true;
      List<string> here; // a folder window can show several, one for each tab
      How how = folders.TryGetValue(handle, out here) ? How.Folder(here[0]) : WhatIs(handle, process, title, again);
      found.Add(new Window { Handle = handle, Title = title, How = how, Away = away, Behind = here == null ? new List<string>() : here.Skip(1).Select(path => How.Folder(path).Id).ToList() });
      return true;
    }, IntPtr.Zero);
    return found;
  }

  static readonly string[] NotWindows = { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Windows.UI.Core.CoreWindow" };

  // A dialog belongs to the window it covers. Older programs give every window an owner
  // that nobody can see: that one does not count.
  static bool BelongsToAnother(IntPtr handle) {
    IntPtr owner = Native.GetWindow(handle, Native.GW_OWNER);
    Rect area;
    return owner != IntPtr.Zero && Native.IsWindowVisible(owner) && Native.GetWindowRect(owner, out area) && area.Width > 0 && area.Height > 0;
  }

  // Windows lets nobody move the window of a program that runs as administrator.
  public static bool CanMove(IntPtr handle) {
    return Native.SetWindowPos(handle, IntPtr.Zero, 0, 0, 0, 0, Native.SWP_NOSIZE | Native.SWP_NOMOVE | Native.SWP_NOZORDER | Native.SWP_NOACTIVATE) || Marshal.GetLastWin32Error() != Native.ERROR_ACCESS_DENIED;
  }

  public static Place PlaceOf(IntPtr handle) {
    Monitor monitor = Screens.Of(Native.MonitorFromWindow(handle, 2));
    if (Native.IsZoomed(handle)) return new Place { Monitor = monitor.Name, W = 1, H = 1, Maximized = true };
    Rect frame = Native.VisibleFrame(handle);
    return new Place {
      Monitor = monitor.Name,
      X = (double)(frame.Left - monitor.Work.Left) / monitor.Work.Width, Y = (double)(frame.Top - monitor.Work.Top) / monitor.Work.Height,
      W = (double)frame.Width / monitor.Work.Width, H = (double)frame.Height / monitor.Work.Height,
    };
  }

  // The visible frame of a window goes exactly where it is told; around it Windows
  // keeps a border that cannot be seen. More than one round: a window that crosses to
  // a monitor with another zoom changes size by itself, and some programs answer late.
  // Returns "moved", "there" when it was already in place, or "refused".
  public static string Put(IntPtr handle, Place place, Monitor monitor) {
    if (place.Maximized && Native.IsZoomed(handle) && Screens.Of(Native.MonitorFromWindow(handle, 2)).Name == monitor.Name) return "there";
    var target = new Rect {
      Left = monitor.Work.Left + (int)Math.Round(place.X * monitor.Work.Width),
      Top = monitor.Work.Top + (int)Math.Round(place.Y * monitor.Work.Height),
      Right = monitor.Work.Left + (int)Math.Round(Math.Min(1, place.X + place.W) * monitor.Work.Width),
      Bottom = monitor.Work.Top + (int)Math.Round(Math.Min(1, place.Y + place.H) * monitor.Work.Height),
    };
    if (place.Maximized) target = monitor.Work.Shrunk(0.08);
    return PutAt(handle, target, place.Maximized);
  }

  public static string PutAt(IntPtr handle, Rect target, bool maximized) {
    bool fixedSize = (Native.GetWindowLong(handle, Native.GWL_STYLE) & Native.WS_THICKFRAME) == 0;
    bool woken = false;
    Rect first = Native.VisibleFrame(handle);
    if (Native.IsIconic(handle) || Native.IsZoomed(handle)) {
      if (!Native.ShowWindowAsync(handle, Native.SW_SHOWNOACTIVATE) && Marshal.GetLastWin32Error() == Native.ERROR_ACCESS_DENIED) return "refused";
      if (Native.IsZoomed(handle)) Native.ShowWindowAsync(handle, Native.SW_RESTORE);
      for (int i = 0; i < 20 && (Native.IsIconic(handle) || Native.IsZoomed(handle)); i++) Thread.Sleep(25);
      woken = true;
    }
    for (int round = 0; round < 4; round++) {
      Rect frame = Native.VisibleFrame(handle), whole;
      if (frame.Near(target, fixedSize)) break;
      Native.GetWindowRect(handle, out whole);
      int left = target.Left + whole.Left - frame.Left, top = target.Top + whole.Top - frame.Top;
      int width = target.Width + whole.Width - frame.Width, height = target.Height + whole.Height - frame.Height;
      uint how = Native.SWP_NOZORDER | Native.SWP_NOACTIVATE | Native.SWP_ASYNCWINDOWPOS | (fixedSize ? Native.SWP_NOSIZE : 0);
      if (!Native.SetWindowPos(handle, IntPtr.Zero, left, top, width, height, how)) return "refused"; // it runs as administrator
      Thread.Sleep(round == 0 ? 60 : 150);
    }
    if (maximized) Native.ShowWindowAsync(handle, Native.SW_MAXIMIZE);
    // One that will not be that small ends up where it already was.
    return woken || maximized || !Native.VisibleFrame(handle).Near(first, false) ? "moved" : "there";
  }
}

// ---- What a window belongs to, and how to start it again ----------------------------

class How {
  public string Id, Name, Kind, Start, With;

  static string Hash(string text) {
    using (var sha = SHA256.Create()) return string.Concat(sha.ComputeHash(Encoding.UTF8.GetBytes(text.ToLowerInvariant())).Take(8).Select(b => b.ToString("x2")));
  }
  How(string kind, string key, string name, string start, string with) {
    Kind = kind; Id = Hash(kind + "|" + key); Name = name.Length > 80 ? name.Substring(0, 80) : name; Start = start; With = with;
  }
  public How(Message saved, string id) {
    Id = id; Name = saved.Text("name"); Kind = saved.Text("kind"); Start = saved.Text("start"); With = saved.Text("with");
  }

  public static How Folder(string path) {
    string name = Path.GetFileName(path.TrimEnd('\\'));
    return new How("folder", path, name.Length > 0 ? name : path, path, "");
  }

  public static How Of(IntPtr window, uint process, string title) {
    string path = Native.PathOf(process);

    // Programs that show several things in one say themselves how to open each again:
    // Chrome and Edge for every profile and every installed web app.
    string named, command, called;
    Native.TaskbarSays(window, out named, out command, out called);
    if (named != null && command != null) {
      string start, with;
      Split(command, out start, out with);
      return new How("command", named, NameOf(path, called, title), start, with);
    }

    // Programs from the Microsoft Store, whose folder changes at every update, and those
    // that say which entry of the Start menu they are: LibreOffice Calc and Writer are one
    // program, and only that name tells them apart.
    foreach (string app in new[] { Native.AppOf(process), named }) {
      string listed = app == null ? null : Native.AppName(app);
      if (listed != null) return new How("app", app, listed, app, "");
    }

    if (path == null) return null;
    if (path.Equals(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), StringComparison.OrdinalIgnoreCase)) return null; // Explorer, but not at a folder
    string what = WhatItWasGiven(path, process, title);
    return new How("program", Lasting(path) + (what.Length > 0 ? "|" + what : ""), NameOf(path, null, title), path, what);
  }

  // Many programs live in a folder named after their version. At the next update that
  // folder is gone, so the version does not count to recognise the program.
  static readonly Regex VersionFolder = new Regex(@"\\(app-)?\d+(\.\d+)+\\", RegexOptions.IgnoreCase);
  static string Lasting(string path) { return VersionFolder.Replace(path, @"\*\"); }

  // Where the program is now, and what to give it. The folder of the version before stays
  // for a while after an update, so the newest one counts, or the starter that knows it:
  // Discord's own icon runs "Update.exe --processStart Discord.exe".
  static void Locate(ref string path, ref string with) {
    Match version = VersionFolder.Match(path);
    if (!version.Success) return;
    string home = path.Substring(0, version.Index), rest = path.Substring(version.Index + version.Length);
    string starter = Path.Combine(home, rest), updater = Path.Combine(home, "Update.exe");
    if (File.Exists(starter)) { path = starter; return; }
    if (File.Exists(updater) && version.Value.StartsWith("\\app-", StringComparison.OrdinalIgnoreCase)) {
      with = "--processStart \"" + rest + "\"" + (with.Length > 0 ? " --process-start-args \"" + with.Replace("\"", "\\\"") + "\"" : "");
      path = updater;
      return;
    }
    if (!Directory.Exists(home)) return;
    path = Directory.GetDirectories(home).OrderByDescending(Directory.GetLastWriteTimeUtc)
      .Where(dir => VersionFolder.IsMatch(dir + "\\")).Select(dir => Path.Combine(dir, rest)).FirstOrDefault(File.Exists) ?? path;
  }

  // Programs that mean nothing without the file they run.
  static readonly string[] Runners = { "java.exe", "javaw.exe", "python.exe", "pythonw.exe", "mmc.exe", "mshta.exe", "wscript.exe" };

  // A program is started again as if from the menu. Of what it was started with only a
  // file counts: the document that the title names, or what a runner runs. The rest is
  // often there for once only, like "start hidden", or is a secret.
  static string WhatItWasGiven(string path, uint process, string title) {
    string command = Native.CommandLineOf(process);
    if (string.IsNullOrEmpty(command)) return "";
    string start, with;
    Split(command, out start, out with);
    bool runner = Runners.Contains(Path.GetFileName(path).ToLowerInvariant());
    string before = "";
    foreach (Match word in Regex.Matches(with, "\"([^\"]+)\"|(\\S+)")) {
      string value = word.Groups[1].Success ? word.Groups[1].Value : word.Groups[2].Value;
      bool there = value.Length > 3 && !value.StartsWith("-") && !value.StartsWith("/") && value.IndexOfAny(Path.GetInvalidPathChars()) < 0 && Path.IsPathRooted(value) && (File.Exists(value) || Directory.Exists(value));
      if (there && runner) return (before == "-jar" ? "-jar " : "") + "\"" + value + "\"";
      string name = there ? Path.GetFileNameWithoutExtension(value.TrimEnd('\\')) : "";
      if (name.Length > 0 && title.IndexOf(name, StringComparison.CurrentCultureIgnoreCase) >= 0) return "\"" + value + "\"";
      before = value;
    }
    return "";
  }

  // "C:\a b\c.exe" --x=1   ->   C:\a b\c.exe   and   --x=1
  static void Split(string command, out string start, out string with) {
    command = command.Trim();
    if (command.StartsWith("\"")) {
      int end = command.IndexOf('"', 1);
      if (end > 0) { start = command.Substring(1, end - 1); with = command.Substring(end + 1).Trim(); return; }
    }
    int program = command.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
    int cut = program >= 0 && (program + 4 == command.Length || command[program + 4] == ' ') ? program + 4 : command.IndexOf(' ');
    if (cut < 0) cut = command.Length;
    start = command.Substring(0, cut); with = command.Substring(cut).Trim();
  }

  static string NameOf(string path, string called, string title) {
    if (!string.IsNullOrEmpty(called) && !called.StartsWith("@")) return called;
    try {
      string described = path == null ? null : FileVersionInfo.GetVersionInfo(path).FileDescription;
      if (!string.IsNullOrWhiteSpace(described)) return described.Trim();
    } catch (FileNotFoundException) { }
    return path == null ? title : Path.GetFileNameWithoutExtension(path);
  }

  // Through the shell, as if the user had opened it: the program does not depend on this
  // process, nor on Chrome.
  public void Launch() {
    if (Kind == "app") { Native.OpenApp(Start); return; }
    string file = Start, with = With;
    if (Kind == "program") Locate(ref file, ref with);
    var start = new ProcessStartInfo(file, with) { UseShellExecute = true, ErrorDialog = false };
    if (Kind == "folder") start = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), "\"" + Start + "\"") { UseShellExecute = true };
    else if (Path.IsPathRooted(file)) start.WorkingDirectory = Path.GetDirectoryName(file);
    using (Process.Start(start)) { }
  }

  public IDictionary<string, object> Saved() {
    return new Dictionary<string, object> { { "name", Name }, { "kind", Kind }, { "start", Start }, { "with", With } };
  }
}

// The folders open in Explorer, by window: one for each of its tabs.
static class Folders {
  public static Dictionary<IntPtr, List<string>> Open() {
    var found = new Dictionary<IntPtr, List<string>>();
    object shell = null, windows = null;
    try {
      shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
      windows = Call(shell, "Windows", BindingFlags.InvokeMethod);
      int count = (int)Call(windows, "Count", BindingFlags.GetProperty);
      for (int i = 0; i < count; i++) {
        object window = Call(windows, "Item", BindingFlags.InvokeMethod, i);
        if (window == null) continue;
        try {
          string address = Call(window, "LocationURL", BindingFlags.GetProperty) as string;
          Uri uri;
          if (string.IsNullOrEmpty(address) || !Uri.TryCreate(address, UriKind.Absolute, out uri) || !uri.IsFile) continue;
          var handle = new IntPtr(Convert.ToInt64(Call(window, "HWND", BindingFlags.GetProperty)));
          if (!found.ContainsKey(handle)) found[handle] = new List<string>();
          found[handle].Add(uri.LocalPath);
        } catch (TargetInvocationException) { // a window that is closing
        } finally { Marshal.ReleaseComObject(window); }
      }
    } catch (COMException) { // no Explorer
    } catch (TargetInvocationException) {
    } finally {
      if (windows != null) Marshal.ReleaseComObject(windows);
      if (shell != null) Marshal.ReleaseComObject(shell);
    }
    return found;
  }
  static object Call(object target, string name, BindingFlags how, params object[] args) {
    return target.GetType().InvokeMember(name, how, null, target, args, CultureInfo.InvariantCulture);
  }
}

// ---- The programs the user has chosen ------------------------------------------------

static class Catalogue {
  static string FilePath { get { return Path.Combine(Setup.Home, "programs.json"); } }

  static T Alone<T>(Func<T> work) {
    using (var mutex = new Mutex(false, @"Local\SashPrograms")) {
      try { mutex.WaitOne(5000); } catch (AbandonedMutexException) { }
      try { return work(); } finally { try { mutex.ReleaseMutex(); } catch (ApplicationException) { } }
    }
  }

  static IDictionary<string, object> Read() {
    try { return File.Exists(FilePath) ? Json.Read(File.ReadAllText(FilePath, Encoding.UTF8)) : new Dictionary<string, object>(); }
    catch (ArgumentException) { return new Dictionary<string, object>(); } // damaged: the user can choose again
  }
  static void Write(IDictionary<string, object> all) {
    Directory.CreateDirectory(Setup.Home);
    string fresh = FilePath + ".new";
    File.WriteAllText(fresh, Json.Write(all), new UTF8Encoding(false));
    if (File.Exists(FilePath)) File.Replace(fresh, FilePath, null); else File.Move(fresh, FilePath);
  }

  public static void Add(IEnumerable<How> chosen) {
    Alone(() => {
      var all = Read();
      foreach (How how in chosen) all[how.Id] = how.Saved();
      Write(all);
      return 0;
    });
  }

  public static Dictionary<string, How> All() {
    return Alone(() => Read()).Where(entry => entry.Value is IDictionary<string, object>)
      .ToDictionary(entry => entry.Key, entry => new How(new Message((IDictionary<string, object>)entry.Value), entry.Key));
  }
}

// ---- What the extension can ask --------------------------------------------------------

static class Desk {
  static string Text(IntPtr handle) { return handle.ToInt64().ToString(CultureInfo.InvariantCulture); }
  static IntPtr Handle(string text) { long value; return long.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out value) ? new IntPtr(value) : IntPtr.Zero; }

  static IDictionary<string, object> Describe(Window window) {
    var about = new Dictionary<string, object> { { "window", Text(window.Handle) }, { "id", window.How.Id }, { "name", window.How.Name }, { "kind", window.How.Kind }, { "title", window.Title } };
    Windows.PlaceOf(window.Handle).Describe(about);
    if (!Windows.CanMove(window.Handle)) about["refused"] = true;
    return about;
  }

  public static object List() {
    return Windows.Open(false, true).Where(window => window.How != null).Select(Describe).ToList();
  }

  public static object Choose(List<string> wanted) {
    var handles = new HashSet<IntPtr>(wanted.Select(Handle));
    var chosen = Windows.Open(false, true).Where(window => window.How != null && handles.Contains(window.Handle)).ToList();
    Catalogue.Add(chosen.Select(window => window.How));
    return chosen.Select(Describe).ToList();
  }

  // Two at the same time would move the same windows against each other. The newest one
  // counts: whoever was at work hears about it and stops.
  sealed class Turn : IDisposable {
    readonly EventWaitHandle stop = new EventWaitHandle(false, EventResetMode.ManualReset, @"Local\SashProgramsStop");
    readonly Mutex busy = new Mutex(false, @"Local\SashProgramsBusy");
    public Turn() {
      stop.Set();
      try { busy.WaitOne(10000); } catch (AbandonedMutexException) { }
      stop.Reset();
    }
    public bool IsOver { get { return stop.WaitOne(0); } }
    public void Dispose() {
      try { busy.ReleaseMutex(); } catch (ApplicationException) { }
      busy.Dispose();
      stop.Dispose();
    }
  }

  // One program of the layout: the window it has, or is waiting for.
  class Wanted {
    public string Id, Result = "";
    public Place Place;
    public How How;
    public IntPtr Window;
    public Dictionary<string, object> Before;
    public DateTime Until; // how long to wait for its window
    public DateTime Since = DateTime.MaxValue; // when its window was put in place
    public int Again;
  }

  // Puts the windows that are open in place, and starts the programs that have none.
  // Then stays a little: a program often shows a splash first, or goes back by itself to
  // where it was the last time.
  public static object Open(List<Message> programs, bool raise, double seconds) {
    using (var turn = new Turn()) {
      var known = Catalogue.All();
      var wanted = programs.Select(program => new Wanted { Id = program.Text("id"), Place = Place.From(program) }).ToList();
      bool folders = wanted.Any(one => known.ContainsKey(one.Id) && known[one.Id].Kind == "folder");
      Func<List<Window>> look = () => Windows.Open(true, folders).Where(window => window.How != null).ToList();
      // Read again every time: while programs start, a monitor can come or go.
      Func<Wanted, string> put = one => {
        var monitors = Screens.All();
        return Windows.Put(one.Window, one.Place, monitors.FirstOrDefault(monitor => monitor.Name == one.Place.Monitor) ?? monitors.First(monitor => monitor.Primary));
      };

      var open = look();
      var before = new HashSet<IntPtr>(open.Select(window => window.Handle));
      var taken = new HashSet<IntPtr>();
      foreach (Wanted one in wanted) {
        if (!known.TryGetValue(one.Id, out one.How)) { one.Result = "unknown"; continue; }
        // Of several windows of the same program, the one that has to move least.
        Window window = open.Where(candidate => candidate.How.Id == one.Id && !taken.Contains(candidate.Handle)).OrderBy(candidate => Distance(Windows.PlaceOf(candidate.Handle), one.Place)).FirstOrDefault();
        if (window == null) {
          if (open.Any(candidate => candidate.Behind.Contains(one.Id))) one.Result = "there"; // a folder in a tab of another window
          continue;
        }
        taken.Add(window.Handle);
        one.Window = window.Handle;
        one.Before = Remember(window.Handle);
        one.Result = put(one);
        if (window.Away && one.Result != "refused") one.Result = "away";
      }

      // One at a time, so that a slow computer is not overwhelmed. Just after the sign-in
      // Windows is starting programs too: they get a chance to come by themselves.
      var waiting = wanted.Where(one => one.Result == "").ToList();
      var toStart = new Queue<Wanted>(waiting);
      DateTime now = DateTime.UtcNow, end = now.AddSeconds(Math.Max(1, Math.Min(120, seconds))), next = SignedInJustNow() ? now.AddSeconds(15) : now;
      while (waiting.Count > 0 && now < end && !turn.IsOver) {
        if (toStart.Count > 0 && now >= next) {
          Wanted one = toStart.Dequeue();
          if (one.Window == IntPtr.Zero) {
            try { one.How.Launch(); } catch (Exception error) { Trace.WriteLine(error); one.Result = "failed"; waiting.Remove(one); }
            // Many programs only ever have one window: if that is already somewhere else, no other comes.
            one.Until = open.Any(window => window.How.Id == one.Id) ? now.AddSeconds(8) : end;
            next = now.AddMilliseconds(700);
          }
        }
        Thread.Sleep(200);
        now = DateTime.UtcNow;
        var windows = look();
        foreach (Wanted one in waiting.ToList()) Follow(one, windows, before, taken, put, now, waiting);
      }
      if (raise && !turn.IsOver) foreach (Wanted one in wanted.Where(one => one.Window != IntPtr.Zero)) Native.BringForward(one.Window);
      return wanted.Select(one => {
        var about = new Dictionary<string, object> { { "id", one.Id }, { "result", one.Result == "" ? "slow" : one.Result } };
        if (one.How != null) about["name"] = one.How.Name;
        if (one.Before != null) about["before"] = one.Before;
        return about;
      }).ToList();
    }
  }

  // Looks after one program that has been started. Its first window is not always the
  // right one: a window that cannot be resized may be a splash, or a sign-in. It is put
  // in place, but another one of the program takes over when it comes.
  static void Follow(Wanted one, List<Window> windows, HashSet<IntPtr> before, HashSet<IntPtr> taken, Func<Wanted, string> put, DateTime now, List<Wanted> waiting) {
    if (one.Window != IntPtr.Zero && !Native.IsWindowVisible(one.Window)) { taken.Remove(one.Window); one.Window = IntPtr.Zero; one.Result = ""; }
    if (one.Window == IntPtr.Zero || !Native.IsResizable(one.Window)) {
      // A new window, or one that was hidden: programs that live near the clock only show themselves.
      Window window = windows.Where(candidate => candidate.How.Id == one.Id && !taken.Contains(candidate.Handle) && (one.Window == IntPtr.Zero || Native.IsResizable(candidate.Handle)))
        .OrderByDescending(candidate => Native.IsResizable(candidate.Handle)).ThenBy(candidate => before.Contains(candidate.Handle)).FirstOrDefault();
      if (window != null) {
        one.Window = window.Handle;
        taken.Add(window.Handle);
        one.Result = put(one) == "refused" ? "refused" : "started";
        one.Since = now;
        if (one.Result == "refused") waiting.Remove(one);
        return;
      }
      if (one.Window == IntPtr.Zero) {
        if (windows.Any(candidate => candidate.Behind.Contains(one.Id))) { one.Result = "started"; waiting.Remove(one); } // a folder that came as a tab
        else if (one.Until != DateTime.MinValue && now > one.Until) waiting.Remove(one);
        return;
      }
    }
    // The user has taken it: leave it there.
    if (Native.IsBeingMoved(one.Window)) { waiting.Remove(one); return; }
    if (one.Again < 3 && put(one) == "moved") one.Again++;
    if (now - one.Since > TimeSpan.FromSeconds(Native.IsResizable(one.Window) ? 6 : 15)) waiting.Remove(one);
  }

  static bool SignedInJustNow() {
    try { return Process.GetProcessesByName("explorer").Select(shell => DateTime.Now - shell.StartTime).DefaultIfEmpty(TimeSpan.MaxValue).Max() < TimeSpan.FromSeconds(90); }
    catch (Exception error) { Trace.WriteLine(error); return false; } // it may not be ours to ask
  }

  static double Distance(Place a, Place b) {
    return (a.Monitor == b.Monitor ? 0 : 10) + Math.Abs(a.X - b.X) + Math.Abs(a.Y - b.Y) + Math.Abs(a.W - b.W) + Math.Abs(a.H - b.H);
  }

  // Enough to put it back exactly there, in real pixels.
  static Dictionary<string, object> Remember(IntPtr handle) {
    bool minimized = Native.IsIconic(handle), maximized = Native.IsZoomed(handle);
    Rect frame = minimized || maximized ? Native.NormalFrame(handle) : Native.VisibleFrame(handle);
    return new Dictionary<string, object> {
      { "window", Text(handle) }, { "left", frame.Left }, { "top", frame.Top }, { "width", frame.Width }, { "height", frame.Height },
      { "state", minimized ? "minimized" : maximized ? "maximized" : "normal" },
    };
  }

  public static int PutBack(List<Message> windows) {
    int moved = 0;
    foreach (Message window in windows) {
      IntPtr handle = Handle(window.Text("window"));
      if (!Native.IsWindow(handle)) continue;
      int left = (int)window.Number("left", 0), top = (int)window.Number("top", 0);
      var target = new Rect { Left = left, Top = top, Right = left + (int)window.Number("width", 800), Bottom = top + (int)window.Number("height", 600) };
      if (Windows.PutAt(handle, target, window.Text("state") == "maximized") == "refused") continue;
      if (window.Text("state") == "minimized") Native.ShowWindowAsync(handle, Native.SW_SHOWMINNOACTIVE);
      moved++;
    }
    return moved;
  }
}

// ---- Installing itself --------------------------------------------------------------------

static class Setup {
  const string HostName = "com.sash.programs";
  // Who may talk to this program: the extension from the store, and the one built from
  // the source (tools/package.js --trial).
  static readonly string[] Extensions = { "EXTENSION_IDS" };
  static readonly string[] Browsers = { @"Google\Chrome", @"Chromium", @"Google\Chrome for Testing", @"Microsoft\Edge", @"BraveSoftware\Brave-Browser", @"Vivaldi" };
  const string Listed = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\SashPrograms";

  public static string Home { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Sash"); } }
  static string Installed { get { return Path.Combine(Home, "SashPrograms.exe"); } }

  static bool Italian { get { return CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "it"; } }
  static string Say(string english, string italian) { return Italian ? italian : english; }

  public static int Run(string[] args) {
    bool quiet = args.Contains("/quiet"), remove = args.Contains("/remove");
    if (remove && !quiet && !Ask(Say("Remove Sash Programs from this computer? The extension stays.", "Rimuovere Sash Programs da questo computer? L'estensione resta."))) return 0;
    if (args.Contains("/finish")) { Finish(); return 0; }
    try {
      if (remove) Remove(); else Install();
    } catch (Exception error) {
      if (quiet) throw;
      Tell(Say("It did not work: ", "Non è riuscito: ") + error.Message);
      return 1;
    }
    if (!quiet) Tell(remove ? Say("Removed.", "Rimosso.") : Say("Ready. Go back to Sash in Chrome.", "Pronto. Torna a Sash in Chrome."));
    return 0;
  }

  static void Install() {
    Directory.CreateDirectory(Home);
    string here = Assembly.GetExecutingAssembly().Location;
    // Its bytes, not the file: a copy would carry the mark of what comes from the internet.
    if (!here.Equals(Installed, StringComparison.OrdinalIgnoreCase)) {
      // One that is at work cannot be overwritten, but it can step aside.
      string old = Installed + ".old";
      if (File.Exists(old)) File.Delete(old);
      if (File.Exists(Installed)) File.Move(Installed, old);
      File.WriteAllBytes(Installed, File.ReadAllBytes(here));
      try { File.Delete(old); } catch (UnauthorizedAccessException) { } // the next time
    }
    string manifest = Path.Combine(Home, HostName + ".json");
    File.WriteAllText(manifest, Json.Write(new Dictionary<string, object> {
      { "name", HostName }, { "description", "Sash Programs" }, { "path", Installed }, { "type", "stdio" },
      { "allowed_origins", Extensions.Select(id => "chrome-extension://" + id + "/").ToArray() },
    }), new UTF8Encoding(false));
    foreach (string browser in Browsers) {
      using (RegistryKey key = Registry.CurrentUser.CreateSubKey(@"Software\" + browser + @"\NativeMessagingHosts\" + HostName)) key.SetValue("", manifest);
    }
    // So that it is where people look for what is installed, and can be removed from there.
    using (RegistryKey key = Registry.CurrentUser.CreateSubKey(Listed)) {
      key.SetValue("DisplayName", "Sash Programs");
      key.SetValue("DisplayVersion", Program.Version);
      key.SetValue("Publisher", "Sash");
      key.SetValue("DisplayIcon", Installed);
      key.SetValue("UninstallString", "\"" + Installed + "\" /remove");
      key.SetValue("QuietUninstallString", "\"" + Installed + "\" /remove /quiet");
      key.SetValue("NoModify", 1);
      key.SetValue("NoRepair", 1);
    }
  }

  static void Remove() {
    foreach (string browser in Browsers) Registry.CurrentUser.DeleteSubKeyTree(@"Software\" + browser + @"\NativeMessagingHosts\" + HostName, false);
    Registry.CurrentUser.DeleteSubKeyTree(Listed, false);
    foreach (string name in new[] { "programs.json", "programs.json.new", HostName + ".json" }) File.Delete(Path.Combine(Home, name));
    // A program cannot delete itself while it runs: a copy of it does, from the folder for
    // temporary files.
    if (!Directory.Exists(Home)) return;
    string copy = Path.Combine(Path.GetTempPath(), "SashPrograms-remove.exe");
    File.WriteAllBytes(copy, File.ReadAllBytes(Assembly.GetExecutingAssembly().Location));
    using (Process.Start(new ProcessStartInfo(copy, "/finish") { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() })) { }
  }

  static void Finish() {
    for (int i = 0; i < 40 && Directory.Exists(Home); i++) {
      Thread.Sleep(250);
      try {
        foreach (string file in Directory.GetFiles(Home, "SashPrograms.exe*")) File.Delete(file);
        Directory.Delete(Home); // only if nothing else is in it
      } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
  }

  static void Tell(string text) { Native.MessageBox(IntPtr.Zero, text, "Sash", 0x40 | 0x10000); }
  static bool Ask(string text) { return Native.MessageBox(IntPtr.Zero, text, "Sash", 0x24 | 0x10000) == 6; }
}

// ---- Windows itself ---------------------------------------------------------------------------

[StructLayout(LayoutKind.Sequential)]
struct Rect {
  public int Left, Top, Right, Bottom;
  public int Width { get { return Right - Left; } }
  public int Height { get { return Bottom - Top; } }
  public bool Near(Rect other, bool positionOnly) {
    return Math.Abs(Left - other.Left) <= 2 && Math.Abs(Top - other.Top) <= 2 && (positionOnly || (Math.Abs(Width - other.Width) <= 2 && Math.Abs(Height - other.Height) <= 2));
  }
  public Rect Shrunk(double part) {
    int x = (int)(Width * part), y = (int)(Height * part);
    return new Rect { Left = Left + x, Top = Top + y, Right = Right - x, Bottom = Bottom - y };
  }
}

[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
struct MonitorInfo {
  public int Size;
  public Rect Bounds, Work;
  public int Flags;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string Device;
}

[StructLayout(LayoutKind.Sequential)]
struct Placement {
  public int Length, Flags, Show, MinX, MinY, MaxX, MaxY;
  public Rect Normal;
}

[StructLayout(LayoutKind.Sequential)]
struct ThreadInfo {
  public int Size, Flags;
  public IntPtr Active, Focus, Capture, MenuOwner, MoveSize, Caret;
  public Rect CaretArea;
}

[StructLayout(LayoutKind.Sequential, Pack = 4)]
struct PropertyKey {
  public Guid Group;
  public int Id;
}

[StructLayout(LayoutKind.Sequential)]
struct PropertyValue {
  public ushort Type, R1, R2, R3;
  public IntPtr Value, More;
}

[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore {
  [PreserveSig] int GetCount(out uint count);
  [PreserveSig] int GetAt(uint index, out PropertyKey key);
  [PreserveSig] int GetValue(ref PropertyKey key, out PropertyValue value);
  [PreserveSig] int SetValue(ref PropertyKey key, ref PropertyValue value);
  [PreserveSig] int Commit();
}

[ComImport, Guid("2E941141-7F97-4756-BA1D-9DECDE894A3D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IApplicationActivationManager {
  [PreserveSig] int ActivateApplication([MarshalAs(UnmanagedType.LPWStr)] string app, [MarshalAs(UnmanagedType.LPWStr)] string arguments, int options, out uint process);
}

[ComImport, Guid("45BA127D-10A8-46EA-8AB7-56EA9078943C")]
class ApplicationActivationManager { }

[ComImport, Guid("A5CD92FF-29BE-454C-8D04-D82879FB3F1B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IVirtualDesktopManager {
  [PreserveSig] int IsWindowOnCurrentVirtualDesktop(IntPtr window, out int current);
  [PreserveSig] int GetWindowDesktopId(IntPtr window, out Guid desktop);
  [PreserveSig] int MoveWindowToDesktop(IntPtr window, ref Guid desktop);
}

[ComImport, Guid("AA509086-5CA9-4C25-8F95-589D3C07B48A")]
class VirtualDesktopManager { }

[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellItem {
  void BindToHandler(IntPtr context, ref Guid handler, ref Guid type, out IntPtr result);
  void GetParent(out IShellItem parent);
  void GetDisplayName(uint form, [MarshalAs(UnmanagedType.LPWStr)] out string name);
}

static class Native {
  public const int GWL_STYLE = -16, GWL_EXSTYLE = -20, WS_THICKFRAME = 0x40000, WS_EX_TOOLWINDOW = 0x80, WS_EX_APPWINDOW = 0x40000, WS_EX_NOACTIVATE = 0x8000000, WS_EX_TOPMOST = 8;
  public const int GW_OWNER = 4, DWM_CLOAKED_SHELL = 2, ERROR_ACCESS_DENIED = 5;
  public const int SW_MAXIMIZE = 3, SW_SHOWNOACTIVATE = 4, SW_SHOWMINNOACTIVE = 7, SW_RESTORE = 9;
  public const uint SWP_NOSIZE = 1, SWP_NOMOVE = 2, SWP_NOZORDER = 4, SWP_NOACTIVATE = 0x10, SWP_ASYNCWINDOWPOS = 0x4000;

  public delegate bool EachWindow(IntPtr window, IntPtr data);
  public delegate bool EachMonitor(IntPtr monitor, IntPtr dc, ref Rect area, IntPtr data);

  [DllImport("user32.dll")] public static extern bool EnumWindows(EachWindow each, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EachWindow each, IntPtr data);
  [DllImport("user32.dll")] public static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, EachMonitor each, IntPtr data);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
  [DllImport("shcore.dll")] public static extern int GetDpiForMonitor(IntPtr monitor, int kind, out uint x, out uint y);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr window, uint otherwise);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr window);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr window, int index);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr window, uint which);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int InternalGetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect area);
  [DllImport("user32.dll")] static extern bool GetGUIThreadInfo(uint thread, ref ThreadInfo info);
  [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr window, ref Placement placement);
  [DllImport("user32.dll", SetLastError = true)] public static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int width, int height, uint how);
  [DllImport("user32.dll", SetLastError = true)] public static extern bool ShowWindowAsync(IntPtr window, int how);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int MessageBox(IntPtr owner, string text, string title, uint kind);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect value, int size);
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint process);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, int form, StringBuilder text, ref int size);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern int GetApplicationUserModelId(IntPtr process, ref int size, StringBuilder text);
  [DllImport("ntdll.dll")] static extern int NtQueryInformationProcess(IntPtr process, int kind, IntPtr buffer, int size, out int needed);
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr window, ref Guid type, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)] static extern void SHCreateItemFromParsingName(string name, IntPtr context, ref Guid type, [MarshalAs(UnmanagedType.Interface)] out IShellItem item);
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropertyValue value);

  // Without this Windows would lie about sizes on monitors with a zoom.
  public static void SeeRealPixels() {
    try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return; } catch (EntryPointNotFoundException) { }
    SetProcessDPIAware();
  }

  public static string ClassOf(IntPtr window) { var text = new StringBuilder(256); GetClassName(window, text, text.Capacity); return text.ToString(); }
  // Unlike GetWindowText this one does not wait for a program that is stuck.
  public static string TitleOf(IntPtr window) { var text = new StringBuilder(512); InternalGetWindowText(window, text, text.Capacity); return text.ToString(); }

  public static int Cloaked(IntPtr window) { int value; return DwmGetWindowAttribute(window, 14, out value, 4) == 0 ? value : 0; }

  public static Rect VisibleFrame(IntPtr window) {
    Rect frame;
    if (DwmGetWindowAttribute(window, 9, out frame, Marshal.SizeOf(typeof(Rect))) != 0 || frame.Width <= 0) GetWindowRect(window, out frame);
    return frame;
  }

  // Where a minimized or maximized window goes when it becomes ordinary again. Windows
  // counts from the corner of the space the taskbar leaves free on the main monitor.
  public static Rect NormalFrame(IntPtr window) {
    var placement = new Placement { Length = Marshal.SizeOf(typeof(Placement)) };
    GetWindowPlacement(window, ref placement);
    Rect frame = placement.Normal;
    Monitor main = Screens.All().First(monitor => monitor.Primary);
    int x = main.Work.Left - main.Bounds.Left, y = main.Work.Top - main.Bounds.Top;
    return new Rect { Left = frame.Left + x, Top = frame.Top + y, Right = frame.Right + x, Bottom = frame.Bottom + y };
  }

  // The frame around a packaged program belongs to Windows. The program is inside.
  public static uint ProcessInside(IntPtr frame, uint owner) {
    uint inside = owner;
    EnumChildWindows(frame, (child, data) => {
      uint process;
      GetWindowThreadProcessId(child, out process);
      if (process == owner) return true;
      inside = process;
      return false;
    }, IntPtr.Zero);
    return inside;
  }

  static T WithProcess<T>(uint id, Func<IntPtr, T> work) where T : class {
    IntPtr process = OpenProcess(0x1000, false, id); // may only be asked what it is
    if (process == IntPtr.Zero) return null;
    try { return work(process); } finally { CloseHandle(process); }
  }

  public static string PathOf(uint id) {
    return WithProcess(id, process => {
      var text = new StringBuilder(1024);
      int size = text.Capacity;
      return QueryFullProcessImageName(process, 0, text, ref size) ? text.ToString() : null;
    });
  }

  // The name of a packaged program, such as 5319275A.WhatsAppDesktop_cv1g1gvanyjgm!App
  public static string AppOf(uint id) {
    return WithProcess(id, process => {
      var text = new StringBuilder(256);
      int size = text.Capacity;
      try { return GetApplicationUserModelId(process, ref size, text) == 0 ? text.ToString() : null; } catch (EntryPointNotFoundException) { return null; }
    });
  }

  public static string CommandLineOf(uint id) {
    return WithProcess(id, process => {
      int needed;
      NtQueryInformationProcess(process, 60, IntPtr.Zero, 0, out needed);
      if (needed <= 0 || needed > 1 << 20) return null;
      IntPtr buffer = Marshal.AllocHGlobal(needed);
      try {
        if (NtQueryInformationProcess(process, 60, buffer, needed, out needed) != 0) return null;
        int length = (ushort)Marshal.ReadInt16(buffer);
        IntPtr text = Marshal.ReadIntPtr(buffer, IntPtr.Size);
        return text == IntPtr.Zero ? null : Marshal.PtrToStringUni(text, length / 2);
      } finally { Marshal.FreeHGlobal(buffer); }
    });
  }

  static readonly Guid Taskbar = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");

  // What the taskbar uses to pin a window: its name there, the command that opens it
  // again and what to call it. A program sets all three or none.
  public static void TaskbarSays(IntPtr window, out string named, out string command, out string called) {
    named = command = called = null;
    IPropertyStore store;
    Guid type = typeof(IPropertyStore).GUID;
    if (SHGetPropertyStoreForWindow(window, ref type, out store) != 0 || store == null) return;
    try { named = Property(store, 5); command = Property(store, 2); called = Property(store, 4); } finally { Marshal.ReleaseComObject(store); }
  }

  static string Property(IPropertyStore store, int id) {
    var key = new PropertyKey { Group = Taskbar, Id = id };
    PropertyValue value;
    if (store.GetValue(ref key, out value) != 0) return null;
    try {
      string text = value.Type == 31 ? Marshal.PtrToStringUni(value.Value) : null;
      return string.IsNullOrWhiteSpace(text) ? null : text;
    } finally { PropVariantClear(ref value); }
  }

  public static string AppName(string app) {
    try {
      IShellItem item;
      Guid type = typeof(IShellItem).GUID;
      SHCreateItemFromParsingName(@"shell:AppsFolder\" + app, IntPtr.Zero, ref type, out item);
      string name;
      item.GetDisplayName(0, out name);
      Marshal.ReleaseComObject(item);
      return string.IsNullOrWhiteSpace(name) ? null : name;
    } catch (Exception error) { Trace.WriteLine(error); return null; } // not in the list of programs
  }

  public static void OpenApp(string app) {
    var manager = (IApplicationActivationManager)new ApplicationActivationManager();
    try {
      uint process;
      Marshal.ThrowExceptionForHR(manager.ActivateApplication(app, null, 0, out process));
    } finally { Marshal.ReleaseComObject(manager); }
  }

  public static bool IsResizable(IntPtr window) { return (GetWindowLong(window, GWL_STYLE) & WS_THICKFRAME) != 0; }

  // Is the user dragging it, or changing its size, right now?
  public static bool IsBeingMoved(IntPtr window) {
    uint process;
    var info = new ThreadInfo { Size = Marshal.SizeOf(typeof(ThreadInfo)) };
    return GetGUIThreadInfo(GetWindowThreadProcessId(window, out process), ref info) && (info.Flags & 2) != 0;
  }

  // In front of the others, without taking the keyboard away from anybody. One that the
  // user keeps always in front is there already.
  public static void BringForward(IntPtr window) {
    if ((GetWindowLong(window, GWL_EXSTYLE) & WS_EX_TOPMOST) != 0) return;
    const uint how = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
    SetWindowPos(window, new IntPtr(-1), 0, 0, 0, 0, how);
    SetWindowPos(window, new IntPtr(-2), 0, 0, 0, 0, how);
  }
}
}
