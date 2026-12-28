import { sandboxEnv } from './sandbox-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reconcileProfile } from '../src/shell-profile.mjs';
import { doctor } from '../src/doctor.mjs';
import { extrasPaths, placeUpdateExtras } from '../src/update.mjs';
import { applyRepair, applyRollback, applyUninstall, applyUpgrade, formatLifecycle, planRepair, planRollback, planUninstall, planUpgrade, resolveReviewedCommit } from '../src/lifecycle.mjs';
import { parseArgs } from '../src/kit.mjs';
import { windowsLifecycle } from '../src/install/windows.mjs';
import { pluginTable } from '../src/claude-plugins.mjs';

const sha = body => createHash('sha256').update(body).digest('hex');
const bundled = JSON.parse(readFileSync(new URL('../manifests/pilot-skeleton.json', import.meta.url)));
const source = fileURLToPath(new URL('..', import.meta.url));
const stopped = () => false;
function fixture(t, channel = 'releases') {
  const base = mkdtempSync(join(tmpdir(), 'kit-lifecycle-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'home'), setupRoot = join(home, 'Agentic'), root = join(setupRoot, '.tools'), firstmate = join(setupRoot, 'firstmate');
  mkdirSync(home); mkdirSync(root, { recursive: true }); mkdirSync(firstmate);
  for (const dir of ['bin', 'data', 'state', 'config', 'projects']) mkdirSync(join(firstmate, dir));
  writeFileSync(join(firstmate, 'README.md'), 'fixture\n');
  writeFileSync(join(firstmate, '.gitignore'), '.env\n');
  const git = (...args) => {
    const r = spawnSync('git', ['-C', firstmate, ...args], { encoding: 'utf8', env: sandboxEnv(home, { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }) });
    assert.equal(r.status, 0, r.stderr); return r.stdout.trim();
  };
  git('init', '-q'); git('add', 'README.md', '.gitignore'); git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'fixture');
  git('remote', 'add', 'origin', bundled.tools.find(x => x.id === 'firstmate').approvedUpstream);
  const pin = git('rev-parse', 'HEAD');
  const first = structuredClone(bundled.tools.find(x => x.id === 'firstmate'));
  first.version.value = pin;
  const herdr = structuredClone(bundled.tools.find(x => x.id === 'herdr'));
  herdr.version.value = '0.9.3';
  herdr.artifacts['darwin-arm64'] = { status: 'verified', url: 'https://fixture.test/herdr', sha256: sha('restored'), reason: '' };
  const manifest = { ...bundled, release: 'old-release', tools: [first, herdr] };
  const bin = join(root, 'releases', 'old-release', 'bin'); mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'herdr'), 'original', { mode: 0o755 });
  const receipt = { schemaVersion: 1, release: 'old-release', phases: {
    firstmate: { state: 'complete', version: pin, artifactSha256: first.artifacts['darwin-arm64'].sha256, path: firstmate },
    herdr: { state: 'complete', version: '0.9.3', artifactSha256: sha('old-artifact'), path: 'releases/old-release/bin/herdr', ownedSha256: sha('original') },
  }, setup: { version: 1, answers: { channel, harness: 'claude', tower: false, globalHooks: false }, paths: { root: setupRoot, installRoot: root, firstmateHome: firstmate } } };
  const receiptPath = join(root, 'receipt.json');
  writeFileSync(receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const options = { installRoot: root, home, env: sandboxEnv(home, { PATH: '/usr/bin:/bin' }), platform: 'darwin', arch: 'arm64', nodeVersion: '24.15.0',
    isRunning: stopped, fetchArtifact: async (_url, path) => writeFileSync(path, 'restored') };
  return { base, home, root, setupRoot, firstmate, bin, manifest, receiptPath, options, git };
}

test('repair plans without writes, refuses running services, and keeps a private copy of a changed binary', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), path = join(f.bin, 'herdr');
  writeFileSync(join(f.firstmate, '.env'), 'TYPESAFE_API_KEY=fixture-secret-123\n', { mode: 0o600 });
  writeFileSync(path, 'person edit');
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = planRepair(f.manifest, f.options);
  assert.equal(plan.files.find(x => x.id === 'herdr').action, 'backup and replace changed');
  assert.equal(readFileSync(path, 'utf8'), 'person edit');
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
  await assert.rejects(applyRepair(f.manifest, { ...f.options, isRunning: id => id === 'herdr' }), /herdr: finish or stop running agents and validation runs first.*run `herdr server stop`; the kit never runs this itself/);
  const running = planRepair(f.manifest, { ...f.options, isRunning: () => true }).running;
  assert.deepEqual(running.map(x => x.id), ['herdr', 'no-mistakes', 'zoe-fleet-tower']);
  assert.match(running[1].step, /run `no-mistakes daemon stop`; the kit never runs this itself/);
  assert.match(running[2].step, /close the Fleet pane in the Herdr Team tab \(`herdr pane close <pane-id>`\)/);
  assert.equal(readFileSync(path, 'utf8'), 'person edit');
  const result = await applyRepair(f.manifest, f.options);
  assert.equal(readFileSync(path, 'utf8'), 'restored');
  assert.equal(readFileSync(join(result.backup, 'releases', 'old-release', 'bin', 'herdr'), 'utf8'), 'person edit');
  assert.ok(existsSync(f.firstmate));
  assert.equal(readFileSync(join(f.firstmate, '.env'), 'utf8'), 'TYPESAFE_API_KEY=fixture-secret-123\n');
});

test('uninstall leaves the Firstmate home, preserves kit backups and refuses unsafe home removal', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  writeFileSync(join(f.firstmate, '.env'), 'TYPESAFE_API_KEY=fixture-secret-123\n', { mode: 0o600 });
  const plan = planUninstall(f.options);
  assert.equal(plan.removeFirstmateHome, false);
  assert.ok(existsSync(f.receiptPath));
  assert.throws(() => planUninstall({ ...f.options, removeFirstmateHome: true, confirmHome: '/wrong' }), /type the exact/);
  assert.equal(planUninstall({ ...f.options, removeFirstmateHome: true, confirmHome: f.firstmate, matesRunning: () => false }).removeFirstmateHome, true);
  assert.throws(() => planUninstall({ ...f.options, removeFirstmateHome: true, confirmHome: f.firstmate, matesRunning: () => true }), /live second mates/);
  writeFileSync(join(f.firstmate, 'README.md'), 'dirty');
  assert.throws(() => planUninstall({ ...f.options, removeFirstmateHome: true, confirmHome: f.firstmate }), /uncommitted/);
  writeFileSync(join(f.firstmate, 'README.md'), 'fixture\n');
  writeFileSync(join(f.firstmate, 'README.md'), 'unpushed\n');
  f.git('add', 'README.md'); f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'unpushed');
  assert.throws(() => planUninstall({ ...f.options, removeFirstmateHome: true, confirmHome: f.firstmate }), /no upstream proves/);
  mkdirSync(join(f.home, '.codex'));
  writeFileSync(join(f.home, '.codex', 'config.toml'), '[features]\nhooks = true\nother = "keep"\n');
  const receipt = JSON.parse(readFileSync(f.receiptPath));
  receipt.phases.hooks = { state: 'complete', codexHooksPrevious: false, files: [], skills: [] };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  await assert.rejects(applyUninstall({ ...f.options, isRunning: id => id === 'zoe-fleet-tower' }), /zoe-fleet-tower: .*close the Fleet pane in the Herdr Team tab/);
  assert.ok(existsSync(f.receiptPath));
  const result = await applyUninstall(f.options);
  assert.ok(existsSync(f.firstmate));
  assert.equal(readFileSync(join(f.firstmate, '.env'), 'utf8'), 'TYPESAFE_API_KEY=fixture-secret-123\n');
  assert.equal(existsSync(f.receiptPath), false);
  assert.equal(readFileSync(join(result.backup, 'releases', 'old-release', 'bin', 'herdr'), 'utf8'), 'original');
  assert.match(readFileSync(join(f.home, '.codex', 'config.toml'), 'utf8'), /hooks = false\nother = "keep"/);
  assert.ok(existsSync(result.record));
});

test('uninstall removes .env only with an exact typed path', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), path = join(f.firstmate, '.env');
  writeFileSync(path, 'TYPESAFE_API_KEY=fixture-secret-123\n', { mode: 0o600 });
  assert.throws(() => planUninstall({ ...f.options, removeEnv: true, confirmEnv: '/wrong' }), /type the exact Firstmate .env path/);
  await applyUninstall({ ...f.options, removeEnv: true, confirmEnv: path });
  assert.equal(existsSync(path), false);
});

