using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("墨织 InkWeave 安装程序")]
[assembly: AssemblyDescription("本地优先的中文长篇小说创作中枢")]
[assembly: AssemblyProduct("墨织 InkWeave")]
[assembly: AssemblyCompany("InkWeave")]
[assembly: AssemblyVersion("1.23.1.0")]
[assembly: AssemblyFileVersion("1.23.1.0")]

static class Program
{
    public const string AppName = "墨织 InkWeave";
    public const string Version = "1.23.1";
    public static string InstallDir = DefaultInstallDir();

    static string DefaultInstallDir()
    {
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            Path.Combine("Programs", "InkWeave"));
    }

    [STAThread]
    static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        Trace("start " + string.Join(" ", args));
        Console.WriteLine("InkWeave setup start: " + string.Join(" ", args));
        bool silent = Has(args, "/S") || Has(args, "--silent");
        bool noLaunch = Has(args, "--no-launch");
        bool noShortcuts = Has(args, "--no-shortcuts");
        string customDir = GetValue(args, "--dir");
        if (!string.IsNullOrEmpty(customDir)) InstallDir = customDir;

        if (silent)
        {
            try
            {
                Console.WriteLine("silent install to " + InstallDir);
                Trace("install " + InstallDir);
                Install(noShortcuts);
                Trace("install done");
                Console.WriteLine("silent install done");
                if (!noLaunch) Launch();
                Environment.Exit(0);
            }
            catch (Exception ex)
            {
                try
                {
                    File.WriteAllText(Path.Combine(Path.GetTempPath(), "inkweave-setup-error.log"), ex.ToString());
                }
                catch
                {
                }
                Console.WriteLine("silent install failed: " + ex.ToString());
                Environment.Exit(1);
            }
        }

        Application.Run(new SetupForm(noShortcuts));
    }

    public static void Install(bool noShortcuts)
    {
        foreach (Process process in Process.GetProcessesByName("InkWeave"))
        {
            try
            {
                process.Kill();
                // Kill 是异步的：不等它退出就覆盖 exe，会报“对路径的访问被拒绝”。
                process.WaitForExit(5000);
            }
            catch { }
        }

        Directory.CreateDirectory(InstallDir);
        string exePath = Path.Combine(InstallDir, "InkWeave.exe");
        string uninstallPath = Path.Combine(InstallDir, "uninstall.exe");
        Extract("InkWeave.exe", exePath);
        Extract("Uninstall.exe", uninstallPath);

        // 默认在桌面和开始菜单各放一个快捷方式；--no-shortcuts 时跳过。
        if (!noShortcuts)
        {
            try
            {
                string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
                string name = "墨织 InkWeave.lnk";
                if (!string.IsNullOrEmpty(desktop)) CreateShortcut(Path.Combine(desktop, name), exePath);
                if (!string.IsNullOrEmpty(programs)) CreateShortcut(Path.Combine(programs, name), exePath);
            }
            catch (Exception ex)
            {
                // 快捷方式失败不应让安装整体失败，应用仍可从安装目录启动。
                Trace("shortcut failed: " + ex.Message);
            }
        }

        try { WriteRegistry(exePath); } catch { }
    }

    public static void Launch()
    {
        string exePath = Path.Combine(InstallDir, "InkWeave.exe");
        ProcessStartInfo psi = new ProcessStartInfo(exePath);
        psi.WorkingDirectory = InstallDir;
        Process.Start(psi);
    }

    static void Extract(string resourceName, string targetPath)
    {
        byte[] payload;
        using (Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(resourceName))
        {
            if (stream == null) throw new Exception("安装包缺少资源：" + resourceName);
            using (MemoryStream buffer = new MemoryStream())
            {
                stream.CopyTo(buffer);
                payload = buffer.ToArray();
            }
        }

        Exception last = null;
        for (int attempt = 0; attempt < 12; attempt++)
        {
            try
            {
                using (FileStream file = new FileStream(targetPath, FileMode.Create, FileAccess.Write, FileShare.None))
                {
                    file.Write(payload, 0, payload.Length);
                }
                return;
            }
            catch (Exception ex)
            {
                if (!(ex is IOException) && !(ex is UnauthorizedAccessException)) throw;
                last = ex;
                Thread.Sleep(400);
            }
        }
        throw new Exception("写入失败（文件可能仍被占用）：" + targetPath, last);
    }

    static void CreateShortcut(string shortcutPath, string exePath)
    {
        Trace("shortcut -> " + shortcutPath);
        string script = Path.Combine(Path.GetTempPath(), "inkweave-shortcut-" + Guid.NewGuid().ToString("N") + ".ps1");
        string ps = "$ErrorActionPreference='Stop';" +
                    "$ws=New-Object -ComObject WScript.Shell;" +
                    "$sc=$ws.CreateShortcut($args[0]);" +
                    "$sc.TargetPath=$args[1];" +
                    "$sc.WorkingDirectory=$args[2];" +
                    "$sc.IconLocation=$args[1]+',0';" +
                    "$sc.Description='InkWeave';" +
                    "$sc.Save()";
        File.WriteAllText(script, ps, new UTF8Encoding(true));
        try
        {
            ProcessStartInfo psi = new ProcessStartInfo("powershell.exe",
                "-NoProfile -ExecutionPolicy Bypass -File \"" + script + "\" \"" +
                shortcutPath + "\" \"" + exePath + "\" \"" + InstallDir + "\"");
            psi.CreateNoWindow = true;
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            psi.UseShellExecute = false;
            Process helper = Process.Start(psi);
            if (helper != null)
            {
                if (!helper.WaitForExit(8000)) helper.Kill();
            }
            Trace("shortcut done");
        }
        finally
        {
            try { File.Delete(script); } catch { }
        }
    }

    static void WriteRegistry(string exePath)
    {
        using (RegistryKey key = Registry.CurrentUser.CreateSubKey(
            @"Software\Microsoft\Windows\CurrentVersion\Uninstall\InkWeave"))
        {
            if (key == null) return;
            key.SetValue("DisplayName", AppName);
            key.SetValue("DisplayVersion", Version);
            key.SetValue("Publisher", "InkWeave");
            key.SetValue("InstallLocation", InstallDir);
            key.SetValue("DisplayIcon", exePath);
            key.SetValue("UninstallString", "\"" + Path.Combine(InstallDir, "uninstall.exe") + "\"");
            key.SetValue("QuietUninstallString", "\"" + Path.Combine(InstallDir, "uninstall.exe") + "\" /S");
            key.SetValue("NoModify", 1, RegistryValueKind.DWord);
            key.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        }
    }

    static void Trace(string message)
    {
        string path = Environment.GetEnvironmentVariable("INKWEAVE_SETUP_LOG");
        if (string.IsNullOrEmpty(path)) return;
        try { File.AppendAllText(path, DateTime.Now.ToString("HH:mm:ss ") + message + "\r\n"); } catch { }
    }

    static bool Has(string[] args, string name)
    {
        foreach (string arg in args)
        {
            if (string.Equals(arg, name, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    static string GetValue(string[] args, string name)
    {
        string prefix = name + "=";
        for (int i = 0; i < args.Length; i++)
        {
            string arg = args[i];
            if (string.Equals(arg, name, StringComparison.OrdinalIgnoreCase))
            {
                return i + 1 < args.Length ? args[i + 1].Trim('"') : null;
            }
            if (arg.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            {
                return arg.Substring(prefix.Length).Trim('"');
            }
        }
        return null;
    }
}


[ComImport, Guid("00021401-0000-0000-C000-000000000046")]
class ShellLink
{
}

[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
interface IShellLinkW
{
    void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszFile, int cch, IntPtr pfd, uint fFlags);
    void GetIDList(out IntPtr ppidl);
    void SetIDList(IntPtr pidl);
    void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszName, int cch);
    void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszDir, int cch);
    void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string pszDir);
    void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszArgs, int cch);
    void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string pszArgs);
    void GetHotkey(out short pwHotkey);
    void SetHotkey(short wHotkey);
    void GetShowCmd(out int piShowCmd);
    void SetShowCmd(int iShowCmd);
    void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder pszIconPath, int cch, out int piIcon);
    void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string pszIconPath, int iIcon);
    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string pszPathRel, uint dwReserved);
    void Resolve(IntPtr hwnd, uint fFlags);
    void SetPath([MarshalAs(UnmanagedType.LPWStr)] string pszFile);
}

