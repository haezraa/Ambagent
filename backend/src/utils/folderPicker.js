/**
 * src/utils/folderPicker.js
 * -------------------------
 * Native "choose a folder" dialog for the Workspace modal.
 *
 *   win32  → modern Windows File Explorer picker (IFileOpenDialog + FOS_PICKFOLDERS),
 *            compiled once with csc.exe into a cached .exe keyed by the C# source
 *            hash and reused after that; PowerShell + FolderBrowserDialog is the
 *            fallback when csc.exe is missing or the cached exe cannot run
 *   darwin → osascript `choose folder`
 *   linux  → zenity, falling back to kdialog
 *
 * On Windows the helper is Per-Monitor V2 DPI aware and uses visual styles, so the
 * dialog text stays sharp on high-DPI screens. The dialog is centred on the browser
 * window that was foreground when "Buka" was clicked, that window's thread is
 * attached temporarily so the picker comes to the front instead of hiding behind
 * the browser, the browser's icon is pushed onto the dialog's title bar, and a fresh
 * client GUID per run keeps the dialog at its standard size (per-GUID geometry is
 * cached in HKCU, so a shared GUID would inherit a maximized window).
 *
 * Result shape: { path } | { canceled: true } | { error, unsupported? }.
 * The runner is swappable so selftests can drive the route without a dialog.
 */

import path from 'path';
import os from 'os';
import fs from 'fs';
import { createHash } from 'crypto';
import { execFile } from 'child_process';

export const CANCEL_MARKER = '__AMBAGENT_CANCELED__';
const WINDOWS_DEFAULT_ROOT = 'C:\\Project';

// ── Windows helper source (compiled to an exe, and Add-Type'd by the fallback) ──

