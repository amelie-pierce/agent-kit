import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sandboxEnv } from './sandbox-env.mjs';

const runner = fileURLToPath(new URL('../scripts/sandbox-run.mjs', import.meta.url));
const writeHomes = "const fs=require('fs'),p=require('path'); for (const k of ['CLAUDE_CONFIG_DIR','CODEX_HOME','XDG_CONFIG_HOME']) { fs.mkdirSync(process.env[k],{recursive:true}); fs.writeFileSync(p.join(process.env[k],'child'),'ok'); }"
  + " console.log(JSON.stringify(Object.keys(process.env).filter(k => /^(CLAUDE|CODEX)/i.test(k)).sort()))";

test('a sandboxed run leaves the operator tool homes untouched and the guard refuses paths outside its home', t => {
  const base = mkdtempSync(join(tmpdir(), 'kit-sandbox-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'home'), sentinels = { CLAUDE_CONFIG_DIR: join(base, 'sentinel-claude'), CODEX_HOME: join(base, 'sentinel-codex'), XDG_CONFIG_HOME: join(base, 'sentinel-xdg') };
  mkdirSync(home);
  for (const [key, dir] of Object.entries(sentinels)) { mkdirSync(dir); writeFileSync(join(dir, 'sentinel'), key); }
  const operator = { ...process.env, ...sentinels, CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', CODEX_THREAD_ID: 'operator' };
  const child = spawnSync(process.execPath, [runner, home, '--', process.execPath, '-e', writeHomes], { env: operator, encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  for (const dir of Object.values(sentinels)) assert.deepEqual(readdirSync(dir), ['sentinel']);
  for (const dir of ['.claude', '.codex', '.config']) assert.ok(existsSync(join(home, dir, 'child')), dir);
  assert.deepEqual(JSON.parse(child.stdout), ['CLAUDE_CONFIG_DIR', 'CODEX_HOME']);

  const outside = spawnSync(process.execPath, [runner, '/', '--', process.execPath, '-e', ''], { env: operator, encoding: 'utf8' });
  assert.notEqual(outside.status, 0);
  assert.match(outside.stderr, /sandbox HOME must be inside the temporary directory/);
  assert.throws(() => sandboxEnv(home, { CLAUDE_CONFIG_DIR: join(homedir(), '.claude') }), /unsafe sandbox CLAUDE_CONFIG_DIR/);
  assert.throws(() => sandboxEnv(home, { CODEX_HOME: sentinels.CODEX_HOME }), /unsafe sandbox CODEX_HOME/);
  assert.throws(() => sandboxEnv(home, { CLAUDE_CODE_ENTRYPOINT: 'cli' }), /unsafe sandbox override/);
  symlinkSync(sentinels.XDG_CONFIG_HOME, join(home, 'escape'));
  assert.throws(() => sandboxEnv(home, { XDG_CONFIG_HOME: join(home, 'escape') }), /unsafe sandbox XDG_CONFIG_HOME/);
  assert.deepEqual(Object.fromEntries(Object.entries(sentinels).map(([key, dir]) => [key, readdirSync(dir)])), { CLAUDE_CONFIG_DIR: ['sentinel'], CODEX_HOME: ['sentinel'], XDG_CONFIG_HOME: ['sentinel'] });
});
