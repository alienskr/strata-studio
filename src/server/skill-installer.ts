import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PROMPT_CRAFT_REPO_URL = 'https://github.com/Luxvanyu/prompt-craft';
export const PROMPT_CRAFT_GIT_URL = 'https://github.com/Luxvanyu/prompt-craft.git';
export const PROMPT_CRAFT_ZIP_URL =
  'https://github.com/Luxvanyu/prompt-craft/archive/refs/heads/main.zip';

export type SkillInstallScope = 'global-gemini' | 'workspace' | 'global-agents';

export interface PromptCraftSkillStatus {
  id: 'prompt-craft';
  installed: boolean;
  scope: SkillInstallScope | 'global-claude' | null;
  installedPath: string | null;
  version: string | null;
  hasGit: boolean;
  repoUrl: string;
  defaultTargets: {
    globalGemini: string;
    workspace: string;
    globalAgents: string;
  };
}

export interface InstallPromptCraftResult {
  ok: true;
  action: 'installed' | 'updated' | 'dry_run';
  method: 'git' | 'zip' | 'dry_run';
  targetDir: string;
  version: string | null;
  status: PromptCraftSkillStatus;
}

function resolveHomeDir(): string {
  const testHome = (process.env.STRATA_TEST_HOME || '').trim();
  return testHome ? path.resolve(testHome) : os.homedir();
}

function getDefaultTargets(workspaceDir: string) {
  const home = resolveHomeDir();
  const wsRoot = (workspaceDir || '').trim();
  return {
    globalGemini: path.join(home, '.gemini', 'config', 'skills', 'prompt-craft'),
    workspace: wsRoot ? path.join(path.resolve(wsRoot), '.agents', 'skills', 'prompt-craft') : '',
    globalAgents: path.join(home, '.agents', 'skills', 'prompt-craft'),
  };
}

function extractSkillVersion(skillMdPath: string): string | null {
  try {
    const raw = fs.readFileSync(skillMdPath, 'utf-8');
    const head = raw.split(/\r?\n/).slice(0, 40).join('\n');
    const m = head.match(/prompt-craft\s+(v?\d+(?:\.\d+)*)/i);
    if (!m) return null;
    return m[1].toLowerCase().startsWith('v') ? m[1] : `v${m[1]}`;
  } catch {
    return null;
  }
}

export function getPromptCraftStatus(workspaceDir: string): PromptCraftSkillStatus {
  const home = resolveHomeDir();
  const targets = getDefaultTargets(workspaceDir);

  const candidates: Array<{ scope: SkillInstallScope | 'global-claude'; dir: string }> = [];
  if (targets.workspace) {
    candidates.push({ scope: 'workspace', dir: targets.workspace });
  }
  candidates.push({ scope: 'global-gemini', dir: targets.globalGemini });
  candidates.push({ scope: 'global-agents', dir: targets.globalAgents });
  candidates.push({ scope: 'global-claude', dir: path.join(home, '.claude', 'skills', 'prompt-craft') });

  for (const cand of candidates) {
    const skillMd = path.join(cand.dir, 'SKILL.md');
    if (fs.existsSync(skillMd)) {
      return {
        id: 'prompt-craft',
        installed: true,
        scope: cand.scope,
        installedPath: cand.dir,
        version: extractSkillVersion(skillMd),
        hasGit: fs.existsSync(path.join(cand.dir, '.git')),
        repoUrl: PROMPT_CRAFT_REPO_URL,
        defaultTargets: targets,
      };
    }
  }

  return {
    id: 'prompt-craft',
    installed: false,
    scope: null,
    installedPath: null,
    version: null,
    hasGit: false,
    repoUrl: PROMPT_CRAFT_REPO_URL,
    defaultTargets: targets,
  };
}

function execFileAsync(
  bin: string,
  args: string[],
  timeoutMs: number,
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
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

async function extractZipArchive(zipPath: string, extractDir: string): Promise<void> {
  if (process.platform === 'win32') {
    try {
      await execFileAsync('tar', ['-xf', zipPath, '-C', extractDir], 45_000);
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
        60_000,
      );
      return;
    }
  }
  try {
    await execFileAsync('unzip', ['-q', zipPath, '-d', extractDir], 45_000);
    return;
  } catch {
    await execFileAsync('python3', ['-m', 'zipfile', '-e', zipPath, extractDir], 45_000);
  }
}

function findExtractedSkillRoot(extractDir: string): string | null {
  if (fs.existsSync(path.join(extractDir, 'SKILL.md'))) return extractDir;
  const entries = fs.readdirSync(extractDir, { withFileTypes: true });
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const cand = path.join(extractDir, ent.name);
    if (fs.existsSync(path.join(cand, 'SKILL.md'))) return cand;
  }
  return null;
}

const PRESERVED_USER_FILES = [
  path.join('references', 'user_bank.json'),
  path.join('references', 'personal_profile.json'),
];

