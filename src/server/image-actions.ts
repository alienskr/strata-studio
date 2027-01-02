import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface SaveImageAsResult {
  saved: boolean;
  cancelled: boolean;
  path: string | null;
}

let saving = false;

function resolveExistingInitialDir(rawPath?: string): string {
  if (!rawPath || !rawPath.trim()) return '';
  let current = path.resolve(rawPath.trim());
  for (let i = 0; i <= 3; i++) {
    try {
      if (fs.existsSync(current) && fs.statSync(current).isDirectory()) {
        return current;
      }
    } catch {
      // Keep walking up
    }
    const parent = path.dirname(current);
    if (!parent || parent === current) break;
    current = parent;
  }
  return '';
}

function runExecFile(
  file: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  timeout = 120_000,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        env,
        timeout,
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

const WIN32_SAVE_AS_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$title = $env:STRATA_SAVE_TITLE
$initial = $env:STRATA_SAVE_INITIAL
$fileName = $env:STRATA_SAVE_FILENAME
$ext = ($env:STRATA_SAVE_EXT + '').ToLowerInvariant().TrimStart('.')
$selected = ''

try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class StrataSaveDialog {
    [ComImport, Guid("C0B4E2F3-BA21-4773-8DBA-335EC946EB8B")]
    private class FileSaveDialog {}

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct COMDLG_FILTERSPEC {
        [MarshalAs(UnmanagedType.LPWStr)] public string pszName;
        [MarshalAs(UnmanagedType.LPWStr)] public string pszSpec;
    }

    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileDialog {
        [PreserveSig] int Show(IntPtr parent);
        void SetFileTypes(uint cFileTypes, [In, MarshalAs(UnmanagedType.LPArray)] COMDLG_FILTERSPEC[] rgFilterSpec);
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

    public static string PickSave(string title, string initialPath, string fileName, string ext) {
        var dlg = (IFileDialog)new FileSaveDialog();
        uint opts;
        dlg.GetOptions(out opts);
        // FOS_OVERWRITEPROMPT (0x2) | FOS_NOCHANGEDIR (0x8) | FOS_FORCEFILESYSTEM (0x40) | FOS_PATHMUSTEXIST (0x800)
        dlg.SetOptions(opts | 0x2u | 0x8u | 0x40u | 0x800u);

        var filters = new COMDLG_FILTERSPEC[] {
            new COMDLG_FILTERSPEC { pszName = "PNG 图片 (*.png)", pszSpec = "*.png" },
            new COMDLG_FILTERSPEC { pszName = "JPEG 图片 (*.jpg;*.jpeg)", pszSpec = "*.jpg;*.jpeg" },
            new COMDLG_FILTERSPEC { pszName = "WebP 图片 (*.webp)", pszSpec = "*.webp" },
            new COMDLG_FILTERSPEC { pszName = "所有文件 (*.*)", pszSpec = "*.*" },
        };
        dlg.SetFileTypes((uint)filters.Length, filters);

        string cleanExt = (ext ?? "png").Trim().TrimStart('.').ToLowerInvariant();
        if (cleanExt == "jpg" || cleanExt == "jpeg") {
            dlg.SetFileTypeIndex(2);
            dlg.SetDefaultExtension(cleanExt);
        } else if (cleanExt == "webp") {
            dlg.SetFileTypeIndex(3);
            dlg.SetDefaultExtension("webp");
        } else {
            dlg.SetFileTypeIndex(1);
            dlg.SetDefaultExtension("png");
        }

        if (!string.IsNullOrEmpty(title)) dlg.SetTitle(title);
        if (!string.IsNullOrEmpty(fileName)) dlg.SetFileName(fileName);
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
  $selected = [StrataSaveDialog]::PickSave($title, $initial, $fileName, $ext)
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $dlg = New-Object System.Windows.Forms.SaveFileDialog
  $dlg.AutoUpgradeEnabled = $true
  $dlg.OverwritePrompt = $true
  $dlg.RestoreDirectory = $true
  if (-not [string]::IsNullOrEmpty($title)) { $dlg.Title = $title }
  if (-not [string]::IsNullOrEmpty($initial) -and (Test-Path -LiteralPath $initial)) {
    $dlg.InitialDirectory = $initial
  }
  if (-not [string]::IsNullOrEmpty($fileName)) {
    $dlg.FileName = $fileName
  }
  $dlg.Filter = 'PNG 图片 (*.png)|*.png|JPEG 图片 (*.jpg;*.jpeg)|*.jpg;*.jpeg|WebP 图片 (*.webp)|*.webp|所有文件 (*.*)|*.*'
  switch ($ext) {
    'jpg'  { $dlg.FilterIndex = 2; $dlg.DefaultExt = 'jpg' }
    'jpeg' { $dlg.FilterIndex = 2; $dlg.DefaultExt = 'jpeg' }
    'webp' { $dlg.FilterIndex = 3; $dlg.DefaultExt = 'webp' }
    default { $dlg.FilterIndex = 1; $dlg.DefaultExt = 'png' }
  }
  $owner = New-Object System.Windows.Forms.Form
  $owner.TopMost = $true
  $owner.ShowInTaskbar = $false
  $owner.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
  $owner.Opacity = 0
  $owner.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
  $owner.Location = New-Object System.Drawing.Point(-32000, -32000)
  $owner.Size = New-Object System.Drawing.Size(1, 1)
  try {
    $owner.Show()
    $owner.Activate() | Out-Null
    $res = $dlg.ShowDialog($owner)
    if ($res -eq [System.Windows.Forms.DialogResult]::OK -and -not [string]::IsNullOrEmpty($dlg.FileName)) {
      $selected = $dlg.FileName
    }
  } finally {
    $owner.Close()
    $owner.Dispose()
    $dlg.Dispose()
  }
}

if (-not [string]::IsNullOrEmpty($selected)) {
  [Console]::Out.Write($selected)
}
`.trim();

const WIN32_COPY_IMG_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$imgPath = $env:STRATA_COPY_IMG_PATH
if ([string]::IsNullOrEmpty($imgPath) -or -not (Test-Path -LiteralPath $imgPath)) {
  throw 'Image file not found'
}
$bytes = [System.IO.File]::ReadAllBytes($imgPath)
$ms = New-Object System.IO.MemoryStream(,$bytes)
$src = $null
$bmp = $null
try {
  $src = [System.Drawing.Image]::FromStream($ms)
  $bmp = New-Object System.Drawing.Bitmap($src)
  [System.Windows.Forms.Clipboard]::SetImage($bmp)
} finally {
  if ($bmp) { $bmp.Dispose() }
  if ($src) { $src.Dispose() }
  $ms.Dispose()
}
[Console]::Out.Write('OK')
`.trim();

export async function saveImageAsNative(opts: {
  title?: string;
  initialDir?: string;
  defaultFileName: string;
  sourcePath?: string;
  sourceBuffer?: Buffer;
}): Promise<SaveImageAsResult> {
  if (!opts.sourcePath && !opts.sourceBuffer) {
    throw new Error('缺少源图片数据');
  }
  if (saving) {
    throw new Error('另存为窗口已打开，请先完成或取消当前操作');
  }
  saving = true;
  try {
    const title = (opts.title || '另存为图片').trim();
    const cleanName = path.basename((opts.defaultFileName || 'image.png').trim()) || 'image.png';
    const ext = path.extname(cleanName).replace(/^\./, '').toLowerCase() || 'png';
    const initialDir = resolveExistingInitialDir(opts.initialDir);

    let destPath = '';
    if (process.platform === 'win32') {
      const encoded = Buffer.from(WIN32_SAVE_AS_PS, 'utf16le').toString('base64');
      const { stdout } = await runExecFile(
        'powershell.exe',
        ['-NoProfile', '-STA', '-NonInteractive', '-EncodedCommand', encoded],
        {
          ...process.env,
          STRATA_SAVE_TITLE: title,
          STRATA_SAVE_INITIAL: initialDir,
          STRATA_SAVE_FILENAME: cleanName,
          STRATA_SAVE_EXT: ext,
        },
      );
      destPath = stdout.trim();
    } else if (process.platform === 'darwin') {
      const locClause = initialDir
        ? ` default location (POSIX file ${JSON.stringify(initialDir)})`
        : '';
      const script = `POSIX path of (choose file name with prompt ${JSON.stringify(title)} default name ${JSON.stringify(cleanName)}${locClause})`;
      try {
        const { stdout } = await runExecFile('osascript', ['-e', script], process.env);
        destPath = stdout.trim();
      } catch (err: any) {
        const msg = String(err?.stderr || err?.message || '');
        if (msg.includes('-128') || msg.toLowerCase().includes('user canceled')) {
          return { saved: false, cancelled: true, path: null };
        }
        throw err;
      }
    } else {
      throw new Error(`当前平台 (${process.platform}) 暂不支持调用系统另存为窗口`);
    }

    if (!destPath) {
      return { saved: false, cancelled: true, path: null };
    }

    const finalDest = path.resolve(destPath);
    if (opts.sourcePath) {
      const finalSrc = path.resolve(opts.sourcePath);
      if (finalSrc !== finalDest) {
        fs.copyFileSync(finalSrc, finalDest);
      }
    } else if (opts.sourceBuffer) {
      fs.writeFileSync(finalDest, opts.sourceBuffer);
    }

    return { saved: true, cancelled: false, path: finalDest.replace(/\\/g, '/') };
  } finally {
    saving = false;
  }
}

export async function copyImageToClipboardNative(opts: {
  sourcePath?: string;
  sourceBuffer?: Buffer;
  filename?: string;
}): Promise<{ copied: boolean }> {
  if (!opts.sourcePath && !opts.sourceBuffer) {
    throw new Error('缺少源图片数据');
  }
  const ext = path
    .extname(opts.filename || opts.sourcePath || '.png')
    .toLowerCase();

  let tempFile: string | null = null;
  let targetPath = opts.sourcePath ? path.resolve(opts.sourcePath) : '';

  try {
    if (!targetPath && opts.sourceBuffer) {
      tempFile = path.join(os.tmpdir(), `strata_clip_${Date.now()}_${Math.floor(Math.random() * 10000)}${ext || '.png'}`);
      fs.writeFileSync(tempFile, opts.sourceBuffer);
      targetPath = tempFile;
    }

    if (!targetPath || !fs.existsSync(targetPath)) {
      throw new Error('源图片文件不存在');
    }

    if (process.platform === 'win32') {
      if (ext === '.webp') {
        throw new Error('WebP 格式暂不支持原生 GDI+ 复制，请走浏览器剪贴板回退');
      }
      const encoded = Buffer.from(WIN32_COPY_IMG_PS, 'utf16le').toString('base64');
      await runExecFile(
        'powershell.exe',
        ['-NoProfile', '-STA', '-NonInteractive', '-EncodedCommand', encoded],
        {
          ...process.env,
          STRATA_COPY_IMG_PATH: targetPath,
        },
        15_000,
      );
      return { copied: true };
    }

    if (process.platform === 'darwin') {
      const script = `set the clipboard to (read (POSIX file ${JSON.stringify(targetPath)}) as «class PNGf»)`;
      await runExecFile('osascript', ['-e', script], process.env, 15_000);
      return { copied: true };
    }

    throw new Error(`当前平台 (${process.platform}) 暂不支持原生剪贴板复制图片`);
  } finally {
    if (tempFile) {
      try {
        fs.unlinkSync(tempFile);
      } catch {
        // Ignore cleanup failure
      }
    }
  }
}

export async function readClipboardTextNative(): Promise<string> {
  if (process.platform === 'win32') {
    const { stdout } = await runExecFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $t = Get-Clipboard -Raw -ErrorAction SilentlyContinue; if ($null -ne $t) { [Console]::Write($t) }",
      ],
      process.env,
      5_000,
    );
    return stdout;
  }
  if (process.platform === 'darwin') {
    const { stdout } = await runExecFile('pbpaste', [], process.env, 5_000);
    return stdout;
  }
  try {
    const { stdout } = await runExecFile('xclip', ['-o', '-selection', 'clipboard'], process.env, 5_000);
    return stdout;
  } catch {
    const { stdout } = await runExecFile('xsel', ['-ob'], process.env, 5_000);
    return stdout;
  }
}

export async function trashOrDeleteFileNative(
  filePath: string,
): Promise<{ deleted: boolean; recycled: boolean }> {
  const resolved = path.resolve(filePath);
  if (!fs.existsSync(resolved)) {
    return { deleted: false, recycled: false };
  }
  if (process.platform === 'win32' && process.env.STRATA_DELETE_PERMANENT !== '1') {
    try {
      await runExecFile(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:STRATA_DEL_PATH, 'OnlyErrorDialogs', 'SendToRecycleBin')",
        ],
        { ...process.env, STRATA_DEL_PATH: resolved },
        10_000,
      );
      if (!fs.existsSync(resolved)) {
        return { deleted: true, recycled: true };
      }
    } catch {
      // Fall back to permanent unlink if Recycle Bin call fails
    }
  }
  fs.unlinkSync(resolved);
  return { deleted: true, recycled: false };
}