[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("0000010b-0000-0000-C000-000000000046")]
interface IPersistFile
{
    void GetClassID(out Guid pClassID);
    [PreserveSig]
    int IsDirty();
    void Load([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, uint dwMode);
    void Save([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, [MarshalAs(UnmanagedType.Bool)] bool fRemember);
    void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string pszFileName);
    void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string ppszFileName);
}
class SetupForm : Form
{
    readonly bool noShortcuts;
    readonly Label pathLabel;
    readonly Label statusLabel;
    readonly ProgressBar progress;
    readonly Button installButton;
    readonly Button closeButton;
    readonly CheckBox launchBox;
    bool finished;

    public SetupForm(bool noShortcuts)
    {
        this.noShortcuts = noShortcuts;

        Text = "墨织 InkWeave 安装程序";
        ClientSize = new Size(540, 372);
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        MinimizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(12, 14, 16);
        ForeColor = Color.FromArgb(230, 227, 218);
        Font = new Font("Microsoft YaHei UI", 9F);
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

        Label title = new Label();
        title.Text = "墨织 InkWeave";
        title.Font = new Font("Microsoft YaHei UI", 20F, FontStyle.Bold);
        title.ForeColor = Color.FromArgb(224, 183, 95);
        title.AutoSize = false;
        title.SetBounds(28, 24, 480, 42);
        Controls.Add(title);

        Label subtitle = new Label();
        subtitle.Text = "本地长篇小说创作中枢 · 版本 " + Program.Version;
        subtitle.ForeColor = Color.FromArgb(150, 150, 146);
        subtitle.AutoSize = false;
        subtitle.SetBounds(30, 68, 480, 22);
        Controls.Add(subtitle);

        Panel line = new Panel();
        line.BackColor = Color.FromArgb(38, 44, 51);
        line.SetBounds(28, 100, 484, 1);
        Controls.Add(line);

        Label where = new Label();
        where.Text = "安装位置";
        where.ForeColor = Color.FromArgb(130, 135, 142);
        where.AutoSize = false;
        where.SetBounds(30, 116, 480, 20);
        Controls.Add(where);

        pathLabel = new Label();
        pathLabel.Text = Program.InstallDir;
        pathLabel.ForeColor = Color.FromArgb(200, 197, 188);
        pathLabel.AutoSize = false;
        pathLabel.AutoEllipsis = true;
        pathLabel.SetBounds(30, 138, 480, 22);
        Controls.Add(pathLabel);

        Label note = new Label();
        note.Text = "安装到当前用户，无需管理员权限。项目数据保存在 %APPDATA%\\InkWeave，卸载时保留。";
        note.ForeColor = Color.FromArgb(120, 124, 130);
        note.AutoSize = false;
        note.SetBounds(30, 166, 480, 36);
        Controls.Add(note);

        progress = new ProgressBar();
        progress.Style = ProgressBarStyle.Continuous;
        progress.SetBounds(30, 214, 480, 8);
        progress.Value = 0;
        Controls.Add(progress);

        statusLabel = new Label();
        statusLabel.Text = "准备就绪";
        statusLabel.ForeColor = Color.FromArgb(150, 150, 146);
        statusLabel.AutoSize = false;
        statusLabel.SetBounds(30, 230, 480, 22);
        Controls.Add(statusLabel);

        launchBox = new CheckBox();
        launchBox.Text = "安装完成后启动墨织";
        launchBox.Checked = true;
        launchBox.ForeColor = Color.FromArgb(200, 197, 188);
        launchBox.AutoSize = false;
        launchBox.SetBounds(28, 272, 260, 24);
        Controls.Add(launchBox);

        installButton = new Button();
        installButton.Text = "开始安装";
        installButton.Font = new Font("Microsoft YaHei UI", 10F, FontStyle.Bold);
        installButton.FlatStyle = FlatStyle.Flat;
        installButton.FlatAppearance.BorderSize = 0;
        installButton.BackColor = Color.FromArgb(212, 169, 79);
        installButton.ForeColor = Color.FromArgb(23, 19, 10);
        installButton.SetBounds(370, 314, 140, 40);
        installButton.Click += OnInstallClick;
        Controls.Add(installButton);

        closeButton = new Button();
        closeButton.Text = "取消";
        closeButton.FlatStyle = FlatStyle.Flat;
        closeButton.FlatAppearance.BorderColor = Color.FromArgb(58, 64, 72);
        closeButton.FlatAppearance.BorderSize = 1;
        closeButton.BackColor = Color.FromArgb(26, 31, 36);
        closeButton.ForeColor = Color.FromArgb(170, 170, 165);
        closeButton.SetBounds(290, 314, 70, 40);
        closeButton.Click += delegate { Close(); };
        Controls.Add(closeButton);
    }