export async function installPromptCraftSkill(opts: {
  workspaceDir: string;
  scope: SkillInstallScope;
  dryRun?: boolean;
}): Promise<InstallPromptCraftResult> {
  const targets = getDefaultTargets(opts.workspaceDir);
  let targetDir = targets.globalGemini;
  if (opts.scope === 'workspace') {
    if (!targets.workspace || !fs.existsSync(path.resolve(opts.workspaceDir))) {
      throw new Error('当前工作区目录不存在或未设置，请先在设置中选择工作区目录或改用全局安装');
    }
    targetDir = targets.workspace;
  } else if (opts.scope === 'global-agents') {
    targetDir = targets.globalAgents;
  }

  if (opts.dryRun) {
    return {
      ok: true,
      action: 'dry_run',
      method: 'dry_run',
      targetDir,
      version: null,
      status: getPromptCraftStatus(opts.workspaceDir),
    };
  }

  const parentDir = path.dirname(targetDir);
  fs.mkdirSync(parentDir, { recursive: true });

  // Case A: Existing git repository -> fast-forward pull
  if (fs.existsSync(path.join(targetDir, '.git'))) {
    try {
      await execFileAsync('git', ['-C', targetDir, 'pull', '--ff-only'], 45_000);
    } catch (err: any) {
      throw new Error(
        `通过 git 更新 prompt-craft 失败（可能存在本地改动或网络异常）：${err?.message || err}。仓库地址：${PROMPT_CRAFT_REPO_URL}`,
      );
    }
    const status = getPromptCraftStatus(opts.workspaceDir);
    return {
      ok: true,
      action: 'updated',
      method: 'git',
      targetDir,
      version: extractSkillVersion(path.join(targetDir, 'SKILL.md')) || status.version,
      status,
    };
  }

  const existed = fs.existsSync(targetDir);

  // Case B1: Fresh install -> try shallow git clone first
  if (!existed) {
    try {
      await execFileAsync('git', ['clone', '--depth', '1', PROMPT_CRAFT_GIT_URL, targetDir], 60_000);
      if (fs.existsSync(path.join(targetDir, 'SKILL.md'))) {
        const status = getPromptCraftStatus(opts.workspaceDir);
        return {
          ok: true,
          action: 'installed',
          method: 'git',
          targetDir,
          version: extractSkillVersion(path.join(targetDir, 'SKILL.md')) || status.version,
          status,
        };
      }
      fs.rmSync(targetDir, { recursive: true, force: true });
    } catch {
      try {
        if (fs.existsSync(targetDir)) fs.rmSync(targetDir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error before zip fallback
      }
    }
  }

  // Case B2: Zipball fallback (zero git dependency; also updates existing non-git folder)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-skill-'));
  try {
    const zipPath = path.join(tmpDir, 'prompt-craft.zip');
    const extractDir = path.join(tmpDir, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });

    let res: Response;
    try {
      res = await fetch(PROMPT_CRAFT_ZIP_URL, {
        headers: { 'User-Agent': 'STRATA-Studio' },
        redirect: 'follow',
        signal: AbortSignal.timeout(45_000),
      });
    } catch (err: any) {
      throw new Error(
        `下载 prompt-craft 压缩包失败（请检查网络连接或代理）：${err?.message || err}。手动下载：${PROMPT_CRAFT_REPO_URL}`,
      );
    }
    if (!res.ok) {
      throw new Error(
        `下载 prompt-craft 失败（HTTP ${res.status}）。可手动访问仓库安装：${PROMPT_CRAFT_REPO_URL}`,
      );
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 1024) {
      throw new Error('下载到的 prompt-craft 压缩包体积异常，已中止安装');
    }
    fs.writeFileSync(zipPath, buf);

    await extractZipArchive(zipPath, extractDir);
    const extractedRoot = findExtractedSkillRoot(extractDir);
    if (!extractedRoot) {
      throw new Error('解压后的 prompt-craft 目录缺少 SKILL.md，已中止安装');
    }

    // Preserve user bank / aesthetic profile when updating existing non-git install
    const preserved = new Map<string, Buffer>();
    if (existed) {
      for (const rel of PRESERVED_USER_FILES) {
        const p = path.join(targetDir, rel);
        try {
          if (fs.existsSync(p) && fs.statSync(p).isFile()) {
            preserved.set(rel, fs.readFileSync(p));
          }
        } catch {
          // best effort
        }
      }
    }

    fs.mkdirSync(targetDir, { recursive: true });
    fs.cpSync(extractedRoot, targetDir, { recursive: true, force: true });

    for (const [rel, data] of preserved.entries()) {
      const dest = path.join(targetDir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, data);
    }

    const installedSkillMd = path.join(targetDir, 'SKILL.md');
    if (!fs.existsSync(installedSkillMd)) {
      throw new Error('写入后未检测到 SKILL.md，请检查目标目录写入权限');
    }

    const status = getPromptCraftStatus(opts.workspaceDir);
    return {
      ok: true,
      action: existed ? 'updated' : 'installed',
      method: 'zip',
      targetDir,
      version: extractSkillVersion(installedSkillMd) || status.version,
      status,
    };
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup failure
    }
  }
}
