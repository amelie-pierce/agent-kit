import { sandboxEnv } from './sandbox-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { doctor } from '../src/doctor.mjs';
import { applyUpdate, planUpdate, processRunning } from '../src/update.mjs';
import { secondmateTemplate } from '../src/secondmate.mjs';
import { parseArgs } from '../src/kit.mjs';

const sha = body => createHash('sha256').update(body).digest('hex');
const bundled = JSON.parse(readFileSync(new URL('../manifests/pilot-skeleton.json', import.meta.url)));
function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'kit-doctor-update-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'home'), root = join(base, 'kit'), firstmate = join(base, 'firstmate');
  mkdirSync(home); mkdirSync(root); mkdirSync(firstmate);
  for (const dir of ['bin', 'data', 'state', 'config', 'projects']) mkdirSync(join(firstmate, dir));
  writeFileSync(join(firstmate, 'README.md'), 'source fixture\n');
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: firstmate, encoding: 'utf8', env: sandboxEnv(home, { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }) });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-q'); git('add', 'README.md'); git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'fixture');
  git('remote', 'add', 'origin', bundled.tools.find(x => x.id === 'firstmate').approvedUpstream);
  const commit = git('rev-parse', 'HEAD');
  const old = join(root, 'releases', 'old-release', 'bin');
  mkdirSync(old, { recursive: true }); writeFileSync(join(old, 'herdr'), 'old-binary', { mode: 0o755 });
  const firstTool = structuredClone(bundled.tools.find(x => x.id === 'firstmate'));
  firstTool.version.value = commit;
  const herdr = structuredClone(bundled.tools.find(x => x.id === 'herdr'));
  herdr.version.value = '2.0.0';
  herdr.artifacts['darwin-arm64'] = { url: 'https://fixture.test/herdr', sha256: sha('new-binary'), status: 'verified', reason: '' };
  const manifest = { ...bundled, release: 'new-release', tools: [firstTool, herdr] };
  const receipt = { schemaVersion: 1, release: 'old-release', phases: {
    firstmate: { state: 'complete', version: commit, artifactSha256: firstTool.artifacts['darwin-arm64'].sha256, path: firstmate },
    herdr: { state: 'complete', version: '1.0.0', artifactSha256: sha('old-artifact'), path: 'releases/old-release/bin/herdr', ownedSha256: sha('old-binary') },
  } };
  const receiptPath = join(root, 'receipt.json');
  writeFileSync(receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const options = { installRoot: root, home, env: sandboxEnv(home, { PATH: '/usr/bin:/bin' }), platform: 'darwin', arch: 'arm64', nodeVersion: '24.15.0', reviewed: true,
    fetchArtifact: async (_url, destination) => writeFileSync(destination, 'new-binary'), isRunning: async () => false };
  return { base, home, root, firstmate, manifest, receiptPath, options };
}

test('doctor verifies receipt, digest, path precedence, modes and unknown auth/live state', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const result = doctor(f.manifest, f.options);
  const find = id => result.checks.find(x => x.id === id);
  assert.equal(find('receipt-mode').status, 'pass');
  assert.equal(find('firstmate').status, 'pass');
  assert.equal(find('herdr').status, 'pass');
  assert.equal(find('authenticated').status, 'unknown');
  assert.equal(find('live-tested').status, 'unknown');
  writeFileSync(join(f.root, 'releases', 'old-release', 'bin', 'herdr'), 'edited');
  assert.equal(doctor(f.manifest, f.options).checks.find(x => x.id === 'herdr').status, 'fail');
  writeFileSync(join(f.root, 'releases', 'old-release', 'bin', 'herdr'), 'old-binary');
  chmodSync(f.receiptPath, 0o644);
  assert.equal(doctor(f.manifest, f.options).checks.find(x => x.id === 'receipt-mode').status, 'fail');
});

