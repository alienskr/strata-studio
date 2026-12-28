import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface PickDirectoryResult {
  path: string | null;
  cancelled: boolean;
}

let picking = false;

function resolveExistingInitialDir(rawPath?: string): string {
  if (!rawPath || !rawPath.trim()) return '';
  let current = path.resolve(rawPath.trim());
  for (let i = 0; i <= 3; i++) {
    try {
      if (fs.existsSync(current) && fs.statSync(current).isDirectory()) {
        return current;
      }
    } catch {
      // Continue walking up
    }
    const parent = path.dirname(current);
    if (!parent || parent === current) break;
    current = parent;
  }
  return '';
}

const WIN32_PICKER_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$title = $env:STRATA_PICK_TITLE
$initial = $env:STRATA_PICK_INITIAL
$selected = ''

try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class StrataFolderPicker {
    [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
    private class FileOpenDialog {}

    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileDialog {
        [PreserveSig] int Show(IntPtr parent);
        void SetFileTypes();
        void SetFileTypeIndex(uint iFileType);
        void GetFileTypeIndex(out uint piFileType);
        void Advise();
        void Unadvise(uint dwCookie);
        void SetOptions(uint fos);
        void GetOptions(out uint pfos);
        void SetDefaultFolder(IShellItem psi);
        void SetFolder(IShellItem psi);
        void GetFolder(out IShellItem ppsi);
        void GetCurrentSelection(out IShellItem ppsi);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
        void GetResult(out IShellItem ppsi);
        void AddPlace(IShellItem psi, int alignment);
        void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
        void Close(int hr);
        void SetClientGuid(ref Guid guid);
        void ClearClientData();
        void SetFilter(IntPtr pFilter);
    }

    [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem {
        void BindToHandler();
        void GetParent();
        void GetDisplayName(uint sigdnName, [MarshalAs(UnmanagedType.LPWStr)] out string ppszName);
        void GetAttributes();
        void Compare();
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(string pszPath, IntPtr pbc, ref Guid riid, out IShellItem ppv);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    public static string Pick(string title, string initialPath) {
        var dlg = (IFileDialog)new FileOpenDialog();
        uint opts;
        dlg.GetOptions(out opts);
        // FOS_PICKFOLDERS (0x20) | FOS_FORCEFILESYSTEM (0x40) | FOS_PATHMUSTEXIST (0x800) | FOS_NOCHANGEDIR (0x8)
        dlg.SetOptions(opts | 0x20u | 0x40u | 0x800u | 0x8u);
        if (!string.IsNullOrEmpty(title)) dlg.SetTitle(title);
        if (!string.IsNullOrEmpty(initialPath) && System.IO.Directory.Exists(initialPath)) {
            Guid iid = typeof(IShellItem).GUID;
            IShellItem folder;
            try {
                SHCreateItemFromParsingName(initialPath, IntPtr.Zero, ref iid, out folder);
                dlg.SetFolder(folder);
            } catch {}
        }
        int hr = dlg.Show(GetForegroundWindow());
        if (hr != 0) return string.Empty;
        IShellItem item;
        dlg.GetResult(out item);
        string p;
        item.GetDisplayName(0x80058000u, out p); // SIGDN_FILESYSPATH
        return p ?? string.Empty;
    }
}
'@
  $selected = [StrataFolderPicker]::Pick($title, $initial)
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  $fb = New-Object System.Windows.Forms.FolderBrowserDialog
  if (-not [string]::IsNullOrEmpty($title)) { $fb.Description = $title }
  if (-not [string]::IsNullOrEmpty($initial) -and (Test-Path -LiteralPath $initial)) {
    $fb.SelectedPath = $initial
  }
  $fb.ShowNewFolderButton = $true
  if ($fb.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    $selected = $fb.SelectedPath
  }
}

if (-not [string]::IsNullOrEmpty($selected)) {
  [Console]::Out.Write($selected)
}
`.trim();

function runExecFile(
  file: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        env,
        timeout: 120_000,
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: 1024 * 1024,
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(err);
          return;
        }
        resolve({ stdout: stdout || '', stderr: stderr || '' });
      },
    );
  });
}

export async function pickDirectoryNative(opts?: {
  title?: string;
  initialPath?: string;
}): Promise<PickDirectoryResult> {
  if (picking) {
    throw new Error('目录选择窗口已打开，请先完成或取消当前选择');
  }
  picking = true;
  try {
    const title = (opts?.title || '选择目录').trim();
    const initialPath = resolveExistingInitialDir(opts?.initialPath);

    if (process.platform === 'win32') {
      const encoded = Buffer.from(WIN32_PICKER_PS, 'utf16le').toString('base64');
      const { stdout } = await runExecFile(
        'powershell.exe',
        ['-NoProfile', '-STA', '-NonInteractive', '-EncodedCommand', encoded],
        {
          ...process.env,
          STRATA_PICK_TITLE: title,
          STRATA_PICK_INITIAL: initialPath,
        },
      );
      const picked = stdout.trim();
      if (!picked) {
        return { path: null, cancelled: true };
      }
      return { path: picked.replace(/\\/g, '/'), cancelled: false };
    }

    if (process.platform === 'darwin') {
      const promptExpr = `choose folder with prompt ${JSON.stringify(title)}`;
      const script = initialPath
        ? `POSIX path of (${promptExpr} default location (POSIX file ${JSON.stringify(initialPath)}))`
        : `POSIX path of (${promptExpr})`;
      try {
        const { stdout } = await runExecFile('osascript', ['-e', script], process.env);
        const picked = stdout.trim();
        if (!picked) return { path: null, cancelled: true };
        return { path: picked, cancelled: false };
      } catch (err: any) {
        const msg = String(err?.stderr || err?.message || '');
        if (msg.includes('-128') || msg.toLowerCase().includes('user canceled')) {
          return { path: null, cancelled: true };
        }
        throw err;
      }
    }

    throw new Error(`当前平台 (${process.platform}) 暂不支持调用系统目录选择器，请手动填写路径`);
  } finally {
    picking = false;
  }
}

export interface DirectoryListing {
  current: string;
  parent: string | null;
  dirs: Array<{ name: string; path: string }>;
}

const SKIP_WIN_DIRS = new Set(['$recycle.bin', 'system volume information']);

export function listDirectoriesSafe(targetPath?: string): DirectoryListing {
  const raw = (targetPath || '').trim();
  if (!raw) {
    if (process.platform === 'win32') {
      const drives: Array<{ name: string; path: string }> = [];
      for (let code = 65; code <= 90; code++) {
        const letter = String.fromCharCode(code);
        const root = `${letter}:\\`;
        try {
          if (fs.existsSync(root)) {
            drives.push({ name: `${letter}:`, path: `${letter}:/` });
          }
        } catch {
          // Skip inaccessible drive
        }
      }
      return { current: '', parent: null, dirs: drives };
    }
    return listDirectoriesSafe('/');
  }

  const resolved = path.resolve(raw);
  const dirs: Array<{ name: string; path: string }> = [];
  try {
    const entries = fs.readdirSync(resolved, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const name = ent.name;
      if (name === '.' || name === '..') continue;
      if (process.platform === 'win32' && SKIP_WIN_DIRS.has(name.toLowerCase())) continue;
      dirs.push({
        name,
        path: path.join(resolved, name).replace(/\\/g, '/'),
      });
    }
  } catch {
    // Gracefully return empty list on permission errors
  }

  dirs.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  const capped = dirs.slice(0, 300);
  const current = resolved.replace(/\\/g, '/');

  let parent: string | null = null;
  if (process.platform === 'win32') {
    if (/^[A-Za-z]:\\?$/.test(resolved)) {
      parent = '';
    } else {
      parent = path.dirname(resolved).replace(/\\/g, '/');
    }
  } else {
    parent = resolved === '/' ? null : path.dirname(resolved);
  }

  return { current, parent, dirs: capped };
}
