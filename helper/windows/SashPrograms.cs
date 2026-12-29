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
        case "forget": return Reply("left", Catalogue.Keep(message.List("keep")));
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
}

static class Windows {
  static readonly Dictionary<string, How> Known = new Dictionary<string, How>();

  // What people call a window: what Alt+Tab shows. Not the pieces of the desktop, not
  // the ones that a packaged program keeps ready out of sight.
  // elsewhere: also those minimized or on another virtual desktop.
  public static List<Window> Open(bool elsewhere, bool withFolders) {
    var found = new List<Window>();
    uint me = (uint)Process.GetCurrentProcess().Id;
    var folders = withFolders ? Folders.Open() : new Dictionary<IntPtr, string>();
    Native.EnumWindows((handle, data) => {
      if (!Native.IsWindowVisible(handle)) return true;
      int style = Native.GetWindowLong(handle, Native.GWL_EXSTYLE);
      bool wanted = (style & Native.WS_EX_APPWINDOW) != 0;
      if (!wanted && ((style & (Native.WS_EX_TOOLWINDOW | Native.WS_EX_NOACTIVATE)) != 0 || Native.GetWindow(handle, Native.GW_OWNER) != IntPtr.Zero)) return true;
      int cloaked = Native.Cloaked(handle);
      if (cloaked != 0 && !(elsewhere && cloaked == Native.DWM_CLOAKED_SHELL)) return true;
      if (!elsewhere && Native.IsIconic(handle)) return true;
      string kind = Native.ClassOf(handle);
      if (kind == "Progman" || kind == "WorkerW" || kind == "Shell_TrayWnd" || kind == "Shell_SecondaryTrayWnd") return true;
      string title = Native.TitleOf(handle);
      if (title.Length == 0) return true;

      uint process;
      Native.GetWindowThreadProcessId(handle, out process);
      if (kind == "ApplicationFrameWindow") process = Native.ProcessInside(handle, process);
      if (process == me) return true;
      string folder;
      folders.TryGetValue(handle, out folder);
      // What a window belongs to does not change, and finding out takes time.
      How how;
      string which = handle + " " + process;
      if (folder != null || !Known.TryGetValue(which, out how)) how = Known[which] = How.Of(handle, process, title, folder);
      found.Add(new Window { Handle = handle, Title = title, How = how });
      return true;
    }, IntPtr.Zero);
    return found;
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

  public static How Of(IntPtr window, uint process, string title, string folder) {
    if (folder != null) return new How("folder", folder, title, folder, "");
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

    // Programs from the Microsoft Store: their folder changes at every update.
    string app = Native.AppOf(process);
    if (app != null) return new How("app", app, Native.AppName(app) ?? NameOf(path, null, title), app, "");

    if (path == null) return null;
    if (path.Equals(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), StringComparison.OrdinalIgnoreCase)) return null; // Explorer, but not at a folder
    string what = WhatItWasGiven(path, process, title);
    return new How("program", Lasting(path) + (what.Length > 0 ? "|" + what : ""), NameOf(path, null, title), path, what);
  }