test('doctor checks an OpenCode 2 executable and project plugin API without inspecting sign-in', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.setup = { answers: { harness: 'codex', captain: 'opencode' } };
  receipt.phases['npm-opencode'] = { state: 'complete', path: 'releases/old-release/npm-opencode', version: '2.3.2', ownedSha256: '0'.repeat(64) };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const bin = join(f.root, 'releases', 'old-release', 'npm-opencode', 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  const executable = join(bin, 'opencode');
  writeFileSync(executable, '#!/bin/sh\necho "opencode v2.3.2"\n', { mode: 0o755 });
  const plugins = join(f.firstmate, '.opencode', 'plugins');
  mkdirSync(plugins, { recursive: true });
  for (const name of ['a', 'b', 'c', 'd', 'e']) writeFileSync(join(plugins, `fm-primary-${name}.js`), 'export default { async setup(ctx) {} };\n');
  const rows = () => Object.fromEntries(doctor(f.manifest, f.options).checks.map(x => [x.id, x.status]));
  assert.equal(rows()['opencode-version'], 'pass');
  assert.equal(rows()['opencode-primary-plugins'], 'pass');
  assert.equal(rows()['opencode-auth'], 'unknown');
  assert.equal(rows()['opencode-tui'], 'unknown');
  writeFileSync(executable, '#!/bin/sh\necho "opencode v1.9.0"\n', { mode: 0o755 });
  assert.equal(rows()['opencode-version'], 'fail');
});

test('doctor treats a direct install recorded with OpenCode phases as the OpenCode captain', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.setup = { answers: { harness: 'codex' } };
  receipt.phases['npm-opencode'] = { state: 'complete', path: 'releases/old-release/npm-opencode', version: '2.3.2', ownedSha256: '0'.repeat(64) };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const bin = join(f.root, 'releases', 'old-release', 'npm-opencode', 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'opencode'), '#!/bin/sh\necho "opencode v2.3.2"\n', { mode: 0o755 });
  const rows = Object.fromEntries(doctor(f.manifest, f.options).checks.map(x => [x.id, x.status]));
  assert.equal(rows['opencode-version'], 'pass', 'the OpenCode executable is still checked without a setup answer');
});

test('doctor reports OpenCode worker readiness without requiring primary plugins or reading auth', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.workerHarness = 'claude,opencode';
  receipt.phases['npm-opencode'] = { state: 'complete', path: 'releases/old-release/npm-opencode', version: '2.3.2', ownedSha256: '0'.repeat(64) };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const bin = join(f.root, 'releases', 'old-release', 'npm-opencode', 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  const executable = join(bin, 'opencode');
  writeFileSync(executable, '#!/bin/sh\necho "opencode v2.3.2"\n', { mode: 0o755 });
  const rows = () => Object.fromEntries(doctor(f.manifest, f.options).checks.map(x => [x.id, x.status]));
  assert.equal(rows()['opencode-worker'], 'pass');
  assert.equal(rows()['opencode-primary-plugins'], undefined);
  assert.equal(rows()['opencode-auth'], 'unknown');
  writeFileSync(executable, '#!/bin/sh\necho "opencode v1.9.0"\n', { mode: 0o755 });
  assert.equal(rows()['opencode-worker'], 'fail');
});

test('doctor labels OpenCode configured unknown unless it is the captain with global hooks recorded', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  f.manifest.tools.push(structuredClone(bundled.tools.find(x => x.id === 'opencode')));
  const configured = () => doctor(f.manifest, f.options).components.find(x => x.id === 'opencode').configured;
  assert.equal(configured(), 'unknown', 'a Claude or Codex captain never configures OpenCode');
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.setup = { answers: { harness: 'codex', captain: 'opencode', globalHooks: false } };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  assert.equal(configured(), 'unknown', 'an OpenCode captain who declined global hooks has nothing to verify');
});

