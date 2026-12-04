import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { sandboxEnv } from '../test/sandbox-env.mjs';

// Runs one live install, upgrade or other kit command in a disposable HOME inside the system temporary directory.
// HOME, CLAUDE_CONFIG_DIR, CODEX_HOME and the XDG folders all point inside it; only PATH and SHELL carry over.
const [home, separator, command, ...args] = process.argv.slice(2);
if (!home || separator !== '--' || !command) {
  console.error('usage: node scripts/sandbox-run.mjs <sandbox-home> -- <command> [args...]');
  process.exit(2);
}
const result = spawnSync(command, args, { env: sandboxEnv(resolve(home), { PATH: process.env.PATH, SHELL: process.env.SHELL }), stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