test('uninstall removes tagged hooks while retaining an unrelated hook', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  mkdirSync(join(f.home, '.claude'));
  const settings = join(f.home, '.claude', 'settings.json');
  writeFileSync(settings, `${JSON.stringify({ hooks: { SessionStart: [{ matcher: '', hooks: [
    { type: 'command', command: `'${f.root}/releases/old-release/npm/node_modules/.bin/gh-axi' # agent-kit:gh-axi`, timeout: 10 },
    { type: 'command', command: 'echo personal' },
  ] }] } }, null, 2)}\n`);
  const plan = planUninstall(f.options);
  assert.deepEqual(plan.registration.files, [settings]);
  await applyUninstall(f.options);
  const after = JSON.parse(readFileSync(settings));
  assert.deepEqual(after.hooks.SessionStart[0].hooks, [{ type: 'command', command: 'echo personal' }]);
});

test('uninstall removes only the receipt-owned OpenCode ambient plugin', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const dir = join(f.home, '.config', 'opencode', 'plugins');
  mkdirSync(dir, { recursive: true });
  const plugin = join(dir, 'agent-kit-ambient.js');
  const foreign = join(dir, 'person.js');
  writeFileSync(plugin, '// agent-kit:opencode-ambient\n');
  writeFileSync(foreign, '// person\n');
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.setup.answers.captain = 'opencode';
  receipt.phases.hooks = { state: 'complete', files: [], skills: [], plugins: [{ path: plugin, sha256: sha(readFileSync(plugin)) }] };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  assert.ok(planUninstall(f.options).registration.files.includes(plugin));
  await applyUninstall(f.options);
  assert.equal(existsSync(plugin), false);
  assert.equal(readFileSync(foreign, 'utf8'), '// person\n');
});

test('repair keeps a direct install\'s OpenCode captain recorded only by its npm phase', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const tree = join(f.root, 'releases', 'old-release', 'npm-opencode');
  mkdirSync(tree, { recursive: true });
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  delete receipt.setup.answers.captain;
  receipt.phases['npm-opencode'] = { state: 'complete', version: '2.3.2', path: 'releases/old-release/npm-opencode', ownedSha256: '0'.repeat(64) };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const before = readFileSync(f.receiptPath, 'utf8');
  await assert.rejects(applyRepair(f.manifest, f.options), /OpenCode captain requires a reviewed OpenCode 2 pin/, 'repair asks the installer for the OpenCode captain instead of switching to Claude');
  assert.deepEqual(JSON.parse(readFileSync(f.receiptPath, 'utf8')), JSON.parse(before), 'the receipt is restored with its OpenCode phase');
});

test('repair keeps the OpenCode captain a direct install recorded next to its OpenCode workers', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  delete receipt.setup.answers.harness;
  Object.assign(receipt, { workerHarness: 'claude,opencode', captain: 'opencode' });
  receipt.phases['npm-opencode'] = { state: 'complete', version: '2.3.2', path: 'releases/old-release/npm-opencode', ownedSha256: '0'.repeat(64) };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  await assert.rejects(applyRepair(f.manifest, f.options), /OpenCode captain requires a reviewed OpenCode 2 pin/, 'repair asks the installer for the OpenCode captain, not only an OpenCode worker');
});

test('repair reports a changed Firstmate home and manifest-unverified tools while restoring kit files', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), path = join(f.bin, 'herdr');
  const runtime = structuredClone(bundled.tools.find(x => x.id === 'zoe-fleet-runtime'));
  runtime.artifacts['darwin-arm64'] = { ...runtime.artifacts['darwin-arm64'], status: 'unverified', reason: 'no reviewed artifact for this platform' };
  const manifest = { ...f.manifest, tools: [...f.manifest.tools, runtime] };
  const receipt = JSON.parse(readFileSync(f.receiptPath));
  receipt.setup.answers.tower = true;
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  writeFileSync(join(f.firstmate, 'README.md'), 'person work\n');
  writeFileSync(path, 'person edit');
  const result = await applyRepair(manifest, f.options);
  assert.equal(result.status, 'repaired');
  assert.ok(result.nextSteps.some(x => x.startsWith('firstmate: ')));
  assert.equal(result.components.find(x => x.id === 'zoe-fleet-runtime').status, 'unverified');
  assert.equal(readFileSync(path, 'utf8'), 'restored');
  assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'person work\n');
});

test('uninstall keeps a Codex hooks setting the person changed and still removes kit registrations', { skip: process.platform === 'win32' }, async t => {
  for (const config of ['[features]\nhooks = false\n', '[features]\nother = "keep"\n', '[features]\nhooks = true\nhooks = true\n']) {
    const f = fixture(t);
    mkdirSync(join(f.home, '.codex')); mkdirSync(join(f.home, '.claude'));
    const toml = join(f.home, '.codex', 'config.toml'), settings = join(f.home, '.claude', 'settings.json');
    writeFileSync(toml, config);
    writeFileSync(settings, `${JSON.stringify({ hooks: { SessionStart: [{ matcher: '', hooks: [
      { type: 'command', command: `'${f.root}/releases/old-release/npm/node_modules/.bin/gh-axi' # agent-kit:gh-axi`, timeout: 10 },
    ] }] } }, null, 2)}\n`);
    const receipt = JSON.parse(readFileSync(f.receiptPath));
    receipt.phases.hooks = { state: 'complete', codexHooksPrevious: null, files: [], skills: [] };
    writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
    const plan = planUninstall(f.options);
    assert.deepEqual(plan.registration.files, [settings]);
    assert.equal(plan.registration.kept.length, 1);
    assert.match(plan.registration.kept[0], /config\.toml: .*left unchanged/);
    await applyUninstall(f.options);
    assert.equal(readFileSync(toml, 'utf8'), config);
    assert.doesNotMatch(readFileSync(settings, 'utf8'), /agent-kit:gh-axi/);
    assert.equal(existsSync(f.receiptPath), false);
  }
});

async function stagedKit(_commit, _env, destination, release = 'new-release') {
  mkdirSync(destination, { recursive: true });
  cpSync(join(source, 'src'), join(destination, 'src'), { recursive: true });
  cpSync(join(source, 'manifests'), join(destination, 'manifests'), { recursive: true });
  cpSync(join(source, 'bin'), join(destination, 'bin'), { recursive: true });
  cpSync(join(source, 'templates'), join(destination, 'templates'), { recursive: true });
  const target = { ...bundled, release, tools: [] };
  return target;
}

test('upgrade resolves each saved channel and rolls activated kit files back after a step failure', { skip: process.platform === 'win32' }, async t => {
  for (const channel of ['releases', 'main']) {
    const f = fixture(t, channel), commit = channel === 'main' ? 'b'.repeat(40) : 'a'.repeat(40), queried = [];
    const fetchKit = async (_commit, _env, destination) => {
      await stagedKit(_commit, _env, destination);
      const target = structuredClone(f.manifest);
      target.release = 'new-release';
      target.tools.find(x => x.id === 'herdr').artifacts['darwin-arm64'].sha256 = sha('restored');
      writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
    };
    const args = { ...f.options, resolveCommit: value => { queried.push(value); return commit; }, fetchKit };
    const wrapper = join(f.root, 'bin', 'treehouse'), body = '#!/bin/sh\nexit 0\n';
    mkdirSync(join(f.root, 'bin')); writeFileSync(wrapper, body); chmodSync(wrapper, 0o755);
    const receipt = JSON.parse(readFileSync(f.receiptPath));
    receipt.phases['treehouse-root'] = { state: 'complete', version: 'old-release', path: 'bin/treehouse', ownedSha256: sha(body), treehouseRoot: join(f.setupRoot, '.treehouse') };
    writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`);
    const before = readFileSync(f.receiptPath, 'utf8');
    const plan = await planUpgrade(args);
    assert.deepEqual(queried, [channel]);
    assert.equal(plan.commit, commit);
    assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
    await assert.rejects(applyUpgrade(plan, { ...f.options, afterPhase: id => { if (id === 'herdr') throw new Error('injected failure'); } }), /injected failure/);
    assert.equal(readFileSync(join(f.bin, 'herdr'), 'utf8'), 'original');
    assert.equal(readFileSync(wrapper, 'utf8'), body);
    assert.equal(lstatSync(wrapper).mode & 0o777, 0o755);
    assert.equal(JSON.parse(readFileSync(f.receiptPath)).release, 'old-release');
    assert.equal(existsSync(join(f.root, 'releases', 'new-release')), false);
    assert.equal(existsSync(join(f.root, 'kit', commit)), false);
  }
});

