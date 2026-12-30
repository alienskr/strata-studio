import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function parseArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  const prefix = `${flag}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function resolveHomeDir() {
  const cliHome = (parseArg('--home') || '').trim();
  const envHome = (process.env.STRATA_TEST_HOME || '').trim();
  return path.resolve(cliHome || envHome || os.homedir());
}

function isSafeRemovalTarget(targetPath, expectedBaseNames, homeDir) {
  if (!targetPath) return false;
  const resolved = path.resolve(targetPath);
  const parsed = path.parse(resolved);
  if (resolved === parsed.root) return false;
  if (resolved.toLowerCase() === path.resolve(homeDir).toLowerCase()) return false;
  const parts = resolved.split(path.sep).filter(Boolean);
  if (parts.length < 3) return false;
  const base = path.basename(resolved).toLowerCase();
  return expectedBaseNames.includes(base);
}

function execFileAsync(bin, args, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(String(stderr || stdout || err.message || '').trim()));
          return;
        }
        resolve(String(stdout || ''));
      },
    );
  });
}

async function stopStrataProcesses() {
  // Never kill host processes during isolated tests
  if ((process.env.STRATA_TEST_HOME || '').trim() || hasFlag('--home')) {
    return [];
  }
  const stoppedPids = [];
  try {
    if (process.platform === 'win32') {
      const psScript = [
        `$selfPid = ${process.pid}`,
        `$procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ProcessId -ne $selfPid -and $_.CommandLine -and $_.CommandLine -match 'strata-studio' -and $_.CommandLine -match 'server\\.mjs' }`,
        `foreach ($p in $procs) { try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; Write-Output $p.ProcessId } catch {} }`,
      ].join('; ');
      const out = await execFileAsync('powershell', ['-NoProfile', '-NonInteractive', '-Command', psScript], 15_000);
      for (const line of out.split(/\r?\n/)) {
        const pid = Number(line.trim());
        if (Number.isInteger(pid) && pid > 0) stoppedPids.push(pid);
      }
    } else {
      const out = await execFileAsync('ps', ['-eo', 'pid=,args='], 10_000);
      for (const line of out.split(/\r?\n/)) {
        const m = line.trim().match(/^(\d+)\s+(.*)$/);
        if (!m) continue;
        const pid = Number(m[1]);
        const cmd = m[2];
        if (pid === process.pid) continue;
        if (/strata-studio/i.test(cmd) && /server\.mjs/i.test(cmd)) {
          try {
            process.kill(pid, 'SIGTERM');
            stoppedPids.push(pid);
          } catch {
            // already exited
          }
        }
      }
    }
  } catch {
    // best-effort process cleanup
  }
  return stoppedPids;
}

async function removeDirWithRetry(dirPath, attempts = 5) {
  if (!fs.existsSync(dirPath)) return false;
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      if (!fs.existsSync(dirPath)) return true;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 250 * (i + 1)));
  }
  if (fs.existsSync(dirPath)) {
    throw new Error(`Failed to remove ${dirPath}: ${lastErr?.message || 'directory still exists'}`);
  }
  return true;
}

async function main() {
  const home = resolveHomeDir();
  const targetDir = path.resolve(
    parseArg('--target-dir') || path.join(home, '.gemini', 'config', 'plugins', 'strata-studio'),
  );
  const dataDir = path.resolve(
    parseArg('--data-dir') || path.join(home, '.gemini', 'antigravity', 'plugin_data', 'strata-studio'),
  );
  const promptCraftDir = path.join(home, '.gemini', 'config', 'skills', 'prompt-craft');

  const purgeData = hasFlag('--purge-data');
  const removePromptCraft = hasFlag('--remove-prompt-craft');
  const dryRun = hasFlag('--dry-run');

  if (!isSafeRemovalTarget(targetDir, ['strata-studio'], home)) {
    throw new Error(`Refusing to remove unsafe target directory: ${targetDir}`);
  }
  if (purgeData && !isSafeRemovalTarget(dataDir, ['strata-studio'], home)) {
    throw new Error(`Refusing to remove unsafe data directory: ${dataDir}`);
  }
  if (removePromptCraft && !isSafeRemovalTarget(promptCraftDir, ['prompt-craft'], home)) {
    throw new Error(`Refusing to remove unsafe skill directory: ${promptCraftDir}`);
  }

  const wouldRemove = [targetDir];
  const wouldPreserve = [];
  if (purgeData) wouldRemove.push(dataDir);
  else wouldPreserve.push(dataDir);
  if (removePromptCraft) wouldRemove.push(promptCraftDir);
  else if (fs.existsSync(promptCraftDir)) wouldPreserve.push(promptCraftDir);

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          dryRun: true,
          wouldRemove,
          wouldPreserve,
        },
        null,
        2,
      ),
    );
    return;
  }

  // Release any CWD lock on Windows before deleting targetDir
  try {
    process.chdir(os.tmpdir());
  } catch {
    // ignore
  }

  const stoppedPids = await stopStrataProcesses();
  if (stoppedPids.length > 0) {
    await new Promise((r) => setTimeout(r, 350));
  }

  const removed = [];
  const skipped = [];

  if (await removeDirWithRetry(targetDir)) removed.push(targetDir);
  else skipped.push(targetDir);

  if (purgeData) {
    if (await removeDirWithRetry(dataDir)) removed.push(dataDir);
    else skipped.push(dataDir);
  }

  if (removePromptCraft) {
    if (await removeDirWithRetry(promptCraftDir)) removed.push(promptCraftDir);
    else skipped.push(promptCraftDir);
  }

  const leftover = removed.filter((p) => fs.existsSync(p));
  if (leftover.length > 0) {
    throw new Error(`Uninstall incomplete, leftover paths remain: ${leftover.join(', ')}`);
  }

  console.log('UNINSTALL_OK');
  console.log(
    JSON.stringify(
      {
        ok: true,
        stoppedPids,
        removed,
        skippedNotFound: skipped,
        preserved: wouldPreserve,
        notes: [
          'STRATA Studio never modifies ~/.gemini/config/config.json directly.',
          purgeData
            ? 'All plugin code, cached thumbnails, and saved presets/history were removed.'
            : 'Saved LoRA presets and history were preserved; re-run with --purge-data to remove them too.',
          'Restart Antigravity (or refresh Plugins) if the plugin still appears cached in the sidebar.',
        ],
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(`UNINSTALL_FAILED: ${err?.message || err}`);
  process.exit(1);
});
