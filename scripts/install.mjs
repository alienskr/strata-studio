import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCRIPT_REPO_ROOT = path.resolve(__dirname, '..');

const STRATA_REPO_URL = 'https://github.com/alienskr/strata-studio';
const STRATA_GIT_URL = 'https://github.com/alienskr/strata-studio.git';
const STRATA_ZIP_URL = 'https://github.com/alienskr/strata-studio/archive/refs/heads/main.zip';

const PROMPT_CRAFT_REPO_URL = 'https://github.com/Luxvanyu/prompt-craft';
const PROMPT_CRAFT_GIT_URL = 'https://github.com/Luxvanyu/prompt-craft.git';
const PROMPT_CRAFT_ZIP_URL = 'https://github.com/Luxvanyu/prompt-craft/archive/refs/heads/main.zip';

const PRESERVED_SKILL_FILES = [
  path.join('references', 'user_bank.json'),
  path.join('references', 'personal_profile.json'),
];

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

function normPath(p) {
  const abs = path.resolve(p);
  return process.platform === 'win32' ? abs.toLowerCase() : abs;
}

function execFileAsync(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      {
        timeout: opts.timeoutMs ?? 120_000,
        cwd: opts.cwd,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
        shell: Boolean(opts.shell),
      },
      (err, stdout, stderr) => {
        if (err) {
          const detail = String(stderr || stdout || err.message || '').trim();
          reject(new Error(detail || `${bin} exited with error`));
          return;
        }
        resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
      },
    );
  });
}