export async function trashOrDeleteFilesBatchNative(
  filePaths: string[],
): Promise<{ deletedPaths: string[]; recycledCount: number }> {
  const seen = new Set<string>();
  const targets: string[] = [];
  for (const raw of filePaths) {
    if (!raw || !raw.trim()) continue;
    const resolved = path.resolve(raw.trim());
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    if (fs.existsSync(resolved)) targets.push(resolved);
  }
  if (targets.length === 0) {
    return { deletedPaths: [], recycledCount: 0 };
  }

  const deletedPaths: string[] = [];
  let recycledCount = 0;

  if (process.platform === 'win32' && process.env.STRATA_DELETE_PERMANENT !== '1') {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName Microsoft.VisualBasic
$paths = ConvertFrom-Json -InputObject $env:STRATA_DEL_PATHS_JSON
foreach ($p in $paths) {
  if ($p -and (Test-Path -LiteralPath $p -PathType Leaf)) {
    try {
      [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin')
    } catch {}
  }
}
`;
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    try {
      await runExecFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
        { ...process.env, STRATA_DEL_PATHS_JSON: JSON.stringify(targets) },
        Math.max(15_000, targets.length * 1000),
      );
    } catch {
      // Remaining files fall back to unlink below
    }
    for (const p of targets) {
      if (!fs.existsSync(p)) {
        deletedPaths.push(p);
        recycledCount++;
      }
    }
  }

  for (const p of targets) {
    if (fs.existsSync(p)) {
      fs.unlinkSync(p);
      deletedPaths.push(p);
    }
  }
  return { deletedPaths, recycledCount };
}

const WIN32_COPY_FILE_PS = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$fp = $env:STRATA_COPY_FILE_PATH
if ([string]::IsNullOrEmpty($fp) -or -not (Test-Path -LiteralPath $fp -PathType Leaf)) {
  throw 'Workflow file not found'
}
$col = New-Object System.Collections.Specialized.StringCollection
[void]$col.Add($fp)
[System.Windows.Forms.Clipboard]::SetFileDropList($col)
[Console]::Out.Write('OK')
`.trim();

export async function copyWorkflowFileToClipboardNative(opts: {
  filename: string;
  content: string;
}): Promise<{ copied: boolean; filePath: string }> {
  const safeBase = path
    .basename((opts.filename || 'strata_workflow.json').trim())
    .replace(/[\\/:*?"<>|]+/g, '_');
  const finalName = safeBase.toLowerCase().endsWith('.json') ? safeBase : `${safeBase}.json`;
  const tmpDir = path.join(os.tmpdir(), 'strata-studio-workflows');
  fs.mkdirSync(tmpDir, { recursive: true });

  // Best-effort cleanup of temp files older than 24h
  try {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const ent of fs.readdirSync(tmpDir, { withFileTypes: true })) {
      if (!ent.isFile()) continue;
      const p = path.join(tmpDir, ent.name);
      try {
        if (fs.statSync(p).mtimeMs < cutoff) fs.unlinkSync(p);
      } catch {
        // ignore cleanup failure
      }
    }
  } catch {
    // ignore cleanup failure
  }

  const filePath = path.join(tmpDir, finalName);
  fs.writeFileSync(filePath, opts.content, 'utf-8');

  if (process.platform === 'win32') {
    const encoded = Buffer.from(WIN32_COPY_FILE_PS, 'utf16le').toString('base64');
    await runExecFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-NonInteractive', '-EncodedCommand', encoded],
      { ...process.env, STRATA_COPY_FILE_PATH: filePath },
      15_000,
    );
    return { copied: true, filePath: filePath.replace(/\\/g, '/') };
  }

  if (process.platform === 'darwin') {
    const script = `set the clipboard to POSIX file ${JSON.stringify(filePath)}`;
    await runExecFile('osascript', ['-e', script], process.env, 15_000);
    return { copied: true, filePath: filePath.replace(/\\/g, '/') };
  }

  throw new Error(`当前平台 (${process.platform}) 暂不支持复制文件对象到剪贴板`);
}