test('upgrade activates a reviewed kit and keeps the previous release', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t, 'main'), commit = 'c'.repeat(40);
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'new-release';
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const plan = await planUpgrade({ ...f.options, resolveCommit: () => commit, fetchKit });
  plan.answers = { channel: 'main', harness: 'claude', tower: false, globalHooks: false, figma: false, starterMate: false };
  const seen = [];
  const result = await applyUpgrade(plan, { ...f.options, afterPhase: () => seen.push(JSON.parse(readFileSync(f.receiptPath)).setup.answers) });
  assert.equal(result.apply, true);
  assert.ok(seen.length);
  for (const answers of seen) assert.deepEqual(answers, plan.answers);
  assert.deepEqual(JSON.parse(readFileSync(f.receiptPath)).setup.answers, plan.answers);
  assert.equal(JSON.parse(readFileSync(f.receiptPath)).release, 'new-release');
  assert.equal(JSON.parse(readFileSync(f.receiptPath)).setup.kit.commit, commit);
  assert.equal(readFileSync(join(f.bin, 'herdr'), 'utf8'), 'original');
  assert.equal(readFileSync(join(f.root, 'releases', 'new-release', 'bin', 'herdr'), 'utf8'), 'restored');
});

test('upgrade and its update alias refuse a Firstmate home with local changes; repair still runs; a clean home upgrades', { skip: process.platform === 'win32' }, async t => {
  for (const name of ['upgrade', 'update']) {
    assert.equal(parseArgs([name, '--yes', '--root', '/tmp/kit']).command, 'upgrade');
    const f = fixture(t), commit = 'f'.repeat(40);
    const fetchKit = async (_commit, _env, destination) => {
      await stagedKit(_commit, _env, destination);
      const target = structuredClone(f.manifest);
      target.release = 'new-release';
      writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
    };
    const args = { ...f.options, resolveCommit: () => commit, fetchKit };
    const before = readFileSync(f.receiptPath, 'utf8');
    const refusal = new RegExp(`Firstmate home ${f.firstmate} has uncommitted changes to tracked files\\. Save them elsewhere if you want to keep them, then discard them so the home is clean\\. The kit will not reset the Firstmate home itself; rerun agent-kit upgrade afterwards\\.`);
    writeFileSync(join(f.firstmate, 'README.md'), 'person work\n');
    await assert.rejects(planUpgrade(args), refusal);
    assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
    writeFileSync(join(f.firstmate, 'README.md'), 'fixture\n');
    const stale = await planUpgrade(args);
    writeFileSync(join(f.firstmate, 'README.md'), 'person work\n');
    await assert.rejects(applyUpgrade(stale, f.options), refusal);
    assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
    assert.equal(JSON.parse(before).pendingUpdate, undefined);
    assert.equal(existsSync(join(f.root, 'releases', 'new-release')), false);
    const pin = f.git('rev-parse', 'HEAD');
    f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'person commit');
    const offPin = new RegExp(`is not on the kit's pinned Firstmate commit ${pin}\\. Return the home to commit ${pin}; Firstmate updates go through Firstmate's own /updatefirstmate path\\. The kit will not reset`);
    await assert.rejects(planUpgrade(args), offPin);
    await assert.rejects(applyUpgrade(stale, f.options), offPin);
    assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
    f.git('reset', '-q', '--hard', pin);
    const upstream = bundled.tools.find(x => x.id === 'firstmate').approvedUpstream;
    f.git('remote', 'set-url', 'origin', 'https://example.test/fork.git');
    const wrongOrigin = new RegExp(`has an origin remote other than the approved upstream ${upstream.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, or its Git state cannot be read\\. Set origin back to .* The kit will not reset`);
    await assert.rejects(planUpgrade(args), wrongOrigin);
    await assert.rejects(applyUpgrade(stale, f.options), wrongOrigin);
    assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
    f.git('remote', 'set-url', 'origin', upstream);
    writeFileSync(join(f.firstmate, 'README.md'), 'person work\n');
    const repaired = await applyRepair(f.manifest, f.options);
    assert.equal(repaired.status, 'repaired');
    assert.ok(repaired.nextSteps.some(x => x.startsWith('firstmate: ')));
    assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'person work\n');
    writeFileSync(join(f.firstmate, 'README.md'), 'fixture\n');
    const result = await applyUpgrade(await planUpgrade(args), f.options);
    assert.match(formatLifecycle(result), /^Agent Kit upgrade: upgraded\n/);
    const after = JSON.parse(readFileSync(f.receiptPath));
    assert.equal(after.release, 'new-release');
    assert.equal(after.pendingUpdate, undefined);
    assert.equal(after.setup.kit.commit, commit);
  }
});

test('a Firstmate pin change already applied through /updatefirstmate is not called off-pin when origin differs', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), upstream = bundled.tools.find(x => x.id === 'firstmate').approvedUpstream;
  const oldPin = f.git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'firstmate update\n');
  f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'firstmate update');
  const newPin = f.git('rev-parse', 'HEAD');
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'new-release';
    target.tools.find(x => x.id === 'firstmate').version.value = newPin;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const args = { ...f.options, resolveCommit: () => 'a'.repeat(40), fetchKit };
  const before = readFileSync(f.receiptPath, 'utf8');
  f.git('remote', 'set-url', 'origin', 'https://example.test/fork.git');
  await assert.rejects(planUpgrade(args), error => /has an origin remote other than the approved upstream/.test(error.message) && !/Return the home to commit/.test(error.message));
  f.git('remote', 'set-url', 'origin', upstream);
  f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-q', '--allow-empty', '-m', 'person commit');
  await assert.rejects(planUpgrade(args), new RegExp(`is not on the kit's pinned Firstmate commit ${oldPin} or ${newPin}\\. Return the home to commit ${oldPin}`));
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
});

test('upgrade from macos-pilot-5 with only a Firstmate pin change asks for /updatefirstmate first, then applies', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), oldPin = f.git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'firstmate update\n');
  f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'firstmate update');
  const newPin = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', '--detach', oldPin);
  const receipt = JSON.parse(readFileSync(f.receiptPath));
  receipt.release = 'macos-pilot-5';
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = bundled.release;
    target.tools.find(x => x.id === 'firstmate').version.value = newPin;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const args = { ...f.options, resolveCommit: () => 'a'.repeat(40), fetchKit };
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = await planUpgrade(args);
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  assert.equal(plan.firstmatePinChange, true);
  assert.equal(plan.firstmateReady, false);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['firstmate']);
  const text = formatLifecycle(plan);
  assert.match(text, new RegExp(`\\nRelease: macos-pilot-5 -> ${bundled.release}\\n`));
  assert.match(text, new RegExp(`\\n- firstmate: ${oldPin} -> ${newPin}; `));
  assert.match(text, /\nFirstmate pin: run \/updatefirstmate in the Firstmate home before applying\n/);
  await assert.rejects(applyUpgrade(plan, f.options), new RegExp(`Firstmate pin changed; run /updatefirstmate from ${f.firstmate}, then rerun agent-kit upgrade`));
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
  assert.equal(existsSync(join(f.root, 'releases', bundled.release)), false);
  f.git('checkout', '-q', '--detach', newPin);
  const ready = await planUpgrade(args);
  assert.equal(ready.firstmateReady, true);
  assert.match(formatLifecycle(ready), /\nFirstmate pin: guarded update already verified\n/);
  const result = await applyUpgrade(ready, f.options);
  assert.equal(result.status, 'upgraded');
  assert.equal(result.components.find(x => x.id === 'firstmate').status, 'skipped');
  const after = JSON.parse(readFileSync(f.receiptPath));
  assert.equal(after.release, bundled.release);
  assert.equal(after.phases.firstmate.version, newPin);
  assert.equal(after.phases.herdr.version, '0.9.3');
  assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'firstmate update\n');
});

test('upgrade from pilot-9 to pilot-10 shows the Firstmate re-pin, asks for /updatefirstmate first, then applies', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), oldPin = f.git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'firstmate a6bc187\n');
  f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'firstmate plan ladders and quiet delivery');
  const newPin = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', '--detach', oldPin);
  renameSync(join(f.root, 'releases', 'old-release'), join(f.root, 'releases', 'pilot-9'));
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-9';
  receipt.phases.herdr.path = 'releases/pilot-9/bin/herdr';
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-10';
    target.tools.find(x => x.id === 'firstmate').version.value = newPin;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const args = { ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit };
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = await planUpgrade(args);
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  assert.equal(plan.fromRelease, 'pilot-9');
  assert.equal(plan.toRelease, 'pilot-10');
  assert.equal(plan.firstmatePinChange, true);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['firstmate']);
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-9 -> pilot-10\n/);
  assert.match(text, new RegExp(`\\n- firstmate: ${oldPin} -> ${newPin}; `));
  assert.match(text, /\nFirstmate pin: run \/updatefirstmate in the Firstmate home before applying\n/);
  await assert.rejects(applyUpgrade(plan, f.options), new RegExp(`Firstmate pin changed; run /updatefirstmate from ${f.firstmate}, then rerun agent-kit upgrade`));
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before, 'nothing changes before /updatefirstmate');
  assert.equal(existsSync(join(f.root, 'releases', 'pilot-10')), false);
  f.git('checkout', '-q', '--detach', newPin);
  const ready = await planUpgrade(args);
  assert.match(formatLifecycle(ready), /\nFirstmate pin: guarded update already verified\n/);
  const result = await applyUpgrade(ready, f.options);
  assert.equal(result.status, 'upgraded');
  const after = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  assert.equal(after.release, 'pilot-10');
  assert.equal(after.phases.firstmate.version, newPin);
  assert.equal(readFileSync(join(f.root, 'releases', 'pilot-9', 'bin', 'herdr'), 'utf8'), 'original', 'the pilot-9 release stays for rollback');
  assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'firstmate a6bc187\n', 'the kit never touches the home');
});