test('doctor keeps OpenCode configured unknown for Claude-only and Codex-only homes with global hooks recorded', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  f.manifest.tools.push(structuredClone(bundled.tools.find(x => x.id === 'opencode')));
  for (const harness of ['claude', 'codex', 'both']) {
    const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
    receipt.setup = { answers: { harness } };
    receipt.phases.hooks = { state: 'complete', files: [], skills: [], scripts: [], plugins: [] };
    writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
    const result = doctor(f.manifest, f.options);
    assert.ok(result.checks.some(x => x.id === 'hooks'), 'the hooks check ran');
    assert.equal(result.components.find(x => x.id === 'opencode').configured, 'unknown', `${harness} never configures OpenCode`);
  }
});

test('lifecycle process checks scan only the current account, and every process where no account id exists', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t), bin = join(f.base, 'ps-bin'), log = join(f.base, 'ps-args');
  mkdirSync(bin);
  // A ps stand-in: one Herdr server runs under another account, so only an all-account listing shows it.
  writeFileSync(join(bin, 'ps'), `#!/bin/sh\necho "$*" >> '${log}'\ncase " $* " in *" -A "*) echo "/home/other/.tools/bin/herdr server";; esac\necho "/usr/bin/sleep 30"\n`, { mode: 0o755 });
  const path = process.env.PATH, getuid = process.getuid;
  t.after(() => { process.env.PATH = path; process.getuid = getuid; });
  process.env.PATH = `${bin}:${path}`;
  assert.equal(processRunning('herdr'), false, 'another account\'s Herdr does not block this home');
  assert.equal(readFileSync(log, 'utf8'), `-U ${getuid()} -o args=\n`);
  process.getuid = undefined;
  assert.equal(processRunning('herdr'), true, 'without an account id every process counts');
  assert.equal(readFileSync(log, 'utf8').split('\n')[1], '-A -o args=');
});