const WINDOWS_DIALOG_SOURCE = `
using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public static class AmbAgentFolderPicker
{
    private const string CancelMarker        = "__AMBAGENT_CANCELED__";
    private const uint   FOS_PICKFOLDERS     = 0x20;
    private const uint   FOS_FORCEFILESYSTEM = 0x40;
    private const uint   FOS_NOCHANGEDIR     = 0x8;
    private const uint   SIGDN_FILESYSPATH   = 0x80058000;
    private const uint   WM_SETICON          = 0x0080;
    private const int    ICON_SMALL          = 0;
    private const int    ICON_BIG            = 1;
    private const int    DPI_PER_MONITOR_V2  = -4;

    // Rooted for the lifetime of the process so the handles handed to the dialog stay valid.
    private static Icon s_iconSmall;
    private static Icon s_iconLarge;

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    private class FileOpenDialogRCW { }

    [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IShellItem
    {
        [PreserveSig] int BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
        [PreserveSig] int GetParent(out IShellItem ppsi);
        [PreserveSig] int GetDisplayName(uint sigdnName, out IntPtr ppszName);
        [PreserveSig] int GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
        [PreserveSig] int Compare(IShellItem psi, uint hint, out int piOrder);
    }

    [ComImport, Guid("d57c7288-d4ad-4768-be02-9d969532d960"),
     InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileOpenDialog
    {
        [PreserveSig] int Show(IntPtr hwndParent);
        [PreserveSig] int SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
        [PreserveSig] int SetFileTypeIndex(uint iFileType);
        [PreserveSig] int GetFileTypeIndex(out uint piFileType);
        [PreserveSig] int Advise(IntPtr pfde, out uint pdwCookie);
        [PreserveSig] int Unadvise(uint dwCookie);
        [PreserveSig] int SetOptions(uint fos);
        [PreserveSig] int GetOptions(out uint pfos);
        [PreserveSig] int SetDefaultFolder(IShellItem psi);
        [PreserveSig] int SetFolder(IShellItem psi);
        [PreserveSig] int GetFolder(out IShellItem ppsi);
        [PreserveSig] int GetCurrentSelection(out IShellItem ppsi);
        [PreserveSig] int SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        [PreserveSig] int GetFileName(out IntPtr pszName);
        [PreserveSig] int SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
        [PreserveSig] int SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
        [PreserveSig] int SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
        [PreserveSig] int GetResult(out IShellItem ppsi);
        [PreserveSig] int AddPlace(IShellItem psi, uint fdap);
        [PreserveSig] int SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
        [PreserveSig] int Close(int hr);
        [PreserveSig] int SetClientGuid(ref Guid guid);
        [PreserveSig] int ClearClientData();
        [PreserveSig] int SetFilter(IntPtr pFilter);
    }

    private delegate bool EnumThreadWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(
        [MarshalAs(UnmanagedType.LPWStr)] string pszPath,
        IntPtr pbc,
        [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
        out IShellItem ppv);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

    [DllImport("user32.dll")]
    private static extern bool SetProcessDPIAware();

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool EnumThreadWindows(uint dwThreadId, EnumThreadWindowsProc callback, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hWnd, StringBuilder className, int maxCount);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr SendMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    /// <summary>Per-Monitor V2 DPI awareness, with the legacy call as a fallback.</summary>
    private static void EnableDpiAwareness()
    {
        try
        {
            if (SetProcessDpiAwarenessContext(new IntPtr(DPI_PER_MONITOR_V2))) return;
        }
        catch (EntryPointNotFoundException) { }
        catch (Exception) { }

        try { SetProcessDPIAware(); }
        catch (Exception) { }
    }

    /// <summary>Call before any window or COM dialog exists.</summary>
    public static void InitializeRuntime()
    {
        EnableDpiAwareness();
        try { Application.EnableVisualStyles(); }
        catch (Exception) { }
        try { Application.SetCompatibleTextRenderingDefault(false); }
        catch (Exception) { }
    }

    /// <summary>Invisible owner parked at the centre of the browser window.</summary>
    private static Form CreateCenteredOwner(IntPtr fgHwnd)
    {
        var owner = new Form();
        owner.Text = "Ambagent";
        owner.TopMost = true;
        owner.ShowInTaskbar = false;
        owner.FormBorderStyle = FormBorderStyle.None;
        owner.Opacity = 0;
        owner.StartPosition = FormStartPosition.Manual;
        owner.Size = new Size(1, 1);

        Rectangle bounds = Screen.PrimaryScreen.Bounds;
        RECT rect;
        if (fgHwnd != IntPtr.Zero && GetWindowRect(fgHwnd, out rect)
            && rect.Right > rect.Left && rect.Bottom > rect.Top)
        {
            bounds = Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom);
        }

        owner.Location = new Point(
            bounds.Left + (bounds.Width - owner.Width) / 2,
            bounds.Top + (bounds.Height - owner.Height) / 2);
        return owner;
    }

    /// <summary>Borrows the foreground thread so the owner can take focus.</summary>
    private static void ForceForeground(Form owner, IntPtr fgHwnd)
    {
        uint curThread = GetCurrentThreadId();
        uint fgThread = 0;
        if (fgHwnd != IntPtr.Zero)
        {
            uint pid;
            fgThread = GetWindowThreadProcessId(fgHwnd, out pid);
        }

        bool attached = false;
        if (fgThread != 0 && fgThread != curThread)
        {
            attached = AttachThreadInput(curThread, fgThread, true);
        }

        try
        {
            SetForegroundWindow(owner.Handle);
            BringWindowToTop(owner.Handle);
            owner.Activate();
        }
        finally
        {
            if (attached) AttachThreadInput(curThread, fgThread, false);
        }
    }

    /// <summary>The browser icon, else our own — whichever can be extracted.</summary>
    private static Icon ExtractIcon(uint browserPid)
    {
        try
        {
            if (browserPid != 0)
            {
                using (Process browser = Process.GetProcessById((int)browserPid))
                {
                    string file = browser.MainModule.FileName;
                    if (!string.IsNullOrEmpty(file)) return Icon.ExtractAssociatedIcon(file);
                }
            }
        }
        catch (Exception) { }

        try
        {
            using (Process self = Process.GetCurrentProcess())
            {
                string file = self.MainModule.FileName;
                if (!string.IsNullOrEmpty(file)) return Icon.ExtractAssociatedIcon(file);
            }
        }
        catch (Exception) { }

        return null;
    }

    /// <summary>The modal dialog window (#32770) owned by this thread, if visible.</summary>
    private static IntPtr FindDialogWindow()
    {
        IntPtr found = IntPtr.Zero;
        EnumThreadWindows(GetCurrentThreadId(), delegate(IntPtr hWnd, IntPtr lParam)
        {
            if (!IsWindowVisible(hWnd)) return true;
            StringBuilder cls = new StringBuilder(64);
            if (GetClassName(hWnd, cls, cls.Capacity) > 0 && cls.ToString() == "#32770")
            {
                found = hWnd;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return found;
    }

    /// <summary>Pushes the browser icon onto the dialog as soon as it appears.</summary>
    private static void StartIconWatcher(uint browserPid)
    {
        try
        {
            Icon large = ExtractIcon(browserPid);
            if (large == null) return;

            s_iconLarge = large;
            s_iconSmall = new Icon(large, SystemInformation.SmallIconSize);

            IntPtr smallHandle = s_iconSmall.Handle;
            IntPtr largeHandle = s_iconLarge.Handle;

            Thread watcher = new Thread(delegate()
            {
                // The dialog is created a moment after Show() starts pumping messages.
                for (int attempt = 0; attempt < 60; attempt++)
                {
                    Thread.Sleep(50);
                    IntPtr dialog = FindDialogWindow();
                    if (dialog == IntPtr.Zero) continue;
                    SendMessage(dialog, WM_SETICON, new IntPtr(ICON_SMALL), smallHandle);
                    SendMessage(dialog, WM_SETICON, new IntPtr(ICON_BIG), largeHandle);
                    return;
                }
            });
            watcher.IsBackground = true;
            watcher.Start();
        }
        catch (Exception) { }
    }

    /// <summary>Returns the chosen folder path, or null when cancelled.</summary>
    public static string Pick(string initialPath)
    {
        var dialog = (IFileOpenDialog)new FileOpenDialogRCW();

        uint options;
        dialog.GetOptions(out options);
        dialog.SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_NOCHANGEDIR);
        dialog.SetTitle("Open");

        // Fresh GUID per run: per-GUID geometry lives in HKCU, so a random one
        // guarantees the dialog opens at its standard size every time.
        Guid clientGuid = Guid.NewGuid();
        dialog.SetClientGuid(ref clientGuid);

        if (!string.IsNullOrWhiteSpace(initialPath))
        {
            try
            {
                IShellItem folder;
                SHCreateItemFromParsingName(initialPath, IntPtr.Zero, typeof(IShellItem).GUID, out folder);
                if (folder != null) dialog.SetFolder(folder);
            }
            catch { /* invalid start folder: keep the dialog's own default */ }
        }

        // The browser window that was active when "Buka" was clicked.
        IntPtr fgHwnd = GetForegroundWindow();
        uint fgPid = 0;
        if (fgHwnd != IntPtr.Zero) GetWindowThreadProcessId(fgHwnd, out fgPid);

        Form owner = CreateCenteredOwner(fgHwnd);
        int hr;
        try
        {
            owner.Show();
            ForceForeground(owner, fgHwnd);
            StartIconWatcher(fgPid);
            hr = dialog.Show(owner.Handle);
        }
        finally
        {
            owner.Dispose();
        }

        if (hr != 0) return null; // 0x800704C7 = ERROR_CANCELLED

        IShellItem result;
        hr = dialog.GetResult(out result);
        if (hr != 0 || result == null) return null;

        IntPtr namePtr;
        hr = result.GetDisplayName(SIGDN_FILESYSPATH, out namePtr);
        if (hr != 0 || namePtr == IntPtr.Zero) return null;

        try { return Marshal.PtrToStringUni(namePtr); }
        finally { Marshal.FreeCoTaskMem(namePtr); }
    }

    [STAThread]
    public static int Main(string[] args)
    {
        InitializeRuntime();

        try { Console.OutputEncoding = Encoding.UTF8; }
        catch (Exception) { }

        string initial = args != null && args.Length > 0 ? args[0] : null;
        if (string.IsNullOrEmpty(initial))
        {
            initial = Environment.GetEnvironmentVariable("AMBAGENT_PICKER_INITIAL");
        }

        string picked = Pick(initial);
        Console.Out.Write(string.IsNullOrEmpty(picked) ? CancelMarker : picked);
        return 0;
    }
}
`;