test('upgrade from pilot-12 to pilot-13 shows the Firstmate re-pin, asks for /updatefirstmate first, then applies', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), oldPin = f.git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'firstmate 21b2158\n');
  f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'firstmate pilot-13 fixes');
  const newPin = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', '--detach', oldPin);
  renameSync(join(f.root, 'releases', 'old-release'), join(f.root, 'releases', 'pilot-12'));
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-12';
  receipt.phases.herdr.path = 'releases/pilot-12/bin/herdr';
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-13';
    target.tools.find(x => x.id === 'firstmate').version.value = newPin;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const args = { ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit };
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = await planUpgrade(args);
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  assert.equal(plan.fromRelease, 'pilot-12');
  assert.equal(plan.toRelease, 'pilot-13');
  assert.equal(plan.firstmatePinChange, true);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['firstmate']);
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-12 -> pilot-13\n/);
  assert.match(text, new RegExp(`\\n- firstmate: ${oldPin} -> ${newPin}; `));
  assert.match(text, /\nFirstmate pin: run \/updatefirstmate in the Firstmate home before applying\n/);
  await assert.rejects(applyUpgrade(plan, f.options), new RegExp(`Firstmate pin changed; run /updatefirstmate from ${f.firstmate}, then rerun agent-kit upgrade`));
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before, 'nothing changes before /updatefirstmate');
  assert.equal(existsSync(join(f.root, 'releases', 'pilot-13')), false);
  f.git('checkout', '-q', '--detach', newPin);
  const ready = await planUpgrade(args);
  assert.match(formatLifecycle(ready), /\nFirstmate pin: guarded update already verified\n/);
  const result = await applyUpgrade(ready, f.options);
  assert.equal(result.status, 'upgraded');
  const after = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  assert.equal(after.release, 'pilot-13');
  assert.equal(after.phases.firstmate.version, newPin);
  assert.equal(readFileSync(join(f.root, 'releases', 'pilot-12', 'bin', 'herdr'), 'utf8'), 'original', 'the pilot-12 release stays for rollback');
  assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'firstmate 21b2158\n', 'the kit never touches the home');
});
test('upgrade from pilot-13 to pilot-14 shows the Firstmate re-pin, asks for /updatefirstmate first, then applies', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), oldPin = f.git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'firstmate 3ae2b794\n');
  f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'firstmate pilot-14 fixes');
  const newPin = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', '--detach', oldPin);
  renameSync(join(f.root, 'releases', 'old-release'), join(f.root, 'releases', 'pilot-13'));
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-13';
  receipt.phases.herdr.path = 'releases/pilot-13/bin/herdr';
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-14';
    target.tools.find(x => x.id === 'firstmate').version.value = newPin;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const args = { ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit };
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = await planUpgrade(args);
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  assert.equal(plan.fromRelease, 'pilot-13');
  assert.equal(plan.toRelease, 'pilot-14');
  assert.equal(plan.firstmatePinChange, true);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['firstmate']);
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-13 -> pilot-14\n/);
  assert.match(text, new RegExp(`\\n- firstmate: ${oldPin} -> ${newPin}; stage and verify\\n`));
  assert.match(text, /\nFirstmate pin: run \/updatefirstmate in the Firstmate home before applying\n/);
  await assert.rejects(applyUpgrade(plan, f.options), new RegExp(`Firstmate pin changed; run /updatefirstmate from ${f.firstmate}, then rerun agent-kit upgrade`));
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before, 'nothing changes before /updatefirstmate');
  assert.equal(existsSync(join(f.root, 'releases', 'pilot-14')), false);
  f.git('checkout', '-q', '--detach', newPin);
  const ready = await planUpgrade(args);
  assert.match(formatLifecycle(ready), /\nFirstmate pin: guarded update already verified\n/);
  const result = await applyUpgrade(ready, f.options);
  assert.equal(result.status, 'upgraded');
  const after = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  assert.equal(after.release, 'pilot-14');
  assert.equal(after.phases.firstmate.version, newPin);
  assert.equal(readFileSync(join(f.root, 'releases', 'pilot-13', 'bin', 'herdr'), 'utf8'), 'original', 'the pilot-13 release stays for rollback');
  assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'firstmate 3ae2b794\n', 'the kit never touches the home');
});

test('upgrade from pilot-14 to pilot-15 shows the Firstmate re-pin, asks for /updatefirstmate first, then applies', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), oldPin = f.git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'firstmate d5555b5a\n');
  f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'firstmate pilot-15 fixes');
  const newPin = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', '--detach', oldPin);
  renameSync(join(f.root, 'releases', 'old-release'), join(f.root, 'releases', 'pilot-14'));
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-14';
  receipt.phases.herdr.path = 'releases/pilot-14/bin/herdr';
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-15';
    target.tools.find(x => x.id === 'firstmate').version.value = newPin;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const args = { ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit };
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = await planUpgrade(args);
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  assert.equal(plan.fromRelease, 'pilot-14');
  assert.equal(plan.toRelease, 'pilot-15');
  assert.equal(plan.firstmatePinChange, true);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['firstmate']);
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-14 -> pilot-15\n/);
  assert.match(text, new RegExp(`\\n- firstmate: ${oldPin} -> ${newPin}; stage and verify\\n`));
  assert.match(text, /\nFirstmate pin: run \/updatefirstmate in the Firstmate home before applying\n/);
  await assert.rejects(applyUpgrade(plan, f.options), new RegExp(`Firstmate pin changed; run /updatefirstmate from ${f.firstmate}, then rerun agent-kit upgrade`));
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before, 'nothing changes before /updatefirstmate');
  assert.equal(existsSync(join(f.root, 'releases', 'pilot-15')), false);
  f.git('checkout', '-q', '--detach', newPin);
  const ready = await planUpgrade(args);
  assert.match(formatLifecycle(ready), /\nFirstmate pin: guarded update already verified\n/);
  const result = await applyUpgrade(ready, f.options);
  assert.equal(result.status, 'upgraded');
  const after = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  assert.equal(after.release, 'pilot-15');
  assert.equal(after.phases.firstmate.version, newPin);
  assert.equal(readFileSync(join(f.root, 'releases', 'pilot-14', 'bin', 'herdr'), 'utf8'), 'original', 'the pilot-14 release stays for rollback');
  assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'firstmate d5555b5a\n', 'the kit never touches the home');
});

test('upgrade from pilot-15 to pilot-16 shows the Firstmate re-pin, asks for /updatefirstmate first, then applies', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), oldPin = f.git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'firstmate 98619dc3\n');
  f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'firstmate pilot-16 fixes');
  const newPin = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', '--detach', oldPin);
  renameSync(join(f.root, 'releases', 'old-release'), join(f.root, 'releases', 'pilot-15'));
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-15';
  receipt.phases.herdr.path = 'releases/pilot-15/bin/herdr';
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-16';
    target.tools.find(x => x.id === 'firstmate').version.value = newPin;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const args = { ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit };
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = await planUpgrade(args);
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  assert.equal(plan.fromRelease, 'pilot-15');
  assert.equal(plan.toRelease, 'pilot-16');
  assert.equal(plan.firstmatePinChange, true);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['firstmate']);
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-15 -> pilot-16\n/);
  assert.match(text, new RegExp(`\\n- firstmate: ${oldPin} -> ${newPin}; stage and verify\\n`));
  assert.match(text, /\nFirstmate pin: run \/updatefirstmate in the Firstmate home before applying\n/);
  await assert.rejects(applyUpgrade(plan, f.options), new RegExp(`Firstmate pin changed; run /updatefirstmate from ${f.firstmate}, then rerun agent-kit upgrade`));
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before, 'nothing changes before /updatefirstmate');
  assert.equal(existsSync(join(f.root, 'releases', 'pilot-16')), false);
  f.git('checkout', '-q', '--detach', newPin);
  const ready = await planUpgrade(args);
  assert.match(formatLifecycle(ready), /\nFirstmate pin: guarded update already verified\n/);
  const result = await applyUpgrade(ready, f.options);
  assert.equal(result.status, 'upgraded');
  const after = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  assert.equal(after.release, 'pilot-16');
  assert.equal(after.phases.firstmate.version, newPin);
  assert.equal(readFileSync(join(f.root, 'releases', 'pilot-15', 'bin', 'herdr'), 'utf8'), 'original', 'the pilot-15 release stays for rollback');
  assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'firstmate 98619dc3\n', 'the kit never touches the home');
});