test('doctor reports every bundled figma-cli skill linked per agent, including the AtomicAUI release and upgrade skills', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const names = ['atomicaui-release', 'atomicaui-upgrade-prototype', 'figma-cli', 'figma-make', 'figma-make-team'];
  const pkg = join(f.root, 'releases', 'old-release', 'npm-figma', 'node_modules', '@amelie-pierce', 'figma-cli', 'skills');
  for (const name of names) { mkdirSync(join(pkg, name), { recursive: true }); writeFileSync(join(pkg, name, 'SKILL.md'), `# ${name}\n`); }
  mkdirSync(join(pkg, 'not-a-skill'));
  const targets = { claude: join(f.home, '.claude', 'skills'), codex: join(f.home, '.agents', 'skills') };
  const paths = Object.values(targets).flatMap(dir => names.map(name => join(dir, name)));
  for (const path of paths) { mkdirSync(path, { recursive: true }); writeFileSync(join(path, '.figma-cli-skill.json'), JSON.stringify({ owner: 'amelie-pierce/figma-cli' })); }
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.setup = { answers: { harness: 'both' } };
  receipt.phases['npm-figma'] = { state: 'complete', version: '0.1.0', path: 'releases/old-release/npm-figma', skills: paths };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const rows = () => Object.fromEntries(doctor(f.manifest, f.options).checks.filter(x => x.id.startsWith('figma-skills-')).map(x => [x.id, [x.status, x.detail]]));
  assert.deepEqual(rows(), {
    'figma-skills-claude': ['pass', `claude: ${names.join(', ')} linked`],
    'figma-skills-codex': ['pass', `codex: ${names.join(', ')} linked`],
  });
  receipt.phases['npm-figma'].skills = paths.filter(path => !path.startsWith(targets.codex) || !path.includes('atomicaui'));
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  assert.deepEqual(rows()['figma-skills-codex'], ['warn', 'codex: atomicaui-release, atomicaui-upgrade-prototype not linked; agent-kit repair links them']);
  // The per-path row: repair only for a missing folder; a changed or foreign folder is refused by figma-cli.
  const perPath = () => Object.fromEntries(doctor(f.manifest, f.options).checks.filter(x => x.id.startsWith('figma-skill-') && !x.id.startsWith('figma-skills')).map(x => [x.detail.split(' ')[0], [x.status, x.detail]]));
  const target = join(targets.codex, 'figma-cli');
  assert.deepEqual(perPath()[target], ['pass', `${target} registered by figma-cli`]);
  writeFileSync(join(target, '.figma-cli-skill.json'), JSON.stringify({ owner: 'someone-else' }));
  assert.deepEqual(perPath()[target], ['warn', `${target} was changed or is not the Figma CLI's, so repair will not link it; move or rename that folder, then run agent-kit repair again, or ask whoever shared this guide`]);
  rmSync(target, { recursive: true });
  assert.deepEqual(perPath()[target], ['warn', `${target} missing; agent-kit repair links it again`]);
  mkdirSync(target, { recursive: true }); writeFileSync(join(target, '.figma-cli-skill.json'), JSON.stringify({ owner: 'amelie-pierce/figma-cli' }));
  assert.equal(rows()['figma-skills-claude'][0], 'pass');
  // A skill folder the person edited by hand (marker gone) or another tool owns is refused by figma-cli, so repair cannot link it.
  receipt.phases['npm-figma'].skills = paths.filter(path => !path.startsWith(targets.codex) || !path.endsWith('atomicaui-release'));
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  writeFileSync(join(targets.codex, 'atomicaui-release', '.figma-cli-skill.json'), JSON.stringify({ owner: 'someone-else' }));
  assert.deepEqual(rows()['figma-skills-codex'], ['warn', "codex: atomicaui-release folder was changed or is not the Figma CLI's, so repair will not link it; move or rename that folder, then run agent-kit repair again, or ask whoever shared this guide"]);
  rmSync(join(targets.codex, 'atomicaui-release'), { recursive: true });
  assert.deepEqual(rows()['figma-skills-codex'], ['warn', 'codex: atomicaui-release not linked; agent-kit repair links it']);
  receipt.phases['npm-figma'].skills = paths;
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  mkdirSync(join(targets.codex, 'atomicaui-release'), { recursive: true }); writeFileSync(join(targets.codex, 'atomicaui-release', '.figma-cli-skill.json'), JSON.stringify({ owner: 'amelie-pierce/figma-cli' }));
  receipt.phases['npm-figma'].skills = paths.filter(path => !path.startsWith(targets.codex) || !path.includes('atomicaui'));
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const configured = { ...f.options, env: sandboxEnv(f.home, { PATH: f.options.env.PATH, CLAUDE_CONFIG_DIR: join(f.home, '.claude-work') }) };
  assert.equal(doctor(f.manifest, configured).checks.find(x => x.id === 'figma-skills-claude').status, 'pass', 'figma-cli links Claude skills under HOME, whatever CLAUDE_CONFIG_DIR says');
  receipt.setup.answers.harness = 'claude';
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  assert.deepEqual(Object.keys(rows()), ['figma-skills-claude'], 'only the chosen agent CLIs are checked');
});

test('doctor checks person-installed floors and links; Figma is a kit component, not a prerequisite', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t), bin = join(f.base, 'bin');
  mkdirSync(bin);
  for (const [name, version] of Object.entries({ node: 'v24.15.0', git: 'git version 2.20.0', gh: 'gh version 2.0.0', claude: '2.1.293 (Claude Code)' }))
    writeFileSync(join(bin, name), `#!/bin/sh\necho '${version}'\n`, { mode: 0o755 });
  const manifest = { ...f.manifest, tools: [...bundled.tools.filter(x => x.kind === 'prerequisite'), ...f.manifest.tools] };
  const options = { ...f.options, env: sandboxEnv(f.home, { PATH: `${bin}:/usr/bin:/bin`, SHELL: '/bin/bash' }) };
  const checks = doctor(manifest, options).checks;
  assert.equal(checks.find(x => x.id === 'prerequisite-github-cli').status, 'pass');
  assert.equal(checks.some(x => x.id === 'prerequisite-figma-cli'), false);
  writeFileSync(join(bin, 'gh'), '#!/bin/sh\necho "gh version 1.9.9"\n', { mode: 0o755 });
  const old = doctor(manifest, options);
  assert.equal(old.exitCode, 1);
  assert.match(old.checks.find(x => x.id === 'prerequisite-github-cli').detail, /https:\/\/github.com\/cli\/cli#installation/);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.phases['npm-codex'] = { path: 'releases/new-release/npm-codex' };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  assert.equal(doctor(manifest, options).checks.some(x => x.id === 'prerequisite-claude'), false);
});

