using System;
using System.IO;
using System.IO.Compression;
using System.Drawing;
using System.Reflection;
using System.Linq;
using System.Threading;
using System.Text;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
[assembly: AssemblyTitle("Семейное древо")]
[assembly: AssemblyProduct("Семейное древо")]
[assembly: AssemblyVersion("1.0.0.0")]

static class Program {
    public static readonly string Root =
#if TEST
        Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "test-profile");
#else
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "DrevoStudio");
#endif
    public static readonly UTF8Encoding Utf8 = new UTF8Encoding(false, true);

    public static byte[] Resource(string name) {
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using (var copy = new MemoryStream()) {
            stream.CopyTo(copy);
            return copy.ToArray();
        }
    }

    [STAThread]
    static void Main() {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        AppDomain.CurrentDomain.AssemblyResolve += (sender, args) => {
            var name = new AssemblyName(args.Name).Name;
            if (name == "Microsoft.Web.WebView2.Core" || name == "Microsoft.Web.WebView2.WinForms")
                return Assembly.Load(Resource(name));
            return null;
        };
        bool first;
        using (var gate = new Mutex(true, @"Local\DrevoStudio." + Path.GetFileName(Root), out first)) {
            if (!first) { MessageBox.Show("Семейное древо уже открыто. Перейдите к нему через панель задач."); return; }
            try { Start(); }
            catch (Exception ex) { Fail(ex); }
        }
    }
    public static void Fail(Exception ex) {
#if TEST
        File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"failure.txt"),ex.ToString());
        Environment.ExitCode = 1;
#else
        MessageBox.Show("Не удалось запустить приложение. Проверьте наличие Microsoft Edge WebView2 Runtime и доступ к папке " + Root + ".\n\n" + ex.Message, "Семейное древо");
#endif
    }
    [System.Runtime.CompilerServices.MethodImpl(System.Runtime.CompilerServices.MethodImplOptions.NoInlining)]
    static void Start() {
        string bin = Path.Combine(Root, "runtime-3405");
        Directory.CreateDirectory(bin);
        string dll = Path.Combine(bin, "WebView2Loader.dll");
        var bytes = Resource("loader");
        if (!File.Exists(dll) || !bytes.SequenceEqual(File.ReadAllBytes(dll))) File.WriteAllBytes(dll, bytes);
        CoreWebView2Environment.SetLoaderDllFolderPath(bin);
        Application.Run(new Editor());
    }
}