test('upgrade from pilot-16 to pilot-17 shows the Firstmate re-pin, asks for /updatefirstmate first, then applies', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), oldPin = f.git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'firstmate d6257ae1\n');
  f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'firstmate pilot-17 fixes');
  const newPin = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', '--detach', oldPin);
  renameSync(join(f.root, 'releases', 'old-release'), join(f.root, 'releases', 'pilot-16'));
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-16';
  receipt.phases.herdr.path = 'releases/pilot-16/bin/herdr';
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-17';
    target.tools.find(x => x.id === 'firstmate').version.value = newPin;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const args = { ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit };
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = await planUpgrade(args);
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  assert.equal(plan.fromRelease, 'pilot-16');
  assert.equal(plan.toRelease, 'pilot-17');
  assert.equal(plan.firstmatePinChange, true);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['firstmate']);
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-16 -> pilot-17\n/);
  assert.match(text, new RegExp(`\\n- firstmate: ${oldPin} -> ${newPin}; stage and verify\\n`));
  assert.match(text, /\nFirstmate pin: run \/updatefirstmate in the Firstmate home before applying\n/);
  await assert.rejects(applyUpgrade(plan, f.options), new RegExp(`Firstmate pin changed; run /updatefirstmate from ${f.firstmate}, then rerun agent-kit upgrade`));
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before, 'nothing changes before /updatefirstmate');
  assert.equal(existsSync(join(f.root, 'releases', 'pilot-17')), false);
  f.git('checkout', '-q', '--detach', newPin);
  const ready = await planUpgrade(args);
  assert.match(formatLifecycle(ready), /\nFirstmate pin: guarded update already verified\n/);
  const result = await applyUpgrade(ready, f.options);
  assert.equal(result.status, 'upgraded');
  const after = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  assert.equal(after.release, 'pilot-17');
  assert.equal(after.phases.firstmate.version, newPin);
  assert.equal(readFileSync(join(f.root, 'releases', 'pilot-16', 'bin', 'herdr'), 'utf8'), 'original', 'the pilot-16 release stays for rollback');
  assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'firstmate d6257ae1\n', 'the kit never touches the home');
});

test('upgrade from pilot-18 to pilot-21 shows the Firstmate re-pin, asks for /updatefirstmate first, then applies', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), oldPin = f.git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'firstmate b69fcebc\n');
  f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'firstmate pilot-19 removes Grok support');
  const newPin = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', '--detach', oldPin);
  renameSync(join(f.root, 'releases', 'old-release'), join(f.root, 'releases', 'pilot-18'));
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-18';
  receipt.phases.herdr.path = 'releases/pilot-18/bin/herdr';
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-21';
    target.tools.find(x => x.id === 'firstmate').version.value = newPin;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const args = { ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit };
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = await planUpgrade(args);
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  assert.equal(plan.fromRelease, 'pilot-18');
  assert.equal(plan.toRelease, 'pilot-21');
  assert.equal(plan.firstmatePinChange, true);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['firstmate']);
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-18 -> pilot-21\n/);
  assert.match(text, new RegExp(`\\n- firstmate: ${oldPin} -> ${newPin}; stage and verify\\n`));
  assert.match(text, /\nFirstmate pin: run \/updatefirstmate in the Firstmate home before applying\n/);
  await assert.rejects(applyUpgrade(plan, f.options), new RegExp(`Firstmate pin changed; run /updatefirstmate from ${f.firstmate}, then rerun agent-kit upgrade`));
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before, 'nothing changes before /updatefirstmate');
  assert.equal(existsSync(join(f.root, 'releases', 'pilot-21')), false);
  f.git('checkout', '-q', '--detach', newPin);
  const ready = await planUpgrade(args);
  assert.match(formatLifecycle(ready), /\nFirstmate pin: guarded update already verified\n/);
  const result = await applyUpgrade(ready, f.options);
  assert.equal(result.status, 'upgraded');
  const after = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  assert.equal(after.release, 'pilot-21');
  assert.equal(after.phases.firstmate.version, newPin);
  assert.equal(readFileSync(join(f.root, 'releases', 'pilot-18', 'bin', 'herdr'), 'utf8'), 'original', 'the pilot-18 release stays for rollback');
  assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'firstmate b69fcebc\n', 'the kit never touches the home');
});

test('pilot-24 to pilot-25 upgrade plans the Figma CLI pin without changing the receipt', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-24';
  receipt.setup.answers.figma = true;
  const figmaPath = join(f.root, 'releases', 'old-release', 'npm-figma', 'node_modules', '.bin');
  mkdirSync(figmaPath, { recursive: true });
  writeFileSync(join(figmaPath, 'figma-cli'), 'fixture');
  receipt.phases['npm-figma'] = { state: 'complete', version: '0.1.0', path: 'releases/old-release/npm-figma', ownedSha256: sha(`node_modules/.bin/figma-cli\0${sha('fixture')}`),
    packages: { '@amelie-pierce/figma-cli': 'https://codeload.github.com/amelie-pierce/figma-cli/tar.gz/21e8322764b6f6e24cc33ec9ac080182e82c3a57' } };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const before = readFileSync(f.receiptPath, 'utf8');
  const fetchKit = async (commit, env, destination) => {
    await stagedKit(commit, env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-25';
    const figma = structuredClone(bundled.tools.find(x => x.id === 'figma-cli'));
    figma.version.value = 'f816d72d55a053062536ac8a112eec0a6de549c3';
    target.tools.push(figma);
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const plan = await planUpgrade({ ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit });
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-24 -> pilot-25\n/);
  // The receipt records figma-cli as the installer writes it (scoped package, codeload URL); the plan shows that commit.
  assert.match(text, /\n- figma-cli: 21e8322764b6f6e24cc33ec9ac080182e82c3a57 -> f816d72d55a053062536ac8a112eec0a6de549c3; stage and verify\n/);
  assert.equal(plan.firstmatePinChange, false);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['figma-cli']);
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
});

test('pilot-25 to pilot-26 upgrade plans the Figma CLI pin without changing the receipt', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-25';
  receipt.setup.answers.figma = true;
  const figmaPath = join(f.root, 'releases', 'old-release', 'npm-figma', 'node_modules', '.bin');
  mkdirSync(figmaPath, { recursive: true });
  writeFileSync(join(figmaPath, 'figma-cli'), 'fixture');
  receipt.phases['npm-figma'] = { state: 'complete', version: '0.1.0', path: 'releases/old-release/npm-figma', ownedSha256: sha(`node_modules/.bin/figma-cli\0${sha('fixture')}`),
    packages: { '@amelie-pierce/figma-cli': 'https://codeload.github.com/amelie-pierce/figma-cli/tar.gz/f816d72d55a053062536ac8a112eec0a6de549c3' } };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const before = readFileSync(f.receiptPath, 'utf8');
  const fetchKit = async (commit, env, destination) => {
    await stagedKit(commit, env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-26';
    const figma = structuredClone(bundled.tools.find(x => x.id === 'figma-cli'));
    figma.version.value = '6f5e7eaa3f8dba9f167a6bd780d600b7832e24c1';
    target.tools.push(figma);
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const plan = await planUpgrade({ ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit });
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-25 -> pilot-26\n/);
  // The receipt records figma-cli as the installer writes it (scoped package, codeload URL); the plan shows that commit.
  assert.match(text, /\n- figma-cli: f816d72d55a053062536ac8a112eec0a6de549c3 -> 6f5e7eaa3f8dba9f167a6bd780d600b7832e24c1; stage and verify\n/);
  assert.equal(plan.firstmatePinChange, false);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['figma-cli']);
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
});