test('update plan is read-only; apply keeps prior binary and updates receipt after verified activation', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const before = readFileSync(f.receiptPath, 'utf8');
  assert.throws(() => planUpdate(f.manifest, { ...f.options, reviewed: false }), /not a clean commit/);
  const plan = planUpdate(f.manifest, f.options);
  assert.equal(plan.fromRelease, 'old-release');
  assert.equal(plan.changes.find(x => x.id === 'herdr').action, 'stage and verify');
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before);
  const applied = await applyUpdate(f.manifest, f.options);
  assert.equal(applied.components.find(x => x.id === 'herdr').status, 'installed');
  assert.equal(readFileSync(join(f.root, 'releases', 'old-release', 'bin', 'herdr'), 'utf8'), 'old-binary');
  assert.equal(readFileSync(join(f.root, 'releases', 'new-release', 'bin', 'herdr'), 'utf8'), 'new-binary');
  assert.equal(JSON.parse(readFileSync(f.receiptPath)).release, 'new-release');
  assert.equal(readdirSync(join(f.firstmate, 'data')).length, 0);
});

test('running binary defers activation and dirty Firstmate is a conflict', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const deferred = await applyUpdate(f.manifest, { ...f.options, isRunning: async id => id === 'herdr' });
  assert.equal(deferred.components.find(x => x.id === 'herdr').status, 'deferred');
  assert.equal(JSON.parse(readFileSync(f.receiptPath)).release, 'old-release');
  assert.equal(JSON.parse(readFileSync(f.receiptPath)).pendingUpdate, 'new-release');
  assert.equal(readdirSync(join(f.root, 'releases', 'old-release', 'bin')).includes('herdr'), true);
  writeFileSync(join(f.firstmate, 'README.md'), 'dirty');
  assert.throws(() => planUpdate(f.manifest, f.options), /has uncommitted changes to tracked files\. Save them elsewhere .* discard them .* will not reset the Firstmate home itself; rerun agent-kit upgrade/);
});

test('digest failure keeps the prior binary; changed Firstmate pin uses guarded handoff', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  await assert.rejects(applyUpdate(f.manifest, { ...f.options, fetchArtifact: async (_url, path) => writeFileSync(path, 'wrong') }), /SHA-256 mismatch/);
  assert.equal(readFileSync(join(f.root, 'releases', 'old-release', 'bin', 'herdr'), 'utf8'), 'old-binary');
  assert.equal(JSON.parse(readFileSync(f.receiptPath)).release, 'old-release');
  const changed = structuredClone(f.manifest);
  changed.tools.find(x => x.id === 'firstmate').version.value = 'a'.repeat(40);
  const result = await applyUpdate(changed, f.options);
  const firstmate = result.components.find(x => x.id === 'firstmate');
  assert.equal(firstmate.status, 'conflict');
  assert.match(firstmate.reason, /\/updatefirstmate/);
  assert.equal(readFileSync(join(f.firstmate, 'README.md'), 'utf8'), 'source fixture\n');
});