const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$initial = $env:AMBAGENT_PICKER_INITIAL
if (-not $initial -and (Test-Path -LiteralPath '${WINDOWS_DEFAULT_ROOT}' -PathType Container)) {
  $initial = '${WINDOWS_DEFAULT_ROOT}'
}

function Show-ClassicPicker([string]$start) {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = 'Pilih folder workspace untuk Ambagent'
  $dialog.ShowNewFolderButton = $true
  if ($start -and (Test-Path -LiteralPath $start -PathType Container)) {
    $dialog.SelectedPath = $start
  }

  $owner = New-Object System.Windows.Forms.Form
  $owner.Text = 'Ambagent'
  $owner.TopMost = $true
  $owner.ShowInTaskbar = $false
  $owner.FormBorderStyle = 'None'
  $owner.Opacity = 0
  $owner.StartPosition = 'Manual'
  $owner.Size = New-Object System.Drawing.Size(1, 1)

  $focused = $false
  try {
    if (-not ('AmbAgentForeground' -as [type])) {
      Add-Type -TypeDefinition @'
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

/// <summary>Foreground/centring helper shared by the classic picker fallback.</summary>
public static class AmbAgentForeground
{
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentThreadId();

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    /// <summary>Rect of the window that was foreground (the browser), else the primary screen.</summary>
    public static Rectangle ForegroundBounds()
    {
        IntPtr fgHwnd = GetForegroundWindow();
        RECT rect;
        if (fgHwnd != IntPtr.Zero && GetWindowRect(fgHwnd, out rect)
            && rect.Right > rect.Left && rect.Bottom > rect.Top)
        {
            return Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom);
        }
        return Screen.PrimaryScreen.Bounds;
    }

    /// <summary>Shows the owner and forces it to the foreground on top of the browser.</summary>
    public static void ShowAndFocus(Form owner)
    {
        owner.Show();

        IntPtr fgHwnd = GetForegroundWindow();
        uint curThread = GetCurrentThreadId();
        uint fgThread = 0;
        if (fgHwnd != IntPtr.Zero)
        {
            uint pid;
            fgThread = GetWindowThreadProcessId(fgHwnd, out pid);
        }

        bool attached = false;
        if (fgThread != 0 && fgThread != curThread)
        {
            attached = AttachThreadInput(curThread, fgThread, true);
        }

        try
        {
            SetForegroundWindow(owner.Handle);
            BringWindowToTop(owner.Handle);
            owner.Activate();
        }
        finally
        {
            if (attached) AttachThreadInput(curThread, fgThread, false);
        }
    }
}
'@ -ReferencedAssemblies 'System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll'
    }

    $bounds = [AmbAgentForeground]::ForegroundBounds()
    $owner.Location = New-Object System.Drawing.Point(
      ($bounds.Left + [int](($bounds.Width - $owner.Width) / 2)),
      ($bounds.Top + [int](($bounds.Height - $owner.Height) / 2)))
    [AmbAgentForeground]::ShowAndFocus($owner)
    $focused = $true
  } catch {
    # P/Invoke blocked: keep the classic owner, just centre it on the screen.
    $focused = $false
  }

  if (-not $focused) {
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $owner.Location = New-Object System.Drawing.Point(
      ($bounds.Left + [int](($bounds.Width - $owner.Width) / 2)),
      ($bounds.Top + [int](($bounds.Height - $owner.Height) / 2)))
    $owner.Show()
    $owner.Activate()
  }

  $result = $dialog.ShowDialog($owner)
  $owner.Close()
  $owner.Dispose()
  if ($result -eq [System.Windows.Forms.DialogResult]::OK) { return $dialog.SelectedPath }
  return $null
}