test('pilot-29 to pilot-30 upgrade plans the Figma CLI pin without changing the receipt', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-29';
  receipt.setup.answers.figma = true;
  const figmaPath = join(f.root, 'releases', 'old-release', 'npm-figma', 'node_modules', '.bin');
  mkdirSync(figmaPath, { recursive: true });
  writeFileSync(join(figmaPath, 'figma-cli'), 'fixture');
  receipt.phases['npm-figma'] = { state: 'complete', version: '0.1.0', path: 'releases/old-release/npm-figma', ownedSha256: sha(`node_modules/.bin/figma-cli\0${sha('fixture')}`),
    packages: { '@amelie-pierce/figma-cli': 'https://codeload.github.com/amelie-pierce/figma-cli/tar.gz/c02ae6df8c09e054e66d156c3d1d3cb4cf5604fc' } };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const before = readFileSync(f.receiptPath, 'utf8');
  const fetchKit = async (commit, env, destination) => {
    await stagedKit(commit, env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-30';
    target.tools.push(structuredClone(bundled.tools.find(x => x.id === 'figma-cli')));
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const plan = await planUpgrade({ ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit });
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-29 -> pilot-30\n/);
  // The receipt records figma-cli as the installer writes it (scoped package, codeload URL); the plan shows that commit.
  assert.match(text, /\n- figma-cli: c02ae6df8c09e054e66d156c3d1d3cb4cf5604fc -> ddcf23013f3c35cc23c527d4ac4c8d23e8fceada; stage and verify\n/);
  assert.equal(plan.firstmatePinChange, false);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['figma-cli']);
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
});

test('pilot-30 to pilot-31 upgrade plans the Figma CLI pin without changing the receipt', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-30';
  receipt.setup.answers.figma = true;
  const figmaPath = join(f.root, 'releases', 'old-release', 'npm-figma', 'node_modules', '.bin');
  mkdirSync(figmaPath, { recursive: true });
  writeFileSync(join(figmaPath, 'figma-cli'), 'fixture');
  receipt.phases['npm-figma'] = { state: 'complete', version: '0.1.0', path: 'releases/old-release/npm-figma', ownedSha256: sha(`node_modules/.bin/figma-cli\0${sha('fixture')}`),
    packages: { '@amelie-pierce/figma-cli': 'https://codeload.github.com/amelie-pierce/figma-cli/tar.gz/ddcf23013f3c35cc23c527d4ac4c8d23e8fceada' } };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const before = readFileSync(f.receiptPath, 'utf8');
  const fetchKit = async (commit, env, destination) => {
    await stagedKit(commit, env, destination);
    const target = structuredClone(f.manifest);
    target.release = 'pilot-31';
    target.tools.push(structuredClone(bundled.tools.find(x => x.id === 'figma-cli')));
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const plan = await planUpgrade({ ...f.options, resolveCommit: () => '8'.repeat(40), fetchKit });
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  const text = formatLifecycle(plan);
  assert.match(text, /\nRelease: pilot-30 -> pilot-31\n/);
  // The receipt records figma-cli as the installer writes it (scoped package, codeload URL); the plan shows that commit.
  assert.match(text, /\n- figma-cli: ddcf23013f3c35cc23c527d4ac4c8d23e8fceada -> 059ee1507b9dc951cd5e67ef0f1212cfc4c1e429; stage and verify\n/);
  assert.equal(plan.firstmatePinChange, false);
  assert.deepEqual(plan.changes.filter(x => x.from.version !== x.to.version).map(x => x.id), ['figma-cli']);
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
});

test('pilot-12 upgrade and guarded rollback restore Firstmate and kit-owned Figma marketplace', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), market = pluginTable().marketplaces.find(m => m.name === 'amelie-pierce');
  const oldPin = 'cf6883a0084f4888f43e3dfcd5ce76c5f8a2a942', oldCommit = '9'.repeat(40), newCommit = '8'.repeat(40);
  const oldFirstmate = f.git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'new Firstmate\n');
  f.git('add', 'README.md'); f.git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'new Firstmate');
  const newFirstmate = f.git('rev-parse', 'HEAD');
  f.git('checkout', '-q', '--detach', newFirstmate);
  const dir = join(f.base, 'figma-marketplace'), knownPath = join(f.home, '.claude', 'plugins', 'known_marketplaces.json');
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(f.home, '.claude', 'plugins'), { recursive: true });
  const setRevision = revision => {
    writeFileSync(knownPath, JSON.stringify({ 'amelie-pierce': { installLocation: dir } }));
    writeFileSync(join(dir, '.gcs-sha'), `${revision}\n`);
  };
  const calls = [];
  const runClaude = args => {
    calls.push(args.join(' '));
    if (args[2] === 'remove' && args[3] === 'amelie-pierce') rmSync(knownPath);
    if (args[2] === 'add' && args[3].startsWith(market.repo)) setRevision(args[3].split('#')[1]);
    return { status: 0, stdout: '{"outcome":"ok","message":"ok"}\n' };
  };
  setRevision(oldPin);
  renameSync(join(f.root, 'releases', 'old-release'), join(f.root, 'releases', 'pilot-12'));
  const oldKit = join(f.root, 'kit', oldCommit);
  await stagedKit(oldCommit, f.options.env, oldKit);
  const oldManifest = structuredClone(f.manifest);
  oldManifest.release = 'pilot-12'; oldManifest.tools.find(x => x.id === 'firstmate').version.value = oldFirstmate;
  const oldTable = pluginTable();
  oldTable.marketplaces.find(m => m.name === 'amelie-pierce').commit = oldPin;
  writeFileSync(join(oldKit, 'manifests', 'claude-plugins.json'), `${JSON.stringify(oldTable)}\n`);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-12';
  receipt.phases.herdr.path = 'releases/pilot-12/bin/herdr';
  receipt.setup.answers.figma = true;
  receipt.setup.answers.globalHooks = true;
  receipt.setup.kit = { commit: oldCommit, path: oldKit };
  receipt.setup.shortcuts = { realClaude: '/bin/echo', claudePlugins: { markets: ['amelie-pierce'], plugins: ['figma-cli@amelie-pierce'], patches: [] } };
  oldManifest.tools.find(x => x.id === 'herdr').artifacts['darwin-arm64'].sha256 = receipt.phases.herdr.artifactSha256;
  writeFileSync(join(oldKit, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(oldManifest)}\n`);
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const fetchKit = async (commit, env, destination) => {
    if (commit === oldCommit) { cpSync(oldKit, destination, { recursive: true }); return; }
    await stagedKit(commit, env, destination);
    const next = structuredClone(f.manifest);
    next.release = 'pilot-13'; next.tools.find(x => x.id === 'firstmate').version.value = newFirstmate;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(next)}\n`);
  };
  const upgrade = await planUpgrade({ ...f.options, resolveCommit: () => newCommit, fetchKit });
  await applyUpgrade(upgrade, { ...f.options, runClaude });
  let after = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  assert.deepEqual([after.rollback.release, after.rollback.commit, after.rollback.firstmatePin], ['pilot-12', oldCommit, oldFirstmate]);
  assert.deepEqual(after.rollback.phases.herdr, receipt.phases.herdr);
  assert.equal(after.setup.shortcuts.claudePlugins.marketRevisions['amelie-pierce'], market.commit);
  assert.equal(after.setup.shortcuts.claudePlugins.previousMarketRevisions['amelie-pierce'], oldPin);
  assert.equal(readFileSync(join(dir, '.gcs-sha'), 'utf8').trim(), market.commit);
  const currentManifest = { ...f.manifest, release: 'pilot-13', tools: f.manifest.tools.map(x => x.id === 'firstmate' ? { ...x, version: { ...x.version, value: newFirstmate } } : x) };
  const priorHerdr = join(f.root, 'releases', 'pilot-12', 'bin', 'herdr');
  writeFileSync(priorHerdr, 'changed');
  assert.equal(doctor(currentManifest, f.options).checks.find(x => x.id === 'rollback-release').status, 'warn');
  await assert.rejects(planRollback({ ...f.options, targetRelease: 'pilot-12', fetchKit }), /files for rollback are missing or changed/);
  writeFileSync(priorHerdr, 'original');
  assert.equal(doctor(currentManifest, f.options).checks.find(x => x.id === 'rollback-release').status, 'pass');
  const plan = await planRollback({ ...f.options, targetRelease: 'pilot-12', fetchKit });
  assert.match(formatLifecycle(plan), /Confirm with agent-kit rollback pilot-12 --yes/);
  assert.match(formatLifecycle(plan), /Firstmate pin: guarded checkout to the recorded prior commit/);
  f.git('checkout', '-q', '-B', 'fixture-branch', newFirstmate);
  await assert.rejects(applyRollback(plan, { ...f.options, runClaude }), /detached Firstmate checkout/);
  f.git('checkout', '-q', '--detach', newFirstmate);
  writeFileSync(join(f.firstmate, 'README.md'), 'changed locally\n');
  await assert.rejects(applyRollback(plan, { ...f.options, runClaude }), /not clean on the current recorded pin/);
  writeFileSync(join(f.firstmate, 'README.md'), 'new Firstmate\n');
  const result = await applyRollback(plan, { ...f.options, runClaude });
  assert.equal(result.status, 'upgraded');
  assert.ok(calls.includes('plugin marketplace remove amelie-pierce --scope user --json'));
  assert.ok(calls.includes(`plugin marketplace add ${market.repo}#${oldPin} --scope user --json`));
  assert.equal(readFileSync(join(dir, '.gcs-sha'), 'utf8').trim(), oldPin);
  assert.equal(f.git('rev-parse', 'HEAD'), oldFirstmate);
  after = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  assert.equal(after.release, 'pilot-12');
  assert.equal(after.setup.shortcuts.claudePlugins.marketRevisions['amelie-pierce'], oldPin);
  assert.ok(existsSync(join(f.root, 'releases', 'pilot-13')));
});