test('Firstmate pin change finishes after the guarded /updatefirstmate handoff', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: f.firstmate, encoding: 'utf8', env: sandboxEnv(f.home, { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }) });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const oldPin = git('rev-parse', 'HEAD');
  writeFileSync(join(f.firstmate, 'README.md'), 'reviewed update\n');
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qam', 'next');
  const newPin = git('rev-parse', 'HEAD');
  git('checkout', '-q', '--detach', oldPin);
  const changed = structuredClone(f.manifest);
  changed.tools.find(x => x.id === 'firstmate').version.value = newPin;
  const first = await applyUpdate(changed, f.options);
  assert.equal(first.components.find(x => x.id === 'firstmate').status, 'conflict');
  assert.equal(JSON.parse(readFileSync(f.receiptPath)).pendingUpdate, 'new-release');
  git('checkout', '-q', '--detach', newPin);
  const second = await applyUpdate(changed, f.options);
  assert.equal(second.components.find(x => x.id === 'firstmate').status, 'skipped');
  const receipt = JSON.parse(readFileSync(f.receiptPath));
  assert.equal(receipt.release, 'new-release');
  assert.equal(receipt.pendingUpdate, undefined);
  assert.equal(receipt.phases.firstmate.version, newPin);
  assert.equal(readFileSync(join(f.root, 'releases', 'old-release', 'bin', 'herdr'), 'utf8'), 'old-binary');
  assert.equal(doctor(changed, f.options).checks.find(x => x.id === 'firstmate').status, 'pass');
});

test('pilot-23 to pilot-24 plan shows the Firstmate and Treehouse pins and is refused until /updatefirstmate', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: f.firstmate, encoding: 'utf8', env: sandboxEnv(f.home, { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }) });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const oldPin = git('rev-parse', 'HEAD');
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-23';
  receipt.phases.treehouse = { state: 'complete', version: '2.3.0', artifactSha256: sha('old-treehouse'), path: 'releases/old-release/bin/treehouse', ownedSha256: sha('old-treehouse-binary') };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  writeFileSync(join(f.root, 'releases', 'old-release', 'bin', 'treehouse'), 'old-treehouse-binary', { mode: 0o755 });
  const tool = id => structuredClone(bundled.tools.find(x => x.id === id));
  const next = tool('firstmate');
  next.version.value = '40c51c9fa0fa367c7df102ec4fb435be53d1acdc';
  const nextTreehouse = tool('treehouse');
  nextTreehouse.version.value = '3.0.1';
  const manifest = { ...f.manifest, release: 'pilot-24', tools: [next, nextTreehouse, ...f.manifest.tools.filter(x => x.id === 'herdr')] };
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = planUpdate(manifest, f.options);
  assert.equal(plan.fromRelease, 'pilot-23');
  assert.equal(plan.toRelease, 'pilot-24');
  assert.equal(plan.changes.find(x => x.id === 'firstmate').to.version, next.version.value);
  assert.equal(plan.changes.find(x => x.id === 'treehouse').from.version, '2.3.0');
  assert.equal(plan.changes.find(x => x.id === 'treehouse').to.version, '3.0.1');
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before, 'planning changes nothing');
  // The apply stage narrows the manifest to the Firstmate pin, so the Treehouse phase leaves the receipt with it.
  delete receipt.phases.treehouse;
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const result = await applyUpdate({ ...manifest, tools: manifest.tools.filter(x => x.id === 'firstmate' || x.id === 'herdr') }, f.options);
  const firstmate = result.components.find(x => x.id === 'firstmate');
  assert.equal(firstmate.status, 'conflict');
  assert.match(firstmate.reason, /\/updatefirstmate/);
  assert.equal(JSON.parse(readFileSync(f.receiptPath)).release, 'pilot-23', 'refused until /updatefirstmate');
  assert.equal(git('rev-parse', 'HEAD'), oldPin);
});