$path = $null
try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  Add-Type -TypeDefinition @'
${WINDOWS_DIALOG_SOURCE}
'@ -ReferencedAssemblies 'System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll'

  [AmbAgentFolderPicker]::InitializeRuntime()
  $path = [AmbAgentFolderPicker]::Pick($initial)
} catch {
  # Add-Type / COM can be blocked by some group policies: fall back to the
  # classic dialog rather than failing the request.
  try { $path = Show-ClassicPicker($initial) } catch { $path = $null }
}

if ($path) {
  [Console]::Out.Write($path)
} else {
  [Console]::Out.Write('${CANCEL_MARKER}')
}
`;

export const windowsPickerScript = () => WINDOWS_SCRIPT;
export const windowsHelperSource = () => WINDOWS_DIALOG_SOURCE;

function run(cmd, args, options = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 1024 * 1024, ...options }, (err, stdout, stderr) => {
      resolve({ err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function failure(cmd, err, stderr) {
  if (err && err.code === 'ENOENT') {
    return { error: `Dialog folder tidak tersedia: "${cmd}" tidak ditemukan di sistem ini.`, unsupported: true };
  }
  return { error: `Gagal membuka dialog folder: ${(stderr || err?.message || 'unknown error').trim()}` };
}

// ── precompiled Windows helper (csc.exe → cached exe) ───────────────────────

const CSC_CANDIDATES = [
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe'),
];

const CSC_REFERENCES = ['System.dll', 'System.Core.dll', 'System.Drawing.dll', 'System.Windows.Forms.dll'];

const exists = (file) => fs.promises.access(file, fs.constants.F_OK).then(() => true, () => false);

async function firstExisting(files) {
  for (const file of files) {
    if (await exists(file)) return file;
  }
  return null;
}

async function buildWindowsHelperExe() {
  const hash = createHash('sha256').update(WINDOWS_DIALOG_SOURCE).digest('hex').slice(0, 16);
  const dir = path.join(os.tmpdir(), 'ambagent-folder-picker');
  const exePath = path.join(dir, `picker-${hash}.exe`);
  await fs.promises.mkdir(dir, { recursive: true });
  if (await exists(exePath)) return exePath;

  const csc = await firstExisting(CSC_CANDIDATES);
  if (!csc) throw new Error('csc.exe (.NET Framework 4.x) tidak ditemukan');

  const sourcePath = path.join(dir, `picker-${hash}.cs`);
  const tempExe = path.join(dir, `picker-${hash}.${process.pid}.${Date.now()}.tmp.exe`);
  await fs.promises.writeFile(sourcePath, WINDOWS_DIALOG_SOURCE, 'utf8');

  const args = [
    '/nologo',
    '/target:winexe',
    '/codepage:65001', // UTF-8
    `/out:${tempExe}`,
    ...CSC_REFERENCES.map((ref) => `/reference:${ref}`),
    sourcePath,
  ];

  const { err, stderr } = await run(csc, args);
  await fs.promises.rm(sourcePath, { force: true }).catch(() => {});

  if (err) {
    await fs.promises.rm(tempExe, { force: true }).catch(() => {});
    throw new Error((stderr || err.message || 'kompilasi gagal').trim());
  }

  try {
    // Atomic enough: two clicks racing each other both produce a full exe.
    await fs.promises.rename(tempExe, exePath);
  } catch (renameErr) {
    await fs.promises.rm(tempExe, { force: true }).catch(() => {});
    if (!(await exists(exePath))) throw renameErr;
  }

  return exePath;
}

let helperExePromise = null;

/** Compile-once cache; a failed build clears itself so the next click retries. */
function windowsHelperExe() {
  if (!helperExePromise) {
    helperExePromise = buildWindowsHelperExe().catch((buildErr) => {
      helperExePromise = null;
      throw buildErr;
    });
  }
  return helperExePromise;
}

async function pickWindows(initialPath) {
  const env = { ...process.env, AMBAGENT_PICKER_INITIAL: initialPath };

  let exePath = null;
  try {
    exePath = await windowsHelperExe();
  } catch {
    exePath = null;
  }

  if (exePath) {
    const { err, stdout } = await run(exePath, [], { env });
    const out = stdout.trim();
    if (!err) {
      if (out === CANCEL_MARKER || !out) return { canceled: true };
      return { path: path.resolve(out) };
    }
    // The cached exe could not run (Defender, broken runtime): use PowerShell.
  }

  const { err, stdout, stderr } = await run(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-STA', '-Command', WINDOWS_SCRIPT],
    { env },
  );
  const out = stdout.trim();
  if (out === CANCEL_MARKER) return { canceled: true };
  if (err) return failure('powershell.exe', err, stderr);
  if (!out) return { canceled: true };
  return { path: path.resolve(out) };
}

function appleEscape(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

async function pickDarwin(initialPath) {
  const defaultLocation = initialPath
    ? ` default location (POSIX file "${appleEscape(initialPath)}")`
    : '';
  const script = `POSIX path of (choose folder with prompt "Pilih folder workspace untuk Ambagent"${defaultLocation})`;
  const { err, stdout, stderr } = await run('osascript', ['-e', script]);
  const out = stdout.trim();
  if (err) {
    // AppleScript reports a user cancel as error -128.
    if (/\(-128\)/.test(stderr) || /User canceled/i.test(stderr)) return { canceled: true };
    return failure('osascript', err, stderr);
  }
  if (!out) return { canceled: true };
  return { path: path.resolve(out) };
}

async function pickLinux(initialPath) {
  const zenityArgs = ['--file-selection', '--directory', '--title=Pilih folder workspace untuk Ambagent'];
  if (initialPath) zenityArgs.push(`--filename=${initialPath.replace(/[\\/]+$/, '')}/`);

  const zenity = await run('zenity', zenityArgs);
  if (zenity.err) {
    if (zenity.err.code !== 'ENOENT') {
      // zenity exits 1 for cancel, 5 for timeout.
      if (zenity.err.code === 1 || zenity.err.code === 5) return { canceled: true };
      return failure('zenity', zenity.err, zenity.stderr);
    }

    const kdialog = await run('kdialog', ['--getexistingdirectory', initialPath || '.', '--title', 'Pilih folder workspace untuk Ambagent']);
    const kdOut = kdialog.stdout.trim();
    if (kdOut) return { path: path.resolve(kdOut) };
    if (kdialog.err && kdialog.err.code !== 'ENOENT') {
      if (kdialog.err.code === 1) return { canceled: true };
      return failure('kdialog', kdialog.err, kdialog.stderr);
    }
    return { error: 'Tidak ada dialog folder yang tersedia (pasang zenity atau kdialog).', unsupported: true };
  }

  const out = zenity.stdout.trim();
  if (!out) return { canceled: true };
  return { path: path.resolve(out) };
}

async function runNativePicker({ initialPath = '', platform = process.platform } = {}) {
  const start = typeof initialPath === 'string' ? initialPath.trim() : '';
  if (platform === 'win32')  return pickWindows(start);
  if (platform === 'darwin') return pickDarwin(start);
  return pickLinux(start);
}

let activeRunner = runNativePicker;

/** Test seam: pass null to restore the native runner. */
export function setFolderPickerRunner(fn) {
  activeRunner = typeof fn === 'function' ? fn : runNativePicker;
}

export function pickFolder(options = {}) {
  return activeRunner(options);
}
