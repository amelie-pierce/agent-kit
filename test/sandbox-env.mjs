import { existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';

// A sandbox home must live strictly inside the system temporary directory, including through symlinks.
function physical(path) {
  let parent = resolve(path), suffix = [];
  while (!existsSync(parent)) { const next = dirname(parent); if (next === parent) throw new Error('invalid sandbox path'); suffix.unshift(parent.slice(next.length + 1)); parent = next; }
  return resolve(realpathSync(parent), ...suffix);
}
function inside(root, path) {
  const rel = relative(root, path);
  return rel !== '' && !rel.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) && rel !== '..' && !isAbsolute(rel);
}
export function sandboxEnv(home, overrides = {}, inherited = {}) {
  const root = physical(tmpdir()), sandbox = physical(home);
  if (!inside(root, sandbox)) throw new Error('sandbox HOME must be inside the temporary directory');
  const env = Object.fromEntries(Object.entries(inherited).filter(([key]) => !/^(CLAUDE|CODEX|XDG|OPENCODE|HERDR|FM|NM|NO_MISTAKES)(_|$)/i.test(key) && !['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA'].includes(key)));
  for (const key of Object.keys(overrides)) {
    if (/^(CLAUDE_|CODEX_|XDG_)/i.test(key) && !['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME'].includes(key)) throw new Error(`unsafe sandbox override ${key}`);
  }
  Object.assign(env, { HOME: resolve(home), CLAUDE_CONFIG_DIR: join(home, '.claude'), CODEX_HOME: join(home, '.codex'), XDG_CONFIG_HOME: join(home, '.config'), XDG_DATA_HOME: join(home, '.local', 'share'), XDG_STATE_HOME: join(home, '.local', 'state'), XDG_CACHE_HOME: join(home, '.cache') }, overrides);
  for (const key of ['HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME']) {
    const path = env[key];
    if (!path || !isAbsolute(path) || (physical(path) !== sandbox && !inside(sandbox, physical(path)))) throw new Error(`unsafe sandbox ${key}`);
  }
  return env;
}
