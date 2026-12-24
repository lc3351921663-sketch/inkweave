using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        bool silent = false;
        foreach (string arg in args)
        {
            if (arg == "/S" || arg == "--silent") silent = true;
        }

        string dir = Path.GetDirectoryName(Application.ExecutablePath);

        if (!silent)
        {
            DialogResult result = MessageBox.Show(
                "确定卸载墨织 InkWeave？\r\n\r\n项目数据保存在 %APPDATA%\\InkWeave，不会被删除。",
                "卸载墨织", MessageBoxButtons.YesNo, MessageBoxIcon.Question);
            if (result != DialogResult.Yes) return;
        }

        foreach (Process process in Process.GetProcessesByName("InkWeave"))
        {
            try
            {
                process.CloseMainWindow();
                if (!process.WaitForExit(2500)) process.Kill();
            }
            catch
            {
            }
        }

        string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
        DeleteFile(Path.Combine(desktop, "墨织 InkWeave.lnk"));
        DeleteFile(Path.Combine(programs, "墨织 InkWeave.lnk"));

        try
        {
            Registry.CurrentUser.DeleteSubKeyTree(
                @"Software\Microsoft\Windows\CurrentVersion\Uninstall\InkWeave", false);
        }
        catch
        {
        }

        string bat = Path.Combine(Path.GetTempPath(), "inkweave-uninstall-" + Guid.NewGuid().ToString("N") + ".cmd");
        string script = "@echo off\r\n" +
                        "ping 127.0.0.1 -n 3 >nul\r\n" +
                        "rmdir /s /q \"" + dir + "\"\r\n" +
                        "del /f /q \"" + bat + "\"\r\n";
        File.WriteAllText(bat, script, Encoding.Default);

        ProcessStartInfo psi = new ProcessStartInfo("cmd.exe", "/c \"" + bat + "\"");
        psi.WindowStyle = ProcessWindowStyle.Hidden;
        psi.CreateNoWindow = true;
        Process.Start(psi);

        if (!silent)
        {
            MessageBox.Show("墨织已卸载。", "墨织 InkWeave", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
    }

    static void DeleteFile(string path)
    {
        try
        {
            if (File.Exists(path)) File.Delete(path);
        }
        catch
        {
        }
    }
}