    void OnInstallClick(object sender, EventArgs e)
    {
        if (finished)
        {
            Close();
            return;
        }

        installButton.Enabled = false;
        closeButton.Enabled = false;
        progress.Style = ProgressBarStyle.Marquee;
        progress.MarqueeAnimationSpeed = 30;
        statusLabel.Text = "正在安装，请稍候…";

        Thread thread = new Thread(delegate()
        {
            try
            {
                Program.Install(noShortcuts);
                BeginInvoke(new Action(delegate()
                {
                    progress.Style = ProgressBarStyle.Continuous;
                    progress.Value = 100;
                    statusLabel.Text = noShortcuts
                        ? "安装完成（已跳过快捷方式），可从安装目录启动。"
                        : "安装完成，可以从桌面或开始菜单启动。";
                    statusLabel.ForeColor = Color.FromArgb(127, 174, 131);
                    installButton.Text = "完成";
                    installButton.Enabled = true;
                    closeButton.Enabled = true;
                    finished = true;
                    if (launchBox.Checked)
                    {
                        try { Program.Launch(); } catch { }
                    }
                }));
            }
            catch (Exception ex)
            {
                BeginInvoke(new Action(delegate()
                {
                    progress.Style = ProgressBarStyle.Continuous;
                    statusLabel.Text = "安装失败：" + ex.Message;
                    statusLabel.ForeColor = Color.FromArgb(217, 139, 139);
                    installButton.Enabled = true;
                    closeButton.Enabled = true;
                }));
            }
        });
        thread.IsBackground = true;
        thread.Start();
    }
}