test('upgrade from macos-pilot-6 to the current pilot-N plans and applies without a release prefix assumption', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), commit = '7'.repeat(40);
  assert.match(bundled.release, /^pilot-\d+$/);
  renameSync(join(f.root, 'releases', 'old-release'), join(f.root, 'releases', 'macos-pilot-6'));
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'macos-pilot-6';
  receipt.phases.herdr.path = 'releases/macos-pilot-6/bin/herdr';
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const envPath = join(f.firstmate, '.env');
  writeFileSync(envPath, 'TYPESAFE_API_KEY=fixture-secret-123\n', { mode: 0o600 });
  const fetchKit = async (_commit, _env, destination) => {
    await stagedKit(_commit, _env, destination);
    const target = structuredClone(f.manifest);
    target.release = bundled.release;
    writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
  };
  const plan = await planUpgrade({ ...f.options, resolveCommit: () => commit, fetchKit });
  t.after(() => rmSync(plan.stage, { recursive: true, force: true }));
  assert.equal(plan.fromRelease, 'macos-pilot-6');
  assert.equal(plan.toRelease, bundled.release);
  assert.equal(plan.firstmatePinChange, false);
  assert.match(formatLifecycle(plan), new RegExp(`\\nRelease: macos-pilot-6 -> ${bundled.release}\\n`));
  const result = await applyUpgrade(plan, f.options);
  assert.equal(result.status, 'upgraded');
  assert.equal(JSON.parse(readFileSync(f.receiptPath, 'utf8')).release, bundled.release);
  assert.ok(Array.isArray(result.shortcuts), 'the new kit placed its extras once the upgrade could no longer roll back');
  assert.equal(readFileSync(join(f.root, 'releases', bundled.release, 'bin', 'herdr'), 'utf8'), 'restored');
  assert.equal(readFileSync(join(f.root, 'releases', 'macos-pilot-6', 'bin', 'herdr'), 'utf8'), 'original');
  assert.equal(readFileSync(envPath, 'utf8'), 'TYPESAFE_API_KEY=fixture-secret-123\n');
});

