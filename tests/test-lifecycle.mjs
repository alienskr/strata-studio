import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const INSTALL_SCRIPT = path.resolve('scripts/install.mjs');
const UNINSTALL_SCRIPT = path.resolve('scripts/uninstall.mjs');

function runNode(scriptPath, args, env) {
  return execFileSync('node', [scriptPath, ...args], {
    env: { ...process.env, ...env },
    encoding: 'utf-8',
    timeout: 20_000,
  });
}

function makeFakeHome() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'strata-lifecycle-home-'));
}

function seedInstallDirs(home) {
  const pluginDir = path.join(home, '.gemini', 'config', 'plugins', 'strata-studio');
  const dataDir = path.join(home, '.gemini', 'antigravity', 'plugin_data', 'strata-studio');
  const skillDir = path.join(home, '.gemini', 'config', 'skills', 'prompt-craft');
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(skillDir, { recursive: true });
  fs.writeFileSync(path.join(pluginDir, 'plugin.json'), '{"name":"strata-studio"}', 'utf-8');
  fs.writeFileSync(path.join(dataDir, 'presets.json'), '{"presets":[]}', 'utf-8');
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: prompt-craft\n---\n', 'utf-8');
  return { pluginDir, dataDir, skillDir };
}

const homes = [];
try {
  // 1. install.mjs --dry-run --with-prompt-craft
  const h1 = makeFakeHome();
  homes.push(h1);
  const installDryOut = runNode(INSTALL_SCRIPT, ['--dry-run', '--with-prompt-craft'], { STRATA_TEST_HOME: h1 });
  const installDry = JSON.parse(installDryOut);
  assert.equal(installDry.ok, true);
  assert.equal(installDry.dryRun, true);
  assert.equal(installDry.withPromptCraft, true);
  assert.equal(installDry.targetDir, path.join(h1, '.gemini', 'config', 'plugins', 'strata-studio'));
  assert.equal(installDry.promptCraftDir, path.join(h1, '.gemini', 'config', 'skills', 'prompt-craft'));
  console.log('PASS: install.mjs --dry-run --with-prompt-craft');

  // 2. uninstall.mjs --dry-run leaves everything untouched
  const h2 = makeFakeHome();
  homes.push(h2);
  const s2 = seedInstallDirs(h2);
  const unDryOut = runNode(
    UNINSTALL_SCRIPT,
    ['--dry-run', '--purge-data', '--remove-prompt-craft'],
    { STRATA_TEST_HOME: h2 },
  );
  const unDry = JSON.parse(unDryOut);
  assert.equal(unDry.ok, true);
  assert.equal(unDry.dryRun, true);
  assert.equal(fs.existsSync(s2.pluginDir), true);
  assert.equal(fs.existsSync(s2.dataDir), true);
  assert.equal(fs.existsSync(s2.skillDir), true);
  console.log('PASS: uninstall.mjs --dry-run preserves all files');

  // 3. Default uninstall removes plugin dir, preserves data & prompt-craft
  const h3 = makeFakeHome();
  homes.push(h3);
  const s3 = seedInstallDirs(h3);
  const unDefOut = runNode(UNINSTALL_SCRIPT, [], { STRATA_TEST_HOME: h3 });
  assert.ok(unDefOut.includes('UNINSTALL_OK'));
  assert.equal(fs.existsSync(s3.pluginDir), false, 'Plugin dir must be removed');
  assert.equal(fs.existsSync(path.join(s3.dataDir, 'presets.json')), true, 'User presets must be preserved by default');
  assert.equal(fs.existsSync(path.join(s3.skillDir, 'SKILL.md')), true, 'Optional skill must be preserved by default');
  console.log('PASS: uninstall.mjs default removes plugin, preserves data & prompt-craft');

  // 4. Full clean uninstall removes plugin, data, and prompt-craft with zero residue
  const h4 = makeFakeHome();
  homes.push(h4);
  const s4 = seedInstallDirs(h4);
  const unPurgeOut = runNode(
    UNINSTALL_SCRIPT,
    ['--purge-data', '--remove-prompt-craft'],
    { STRATA_TEST_HOME: h4 },
  );
  assert.ok(unPurgeOut.includes('UNINSTALL_OK'));
  assert.equal(fs.existsSync(s4.pluginDir), false, 'Plugin dir must be gone');
  assert.equal(fs.existsSync(s4.dataDir), false, 'Data dir must be gone with --purge-data');
  assert.equal(fs.existsSync(s4.skillDir), false, 'prompt-craft dir must be gone with --remove-prompt-craft');
  console.log('PASS: uninstall.mjs --purge-data --remove-prompt-craft leaves zero residue');

  console.log('ALL LIFECYCLE TESTS PASSED');
} finally {
  for (const h of homes) {
    try {
      fs.rmSync(h, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}
