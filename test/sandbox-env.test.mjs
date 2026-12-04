import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { sandboxEnv } from './sandbox-env.mjs';

test('sandbox subprocess ignores inherited tool homes and rejects paths outside its home', () => {
  const base = mkdtempSync(join(tmpdir(), 'kit-sandbox-'));
  try {
    const home = join(base, 'home'), claude = join(base, 'sentinel-claude'), codex = join(base, 'sentinel-codex');
    for (const dir of [home, claude, codex]) mkdirSync(dir);
    writeFileSync(join(claude, 'sentinel'), 'claude'); writeFileSync(join(codex, 'sentinel'), 'codex');
    const env = sandboxEnv(home, {}, { ...process.env, CLAUDE_CONFIG_DIR: claude, CODEX_HOME: codex, CLAUDE_EXTRA: 'bad', CODEX_EXTRA: 'bad' });
    const child = spawnSync(process.execPath, ['-e', "const fs=require('fs'); for(const k of ['CLAUDE_CONFIG_DIR','CODEX_HOME']) {fs.mkdirSync(process.env[k],{recursive:true}); fs.writeFileSync(process.env[k]+'/child','ok')}"], { env, encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(readdirSync(claude), ['sentinel']); assert.deepEqual(readdirSync(codex), ['sentinel']);
    assert.equal(env.CLAUDE_EXTRA, undefined); assert.equal(env.CODEX_EXTRA, undefined);
    assert.throws(() => sandboxEnv(home, { CLAUDE_CONFIG_DIR: claude }), /unsafe sandbox/);
    symlinkSync(claude, join(home, 'escape'));
    assert.throws(() => sandboxEnv(home, { CODEX_HOME: join(home, 'escape') }), /unsafe sandbox/);
    assert.throws(() => sandboxEnv('/'), /sandbox HOME/);
  } finally { rmSync(base, { recursive: true, force: true }); }
});