  // Many programs live in a folder named after their version. At the next update that
  // folder is gone, so the version does not count to recognise the program.
  static readonly Regex VersionFolder = new Regex(@"\\(app-)?\d+(\.\d+)+\\", RegexOptions.IgnoreCase);
  static string Lasting(string path) { return VersionFolder.Replace(path, @"\*\"); }

  // Where the program is now: the same place, the starter that knows the version, or the
  // newest of the folders beside the one that is gone.
  static string Locate(string path) {
    Match version = VersionFolder.Match(path);
    if (version.Success) {
      string home = path.Substring(0, version.Index), rest = path.Substring(version.Index + version.Length);
      string starter = Path.Combine(home, rest);
      if (File.Exists(starter)) return starter;
      if (!File.Exists(path) && Directory.Exists(home)) {
        return Directory.GetDirectories(home).OrderByDescending(Directory.GetLastWriteTimeUtc)
          .Where(dir => VersionFolder.IsMatch(dir + "\\")).Select(dir => Path.Combine(dir, rest)).FirstOrDefault(File.Exists) ?? path;
      }
    }
    return path;
  }

  // Programs that mean nothing without what they were given.
  static readonly string[] Runners = { "java.exe", "javaw.exe", "python.exe", "pythonw.exe", "mmc.exe", "mshta.exe", "wscript.exe" };

  // A program is started again as if from the menu. What it was started with only counts
  // when it says what is in the window: a document that the title names. The rest is often
  // there for once only, like "start hidden".
  static string WhatItWasGiven(string path, uint process, string title) {
    string command = Native.CommandLineOf(process);
    if (string.IsNullOrEmpty(command)) return "";
    string start, with;
    Split(command, out start, out with);
    if (Runners.Contains(Path.GetFileName(path).ToLowerInvariant())) return with;
    foreach (Match word in Regex.Matches(with, "\"([^\"]+)\"|(\\S+)")) {
      string value = word.Groups[1].Success ? word.Groups[1].Value : word.Groups[2].Value;
      if (value.Length < 4 || value.StartsWith("-") || value.StartsWith("/") || !Path.IsPathRooted(value)) continue;
      if (!File.Exists(value) && !Directory.Exists(value)) continue;
      string name = Path.GetFileNameWithoutExtension(value.TrimEnd('\\'));
      if (name.Length > 0 && title.IndexOf(name, StringComparison.CurrentCultureIgnoreCase) >= 0) return "\"" + value + "\"";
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
    string file = Kind == "program" ? Locate(Start) : Start;
    var start = new ProcessStartInfo(file, With) { UseShellExecute = true, ErrorDialog = false };
    if (Kind == "folder") start = new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), "\"" + Start + "\"") { UseShellExecute = true };
    else if (Path.IsPathRooted(file)) start.WorkingDirectory = Path.GetDirectoryName(file);
    using (Process.Start(start)) { }
  }

  public IDictionary<string, object> Saved() {
    return new Dictionary<string, object> { { "name", Name }, { "kind", Kind }, { "start", Start }, { "with", With } };
  }
}

// The folders open in Explorer, by window.
static class Folders {
  public static Dictionary<IntPtr, string> Open() {
    var found = new Dictionary<IntPtr, string>();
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
          if (!found.ContainsKey(handle)) found[handle] = uri.LocalPath; // the first of its tabs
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

  // Forgets what no layout uses any more. Returns how many are left.
  public static int Keep(List<string> ids) {
    return Alone(() => {
      var all = Read();
      foreach (string id in all.Keys.Except(ids).ToList()) all.Remove(id);
      Write(all);
      return all.Count;
    });
  }
}

// ---- What the extension can ask --------------------------------------------------------

static class Desk {
  static string Text(IntPtr handle) { return handle.ToInt64().ToString(CultureInfo.InvariantCulture); }
  static IntPtr Handle(string text) { long value; return long.TryParse(text, NumberStyles.Integer, CultureInfo.InvariantCulture, out value) ? new IntPtr(value) : IntPtr.Zero; }