async function extractZip(zipPath, extractDir) {
  if (process.platform === 'win32') {
    try {
      await execFileAsync('tar', ['-xf', zipPath, '-C', extractDir], { timeoutMs: 60_000 });
      return;
    } catch {
      const escZip = zipPath.replace(/'/g, "''");
      const escDir = extractDir.replace(/'/g, "''");
      await execFileAsync(
        'powershell',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Expand-Archive -LiteralPath '${escZip}' -DestinationPath '${escDir}' -Force`,
        ],
        { timeoutMs: 60_000 },
      );
      return;
    }
  }
  try {
    await execFileAsync('unzip', ['-q', zipPath, '-d', extractDir], { timeoutMs: 60_000 });
  } catch {
    await execFileAsync('python3', ['-m', 'zipfile', '-e', zipPath, extractDir], { timeoutMs: 60_000 });
  }
}

function findRootContaining(extractDir, markerFile) {
  if (fs.existsSync(path.join(extractDir, markerFile))) return extractDir;
  for (const ent of fs.readdirSync(extractDir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const cand = path.join(extractDir, ent.name);
    if (fs.existsSync(path.join(cand, markerFile))) return cand;
  }
  return null;
}

async function downloadAndExtractRepo({ gitUrl, zipUrl, targetDir, markerFile, preserveRelPaths = [] }) {
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });

  if (fs.existsSync(path.join(targetDir, '.git'))) {
    await execFileAsync('git', ['-C', targetDir, 'pull', '--ff-only'], { timeoutMs: 60_000 });
    return { method: 'git', action: 'updated' };
  }

  const existed = fs.existsSync(targetDir);
  if (!existed) {
    try {
      await execFileAsync('git', ['clone', '--depth', '1', gitUrl, targetDir], { timeoutMs: 90_000 });
      if (fs.existsSync(path.join(targetDir, markerFile))) {
        return { method: 'git', action: 'installed' };
      }
      fs.rmSync(targetDir, { recursive: true, force: true });
    } catch {
      try {
        if (fs.existsSync(targetDir)) fs.rmSync(targetDir, { recursive: true, force: true });
      } catch {
        // continue to zip fallback
      }
    }
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-install-'));
  try {
    const zipPath = path.join(tmpDir, 'repo.zip');
    const extractDir = path.join(tmpDir, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });

    const res = await fetch(zipUrl, {
      headers: { 'User-Agent': 'STRATA-Studio-Installer' },
      redirect: 'follow',
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      throw new Error(`Failed to download ${zipUrl} (HTTP ${res.status})`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(zipPath, buf);

    await extractZip(zipPath, extractDir);
    const root = findRootContaining(extractDir, markerFile);
    if (!root) {
      throw new Error(`Extracted archive is missing ${markerFile}`);
    }

    const preserved = new Map();
    if (existed) {
      for (const rel of preserveRelPaths) {
        const p = path.join(targetDir, rel);
        if (fs.existsSync(p) && fs.statSync(p).isFile()) {
          preserved.set(rel, fs.readFileSync(p));
        }
      }
    }

    fs.mkdirSync(targetDir, { recursive: true });
    fs.cpSync(root, targetDir, { recursive: true, force: true });

    for (const [rel, data] of preserved.entries()) {
      const dest = path.join(targetDir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, data);
    }

    if (!fs.existsSync(path.join(targetDir, markerFile))) {
      throw new Error(`Verification failed: ${path.join(targetDir, markerFile)} not found`);
    }
    return { method: 'zip', action: existed ? 'updated' : 'installed' };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup error
    }
  }
}

function isLocalCheckoutRoot(dir) {
  return (
    fs.existsSync(path.join(dir, 'package.json')) &&
    fs.existsSync(path.join(dir, 'src', 'server', 'index.ts'))
  );
}

function copyLocalSource(srcRoot, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  const skipNames = new Set(['node_modules', 'dist', '.git']);
  fs.cpSync(srcRoot, targetDir, {
    recursive: true,
    force: true,
    filter: (src) => {
      const rel = path.relative(srcRoot, src);
      if (!rel) return true;
      const top = rel.split(path.sep)[0];
      return !skipNames.has(top);
    },
  });
}

async function runNpm(args, cwd) {
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  await execFileAsync(npmBin, args, {
    cwd,
    timeoutMs: 180_000,
    shell: process.platform === 'win32',
  });
}

async function main() {
  const majorNode = Number(String(process.versions.node).split('.')[0] || '0');
  if (majorNode < 20) {
    throw new Error(`Node.js 20+ (22+ recommended) is required. Current: ${process.versions.node}`);
  }

  const home = resolveHomeDir();
  const targetDir = path.resolve(
    parseArg('--target-dir') || path.join(home, '.gemini', 'config', 'plugins', 'strata-studio'),
  );
  const dataDir = path.join(home, '.gemini', 'antigravity', 'plugin_data', 'strata-studio');
  const promptCraftDir = path.join(home, '.gemini', 'config', 'skills', 'prompt-craft');
  const withPromptCraft = hasFlag('--with-prompt-craft');
  const skipBuild = hasFlag('--skip-build');
  const dryRun = hasFlag('--dry-run');

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          dryRun: true,
          targetDir,
          dataDir,
          promptCraftDir,
          withPromptCraft,
          skipBuild,
          repoUrl: STRATA_REPO_URL,
          promptCraftRepoUrl: PROMPT_CRAFT_REPO_URL,
        },
        null,
        2,
      ),
    );
    return;
  }

  let sourceAction = 'in-place';
  if (normPath(SCRIPT_REPO_ROOT) !== normPath(targetDir)) {
    if (fs.existsSync(path.join(targetDir, '.git'))) {
      console.log(`[1/4] Updating existing STRATA Studio git repo: ${targetDir}`);
      await execFileAsync('git', ['-C', targetDir, 'pull', '--ff-only'], { timeoutMs: 60_000 });
      sourceAction = 'git-pull';
    } else if (isLocalCheckoutRoot(SCRIPT_REPO_ROOT)) {
      console.log(`[1/4] Copying local STRATA Studio checkout -> ${targetDir}`);
      copyLocalSource(SCRIPT_REPO_ROOT, targetDir);
      sourceAction = 'local-copy';
    } else {
      console.log(`[1/4] Downloading STRATA Studio -> ${targetDir}`);
      const dl = await downloadAndExtractRepo({
        gitUrl: STRATA_GIT_URL,
        zipUrl: STRATA_ZIP_URL,
        targetDir,
        markerFile: 'package.json',
      });
      sourceAction = `${dl.method}-${dl.action}`;
    }
  } else {
    console.log(`[1/4] Installing in-place inside ${targetDir}`);
  }

  console.log('[2/4] Running npm install...');
  await runNpm(['install'], targetDir);

  if (!skipBuild) {
    console.log('[3/4] Running npm run build...');
    await runNpm(['run', 'build'], targetDir);
    const serverMjs = path.join(targetDir, 'dist', 'server.mjs');
    const appHtml = path.join(targetDir, 'dist', 'app.html');
    if (!fs.existsSync(serverMjs) || !fs.existsSync(appHtml)) {
      throw new Error('Build completed but dist/server.mjs or dist/app.html is missing.');
    }
  } else {
    console.log('[3/4] Skipping build (--skip-build).');
  }

  let promptCraftResult = null;
  if (withPromptCraft) {
    console.log(`[4/4] Installing optional skill prompt-craft -> ${promptCraftDir}`);
    promptCraftResult = await downloadAndExtractRepo({
      gitUrl: PROMPT_CRAFT_GIT_URL,
      zipUrl: PROMPT_CRAFT_ZIP_URL,
      targetDir: promptCraftDir,
      markerFile: 'SKILL.md',
      preserveRelPaths: PRESERVED_SKILL_FILES,
    });
  } else {
    console.log('[4/4] Skipping optional prompt-craft skill (pass --with-prompt-craft or install inside STRATA Studio UI).');
  }

  console.log('');
  console.log('INSTALL_OK');
  console.log(
    JSON.stringify(
      {
        ok: true,
        sourceAction,
        targetDir,
        dataDir,
        promptCraftInstalled: Boolean(promptCraftResult),
        promptCraftDir: withPromptCraft ? promptCraftDir : null,
        nextSteps: [
          'Open Antigravity Plugins/Customizations and enable STRATA Studio (link: customization://strata-studio).',
          'If STRATA Studio was already open before updating, toggle it off/on or restart Antigravity to load the new backend tools.',
          'For standalone Web mode: run `npm run web` inside the installed plugin directory.',
        ],
      },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(`INSTALL_FAILED: ${err?.message || err}`);
  process.exit(1);
});