test('regression: after an upgrade fails early or after its extras step, every kit launcher keeps its bytes and points at the kit copy that exists; after success all point at the new copy', { skip: process.platform === 'win32' }, async t => {
  const { placeKitExtras } = await import('../src/shortcuts.mjs');
  const kitCopy = destination => { for (const dir of ['bin', 'src', 'templates', 'manifests']) cpSync(join(source, dir), join(destination, dir), { recursive: true }); };
  const kitRefs = root => text => [...text.matchAll(new RegExp(`${join(root, 'kit')}/[^/'"\\s]+`, 'g'))].map(m => m[0]);
  for (const outcome of ['failure', 'late failure', 'success']) {
    const f = fixture(t), oldCommit = 'd'.repeat(40), newCommit = 'e'.repeat(40), oldKit = join(f.root, 'kit', oldCommit), tools = join(f.base, 'tools');
    mkdirSync(tools); writeFileSync(join(tools, 'python3'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    const env = { ...f.options.env, PATH: `${tools}:${f.options.env.PATH}` }, options = { ...f.options, env, herdrCheck: () => ({ ok: true }) };
    kitCopy(oldKit);
    const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
    receipt.setup.answers.globalHooks = true; receipt.setup.kit = { commit: oldCommit, path: oldKit };
    const placed = await placeKitExtras(receipt, f.root, { env, home: f.home, check: () => ({ ok: true }), isRunning: stopped });
    receipt.setup.shortcuts = placed.record;
    // Late: without its keys block the upgrade adds it again, so the Herdr config check runs after the launchers are rewritten.
    if (outcome === 'late failure') { rmSync(placed.record.keys.path); receipt.setup.shortcuts = { ...placed.record, keys: null }; }
    writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
    const launchers = Object.keys(placed.record.files).map(file => join(f.root, file));
    assert.ok(launchers.length >= 4, 'the old kit placed its launchers');
    const before = Object.fromEntries(launchers.map(path => [path, readFileSync(path, 'utf8')]));
    const fetchKit = async (_commit, _env, destination) => {
      kitCopy(destination);
      const target = structuredClone(f.manifest);
      target.release = 'new-release';
      if (outcome === 'failure') target.tools.find(x => x.id === 'herdr').artifacts['darwin-arm64'].sha256 = sha('restored');
      writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
    };
    const plan = await planUpgrade({ ...options, resolveCommit: () => newCommit, fetchKit });
    if (outcome !== 'success') {
      // Once the new kit has rewritten the launchers, the check leaves a receipt the next upgrade step rejects.
      const late = { ...options, herdrCheck: () => {
        if (launchers.some(path => readFileSync(path, 'utf8').includes(newCommit))) writeFileSync(f.receiptPath, `${JSON.stringify({ ...JSON.parse(readFileSync(f.receiptPath, 'utf8')), schemaVersion: 2 })}\n`);
        return { ok: true };
      } };
      if (outcome === 'failure') await assert.rejects(applyUpgrade(plan, { ...options, afterPhase: id => { if (id === 'herdr') throw new Error('injected failure'); } }), /injected failure/);
      else await assert.rejects(applyUpgrade(plan, late), /incompatible kit receipt/);
      for (const path of launchers) {
        assert.equal(readFileSync(path, 'utf8'), before[path], `${path} keeps its previous bytes`);
        for (const ref of kitRefs(f.root)(before[path])) assert.ok(existsSync(ref), `${path} points at ${ref}, which exists`);
      }
      assert.equal(existsSync(join(f.root, 'kit', newCommit)), false);
      assert.equal(JSON.parse(readFileSync(f.receiptPath, 'utf8')).setup.kit.path, oldKit);
    } else {
      const result = await applyUpgrade(plan, options);
      assert.equal(result.status, 'upgraded');
      const after = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
      assert.equal(after.setup.kit.path, join(f.root, 'kit', newCommit));
      for (const path of launchers) {
        const refs = kitRefs(f.root)(readFileSync(path, 'utf8'));
        for (const ref of refs) { assert.equal(ref, join(f.root, 'kit', newCommit), `${path} points at the new kit copy`); assert.ok(existsSync(ref)); }
      }
      assert.ok(launchers.some(path => kitRefs(f.root)(readFileSync(path, 'utf8')).length), 'launchers name the kit copy');
    }
    assert.equal(existsSync(join(f.root, 'kit-extras')), false, 'no second kit copy');
  }
});

test('upgrade refuses a missing or symlinked Firstmate home and never clones a replacement', { skip: process.platform === 'win32' }, async t => {
  for (const kind of ['missing', 'symlink']) {
    const f = fixture(t), moved = join(f.base, 'moved-firstmate');
    const fetchKit = async (_commit, _env, destination) => {
      await stagedKit(_commit, _env, destination);
      const target = structuredClone(f.manifest);
      target.release = 'new-release';
      writeFileSync(join(destination, 'manifests', 'pilot-skeleton.json'), `${JSON.stringify(target)}\n`);
    };
    renameSync(f.firstmate, moved);
    if (kind === 'symlink') symlinkSync(moved, f.firstmate);
    await assert.rejects(planUpgrade({ ...f.options, resolveCommit: () => 'a'.repeat(40), fetchKit }), /owned installation fails verification: firstmate/);
    assert.equal(kind === 'missing' ? existsSync(f.firstmate) : lstatSync(f.firstmate).isSymbolicLink(), kind !== 'missing');
    assert.equal(JSON.parse(readFileSync(f.receiptPath)).release, 'old-release');
  }
});

test('CLI aliases and unattended flag use the same lifecycle command', () => {
  assert.equal(parseArgs(['reinstall', '--root', '/tmp/kit']).command, 'repair');
  assert.equal(parseArgs(['update', '--yes', '--root', '/tmp/kit']).command, 'upgrade');
  assert.equal(parseArgs(['upgrade', '--yes', '--root', '/tmp/kit']).command, 'upgrade');
  assert.deepEqual([parseArgs(['rollback', 'pilot-12', '--yes', '--root', '/tmp/kit']).command, parseArgs(['rollback', 'pilot-12', '--yes', '--root', '/tmp/kit']).targetRelease], ['rollback', 'pilot-12']);
  assert.throws(() => parseArgs(['rollback', '--yes', '--root', '/tmp/kit']), /requires a previous release name/);
  assert.equal(parseArgs(['uninstall', '--yes', '--root', '/tmp/kit']).command, 'uninstall');
  assert.equal(parseArgs(['repair', '--root', '~/Agentic'], 'win32').installRoot, '~/Agentic/.tools');
  assert.equal(parseArgs(['uninstall', '--root', '~/Agentic', '--handoff'], 'win32').handoff, true);
  assert.throws(() => parseArgs(['doctor', '--handoff'], 'win32'), /--handoff applies only to install and lifecycle/);
  assert.throws(() => parseArgs(['doctor', '--root', '~/Agentic'], 'win32'), /--root must be absolute/);
});

test('reviewed release resolution asks the signed-in gh CLI for the saved channel and proves main ancestry', () => {
  const calls = [], commit = 'd'.repeat(40);
  const gh = (_file, args) => { calls.push(args); return args[1].includes('compare/') ? 'ahead' : commit; };
  assert.equal(resolveReviewedCommit('releases', { gh }), commit);
  assert.match(calls[0][1], /commits\?sha=main&path=manifests\/pilot-skeleton.json&per_page=1/);
  calls.length = 0;
  assert.equal(resolveReviewedCommit('main', { gh }), commit);
  assert.equal(calls[0][1], 'repos/amelie-pierce/agent-kit/commits/main');
  assert.throws(() => resolveReviewedCommit('releases', { gh: (_file, args) => args[1].includes('compare/') ? 'behind' : commit }), /not on main/);
});

test('Windows lifecycle handoff executes the installed kit inside a disposable WSL-style home', { skip: process.platform === 'win32' }, t => {
  const base = mkdtempSync(join(tmpdir(), 'kit-wsl-lifecycle-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const commit = 'e'.repeat(40), root = join(base, 'Agentic', '.tools'), bin = join(root, 'kit', commit, 'bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(root, 'receipt.json'), `${JSON.stringify({ setup: { kit: { commit } } })}\n`);
  writeFileSync(join(bin, 'agent-kit.mjs'), 'console.log(JSON.stringify(process.argv.slice(2)))\n');
  const inspected = { supported: true, ready: true, build: 'fixture', linuxArch: 'x64', prerequisites: [], steps: [], wsl: { target: { name: 'Ubuntu' } } };
  const handoff = windowsLifecycle({ command: 'repair', installRoot: '~/Agentic/.tools', yes: true }, {}, inspected);
  const result = spawnSync('bash', ['-c', handoff.argv[6], 'agent-kit-lifecycle', ...handoff.argv.slice(8)],
    { env: sandboxEnv(base, { PATH: process.env.PATH }), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), ['repair', '--install-root', root, '--yes']);
  const rollback = windowsLifecycle({ command: 'rollback', targetRelease: 'pilot-12', installRoot: '~/Agentic/.tools', yes: true }, {}, inspected);
  const rolled = spawnSync('bash', ['-c', rollback.argv[6], 'agent-kit-lifecycle', ...rollback.argv.slice(8)],
    { env: sandboxEnv(base, { PATH: process.env.PATH }), encoding: 'utf8' });
  assert.equal(rolled.status, 0, rolled.stderr);
  assert.deepEqual(JSON.parse(rolled.stdout), ['rollback', '--install-root', root, 'pilot-12', '--yes']);
});

test('uninstall removes the unchanged PATH block and keeps an edited one; repair puts a removed block back', { skip: process.platform === 'win32' }, async t => {
  const withBlock = async () => {
    const f = fixture(t), rc = join(f.home, '.zshrc');
    writeFileSync(rc, 'alias a=b\n');
    const receipt = JSON.parse(readFileSync(f.receiptPath));
    receipt.setup.answers.shellProfile = true;
    const env = { ...f.options.env, SHELL: '/bin/zsh' };
    const done = await reconcileProfile(receipt, f.root, { env, home: f.home, platform: 'darwin' });
    receipt.setup.shellProfile = done.record;
    writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
    return { f, rc, options: { ...f.options, env } };
  };
  const a = await withBlock();
  assert.match(readFileSync(a.rc, 'utf8'), /# >>> agent-kit PATH >>>/);
  assert.equal(planUninstall(a.options).shellProfile.action, 'remove the unchanged agent-kit PATH block');
  assert.match(formatLifecycle(planUninstall(a.options)), /Shell profile PATH block: remove the unchanged/);
  await applyUninstall(a.options);
  assert.equal(readFileSync(a.rc, 'utf8'), 'alias a=b\n');
  const b = await withBlock();
  writeFileSync(b.rc, readFileSync(b.rc, 'utf8').replace('Managed by', 'Mine, managed by'));
  assert.equal(planUninstall(b.options).shellProfile.action, 'keep changed or absent PATH block');
  await applyUninstall(b.options);
  assert.match(readFileSync(b.rc, 'utf8'), /Mine, managed by/);
  const c = await withBlock();
  writeFileSync(c.rc, 'alias a=b\n');
  const lines = await reconcileProfile(JSON.parse(readFileSync(c.f.receiptPath)), c.f.root, { env: c.options.env, home: c.f.home, platform: 'darwin' });
  assert.match(lines.lines[0], /not added again/, 'a block you removed stays removed outside repair');
  const repaired = await reconcileProfile(JSON.parse(readFileSync(c.f.receiptPath)), c.f.root, { env: c.options.env, home: c.f.home, platform: 'darwin', repair: true });
  assert.match(repaired.lines[0], /added the PATH block/);
});

test('skipped profile ownership survives repair and update, then uninstall removes the block', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), rc = join(f.home, '.zshrc'), env = { ...f.options.env, SHELL: '/bin/zsh' }, options = { ...f.options, env };
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.setup.answers.shellProfile = true;
  const done = await reconcileProfile(receipt, f.root, { env, home: f.home, platform: 'darwin' });
  receipt.setup.shellProfile = done.record;
  receipt.setup.answers.shellProfile = false;
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  assert.ok(extrasPaths(options, receipt).includes(rc));
  await applyRepair(f.manifest, options);
  assert.deepEqual(JSON.parse(readFileSync(f.receiptPath, 'utf8')).setup.shellProfile, done.record);
  await placeUpdateExtras(options, f.firstmate);
  assert.deepEqual(JSON.parse(readFileSync(f.receiptPath, 'utf8')).setup.shellProfile, done.record);
  assert.equal(planUninstall(options).shellProfile.action, 'remove the unchanged agent-kit PATH block');
  await applyUninstall(options);
  assert.equal(existsSync(rc), false);
});

test('a profile edited under repair, update and uninstall once is left as saved and the command fails', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t), rc = join(f.home, '.zshrc'), env = { ...f.options.env, SHELL: '/bin/zsh' };
  writeFileSync(rc, 'alias a=b\n');
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.setup.answers.shellProfile = true;
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const options = { ...f.options, env, beforeProfileReplace: path => appendFileSync(path, 'export MINE=1\n') };
  const repaired = await applyRepair(f.manifest, options);
  assert.equal(repaired.status, 'partial');
  assert.ok(repaired.shortcuts.includes(`Shell profile: ${rc} changed while the kit was updating its PATH block; left unchanged. Save the file, then re-run the command.`));
  assert.match(formatLifecycle(repaired), /: partial/);
  assert.equal(readFileSync(rc, 'utf8'), 'alias a=b\nexport MINE=1\n');
  const lines = await placeUpdateExtras(options, f.firstmate);
  assert.equal(lines.profileChanged, true);
  assert.ok(lines.some(line => line.startsWith(`Shell profile: ${rc} changed`)));
  assert.equal(readFileSync(rc, 'utf8'), 'alias a=b\n' + 'export MINE=1\n'.repeat(2));
  await applyRepair(f.manifest, { ...options, beforeProfileReplace: undefined });
  const placed = readFileSync(rc, 'utf8');
  assert.match(placed, /# >>> agent-kit PATH >>>/);
  const result = await applyUninstall(options);
  assert.equal(result.status, 'partial');
  assert.equal(readFileSync(rc, 'utf8'), placed + 'export MINE=1\n');
  assert.match(formatLifecycle(result), new RegExp(`Shell profile PATH block: left untouched because it changed while the kit was removing its PATH block; save the file, then re-run the command; if uninstall has finished, remove the block yourself; ${rc}`));
});

test('doctor checks a running Herdr with a prior-release receipt', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const report = doctor(f.manifest, { ...f.options, herdrPath: { servers: () => [7], serverPath: () => '/usr/bin' } });
  assert.equal(report.checks.find(row => row.id === 'herdr-path-env').status, 'warn');
  assert.equal(report.checks.find(row => row.id === 'shell-path').status, 'fail');
  assert.equal(report.checks.some(row => row.id === 'shell-profile'), false);
});