test('pilot-27 to pilot-28 plan shows the Firstmate and Treehouse pins and is refused until /updatefirstmate', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: f.firstmate, encoding: 'utf8', env: sandboxEnv(f.home, { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }) });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const oldPin = git('rev-parse', 'HEAD');
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-27';
  receipt.phases.treehouse = { state: 'complete', version: '3.0.1', artifactSha256: sha('old-treehouse'), path: 'releases/old-release/bin/treehouse', ownedSha256: sha('old-treehouse-binary') };
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  writeFileSync(join(f.root, 'releases', 'old-release', 'bin', 'treehouse'), 'old-treehouse-binary', { mode: 0o755 });
  const next = structuredClone(bundled.tools.find(x => x.id === 'firstmate'));
  const treehouse = structuredClone(bundled.tools.find(x => x.id === 'treehouse'));
  const manifest = { ...f.manifest, release: 'pilot-28', tools: [next, treehouse, ...f.manifest.tools.filter(x => x.id === 'herdr')] };
  next.version.value = 'd1212d4764ccf41ca17b5f650c1ff1c810260340';
  for (const artifact of Object.values(next.artifacts)) {
    if (!artifact.url) continue;
    artifact.url = 'https://codeload.github.com/pikenguyen227/firstmate/tar.gz/d1212d4764ccf41ca17b5f650c1ff1c810260340';
    artifact.sha256 = 'b89f89382da0fedadbf5347f837bef5e4748783545617098538930d8f8943be5';
  }
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = planUpdate(manifest, f.options);
  assert.equal(plan.fromRelease, 'pilot-27');
  assert.equal(plan.toRelease, 'pilot-28');
  assert.equal(plan.changes.find(x => x.id === 'firstmate').to.version, 'd1212d4764ccf41ca17b5f650c1ff1c810260340');
  assert.equal(plan.changes.find(x => x.id === 'treehouse').from.version, '3.0.1');
  assert.equal(plan.changes.find(x => x.id === 'treehouse').to.version, '3.1.8');
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before, 'planning changes nothing');
  // As above, the apply stage narrows the manifest to the Firstmate pin, so the Treehouse phase leaves the receipt with it.
  delete receipt.phases.treehouse;
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const result = await applyUpdate({ ...manifest, tools: manifest.tools.filter(x => x.id === 'firstmate' || x.id === 'herdr') }, f.options);
  const firstmate = result.components.find(x => x.id === 'firstmate');
  assert.equal(firstmate.status, 'conflict');
  assert.match(firstmate.reason, /\/updatefirstmate/);
  assert.equal(JSON.parse(readFileSync(f.receiptPath)).release, 'pilot-27', 'refused until /updatefirstmate');
  assert.equal(git('rev-parse', 'HEAD'), oldPin);
});

test('pilot-28 to pilot-29 plan shows the axi and Codex pins and needs no /updatefirstmate', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  receipt.release = 'pilot-28';
  receipt.setup = { answers: { harness: 'codex' } };
  const pins = {
    'gh-axi': { from: '0.1.35', to: '0.1.53' },
    'chrome-devtools-axi': { from: '0.1.35', to: '0.1.46' },
    'lavish-axi': { from: '0.1.78', to: '0.1.100' },
    'quota-axi': { from: '0.1.53', to: '0.1.74' },
    codex: { from: '0.167.0', to: '0.177.4' },
  };
  for (const group of ['npm', 'npm-codex']) {
    const path = `releases/old-release/${group}`;
    mkdirSync(join(f.root, path), { recursive: true });
    receipt.phases[group] = { state: 'complete', path, ownedSha256: sha(''), packages: {} };
  }
  for (const [id, { from }] of Object.entries(pins)) receipt.phases[id === 'codex' ? 'npm-codex' : 'npm'].packages[id === 'codex' ? '@openai/codex' : id] = from;
  writeFileSync(f.receiptPath, `${JSON.stringify(receipt)}\n`, { mode: 0o600 });
  const tools = Object.keys(pins).map(id => structuredClone(bundled.tools.find(x => x.id === id)));
  for (const tool of tools) assert.equal(tool.version.value, pins[tool.id].to);
  assert.equal(bundled.tools.find(x => x.id === 'firstmate').version.value, '74fbbb26203cad09da519e56682d2cdd15e61114');
  const manifest = { ...f.manifest, release: 'pilot-29', tools: [...f.manifest.tools, ...tools] };
  const before = readFileSync(f.receiptPath, 'utf8');
  const plan = planUpdate(manifest, f.options);
  assert.equal(plan.fromRelease, 'pilot-28');
  assert.equal(plan.toRelease, 'pilot-29');
  for (const [id, versions] of Object.entries(pins)) {
    const change = plan.changes.find(x => x.id === id);
    assert.deepEqual({ from: change.from.version, to: change.to.version }, versions);
    assert.equal(change.action, 'stage and verify');
  }
  const firstmate = plan.changes.find(x => x.id === 'firstmate');
  assert.equal(firstmate.action, 'retain or stage in new release', 'the Firstmate pin does not move, so no /updatefirstmate');
  assert.equal(readFileSync(f.receiptPath, 'utf8'), before, 'planning changes nothing');
});

