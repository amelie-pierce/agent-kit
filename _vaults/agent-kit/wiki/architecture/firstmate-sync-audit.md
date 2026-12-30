---
title: Firstmate sync dependency audit
description: Where the kit depends on Firstmate behaviour, and how to audit a Firstmate re-pin before shipping it
date: 2026-12-01
---

# Firstmate sync dependency audit

Use this when a release moves the Firstmate pin by many commits (`pilot-24` moved `453d9ea0` -> `40c51c9f`, about 400 upstream commits). Live code wins; the file:line cites below were true at `pilot-24`.

## Method

1. Clone the fork into a scratch directory and run `git diff --stat <old> <new>`. Read `bin/fm-bootstrap.sh` first: its `*_MIN` constants, `treehouse_supports_required_flags` and the `OUTDATED:` lines are the only floors Firstmate enforces on tools (bin/fm-bootstrap.sh:930-941, 1556).
2. List the kit's touchpoints with `git grep -n -E 'fm-|firstmate|FM_' -- src manifests test` and compare each against the new Firstmate (table below).
3. Prove a touchpoint by running it against both pins in a disposable HOME instead of reading diffs alone: the kit's own `seedMate` (src/secondmate.mjs:38-49), `bin/fm-strategy.sh set ... --yes` and `bin/fm-fleet-snapshot.sh --json` give byte-identical or key-identical output across the two pins.
4. For a tool floor above the kit's pin, take the lowest release that meets it, prefer the newest patch of that line, and compare each archive's SHA-256 with the upstream `checksums.txt`.

## Kit touchpoints

| Kit code | Firstmate surface it calls or reads |
| --- | --- |
| src/secondmate.mjs:38-49, src/mate.mjs | `bin/fm-brief.sh <id> --secondmate --no-projects`, `bin/fm-home-seed.sh <id> <home> --no-projects`, `bin/fm-spawn.sh <id> --secondmate`, `bin/fm-teardown.sh <id>`, `data/secondmates.md` rows |
| src/dispatch.mjs:169-175, 259-266 | `bin/fm-strategy.sh --help` (must mention `--plans`) and `set <mode> --providers ... --plans ...` |
| src/dispatch.mjs:351-370 | `bin/fm-dispatch-resolve.sh`, `config/crew-dispatch.json`, `config/dispatch-never-send`, and `jq`, `curl`, `quota-axi` on PATH |
| src/jev.mjs:40-42 | `bin/fm-config-push.sh` |
| src/shortcuts.mjs:96-107 | `FM_BOOTSTRAP_DETECT_ONLY=1 bin/fm-bootstrap.sh`, `bin/fm-lock.sh status`; `env.sh` exports `TREEHOUSE_ROOT` |
| src/install/macos.mjs:381 | `bin/fm-fleet-snapshot.sh` must exist for the tower launcher (its `fm-fleet-snapshot.v1` schema id is the contract) |
| src/install/macos.mjs:184-196 | The source archive may hold no top-level `data/`, `state/`, `config/` or `projects/` and no `.env` or `settings.local.json` |
| src/doctor.mjs:204-215 | Five `.opencode/plugins/fm-primary-*.js` files that each define `setup(` |
| src/setup.mjs:402-420 | Treehouse wrapper that sets `TREEHOUSE_ROOT`; Firstmate leaves the primary home's pool root empty so the wrapper's root applies |
| src/update.mjs, src/lifecycle.mjs:546 | `/updatefirstmate` fast-forwards the home from `origin`; the kit refuses to upgrade until the home is at the pin |

## pilot-24 findings

- Treehouse is the only required floor that moved: 3.0.1, with `get --lease` and `--root` (bin/fm-bootstrap.sh:931, 944-952). Treehouse 3.0.1 adopts a 2.3.0 pool and 2.3.0 still reads the 3.0.1 state, checked in a disposable root, so there is no migration and rollback is safe. Firstmate's remedy line for an old Treehouse is `treehouse update`, which installs the newest release over the kit-owned binary, so the docs tell people to rerun the kit upgrade instead.
- Optional newer floors the pilot-24 pins did not meet and the kit left alone: lavish-axi 0.1.80 (pilot-24's 0.1.78 only got an informational line), Herdr 0.9.5 for the opt-in `config/herdr-project-groups` feature (protocol 22), Claude Code 2.1.317 where Firstmate's `StopFailure` hook was measured.
- New Firstmate config is all opt-in and absent by default: `firstmate-role`, `self-update-source`, `treehouse-pool-report`, `herdr-project-groups`, `codex-stop-park`, `wait-no-turns`, `dispatch-credential-sources.json`.
- Codex needs 0.163.0 for the opt-in stop park (bin/fm-codex-stop-park.sh:2); pilot-24 pinned 0.167.0. Firstmate's changed `.codex/hooks.json` means a Codex coordinator may be asked to re-review hooks.
- The kit installs and pins no Pi; Firstmate has no numeric Pi floor in `bin/` or its docs.

## pilot-28 findings (2026-12-14)

- `40c51c9f` -> `d1212d47` is two `bin/` fixes (second-mate home export in `bin/fm-spawn.sh`, watcher bound in `bin/fm-watch.sh` and orphan-lock reaping in `bin/fm-wake-lib.sh`). `bin/fm-bootstrap.sh`, `.claude`, `.codex`, `.opencode` and `AGENTS.md` are unchanged, so no floor moved. The Treehouse pin still moved from 3.0.1 to 3.1.8 to match `bin/fm-install-treehouse.sh` at `d1212d47`; the 3.0.1 floor in `bin/fm-bootstrap.sh` is unchanged.

## pilot-29 findings (2026-12-15)

- `pilot-29` moves only the npm pins (gh-axi 0.1.53, chrome-devtools-axi 0.1.46, lavish-axi 0.1.100, quota-axi 0.1.74, Codex 0.177.4); Firstmate stays `d1212d47`. lavish-axi 0.1.100 now meets the optional 0.1.80 floor noted above, and the Codex pin is well above the 0.163.0 stop-park floor.
- What the kit relies on in these packages: the `.bin` names, the published `skills/<name>` folders listed in `src/install/hooks.mjs`, the node engines against `nodeMinimum`, and for Codex the launch flags in `templates/shortcuts/codex_launch.py`. None changed across the ranges; Codex 0.175.0 removed `codex cloud`/`codex apply` and deprecated `-c`/`--config`, neither used by the kit.

## pilot-33 findings (2026-12-30)

- `d1212d47` -> `74fbbb26` is one commit that cuts idle supervision program starts (`bin/fm-supervision-host.sh`, `bin/fm-watch.sh`, `bin/fm-watch-arm.sh`, `bin/fm-wake-lib.sh`, a comment in `bin/fm-inactive-reconcile.sh`, docs and tests). None of these is in the touchpoint table. `bin/fm-bootstrap.sh`, `bin/fm-install-treehouse.sh`, `.claude`, `.codex`, `.opencode` and `AGENTS.md` are unchanged, so no floor and no other pin moved.