class Editor : Form {
    const string Origin = "https://drevo.invalid/";
    readonly string trees = Path.Combine(Program.Root, "Trees");
    string[] nearby;
    readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(248,245,233) };
    bool mayClose, ready;
    public Editor() {
        Text = "Семейное древо";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        Size = new Size(1380,900);
        MinimumSize = new Size(800,560);
        WindowState = FormWindowState.Maximized;
        AutoScaleMode = AutoScaleMode.Dpi;
#if TEST
        Opacity=0; ShowInTaskbar=false;
#endif
        Directory.CreateDirectory(trees);
        Controls.Add(view);
        Shown += Launch;
        FormClosing += (s,e) => {
            if (ready && !mayClose && e.CloseReason == CloseReason.UserClosing) {
                e.Cancel = true;
                view.CoreWebView2.PostWebMessageAsString("close");
            }
        };
    }

    async void Launch(object sender, EventArgs e) {
        try {
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Root, "WebView"));
            await view.EnsureCoreWebView2Async(env);
            var core = view.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsSwipeNavigationEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsZoomControlEnabled = false;
            core.NewWindowRequested += (s, args) => args.Handled = true;
            core.NavigationStarting += (s, args) => args.Cancel = args.Uri != Origin || ready;
            core.ProcessFailed += (s,args) => { ready=false; };
            core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (s, args) => {
                if (args.Request.Uri != Origin) {
                    args.Response=env.CreateWebResourceResponse(null,404,"Not found","");
                    return;
                }
                var page = new MemoryStream();
                using (var gz = new GZipStream(new MemoryStream(Program.Resource("app")), CompressionMode.Decompress))
                    gz.CopyTo(page);
                page.Position = 0;
                args.Response=env.CreateWebResourceResponse(page,200,"OK","Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store");
            };
            core.WebMessageReceived += Message;
            core.Navigate(Origin);
        } catch (Exception ex) { Program.Fail(ex); Close(); }
    }

    // Only the app's own GUID files can be changed through the local library.
    string Project(string id) {
        Guid guid;
        if (!Guid.TryParseExact(id, "D", out guid)) throw new InvalidDataException("Неверный номер проекта.");
        return Path.Combine(trees, guid.ToString("D") + ".json");
    }
    static void AtomicWrite(string file, byte[] bytes, bool backup) {
        string temp = Path.Combine(Path.GetDirectoryName(file), Guid.NewGuid().ToString("N") + ".tmp");
        try {
            using (var stream = new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                stream.Write(bytes,0,bytes.Length);
                stream.Flush(true);
            }
            if (File.Exists(file)) File.Replace(temp, file, backup ? file + ".bak" : null);
            else File.Move(temp, file);
        } finally { if (File.Exists(temp)) File.Delete(temp); }
    }

    string Catalog() {
        var result = new StringBuilder();
        foreach (string file in Directory.GetFiles(trees,"*.json")) {
            string id = Path.GetFileNameWithoutExtension(file);
            Guid parsed;
            if (!Guid.TryParseExact(id,"D",out parsed)) continue;
            string header;
            using (var reader = File.OpenText(file)) header = reader.ReadLine();
            result.Append(id).Append('\t').Append(header).Append('\n');
        }
        try {
            string directory = AppDomain.CurrentDomain.BaseDirectory;
#if TEST
            directory = Path.Combine(directory, "fixture");
#endif
            nearby = Directory.GetFiles(directory,"*.drevo.json");
            for (int i=0; i<nearby.Length; i++)
                result.Append("file").Append(i).Append('\t').Append(Path.GetFileName(nearby[i])).Append('\n');
        } catch (UnauthorizedAccessException) { nearby = new string[0]; }
        return result.ToString();
    }

    string Export(string type, string name, string content) {
        if (type!="html" && type!="png" && type!="json") throw new InvalidDataException();
#if TEST
        AtomicWrite(Path.Combine(Program.Root,"output."+type),type=="png" ? Convert.FromBase64String(content) : Program.Utf8.GetBytes(content),false);
        return "ok";
#else
        using (var dialog = new SaveFileDialog()) {
            dialog.Title = "Выгрузить древо";
            dialog.FileName = name + "." + type;
            dialog.DefaultExt = type;
            dialog.Filter = (type=="html" ? "Интерактивное древо" : type=="json" ? "Резервная копия" : "Изображение") + " (*." + type + ")|*." + type;
            dialog.OverwritePrompt = true;
            dialog.RestoreDirectory = true;
            if (dialog.ShowDialog(this)!=DialogResult.OK) return "";
            if (!String.Equals(Path.GetExtension(dialog.FileName),"."+type,StringComparison.OrdinalIgnoreCase)
                || dialog.FileName.StartsWith(trees + "\\",StringComparison.OrdinalIgnoreCase))
                throw new IOException("Выберите другое имя или папку для выгрузки.");
            AtomicWrite(dialog.FileName,type=="png" ? Convert.FromBase64String(content) : Program.Utf8.GetBytes(content),false);
            return "ok";
        }
#endif
    }

    void Message(object sender, CoreWebView2WebMessageReceivedEventArgs args) {
        if (args.Source != Origin) return;
        string[] req = args.TryGetWebMessageAsString().Split(new[]{'\n'},4);
        if (req.Length!=4) return;
        string op=req[1], key=req[2], body=req[3], value="";
        try {
            switch(op) {
                case "ready": ready=true; break;
                case "exit": mayClose=true; BeginInvoke(new Action(Close)); return;
                case "list": value=Catalog(); break;
                case "load": value=File.ReadAllText(Project(key), Program.Utf8); break;
                case "recover": value=File.ReadAllText(Project(key)+".bak", Program.Utf8); break;
                case "nearby": value=File.ReadAllText(nearby[int.Parse(key)], Program.Utf8); break;
                case "save": AtomicWrite(Project(key), Program.Utf8.GetBytes(body),true); break;
                case "archive":
                    string file=Project(key);
                    string dir=Directory.CreateDirectory(Path.Combine(Program.Root,"Archive")).FullName;
                    File.Move(file,Path.Combine(dir,Path.GetFileName(file)));
                    if (File.Exists(file+".bak")) File.Move(file+".bak",Path.Combine(dir,Path.GetFileName(file)+".bak"));
                    break;
                case "folder":
                    System.Diagnostics.Process.Start("explorer.exe", "\"" + Program.Root + "\"");
                    break;
                case "html": case "json": case "png":
                    BeginInvoke(new Action(() => {
                        try { Reply(req[0],true,Export(op,key,body)); }
                        catch(Exception ex) { Reply(req[0],false,ex.Message); }
                    })); return;
#if TEST
                case "test":
                    File.WriteAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"test-result.txt"),body);
                    mayClose=true; BeginInvoke(new Action(Close)); return;
#endif
                default: throw new InvalidDataException();
            }
            Reply(req[0],true,value);
        } catch(Exception ex) { Reply(req[0],false,ex.Message); }
    }
    void Reply(string id, bool ok, string value) {
        view.CoreWebView2.PostWebMessageAsString(id + "\n" + (ok ? "ok" : "error") + "\n" + value);
    }
}