test('no-mistakes daemon status asks the receipt-recorded kit binary, not PATH', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t), bin = join(f.base, 'kit-no-mistakes'), marker = join(f.base, 'asked');
  writeFileSync(bin, `#!/bin/sh\necho "$1 $2" > '${marker}'\necho "daemon running"\n`, { mode: 0o755 });
  assert.equal(processRunning('no-mistakes', bin), true);
  assert.equal(readFileSync(marker, 'utf8'), 'daemon status\n');
});

test('doctor catches a shadowing binary without running it', { skip: process.platform === 'win32' }, t => {
  const f = fixture(t), shadow = join(f.base, 'shadow');
  mkdirSync(shadow);
  const ran = join(f.base, 'shadow-ran');
  for (const name of ['herdr', 'treehouse', 'no-mistakes']) writeFileSync(join(shadow, name), `#!/bin/sh\necho "${name} $*" >> '${ran}'\nexit 99\n`, { mode: 0o755 });
  const result = doctor(f.manifest, { ...f.options, env: sandboxEnv(f.home, { PATH: `${shadow}:/usr/bin:/bin` }) });
  assert.equal(result.checks.find(x => x.id === 'herdr-path').status, 'fail');
  assert.equal(existsSync(ran), false, 'doctor must not execute PATH binaries');
});

test('starter output is inert and contains no owner paths or origins', () => {
  const output = secondmateTemplate();
  assert.match(output, /FM_SECONDMATE_CHARTER/);
  assert.match(output, /bin\/fm-brief\.sh <id> --secondmate --no-projects/);
  assert.match(output, /bin\/fm-home-seed\.sh <id> <home\|-> --no-projects/);
  assert.match(output, /bin\/fm-spawn\.sh <id> --secondmate/);
  assert.doesNotMatch(output, /pikenguyen|amelie-pierce|\/Users\/|github\.com|@example/);
  assert.equal(parseArgs(['secondmate-template', '--print']).command, 'secondmate-template');
  assert.equal(parseArgs(['--update', '--install-root', '/tmp/kit']).command, 'upgrade');
  assert.throws(() => parseArgs(['update', '--yes', '--install-root', '/tmp/kit', '--firstmate-home', '/tmp/home']), /does not apply|requires|unknown/);
});

test('an upgrade places the kit launchers, Herdr pieces and plugins from the new kit, as setup does', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t);
  // An upgrade defers them until it can no longer roll back: nothing is placed or recorded yet.
  const deferred = await applyUpdate(f.manifest, { ...f.options, herdrCheck: () => ({ ok: true }), deferExtras: true });
  assert.equal(deferred.shortcuts, null);
  assert.equal('shortcuts' in (JSON.parse(readFileSync(f.receiptPath, 'utf8')).setup || {}), false);
  // Without python3 or the kit copy this fixture cannot write launchers, so the upgrade reports why, and the receipt keeps the result.
  const applied = await applyUpdate(f.manifest, { ...f.options, herdrCheck: () => ({ ok: true }) });
  assert.ok(Array.isArray(applied.shortcuts), 'applyUpdate ran the extras step');
  assert.match(applied.shortcuts.join('\n'), /Herdr shortcuts: not set up; needs /);
  const receipt = JSON.parse(readFileSync(f.receiptPath, 'utf8'));
  assert.ok('shortcuts' in receipt.setup, 'the upgrade recorded the extras result in the receipt');
});