  static IDictionary<string, object> Describe(Window window) {
    var about = new Dictionary<string, object> { { "window", Text(window.Handle) }, { "id", window.How.Id }, { "name", window.How.Name }, { "kind", window.How.Kind }, { "title", window.Title } };
    Windows.PlaceOf(window.Handle).Describe(about);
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
  // Then stays a little: a program often shows a first window and closes it, or goes
  // back by itself to where it was the last time.
  public static object Open(List<Message> programs, bool raise, double seconds) {
    var known = Catalogue.All();
    var monitors = Screens.All();
    var wanted = programs.Select(program => new Wanted { Id = program.Text("id"), Place = Place.From(program) }).ToList();
    var ways = wanted.Where(one => known.ContainsKey(one.Id)).Select(one => known[one.Id].Kind).ToList();
    var open = Windows.Open(true, ways.Contains("folder")).Where(window => window.How != null).ToList();
    var before = new HashSet<IntPtr>(open.Select(window => window.Handle));
    var taken = new HashSet<IntPtr>();
    Func<Wanted, Monitor> monitorFor = one => monitors.FirstOrDefault(monitor => monitor.Name == one.Place.Monitor) ?? monitors.First(monitor => monitor.Primary);

    foreach (Wanted one in wanted) {
      if (!known.TryGetValue(one.Id, out one.How)) { one.Result = "unknown"; continue; }
      // Of several windows of the same program, the one that has to move least.
      Window window = open.Where(candidate => candidate.How.Id == one.Id && !taken.Contains(candidate.Handle)).OrderBy(candidate => Distance(Windows.PlaceOf(candidate.Handle), one.Place)).FirstOrDefault();
      if (window == null) continue;
      taken.Add(window.Handle);
      one.Window = window.Handle;
      one.Before = Remember(window.Handle);
      one.Result = Windows.Put(window.Handle, one.Place, monitorFor(one));
    }

    // One at a time, so that a slow computer is not overwhelmed.
    var waiting = wanted.Where(one => one.Result == "").ToList();
    var toStart = new Queue<Wanted>(waiting);
    DateTime end = DateTime.UtcNow.AddSeconds(Math.Max(1, Math.Min(120, seconds))), next = DateTime.UtcNow;
    while (waiting.Count > 0 && DateTime.UtcNow < end) {
      if (toStart.Count > 0 && DateTime.UtcNow >= next) {
        Wanted one = toStart.Dequeue();
        try { one.How.Launch(); one.Result = "slow"; } catch (Exception error) { Trace.WriteLine(error); one.Result = "failed"; waiting.Remove(one); }
        // Many programs only ever have one window: if that is already somewhere else, no other comes.
        one.Until = open.Any(window => window.How.Id == one.Id) ? DateTime.UtcNow.AddSeconds(8) : end;
        next = DateTime.UtcNow.AddMilliseconds(700);
      }
      Thread.Sleep(200);
      var now = Windows.Open(true, waiting.Any(one => one.How.Kind == "folder")).Where(window => window.How != null).ToList();
      foreach (Wanted one in waiting.Where(one => one.Result == "slow" || one.Result == "started").ToList()) {
        if (one.Window != IntPtr.Zero && !Native.IsWindow(one.Window)) { taken.Remove(one.Window); one.Window = IntPtr.Zero; one.Result = "slow"; }
        if (one.Window == IntPtr.Zero) {
          // A new window, or one that was hidden: programs that live near the clock only show themselves.
          Window window = now.Where(candidate => candidate.How.Id == one.Id && !taken.Contains(candidate.Handle)).OrderBy(candidate => before.Contains(candidate.Handle)).FirstOrDefault();
          if (window == null) { if (DateTime.UtcNow > one.Until) waiting.Remove(one); continue; }
          one.Window = window.Handle;
          taken.Add(window.Handle);
          one.Result = Windows.Put(window.Handle, one.Place, monitorFor(one)) == "refused" ? "refused" : "started";
          one.Since = DateTime.UtcNow;
        } else if (one.Again < 3 && Windows.Put(one.Window, one.Place, monitorFor(one)) == "moved") {
          one.Again++; // it had gone back to where it was the last time
        }
        if (one.Result == "refused" || DateTime.UtcNow - one.Since > TimeSpan.FromSeconds(3)) waiting.Remove(one);
      }
    }
    if (raise) foreach (Wanted one in wanted.Where(one => one.Window != IntPtr.Zero)) Native.BringForward(one.Window);
    return wanted.Select(one => {
      var about = new Dictionary<string, object> { { "id", one.Id }, { "result", one.Result == "" ? "slow" : one.Result } };
      if (one.How != null) about["name"] = one.How.Name;
      if (one.Before != null) about["before"] = one.Before;
      return about;
    }).ToList();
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
    if (remove) Remove(); else Install();
    if (!quiet) Tell(remove ? Say("Removed.", "Rimosso.") : Say("Ready. Go back to Sash in Chrome.", "Pronto. Torna a Sash in Chrome."));
    return 0;
  }

  static void Install() {
    Directory.CreateDirectory(Home);
    string here = Assembly.GetExecutingAssembly().Location;
    // Its bytes, not the file: a copy would carry the mark of what comes from the internet.
    if (!here.Equals(Installed, StringComparison.OrdinalIgnoreCase)) File.WriteAllBytes(Installed, File.ReadAllBytes(here));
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
    // A program cannot delete itself while it runs: a moment later somebody else does.
    if (File.Exists(Installed)) {
      Process.Start(new ProcessStartInfo("cmd.exe", "/d /c ping -n 3 127.0.0.1 >nul & del \"" + Installed + "\" & rmdir \"" + Home + "\"") { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetTempPath() });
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

[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellItem {
  void BindToHandler(IntPtr context, ref Guid handler, ref Guid type, out IntPtr result);
  void GetParent(out IShellItem parent);
  void GetDisplayName(uint form, [MarshalAs(UnmanagedType.LPWStr)] out string name);
}

static class Native {
  public const int GWL_STYLE = -16, GWL_EXSTYLE = -20, WS_THICKFRAME = 0x40000, WS_EX_TOOLWINDOW = 0x80, WS_EX_APPWINDOW = 0x40000, WS_EX_NOACTIVATE = 0x8000000;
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

  // In front of the others, without taking the keyboard away from anybody.
  public static void BringForward(IntPtr window) {
    const uint how = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS;
    SetWindowPos(window, new IntPtr(-1), 0, 0, 0, 0, how);
    SetWindowPos(window, new IntPtr(-2), 0, 0, 0, 0, how);
  }
}
}
