# Agent Kit

Agent Kit is a per-person setup for Firstmate, Herdr, the custom Zoe fleet tower, Treehouse, agent CLIs, and source-owned skills. One installer sets it all up: `install.sh` on macOS and Linux, and `install.ps1` on Windows, which hands off to the same installer inside WSL2. It reports a partial result until every selected component is verified and the tower has passed hands-on acceptance. It never starts services or signs in for anyone.

**Teammates start with the [user guide](docs/user-guide.md)**: plain-language steps with separate macOS and Windows (WSL2) tracks, from install to daily use and pilot feedback. [All features](docs/features.md) lists everything the kit supports per platform. This README is the maintainers' reference.

## Install

The kit repository is public. Each person still signs in to GitHub with their own account first: the installer requires `gh` authentication and uses it to fetch the reviewed kit.

macOS and Linux (and Linux inside WSL2):

```sh
gh auth login && gh api -H "Accept: application/vnd.github.raw" "repos/amelie-pierce/agent-kit/contents/install.sh?ref=main" > install.sh && bash install.sh
```

Windows, from a normal (not administrator) PowerShell window:

```powershell
gh auth login
gh api -H "Accept: application/vnd.github.raw" "repos/amelie-pierce/agent-kit/contents/install.ps1?ref=main" > install.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

`gh api` has no output-file option, so the download uses `>` redirection. `-ExecutionPolicy Bypass` applies to that one PowerShell process only; your machine's execution policy is unchanged. Add `--dry-run` to `bash install.sh` to see every question and the summary without writing anything. On Windows, `-DryRun` on `install.ps1` asks only the root folder question, checks the Windows prerequisites and WSL2, and prints the `wsl.exe` handoff command without running it. That printed command carries `--dry-run`; paste it into the same PowerShell window to see every question and the summary inside WSL, still without writing anything.

The installer runs these steps in order and stops with a clear message at the first failure. A rerun is safe: it resumes (see [Resume](#resume-after-a-failed-install)).

1. **Prerequisites.** It checks Node.js 24.15.0+, git 2.20.0+ and the GitHub CLI 2.0.0+, plus Homebrew and the Xcode Command Line Tools on macOS. If one is missing it prints how to install it and stops. It never installs them and never runs `sudo`: an admin step such as `sudo apt-get install git` or the Homebrew installer is explained for you to run yourself.
2. **Your GitHub sign-in.** It checks `gh auth status` by exit code only. It never reads, prints or stores a token.
3. **The reviewed kit at one pinned commit.** It resolves the channel to a full commit SHA, checks with GitHub that the commit is on `main`, and fetches exactly that commit into a temporary folder. `git` gets your credentials from `gh auth git-credential` for that one fetch, and nothing is written to your git configuration.
4. **Guided setup** (`node bin/agent-kit.mjs setup`): the questions below, the read-only check and plan, and a summary screen. Nothing is written until you answer yes.
5. **Install**, **guided personal sign-ins** and **doctor**, recorded step by step in the private receipt.

On Windows, `install.ps1` checks that git, the GitHub CLI and Node.js are on the Windows PATH and that you are signed in. It then fetches the reviewed kit at the pinned commit into a temporary folder and runs `windows\agent-kit.ps1 setup --handoff`. That checks WSL2 ([Windows personal devices](#windows-personal-devices)) and runs `install.sh --commit <same commit>` inside your WSL2 distribution, where the questions are asked. Windows and WSL each need their own tools and their own GitHub sign-in; see [Windows prerequisites](#windows-prerequisites).

### Windows prerequisites

Install these yourself before running `install.ps1`; the installer checks them and prints what is missing, but never installs them:

- **On Windows:** git, the GitHub CLI (`gh`) and Node.js 24.15.0 or newer on the Windows PATH, for example `winget install --exact --id Git.Git`, `winget install --exact --id GitHub.cli` and `winget install --exact --id OpenJS.NodeJS.LTS` (check `node --version`). Open a new PowerShell window afterwards and sign in with your own account: `gh auth login`.
- **WSL2 with Ubuntu 22.04 or newer** as the distribution the kit hands off to (`wsl -l -v` shows VERSION 2). The kit does not read the Ubuntu version; inside WSL it checks for glibc 2.35 or newer (Ubuntu 22.04) before installing the tower. Without WSL, run `wsl --install -d Ubuntu` in an administrator PowerShell, restart Windows and open Ubuntu once to create your Linux user.
- **Inside Ubuntu:** Node.js 24.15.0 or newer from [nvm](https://github.com/nvm-sh/nvm) or [NodeSource](https://github.com/nodesource/distributions), not `apt install nodejs`, whose Ubuntu package is far older, so that `node` is on PATH for login shells (the handoff runs `bash -l`; check with `wsl -e bash -l -c 'node --version'`); git (`sudo apt-get install git`); and the GitHub CLI from its [Linux install instructions](https://github.com/cli/cli/blob/trunk/docs/install_linux.md). Then sign in again inside Ubuntu with `gh auth login`: it is a separate sign-in from Windows, and Windows and Linux credentials stay separate.

The hands-on Windows check, which teammates run on their own Windows PC, is in [docs/windows-pilot-check.md](docs/windows-pilot-check.md).

### Root folder

The first question is one root folder for your agent setup. The default is `~/Agentic` (on Windows, inside WSL). Everything is derived from it:

| Path | Holds |
| --- | --- |
| `<root>/firstmate` | your new Firstmate home and its projects |
| `<root>/.tools` | the kit install root: pinned binaries under `releases/<release>/`, the private `receipt.json`, backups, and the kit source at `kit/<commit>` |
| `<root>/.tools/bin/treehouse` | a kit-owned Treehouse wrapper that sets `TREEHOUSE_ROOT=<root>`, so your Treehouse pool is `<root>/.treehouse` (an explicit `treehouse --root` still wins) |
| `<root>/.treehouse` | the Treehouse worktree pool for your Firstmate home |
| `<root>/.zoe-fleet` | the fleet tower state, passed to the launcher with `setup --state` |
| `<root>/secondmates/<name>` | the starter second mate's home, when you ask for one |

The root must be an absolute path or start with `~/`. It is always refused when it is your home directory itself, a folder that contains your home directory, or a system location, or when it sits inside an existing Firstmate home or a git checkout. Inside WSL it is also refused on a Windows drive under `/mnt`. A root that already holds another Firstmate home or other files needs your confirmation; unattended runs need `--allow-existing-root`. An existing non-empty `<root>/firstmate`, or a non-empty `<root>/.tools` without a kit receipt, is always refused: the kit never touches an existing Firstmate home. The root and its derived paths are recorded in the receipt, so doctor and update reuse them and a rerun cannot move them.

The tower launcher and Firstmate also use locations outside the root. The tower launcher reads its config only from `${XDG_CONFIG_HOME:-~/.config}/zoe-fleet/config`, since it has no config override; the kit writes that file (0600) and points it at `<root>/.zoe-fleet`. Firstmate gives each second mate its own crew pool under `${XDG_STATE_HOME:-~/.local/state}/firstmate/treehouse-pools/` (`bin/fm-wake-lib.sh`), and the kit does not change that. The one shell-profile change is the PATH block below, with `<root>/.tools/bin` first so the Treehouse wrapper wins.

### Questions

Every question shows its default and, except the key, has a matching flag. The sole optional secret question uses hidden terminal input. The installer never asks for vendor login credentials, version pins, timezone or locale.

| # | Question | Default | Flag |
| --- | --- | --- | --- |
| 1 | Root folder | `~/Agentic` | `--root <folder>` |
| 2 | Worker CLIs: Codex, Claude, OpenCode, or a comma-separated combination (Claude is offered when its CLI is installed) | Codex | `--harness codex`, `claude`, `opencode`, or a comma-separated combination |
| 2 (captain) | Firstmate CLI: the worker default (Claude when selected, then Codex, otherwise OpenCode) or OpenCode | The worker default | `--captain opencode` (or the worker default by name) |
| 2a, 2b | Subscription plan for each chosen agent CLI; shapes the [starter dispatch rules](#starter-dispatch-rules-and-jev). Claude: `pro`, `max5x`, `max20x`, `team-standard`, `team-premium`, `enterprise-standard`, `enterprise-premium`, `api`. Codex: `plus`, `pro`, `business-standard`, `business-premium`, `enterprise-edu`, `api` | skip | `--claude-plan <id>`, `--codex-plan <id>` (`skip` keeps Firstmate's template) |
| 2c | Firstmate strategy mode: `lean`, `balanced` or `full`, shown first with the owner's definitions (full: unlock full power; balanced: optimize for token saving while everything still work; lean: harder optimization for token saving while everything still work). Warns before `full` on Pro, Team Standard, Enterprise standard, Plus and Business Standard | `lean` for those plans and API keys, otherwise `balanced` | `--dispatch-mode <mode>` |
| 2d | [Full-access Codex launch](#full-access-codex-launch), asked only with Codex after a plain warning | yes | `--codex-full-access`, `--no-codex-full-access` |
| 2e | [Auto-approve OpenCode launch](#full-access-codex-launch), asked only with the OpenCode captain after a plain warning | yes | `--opencode-auto`, `--no-opencode-auto` |
| 3 | Figma support: installs the pinned `figma-cli` with its `atomicaui-release`, `atomicaui-upgrade-prototype`, `figma-cli`, `figma-make` and `figma-make-team` skills (and its Claude plugin with Claude), and guides Figma Desktop sign-in; never patches or restarts Figma | on | `--no-figma` (`--with-figma` still accepted) |
| 4 | Fleet tower | on | `--no-tower` (`--with-tower`) |
| 5 | Register global hooks and skills, the [kit launchers](#kit-launchers-and-commands), the [Herdr keys](#keyboard-shortcuts-open-firstmate), [Herdr plugins](#herdr-plugins-and-layout) and [Claude plugins](#claude-plugins); lists every file and link, each backed up first | on | `--no-global-hooks` (`--global-hooks`) |
| 5a | [Herdr layout](#herdr-plugins-and-layout): the owner's theme, sidebar, tab bar and pane settings; your own settings win | on | `--no-herdr-layout` (`--herdr-layout`) |
| 5b | [Shell profile PATH block](#shell-profile-path-block): one marked PATH block in your zsh or bash profile, with its exact text on the summary screen | on | `--no-shell-profile` (`--shell-profile`) |
| 6 | GitHub account or organization for your projects; recorded only, nothing is created on GitHub | your signed-in `gh` login | `--github-owner <name>` |
| 7 | Git name and email; an existing value changes only after an explicit yes, with `git config --global` | keep | `--git-name <name>`, `--git-email <email>` |
| 8 | Starter second mate, with a name and a one-line scope | no | `--starter-mate <name>`, `--starter-scope <text>` (`--no-starter-mate`) |
| 9 | Update channel | reviewed releases | `--channel releases` or `main` |
| 10 | Optional typesafe.ai dispatch key, typed at a hidden prompt | skip | none; the value is never a flag (later: `--reconfigure keys`) |

OpenCode is pinned as a separate integrity-locked npm group (`manifests/npm-opencode/`). The kit uses its persistent TUI through `firstmate opencode` or `open-firstmate opencode` (`Ctrl+B Shift+O` when that key is free). These launchers pass OpenCode 2's `--standalone` flag, using a private server that exits with the TUI, and add `--auto` only when you answered yes to question 2e. The `--auto` flag lets tool requests proceed without approval prompts unless a policy explicitly denies them; the kit does not change your OpenCode config. Sign in yourself with `opencode auth login` or `/connect`, then choose your model with `/models`. OpenCode may preselect a free model whose provider terms collect or train on your data; check the model in `/models` and its terms at https://opencode.ai/docs/console/models/ before use. The kit does not read or set OpenCode credentials, provider or model. Firstmate's OpenCode 2 project plugins handle the session digest, supervision wake and turn-end follow-up in the TUI. These callbacks are passive; unlike Claude's blocking Stop hook, they cannot block a turn or promise headless `opencode run` continuation. Claude marketplace plugins stay Claude-only. On Windows this runs inside WSL2 Ubuntu, not native Windows.

With `both` agent CLIs, the kit installs the Codex CLI, checks the Claude CLI, and registers hooks for both. `--yes` runs unattended: no questions, saved answers and flags first, then the defaults. Without a terminal and without `--yes`, answers are read line by line from standard input.

### Optional dispatch key

The kit requires **no `.env` keys** for basic Firstmate dispatch. `TYPESAFE_API_KEY` is the only optional key it offers to configure. Get your own key from the [TypeSafe API keys page](https://console.typesafe.ai/keys). It belongs in `<root>/firstmate/.env` (or the chosen `--firstmate-home`), which the pinned Firstmate home ignores in Git. Enabling it sends each job's screened task text to typesafe.ai for Jev typed dispatch. Without it, Jev routing is off and Firstmate uses its normal dispatch rules. The kit does not test the key against the vendor: the vendor does not document a zero-cost validation call. Invalid-looking or empty keys are rejected locally.

At question 10, the default is **skip**. Input in a terminal is hidden; the summary and receipt show only `set`, `not set` or `will set`. The hidden prompt is the only way to enter the key: there is no flag, file or environment variable for it, so the value never appears in a command argument or shell history. With `--yes`, `--dry-run` or without a terminal, the key is left unchanged and the summary says how to add it later. If the Firstmate home's `.env` is a symlink, hard link or other non-plain file, setup continues without reading or changing it: the summary shows the key as `not checked` with a warning, and the receipt drops its key-set flag. A rerun keeps an existing key; change it with the key-update command below. The kit writes `.env` with an atomic rename and mode 0600, preserving unrelated lines and comments.

Add, change or remove the key later by running `bash install.sh --reconfigure keys --root /your/Agentic` (or `node bin/agent-kit.mjs keys --root /your/Agentic`) from your own terminal. If you installed before this key command existed, upgrade first with `node /your/Agentic/.tools/kit/<commit>/bin/agent-kit.mjs upgrade --root /your/Agentic` or rerun `bash install.sh`; `--reconfigure keys` says so when the installed kit is too old. An agent can guide you through that command; type the key in your own terminal. Pasting it into agent chat exposes it to the agent session and transcript. The command shows `set` or `not set`, asks before replacement or removal, and changes only this key and the receipt's key-set flag. Relay (`FMX_PAIRING_TOKEN`, `FMX_RELAY_URL`) and mail (`FM_MAIL_*`) are advanced Firstmate facilities that the kit does not set up. Claude, Codex and GitHub credentials remain in their vendor sign-in flows, never in this `.env`.

### Starter dispatch rules and Jev

Entering the key, at question 10 or with `--reconfigure keys`, is the only step. Once the key is set, the kit also writes starter worker routing to `<root>/firstmate/config/crew-dispatch.json`, which is what Jev chooses from. Firstmate's typed resolver (`bin/fm-dispatch-resolve.sh`) needs the key and at least one rule there. Without rules it never asks Jev.

- **Which rules.** The rules follow Firstmate's own strategy template for your mode (`lean`, `balanced` or `full`). They are read from the pinned home's `bin/strategies/<mode>.json` and narrowed to your agent CLIs exactly as `bin/fm-strategy.sh` renders them: four requested-worker rules, then light, standard and hard tiers. With `skip` for every plan the template rules are byte-identical to Firstmate's; the kit's `check` and `research` rules follow them.
- **Plans.** Firstmate owns the plan profiles. Its `bin/strategies/plans.json` and the "Token strategies" table in its `docs/configuration.md` give, for each plan and mode, the coordinator, the light, standard and hard routes, requested workers, validation, second mates and floors; `fm-strategy.sh --plans` renders them. The kit passes the plan names and does not restate the profiles.
  - Since the `a6bc1877` pin, every light, standard and hard tier in balanced and lean is a quota ladder: a provider's routes are listed from stronger to cheaper and the rule declares `select: "ladder"`. The stronger route applies while at least its step-down floor of that provider's `all_models` quota remains, so a falling week moves the tier to the cheaper route instead of using the quota up.
  - Below the last floor a light or standard tier leaves the provider for the other one, or escalates when the home has only one. Hard work steps down only in effort, its last route is never floored, and validation stays at high effort.
  - Balanced and lean are cheaper on the large plans than in `pilot-9`. For example, Claude Max balanced now routes light work to Haiku 5.5 and standard work to Sonnet 5.5, each stepping from medium to low effort.
  - Codex Plus and Pro now get floors like the Claude subscriptions; API keys still get none.
  - Coordinator, validation and second-mate settings are printed by `fm-strategy.sh` for you to apply by hand. The kit never edits launchers or no-mistakes settings.
  - `manifests/plan-models.json` keeps the plan ids, labels, default mode and `full` warnings for questions 2a to 2c. It also keeps single-route profiles for the bridge below, unchanged through `pilot-16`, because a Firstmate without `--plans` cannot read a ladder. On the bridge, Enterprise/Edu routes GPT-6 Sol where other Codex plans use GPT-6.1 Sol.
- **Who writes them.** Firstmate has documented `--plans` in `bin/fm-strategy.sh --help` since `e823c61f`, and the `a6bc1877` pin added the ladders. So setup, and an upgrade once your home reaches that pin, runs `fm-strategy.sh set <mode> --providers <set> --plans claude=<plan>,codex=<plan> --yes` (plans you skipped are left out). Firstmate then renders `config/crew-dispatch.json`, `config/secondmate-harness`, `config/strategy` and `config/fresh-start.json` from its own templates. The key is never passed to it. Your answers decide the mode: the kit never chooses `autonomy=full` for you. For an older Firstmate without `--plans` the kit keeps a bridge that writes only `config/crew-dispatch.json`, and only once the key is set.
- **The owner's two extra tiers.** After Firstmate's rules the kit adds `check` (the rendered light route at low effort, for quick checks that change nothing) and `research` (the rendered hard route, for open-ended investigation). They carry no `strategy` key, so `fm-strategy.sh set` keeps them on every re-render. They follow the plans already fitted and add no new model or spend. When the source tier is a ladder, both keep its `select: "ladder"`, and `check` collapses each provider's routes that low effort makes identical into one route with the tier's last (plan) floor, because Firstmate's resolver refuses a whole rules file whose rule repeats a harness, model and effort. When the kit re-selects a strategy it recorded as unchanged (upgrade, or a plan or mode change on rerun), it refreshes these two rules from the new render; a rule whose wording you changed stays yours.
- **Every install, key or not.** With a Firstmate that takes `--plans`, the strategy is selected at every install, as on the owner's setup. Without the key, Firstmate routes with these rules in its normal dispatch; with it, Jev picks among them.
- **Never overwritten.** The kit writes or selects only when there is no `crew-dispatch.json` and no `config/strategy`. The receipt records `setup.dispatch`: template, agent CLIs, plan names and a SHA-256 digest of the rules file, plus `via: fm-strategy` and the digest of `config/strategy` when Firstmate selected the strategy. Repair restores missing kit rules while the key is still set (a selection only when both files are gone). Upgrade, and a rerun after a plan change, refresh the rules only while they still match the recorded digests; for a selection the kit asks `fm-strategy.sh set --dry-run` first and leaves a matching home untouched. Once your Firstmate takes `--plans`, unchanged bridge rules are replaced by Firstmate's own render; edited ones are kept and the result names the `fm-strategy.sh` command that would switch them. Uninstall removes bridge rules only while unchanged and keeps a strategy Firstmate selected, since those files are Firstmate's configuration. Anything you or a strategy changed is left alone, and the kit stops tracking it.
- **Changing it later.** Ask Firstmate, run `bin/fm-strategy.sh set <full|balanced|lean>` in the Firstmate home, or edit `config/crew-dispatch.json` yourself. Removing the key with `--reconfigure keys` keeps the rules; Firstmate's normal intake still reads them.
- **Sign-in.** Jev routing gives a clear answer only when you are signed in to the agent CLI, so `quota-axi` can read its quota. Until then the resolver escalates, and Firstmate decides as it does without the key. Sign-ins stay in each vendor's own flow.

Doctor shows `jev: ready (key set, rules present)`, or `not ready: <reason>` as a warning, never the key. After merge, with your own key set, this live check prints nothing secret. It sends only the sample task text to typesafe.ai:

```sh
node ~/Agentic/.tools/kit/<commit>/bin/agent-kit.mjs doctor | grep ' jev:'
printf '# Task\nAdd a unit test for an existing date formatter.\n' > /tmp/jev-sample.md
(cd ~/Agentic/firstmate && bin/fm-dispatch-resolve.sh /tmp/jev-sample.md --project sample); rm -f /tmp/jev-sample.md
```

Expect `status: clear` and a `profile:` line from your rules. `escalate` with `unmeasured` means quota-axi cannot yet see your sign-in.

### Full-access Codex launch

> **Warning.** Full-access Codex launch: Codex workers that Firstmate starts can read and write anything your user account can, run any command without asking you first, and run hooks without the hook trust review. This matches the kit owner's own setup. Answer no to keep Codex's normal sandbox and approval prompts.

Setup asks this (question 2d) only when you choose Codex, shows the warning first, and defaults to yes, as on the owner's setup. Under `--yes` the default applies and the summary screen says `2d. Full-access Codex launch: ON` in plain words. With yes, the kit writes `<root>/.tools/bin/codex`, which runs the kit copy's `templates/shortcuts/codex_launch.py` in front of the pinned Codex CLI:
- **Firstmate's launches.** A launch with Firstmate's own bypass or hooks-off flags becomes `--sandbox danger-full-access --ask-for-approval never --enable hooks`.
- **Workers.** A worker launch (`FM_TASK_ID` set) also gets `--dangerously-bypass-hook-trust`. A coordinator keeps the hook trust review in the Codex UI.
- **Coordinator.** The `firstmate codex` launcher adds the same full-access flags.
- **Everything else** passes through unchanged.

It never edits Codex config or approves hook trust on disk. With no, Codex keeps its normal approvals. The answer is saved as `setup.answers.codexFullAccess`; change it with `bash install.sh --reconfigure` (or `--no-codex-full-access`). Doctor shows `codex full-access launch: on` or `off`, and uninstall removes the wrapper.

> **Warning.** Auto-approve OpenCode launch: the OpenCode captain runs every tool it asks for, including commands and file changes anywhere your user account can reach, without asking you first, unless an OpenCode permission rule denies that tool. Answer no to keep OpenCode's normal approval prompts.

When OpenCode is the coordinator, setup asks this (question 2e) after showing the warning, and defaults to yes, as question 2d does. With yes, `firstmate opencode` and its Control Tower tab use `opencode --standalone --auto` for a no-prompt posture and a session-scoped server; with no, they use `opencode --standalone` and OpenCode keeps its approval prompts. OpenCode still honors explicit deny policies. The answer is saved as `setup.answers.opencodeAuto`; change it with `bash install.sh --reconfigure` (or `--no-opencode-auto`). Doctor shows `opencode auto-approve launch: on` or `off`. The kit leaves OpenCode permissions, provider and model settings in your own config untouched.

### Kit launchers and commands

Setup step 4 renders these into `<root>/.tools` from the receipt. No owner path, name or data is in them.

| File | What it does | Written when |
| --- | --- | --- |
| `env.sh` | `AGENTIC_ROOT`, `FM_HOME`, `FM_BACKEND=herdr` and `TREEHOUSE_ROOT` for this setup | always |
| `bin/firstmate [claude\|codex\|opencode\|check]` | starts the chosen coordinator in a Herdr pane in the Firstmate home, only while Firstmate's session lock is free; `check` runs Firstmate's detect-only bootstrap | always |
| `bin/open-firstmate` | the key launcher below | always |
| `bin/fm-mate` | `agent-kit mate`: asks a name and a one-line scope, then runs Firstmate's own `fm-brief.sh --secondmate`, `fm-home-seed.sh` and `fm-spawn.sh --secondmate`; `fm-mate list`; `fm-mate retire <name>` runs `fm-teardown.sh`, which refuses while the mate holds unlanded work | always |
| `bin/fm-jev on\|off\|status` | `agent-kit jev`: off comments the `TYPESAFE_API_KEY` line out (the value stays in `.env`), on restores it, both push to live second mates; never prints the key | always |
| `bin/fm-help` | prints the home's `data/captain-help.md`; setup writes a starter page there only when the home has none, and never overwrites yours | always |
| `bin/zoe-fleet-open`, `bin/zoe-fleet-demo` | the tower launcher's own `open` and `demo` with the pinned Herdr | tower |
| `bin/zoe-fleet-autostart` | opens the Fleet tab once for the coordinator pane that just started, never taking it from a live coordinator; registered as a marker-owned SessionStart entry in the Firstmate home's `.claude/settings.local.json`, which the kit also lists in that home's `.git/info/exclude` | tower |
| `bin/claude` | the tower's Claude quota and status bridge (`claude-telemetry.py` from the pinned runtime) in front of your own Claude CLI | tower and Claude |
| `bin/codex` | the full-access launch above | Codex and full access on |
| `bin/zoe` | the pinned `zoe-fleet` build (the fork's `zoe`) for the session-graph plugin | tower |

The axi `SessionStart` hooks for `gh-axi` and `chrome-devtools-axi` now run through gates in `releases/<release>/hook-gates/`, which do nothing outside your Firstmate home (the owner's `ambient-*` hooks). The tower launcher config also records `ZOE_TELEMETRY_DIR=<fleet state>/telemetry`.

### Keyboard shortcuts (open-firstmate)

`<root>/.tools/bin/open-firstmate` runs the kit copy's `templates/shortcuts/open_firstmate.py` with python3 and paths from the receipt. Run it from a Herdr pane, or press Ctrl+B, release, then the key:

| Key | Command | Bound when |
| --- | --- | --- |
| F (`prefix+f`) | `open-firstmate claude`: the Claude coordinator | you chose Claude |
| Shift+F (`prefix+shift+f`) | `open-firstmate codex`: the Codex coordinator | you chose Codex |
| Shift+O (`prefix+shift+o`) | `open-firstmate opencode`: the OpenCode coordinator | you chose OpenCode as captain |
| Shift+M (`prefix+shift+m`) | `open-firstmate mates`: `fm-mate` in the Mates tab, to create a second mate | always |
| Shift+C (`prefix+shift+c`) | the Zoetrope session graph in its own tab | the kit registered the session-graph plugin |
| M (`prefix+m`) | the Herdr plugin manager | the kit registered it |
| Shift+Z (`prefix+shift+z`) | the session graph over the focused pane (the plugin's own `setup-keys` writes this one) | the kit registered the session-graph plugin |

`claude`, `codex` and `mates` focus their tab in a `Control Tower` workspace, creating the workspace or the tab when missing. When the tab is an idle shell they run `firstmate <cli>` or `fm-mate` there; a tab already running something is only focused, never typed into.

The keys live in one block in your Herdr config (`$HERDR_CONFIG_PATH`, else `${XDG_CONFIG_HOME:-~/.config}/herdr/config.toml`), between `# >>> agent-kit keys` and `# <<< agent-kit keys` lines.
- **Your keys win.** A key you already bound anywhere else in that file is skipped and named in the plan, the summary and the result.
- **No Herdr defaults are replaced.** None of the kit keys is a Herdr 0.9.3 default. The plan and summary would name any Herdr default a kit key replaced.
- **Safe writes.** The file is backed up under `<root>/.tools/backups/shortcuts/` before each write and checked with the pinned `herdr config check`. If the check fails, the backup is put back.
- **No reload.** The kit never reloads Herdr; press Ctrl+B, then Shift+R, or restart Herdr.
- **Tracked by digest.** The receipt records every launcher and block digest in `setup.shortcuts`.
  - A rerun or `upgrade` refreshes an unchanged block. A block you edited is left alone and no longer tracked. A block you removed stays removed until `repair` restores it.
  - `repair` also replaces a changed launcher, backing it up first.
  - `uninstall` removes the launchers and the block only while unchanged and leaves the rest of the file. It removes the file too when the kit created it and nothing else is in it.

All of this follows question 5: `--no-global-hooks` leaves the Herdr config, the launchers and the plugins alone. The launchers need python3 3.9 or newer, a required prerequisite on every platform.

### Herdr plugins and layout

The kit registers three Herdr plugins as local entries in `${XDG_CONFIG_HOME:-~/.config}/herdr/plugins.json`, where Herdr links local plugins:
- **The Zoetrope session graph** (`furkankly.zoetrope`): `herdr-plugin/` from pikenguyen227/zoetrope at `b1736f30`. Its keys come from its own `setup-keys`.
- **The tower's Fleet plugin** (`pikenguyen227.zoetrope-fleet`): from the pinned runtime.
- **The plugin manager** (`ray.plugin-manager`): speardragon/herdr-plugin-manager 0.5.0 at `e4fef269`, MIT.

The rules for those entries:
- **Herdr must be stopped.** Herdr owns that file while it runs, so the kit registers them only while Herdr is stopped. Otherwise it says to stop Herdr and rerun.
- **Your entries win.** An entry you already have for the same plugin is never replaced. The file is backed up before each write.
- **Lifecycle.** Uninstall removes only the kit's entries while unchanged, after the session graph's own `remove-keys`.
- **Finding zoe.** The session graph runs `zoe`, which the kit provides as `<root>/.tools/bin/zoe`. The plugin finds it on PATH, and its fallback looks only in Homebrew and Cargo locations. So start Herdr from a terminal whose PATH has `<root>/.tools/bin` first, as the setup next steps say.

Question 5a adds the owner's Herdr look as one block between `# >>> agent-kit layout` and `# <<< agent-kit layout`:
- **What it sets:** onboarding off, new panes in your root folder, and the gruvbox theme with its sidebar, tab bar, border, toast and graphics settings.
- **Where it goes:** after your own top-level settings and before your first table.
- **Your settings win.** A section you already set is left out and named.
- **Safe writes and lifecycle.** It is backed up and checked like the keys block, and uninstall removes it.

### Claude plugins

When you choose Claude, the kit installs the owner's Claude Code plugins with your own `claude` CLI at user scope:
- **Pinned marketplaces.** Each comes from its own marketplace, added with `claude plugin marketplace add owner/repo#<commit>`. Nothing is vendored in the kit, and the commit is the content digest.
- **Your plugins win.** A marketplace or plugin you already have is left as yours. Upgrade first compares a legacy kit-owned marketplace with the pin in the retained prior kit manifest; if that manifest is missing or the installed revision is unreadable, it leaves the marketplace untouched. Repair, upgrade, uninstall and rollback mutate a recorded marketplace only while its installed revision matches the recorded kit revision. Before refresh, the receipt saves the previous revision. Doctor checks kit-owned marketplaces and warns about a mismatch.
- **Account sign-in.** Plugins that connect to an account are installed only; you sign in through each plugin's own flow, and the kit never writes a token or MCP credential.
- **Pinned MCP packages.** MCP servers that run an npm package run a pinned version: `chrome-devtools-mcp@1.11.0` upstream, and `@playwright/mcp@0.0.83` through the kit's edit of the playwright plugin's `.mcp.json` (upstream says `@latest`). The edit applies only while that file matches the pinned original by SHA-256; repair restores it, upgrade refreshes it, and uninstall removes it with the plugin. `manifests/claude-plugins.json` records each version and its npm registry integrity. Some MCP servers connect to vendor services at run time (see the table).

| Plugin | Source and pin | Licence | Runs at run time |
| --- | --- | --- | --- |
| `codex@openai-codex` | openai/codex-plugin-cc `db52e28f` | Apache-2.0 | its SessionEnd timeout goes from 5 to 3 seconds, only while `hooks/hooks.json` matches the pinned file |
| `cc-gemini-plugin` | thepushkarp/cc-gemini-plugin `dd745eab` | MIT, stated in its README (no LICENSE file) | |
| `figma-cli@amelie-pierce` (Claude marketplace pin, with Figma) | amelie-pierce/figma-cli `1d58618` | MIT | |
| From `claude-plugins-official` at `41f619d6` (Apache-2.0): `code-review`, `code-simplifier`, `commit-commands`, `frontend-design`, `security-guidance`, `skill-creator`, `typescript-lsp`, `rust-analyzer-lsp` | that marketplace | Apache-2.0 | |
| `atlassian` | atlassian/atlassian-mcp-server `b74220d4`, via the official marketplace | Apache-2.0 | Atlassian-hosted MCP; sign in yourself |
| `chrome-devtools-mcp` | ChromeDevTools/chrome-devtools-mcp `a878bcad` | Apache-2.0 | `npx chrome-devtools-mcp@1.11.0`, pinned upstream (registry integrity `sha512-CytJ/5tn…` recorded) |
| `context7` | the official marketplace | Apache-2.0 | Context7-hosted MCP |
| `data-engineering` | astronomer/agents `486ee63d` | Apache-2.0 | uv/uvx fetch Python packages |
| `figma` | figma/mcp-server-guide `f2789420` | no licence file; installed by reference from the official marketplace, nothing redistributed | Figma-hosted MCP; sign in yourself |
| `playwright` | the official marketplace | Apache-2.0 | `npx @playwright/mcp@0.0.83`, pinned by the kit's edit of its `.mcp.json` (upstream `@latest`; registry integrity `sha512-oNcl+Ae2…` recorded) |
| `superpowers` | obra/superpowers `bb92a777` | MIT | |

Excluded by the owner: git-ai (and its Codex hook), claude-mem, tode, and the terminal-browser app and skill.

### Summary screen

Before anything is written, the summary shows every answer, the derived paths, the exact files outside the root that will change, and what will be installed:

```text
Agent Kit setup summary. Nothing has been written yet.
Answers:
  1. Root folder: /Users/you/Agentic
  2. Agent CLIs: codex (plan: codex not-sure)
  3. Figma support: on
  ...
  9. Update channel: releases
  10. Optional TYPESAFE_API_KEY: not set (Firstmate home .env; without it Jev routing is off and normal dispatch rules apply)
      ...
      Starter dispatch rules: will select Firstmate's lean strategy for codex with bin/fm-strategy.sh --plans
Derived paths:
  Firstmate home: /Users/you/Agentic/firstmate
  Kit install root: /Users/you/Agentic/.tools (private receipt /Users/you/Agentic/.tools/receipt.json)
  Kit source: /Users/you/Agentic/.tools/kit/<commit> at <commit>
  Treehouse pool: /Users/you/Agentic/.treehouse through the kit wrapper /Users/you/Agentic/.tools/bin/treehouse
  Tower state: /Users/you/Agentic/.zoe-fleet
Files outside the root that will be touched:
  /Users/you/.claude/settings.json: add agent-kit:gh-axi, ... (an existing file or link is backed up first)
  ...
  /Users/you/.config/herdr/config.toml: agent-kit keys block (prefix+shift+f open-firstmate codex, prefix+shift+m open-firstmate mates, prefix+shift+c furkankly.zoetrope.open-tab, prefix+m ray.plugin-manager.open; keys you already bound are skipped; backed up first; uninstall removes the block)
  /Users/you/.config/zoe-fleet/config: tower launcher config, private 0600 (the launcher has no config override, so it stays in this XDG location)
Will install (pinned and verified; nothing is downloaded until you say yes):
  - Firstmate <pinned-commit>... -> /Users/you/Agentic/firstmate
  ...
Person-installed prerequisites (checked, never installed):
  ...
Write these changes now (y/n) [n]:
```

### Saved answers

Answers are recorded in the private receipt (`<root>/.tools/receipt.json`, mode 0600) with the derived paths and the kit commit. The receipt's `setup.keys.TYPESAFE_API_KEY` is only a set/not-set boolean; secrets are never recorded. A rerun asks the root folder, then reuses the saved answers and asks only questions added since. `--reconfigure` asks everything again. A saved git name and email is applied again only while git's global value is unset or still matches it; if you changed it since, the question is asked again, and `--yes` keeps your current value and says so in the summary. `doctor` and `upgrade` read the same answers, so the agent CLIs, Figma, tower and hooks choices carry over.

### Resume after a failed install

Setup records each of its eight steps in the receipt: kit source, tools, Treehouse wrapper, the `open-firstmate` launcher and Herdr keys, git identity, starter second mate, sign-ins and doctor. Rerunning the installer prints, for example:

```text
Resuming from step 2 of 8 (pinned tools, Firstmate home, tower and global hooks).
  1. kit source at its pinned commit: complete (...)
  2. pinned tools, Firstmate home, tower and global hooks: failed (download failed: HTTP 503)
  3. Treehouse wrapper for the pool under the root: not started
  ...
Completed steps are re-verified against the receipt; only failed or missing steps are redone.
```

Completed steps are re-verified rather than redone. Tool phases check their owned digests, the kit copy checks its commit, the wrapper checks its digest, and the git identity checks its values. Verified artifacts are not downloaded again. A tools step that ends partial (for example, a Linux tower build without Rust) is retried on the next run. Use `repair` for a damaged completed release and `upgrade` for a newer reviewed release.

### Channels and the pinned commit

`releases` (the default) uses the newest commit on `main` that changed `manifests/pilot-skeleton.json`, because the owner approves a release by merging the PR that changes the manifest. `main` uses the current `main` commit. `--commit <sha>` uses one exact commit; it must be on `main`. Each choice resolves to a full SHA before anything is fetched. The installer asks the root folder first, before it resolves the commit, so a rerun without `--channel` uses the channel saved in that root's receipt. An explicit `--channel` wins, and the summary notes when it differs from the saved answer. Kit releases rely on squash merges to `main`: the release resolver takes the newest commit that changed the manifest, so a non-squash merge would resolve to the PR-side manifest commit and the resolver would need to be revisited. The kit copy is kept at `<root>/.tools/kit/<commit>`, and the commit is recorded in the receipt. A rerun with a different kit release than the receipt records stops and points to `agent-kit upgrade`.

### Starter second mate

When you ask for one, setup fills the inert starter charter (`templates/secondmate/charter.md`) with your one-line scope. It then runs Firstmate's own scaffold and seed commands in your new home: `FM_SECONDMATE_CHARTER=... FM_SECONDMATE_SCOPE=... bin/fm-brief.sh <name> --secondmate --no-projects`, then `bin/fm-home-seed.sh <name> <root>/secondmates/<name> --no-projects`. It never launches the mate. Run `bin/fm-spawn.sh <name> --secondmate` yourself when you are ready.

### Advanced flags

| Flag | Effect |
| --- | --- |
| `--dry-run` | ask, check and print the summary; write nothing |
| `--yes` | unattended; no questions |
| `--reconfigure` | ask every question again |
| `--reconfigure keys` (install.sh) | run only the installed key-update command, without a fresh kit fetch; with `--dry-run` it shows only `set` or `not set` and writes nothing |
| `--allow-existing-root` | accept a root that holds other files or another Firstmate home, after you checked it |
| `--install-root <dir>`, `--firstmate-home <dir>` | override one derived path; each is checked against `--root` (it cannot be the root itself, overlap `.treehouse` or `.zoe-fleet`, or contain the other) and against the paths recorded in the receipt |
| `--commit <sha>` | use this reviewed commit (install.sh and install.ps1) |
| `--kit-dir <checkout>` | use a local clean kit checkout instead of fetching (kit development and CI) |
| `--distro <name>` | Windows: hand off to this WSL distribution instead of the default |

## Read-only commands

Use Node.js 24.15.0 or newer. The CLI itself has no runtime dependencies.

```sh
node bin/agent-kit.mjs check
node bin/agent-kit.mjs plan --harness codex --with-figma
node bin/agent-kit.mjs install --dry-run --install-root /your/new/kit-root --firstmate-home /your/new/firstmate
```

`install --dry-run` is exactly `plan`: it makes no changes. `check` and `plan` only inspect and print. They do not probe authentication, run Firstmate bootstrap, or invoke Herdr lifecycle commands. `--json` is available for all commands. `check` is still the initial read-only presence check, not an installed-state doctor for an arbitrary custom root. Linux checks report distro, libc, WSL2, required commands, shell, writable root, PATH conflicts, and a terminal emulator and browser found on PATH (`google-chrome`, `google-chrome-stable`, `chromium`, `chromium-browser` or `firefox`). A missing browser is a warning because chrome-devtools-axi and Lavish need one; a missing terminal emulator is unknown because a TTY or SSH session also works. Under WSL2 both are reported unknown: they are on the Windows side and not checked from Linux. Nothing is launched. On every platform, terminal and browser results are advisories: `check` and `plan` list them separately (`advisories` in `--json`) and they do not count toward the gap count or exit code, so a WSL2 or headless SSH host can report ready when every required item passes. Windows checks are described under [Windows personal devices](#windows-personal-devices).

## Shell profile PATH block

The kit now offers one marked PATH block in your zsh or bash profile, on by default. The install summary previews its exact text before applying it. If Herdr was already running, follow the installer's restart steps before starting Firstmate; the installer does not stop Herdr. For the block, skip option, doctor results, repair and uninstall behavior, see the [Mac and Linux guide](docs/user-guide.md#a24-the-questions) or [Ubuntu guide](docs/user-guide.md#b28-the-questions).

## Doctor

After an install, run `node <root>/.tools/kit/<commit>/bin/agent-kit.mjs doctor`. Run from the kit copy that setup placed, doctor finds its own receipt. From any other checkout, pass `--root <root>` or `--install-root /your/kit-root` (add `--json` for machine-readable results). Doctor reads the kit receipt and owned paths, checks the pinned Firstmate commit and tracked files, kit file digests, launcher and receipt permissions, hook ownership markers, required platform prerequisites, Node floor, and whether another executable shadows a kit binary on PATH. It resolves PATH entries by file path and never runs them. Each component reports installed, verified digest, configured, authenticated, and live-tested states. The `jev` row reports whether typed dispatch is ready (key line set, well-formed rules, resolver tools on PATH); it is a warning when not ready and shows only set / not set for the key. Authentication and live testing remain **unknown**: doctor does not inspect sign-in stores, start services, or probe a live fleet. A failed check exits nonzero. This command changes no files.

## Repair, upgrade and uninstall

Run these from the kit copy at `<root>/.tools/kit/<commit>`; it finds the receipt. From another checkout, pass `--root <root>` or `--install-root <root>/.tools`. Each prints its plan before any installed file changes. In a terminal, answer `y` to apply; `--yes` applies after printing the same plan without a prompt. Without a terminal or `--yes`, only the plan is printed. Each refuses to apply while kit-installed Herdr, the no-mistakes daemon or the tower is running and names the step to stop it: first finish or stop running agents and validation runs, because stopping Herdr or the daemon ends them; then run `herdr server stop` for Herdr, run `no-mistakes daemon stop` for the daemon, and close the Fleet pane in the Herdr Team tab (`herdr pane close <pane-id>`) for the tower, whose launcher has no stop command. The kit never runs these steps itself and never starts, stops or restarts them.

```sh
node bin/agent-kit.mjs repair --root /your/Agentic
node bin/agent-kit.mjs upgrade --root /your/Agentic
node bin/agent-kit.mjs uninstall --root /your/Agentic
```

`repair` (alias `reinstall`) re-verifies the receipt's current release and re-downloads its selected kit artifacts into that release. It privately backs up changed owned files before replacing them, refreshes the pinned kit copy, Treehouse wrapper, kit-tagged hooks and skill links, and kit-written tower config. A locally changed Firstmate home is reported and left in place, including its data, state, config and projects. The kit does not change unmarked hooks or personal settings.

`upgrade` (alias `update`, with the same flags) uses the receipt's saved `releases` or reviewed `main` channel. It asks your signed-in GitHub CLI for the newest owner-merged commit on that channel, fetches that exact kit commit (including `install.sh` and `install.ps1`), compares tool versions, tower release, Firstmate pin and new setup questions, reuses saved answers and asks only the new questions. It stages and verifies a versioned release before activation. On a failed step it restores the prior receipt, active kit files and global registration; the prior release remains available. **Data and state migrations are not rolled back.** A changed Firstmate pin must first reach the reviewed commit through Firstmate's guarded `/updatefirstmate` path. The kit never forces that checkout. While the Firstmate home has uncommitted changes to tracked files, is on neither the current nor the new pinned Firstmate commit, or has an `origin` other than the approved upstream (or unreadable Git state), `upgrade` and `update` refuse before changing anything and say which case applies: save and discard the changes, return the home to the pinned commit (Firstmate updates go through `/updatefirstmate`), or set `origin` back to the approved upstream, then rerun. The kit never resets the home itself. The `releases` channel is the newest `main` commit touching `manifests/pilot-skeleton.json`; that rule relies on squash merges.

The `macos-pilot-6` manifest re-pins Firstmate to `976c3ba730b9dafefc159b12a97a084c8c633e8f`; every other pin and digest is unchanged from `macos-pilot-5`. An install made with `macos-pilot-5` moves to it with `upgrade`: the plan prints `Firstmate pin: run /updatefirstmate in the Firstmate home before applying`, and applying refuses with `Firstmate pin changed; run /updatefirstmate from <home>, then rerun agent-kit upgrade` until the home has reached the new commit through `/updatefirstmate`. The rerun then prints `Firstmate pin: guarded update already verified` and records the new pin without changing the home. The `macos-pilot-4` manifest re-pins the Zoe fleet tower and its runtime to `fleet-v0.2.0-fc45c4d9ea1d`; every other pin and digest is unchanged from `macos-pilot-3`, which had the same kit-installed pins as `macos-pilot-2` and `macos-pilot-1`. An install made with `macos-pilot-3` moves to it with `update`, which stages the new tower binary and runtime under the new release directory, leaves the previous release in place and rewrites the kit-owned launcher config to name the new paths. The `macos-pilot-2` release directory let a receipt-recorded older Linux tower build be staged from the reviewed source commit, retaining the older build for rollback. `macos-pilot-3` marks the first reviewed release that carries the single installer, so an install made with `macos-pilot-2` moves to it with `update`.

`pilot-7` changes the release label from `macos-pilot-6`, the Codex CLI pin and lock, and the Claude Code minimum (below). The shorter label does not change the upgrade path for an existing `macos-pilot-6` install. The new user-level writes are the optional Firstmate-home `.env` assignment, the receipt's boolean `setup.keys.TYPESAFE_API_KEY` flag, the starter `<root>/firstmate/config/crew-dispatch.json` once the key is set, the receipt's `setup.dispatch` record, and the saved plan names and routing mode in `setup.answers.plans` and `setup.answers.dispatchMode`. `manifests/plan-models.json` is the new owner-approved plan-to-model table. The Codex CLI pin moves from 0.155.1 to 0.164.0 (GPT-6.1 Terra needs 0.159.0 or later), with a regenerated lock. The Claude Code minimum moves from 2.0.0 to 2.1.293, which Haiku 5.5 needs. The key-update command changes the key, the flag and, when it sets the key, the starter rules. Uninstall removes `.env` only with explicit typed confirmation and removes the starter rules only while unchanged.

**A pilot-18 install moving to pilot-19.** Follow the [macOS](docs/user-guide.md#a63-upgrade-update) or [Windows (WSL2)](docs/user-guide.md#b63-upgrade-update) upgrade steps in the user guide. The Firstmate pin changes from `d6257ae1` to `b69fcebc`, which removes the local-only bot's support and files from Firstmate, so the upgrade asks you to run `/updatefirstmate` in the Firstmate home before applying, exactly as for the `pilot-11` -> `pilot-12` move. See [Pins and approval](#pins-and-approval) for the release change.

**A pilot-17 install moving to pilot-18.** Follow the [macOS](docs/user-guide.md#a63-upgrade-update) or [Windows (WSL2)](docs/user-guide.md#b63-upgrade-update) upgrade steps in the user guide. This release changes only the kit's own `firstmate` launcher, which no longer clears an unused environment variable, and needs no `/updatefirstmate`. See [Pins and approval](#pins-and-approval) for the release change.

**A pilot-16 install moving to pilot-17.** Follow the [macOS](docs/user-guide.md#a63-upgrade-update) or [Windows (WSL2)](docs/user-guide.md#b63-upgrade-update) upgrade steps in the user guide. See [Pins and approval](#pins-and-approval) for the release change.

**A pilot-15 install moving to pilot-16.** Follow the [macOS](docs/user-guide.md#a63-upgrade-update) or [Windows (WSL2)](docs/user-guide.md#b63-upgrade-update) upgrade steps in the user guide. See [Pins and approval](#pins-and-approval) for the release change.

**A pilot-14 install moving to pilot-15.** Follow the [macOS](docs/user-guide.md#a63-upgrade-update) or [Windows (WSL2)](docs/user-guide.md#b63-upgrade-update) upgrade steps in the user guide. See [Pins and approval](#pins-and-approval) for the release change.

**A pilot-13 install moving to pilot-14.** Follow the [macOS](docs/user-guide.md#a63-upgrade-update) or [Windows (WSL2)](docs/user-guide.md#b63-upgrade-update) upgrade steps in the user guide. See [Pins and approval](#pins-and-approval) for the release change.

**A pilot-12 install moving to pilot-13.** Follow the [macOS](docs/user-guide.md#a63-upgrade-update) or [Windows (WSL2)](docs/user-guide.md#b63-upgrade-update) upgrade steps in the user guide. The release change is summarized under [Pins and approval](#pins-and-approval).

**A pilot-11 install moving to pilot-12.** The Firstmate pin changes from `622311a5` to `21b21582`, which adds a ship-branch naming fix. The Zoe tower and runtime pins stay as in `pilot-11`. Run `upgrade` when the owner asks. The plan shows `Release: pilot-11 -> pilot-12`, the `- firstmate: 622311a5… -> 21b21582…` line and `Firstmate pin: run /updatefirstmate in the Firstmate home before applying`. Applying refuses until you run `/updatefirstmate` in that home. Then rerun upgrade: it reports `Firstmate pin: guarded update already verified` and stages `releases/pilot-12` beside `releases/pilot-11`. If the kit detects a profile change before replacing its PATH block, it leaves your edit untouched and tells you to rerun.

**A pilot-10 install moving to pilot-11.** The Firstmate pin changes from `a6bc1877` to `622311a5`, and the Zoe tower and runtime move to `fleet-v0.2.0-b1736f30d34e` (WSL2 tower: `fleet-v0.2.0-b1736f30d34e-linux`). Run `upgrade` when the owner asks. The plan shows `Release: pilot-10 -> pilot-11`, the changed pins and `Firstmate pin: run /updatefirstmate in the Firstmate home before applying`. Applying refuses until you run `/updatefirstmate` in that home. Then rerun upgrade: it reports `Firstmate pin: guarded update already verified` and stages `releases/pilot-11` beside `releases/pilot-10`. If you changed your strategy yourself, run `bin/fm-strategy.sh set <mode>` in the Firstmate home to pick up the current Codex models. The GPT-6.1 Sol workaround is no longer needed; Firstmate now uses GPT-6 Sol. The installer also writes a marked PATH block by default and tells you when an already running Herdr needs a restart.

**A pilot-9 install moving to pilot-10.** The Firstmate pin changes, `e823c61f` -> `a6bc1877`. Run `upgrade` from the kit copy. The plan prints `Release: pilot-9 -> pilot-10`, the `- firstmate: e823c61f… -> a6bc1877…` line and `Firstmate pin: run /updatefirstmate in the Firstmate home before applying`. Applying refuses with `Firstmate pin changed; run /updatefirstmate from <home>, then rerun agent-kit upgrade` and changes nothing until the home reaches `a6bc1877` through `/updatefirstmate`, which leaves the home's `config/` untouched. The rerun prints `Firstmate pin: guarded update already verified`, stages `releases/pilot-10` beside `releases/pilot-9` and records the new pin without changing the home. Then:
- if the strategy the kit selected is unchanged, upgrade asks `fm-strategy.sh set <mode> --providers <set> --plans … --dry-run`, then runs it with `--yes`, so Firstmate renders the new ladders, and refreshes the kit's `check` and `research` rules;
- a strategy you or Firstmate changed is left alone, and `bin/fm-strategy.sh set <mode>` in the home re-renders it;
- quiet mode now delivers on Claude and Codex through their own wake paths, so the pilot-9 guide's `/quiet off` workaround is no longer needed.

Balanced and lean request quiet mode while the captain is present. In quiet mode routine wakes are handled without a model turn, and captain-relevant events are batched for up to 90 seconds (180 under lean). An event that arrives while the coordinator is mid-turn is delivered at that turn's end; none is dropped.

**A pilot-8 install moving to pilot-9.** Run `upgrade` from the kit copy. The plan says Firstmate's pin changed: run `/updatefirstmate` in the Firstmate home first, then rerun `upgrade`. The new kit's update step then places everything this release adds:
- the kit launchers, the Herdr keys and layout blocks;
- the three Herdr plugins (stop Herdr first, or rerun once it is stopped);
- the Fleet autostart hook and the starter captain's guide;
- the axi hook gates, Firstmate's strategy through `fm-strategy.sh --plans`, figma-cli with Figma, and the Claude plugins with Claude.

Saved answers carry over. Upgrade asks only the new questions, 2d (full-access Codex launch) and 5a (Herdr layout); with `--yes` both take their defaults (on). Rerunning `bash install.sh` does the same.

One caveat for this hop only: pilot-8's own upgrade code calls the new kit's update without deferring these pieces, so they are placed before pilot-8's last checks. If one of those checks then fails, pilot-8 restores its receipt and deletes the new kit copy (`<root>/.tools/kit/<new commit>`). The launchers placed in that window (`codex`, `fm-mate`, `fm-jev`, `open-firstmate` and the other kit launchers) then point at that removed copy and do not work until you rerun `upgrade`, `repair` or `bash install.sh`, which renders them again. That rerun also adopts and records again every launcher, Herdr block, Herdr plugin entry, the zoe wrapper, the Fleet autostart entry and the captain's guide that is byte-identical to what the kit writes. A piece that differs is kept as yours. Claude plugins installed in that window count as yours, so uninstall leaves them. Upgrades run by pilot-9 and later place these pieces only after the upgrade can no longer roll back, and a failed upgrade restores each launcher and Herdr file to its previous bytes, still pointing at the previous kit copy, which it keeps.

`uninstall` removes kit-tagged hooks in `~/.claude/settings.json` and `~/.codex/hooks.json`, kit-owned skill links in `~/.claude/skills/` and `~/.agents/skills/`, an unchanged kit-written tower config, an unchanged Treehouse wrapper, unchanged kit launchers (`env.sh`, `firstmate`, `open-firstmate`, `fm-mate`, `fm-jev`, `fm-help`, the tower shims, `claude`, `codex` and `zoe`), the unchanged agent-kit Herdr keys and layout blocks, the kit's Herdr plugin entries (after the session graph's own `remove-keys`), the Fleet autostart entry and its exclude line, an unchanged starter captain's guide, the figma-cli skills figma-cli reports unchanged, the Claude plugins and marketplaces the kit added (with your `claude` CLI), and unchanged kit-written starter dispatch rules. A strategy Firstmate selected stays, as Firstmate's configuration. It restores Codex's `features.hooks` setting only when the kit enabled it. It moves kit programs, releases, npm prefixes and existing private backups out of `<root>/.tools` into `<root>/agent-kit-uninstall/backups/`, preserving changed or additional files privately, and writes `<root>/agent-kit-uninstall/uninstall.json`. A changed Treehouse wrapper is left for manual review. The root folder, Firstmate home, projects and tower fleet state remain. `--remove-firstmate-home` additionally asks you to type that home's exact path and refuses if it finds uncommitted or unpushed work, unsafe project contents or live second mates. This typed confirmation is required even with `--yes`.

Repair and upgrade keep the Firstmate home's `.env` unchanged. Uninstall also keeps it by default. `uninstall --remove-env` removes that file only after you type its exact path; `--remove-firstmate-home` includes `.env` in the confirmed home removal.

Repair and upgrade do not touch credentials. Uninstall keeps `.env` unless you request its removal. These commands do not sign anyone out, remove person-installed Node, git, GitHub CLI, Claude CLI or Xcode tools, or edit shell profiles beyond the kit's own PATH block, which uninstall removes if unchanged. On Windows, use `windows/agent-kit.ps1` with the command and `--root ~/Agentic`; it checks WSL2 and prints the handoff, and `--handoff` runs it inside the selected WSL2 distribution.

## Create your first second mate

`node bin/agent-kit.mjs secondmate-template --print` prints an inert charter with responsibility and scope placeholders and the exact local Firstmate scaffold, seed, and spawn commands. Review and fill the charter in your own Firstmate checkout. The example uses `--no-projects`; substitute your own registered projects when appropriate. The kit only prints this material: it never clones projects, selects an account pin, seeds a home, or launches a mate.

## The install command (advanced)

The guided setup above runs this command with the derived paths. You can also run it directly. Choose a new kit root and a Firstmate home path of your own, **outside** that root (for example `~/.agent-kit` and `~/firstmate`). The Firstmate home must be a new or empty directory. The installer refuses your home directory itself, system locations, a path inside an existing Firstmate home or git checkout, and an existing non-empty directory. The chosen path is recorded in the receipt, and a rerun with a different `--firstmate-home` is refused. Firstmate is staged in a hidden `.<name>.agent-kit-staging` sibling of that path so activation is an atomic rename; an interrupted stage is replaced on the next run.

```sh
node bin/agent-kit.mjs install --install-root /your/new/kit-root --firstmate-home /your/new/firstmate --harness codex
```

The default harness for this direct command is Claude; `--harness codex`, `--harness opencode`, or a comma-separated combination selects workers. `--captain opencode` makes OpenCode the Firstmate CLI; without it the captain is Claude when selected, then Codex, otherwise OpenCode. Figma remains optional with `--with-figma`. The installer requires macOS or glibc Linux on arm64 or x64 and Node 24.15.0 or newer. WSL2 uses the Linux installer inside its distro. It takes a tool's `wsl2-<arch>` artifact when the manifest has one (today only the Zoe fleet tower and its runtime) and its `linux-<arch>` artifact otherwise. Only a WSL2 kernel (`microsoft-standard-WSL2` in `/proc/version` or `/proc/sys/kernel/osrelease`) selects `wsl2-<arch>` entries; WSL environment variables alone still count as WSL2 for the Windows-side notes but use `linux-<arch>`, as standalone Linux does. Its browser and terminal are on the Windows side. WSL1 and musl Linux are refused until their complete binary sets are reviewed. It stages exact artifacts under `releases/<release>/staging`, checks SHA-256 before extraction or execution, and activates kit-owned paths by rename. A private `receipt.json` records completed phases, versions, artifact digests, and owned paths without credentials or project names. A narrow lock prevents concurrent installs. On rerun it checks owned file digests and skips matching phases; changed files and unknown existing destinations cause refusal. Integrity and ownership failures stop the whole install for every tool: any SHA-256 mismatch, an existing destination without a matching receipt, a changed kit-owned file, and a refused npm lock. Only a network failure while downloading a tower artifact (`zoe-fleet` or its fleet runtime) is reported as a partial tower result, like a failed tower build, and its partial download is removed so the other phases finish. The Firstmate home is verified by its pinned commit and git-tracked files only, so untracked or ignored files created by normal use (such as `.claude/settings.local.json`) do not block a rerun. A changed tracked Firstmate file is reported as a conflict for that phase, left untouched, and the other phases continue. An interrupted phase can resume from a verified staged artifact or a pending receipt.

The manifest pins the approved `pikenguyen227/firstmate` and `pikenguyen227/zoetrope` commits. Firstmate and the standalone Linux tower fallback use SHA-256 hashes computed from their pinned GitHub source archives; the macOS and WSL2 towers use release assets. Firstmate is checked out at the pinned commit into the new home, on a local `main` branch. Firstmate takes the primary home's commit from its default branch when it seeds and syncs second mates (`bin/fm-ff-lib.sh`). The installer creates empty private `data/`, `state/`, `config/`, and `projects/` directories; it never imports an existing home or runs `fm-bootstrap.sh`. Repository-owned Claude/Codex hooks and relative skills stay with that checkout.

**Global hooks and skills.** `plan` and `install --dry-run` show the exact kit-owned operations for each global file and skill path. During `install`, the hooks phase prints that preview before applying it. Four pinned AXI packages and Herdr register `SessionStart` hooks in `~/.claude/settings.json` and `~/.codex/hooks.json`; the OpenCode choice adds one receipt-owned OpenCode 2 plugin under `${XDG_CONFIG_HOME:-~/.config}/opencode/plugins/` for the same ambient helpers and Herdr agent state. All five pinned AXI packages link their published skills into `~/.claude/skills/` and `~/.agents/skills/`. Herdr's pinned binary generates its Claude and Codex scripts inside a disposable HOME; the kit verifies their hashes. The phase enables `[features] hooks = true` in `~/.codex/config.toml`. Existing unmarked hooks and other settings remain present, and an existing skill or OpenCode plugin with another owner causes refusal. Edited files are backed up privately under the kit root, written atomically, and recorded in the receipt. [Registration evidence and details](docs/global-hooks.md) list the upstream sources.

Codex asks each person to review new or changed hooks through `/hooks`; the kit does not pre-accept them. `no-mistakes init` installs its user-level skill when that person initializes their repository. Firstmate's own hooks and skills remain in its source checkout and are not registered globally.

**Zoe fleet tower.** The tower is pinned to the Zoetrope pre-release `fleet-v0.2.0-b1736f30d34e` (commit `b1736f30d34e0ace87eb871b3d6fd1cc79f17c84`). On macOS the installer uses its verified release archives and does not build from source. The arm64 or x64 `zoe-fleet` binary goes into the kit `bin/`. The fleet runtime archive is unpacked into `releases/<release>/zoe-fleet-runtime/` with the same staging, SHA-256, receipt and rerun rules as other artifacts. Its extractor accepts only regular files and directories. The runtime's own `bin/zoe-fleet-tower setup` is then run with `--home <your Firstmate home> --bin <kit zoe-fleet> --state <fresh state>`, plus `--no-mistakes <kit no-mistakes>` when that phase is installed. It writes the config into kit staging. The kit checks that the config names only those paths, then installs it atomically at `${XDG_CONFIG_HOME:-~/.config}/zoe-fleet/config` (mode 0600). The fleet state directory is the launcher's per-home default, `${XDG_STATE_HOME:-~/.local/state}/zoe-fleet/<first 12 hex of SHA-256 of the Firstmate home path>`, and it must be new or empty. An existing config the kit did not write, a changed kit-owned config, or non-empty state is reported as a conflict and left unchanged. A matching rerun is skipped. A kit root installed with the earlier source pin gets the release binary on rerun, and its old `zoetrope/` build directory is left in place. If setup or the config check fails before the receipt records the config, a state directory this run created and that holds only empty directories is removed, so a rerun is not blocked; a pre-existing or used state directory is never removed. `plan` shows the config and state paths, using the real path of the Firstmate home's nearest existing parent as install does. The installer never runs `doctor` or `open` and never launches the tower; the result prints the launcher path for you to run yourself. Setup step 4 registers the runtime's `fleet-plugin` in Herdr's `plugins.json` while Herdr is stopped ([Herdr plugins](#herdr-plugins-and-layout)), and the launcher's own `open` still links it when you run it. The tower then reports `installed from verified release; hands-on acceptance pending (Zoetrope Phase B)`. This is not full parity, so the install stays partial until the maintainers' hands-on acceptance passes.

**Zoe fleet tower on WSL2.** Inside WSL2 the tower installs the same way as on macOS, from the `fleet-v0.2.0-b1736f30d34e-linux` release (`zoe-fleet` for `aarch64-unknown-linux-gnu` or `x86_64-unknown-linux-gnu`) and the same fleet runtime archive, with the same launcher `setup`, config check, state rules and result: `installed from verified release; hands-on acceptance pending (Zoetrope Phase B)`, so the install stays partial. Run the printed launcher's `doctor`, then `open` from a Herdr pane in your WSL shell yourself. Before activation the extracted `zoe-fleet` must be a Linux ELF executable for this machine's architecture (x64 or arm64); anything else, such as a mis-pinned macOS or wrong-architecture asset, is refused and never activated. Those binaries need glibc 2.35 or newer (Ubuntu 22.04 or newer). `check` and `plan` report an older or unreadable glibc as a failure, and `install` refuses the tower before downloading it (`refused: the WSL2 tower release needs Ubuntu 22.04 or newer ...`) and still completes the other phases. With the tower selected, WSL2 `check` and `plan` also list python3 3.9 or newer and `jq` as advisories (on Ubuntu, `sudo apt install python3 jq`), because the launcher's `doctor` and the Firstmate fleet snapshot need them; they do not block the install. Nothing has run on a real Windows PC yet: x64 and Arm64 both stay not hands-on confirmed until the first teammates run [docs/windows-pilot-check.md](docs/windows-pilot-check.md) on their own Windows PCs.

Standalone Linux has no tower release asset, so it keeps the previous behaviour: if Cargo and a compatible Rust toolchain are available, the installer runs `cargo build --locked --release --bin zoe` from the verified source archive at the same commit, with its own Cargo home and target directory. The fleet runtime is not pinned for standalone Linux, so no launcher is configured there, and a successful build reports the tower as `source build; no Linux tower release this round`. A missing toolchain or failed build is reported as partial. A standalone Linux kit root that already holds a tower built from the earlier source pin keeps that build: rerun reports the tower phase as a conflict (`older tower build present; an explicit update is needed (planned)`), leaves the build and its receipt entry unchanged, and still completes Firstmate, npm, hooks and the other tool phases.

Herdr 0.9.3, Treehouse 3.1.8, no-mistakes 1.106.1, ShellCheck 0.11.0, and actionlint 1.7.12 use upstream macOS and Linux release assets with published SHA-256 digests in the manifest. The axi tools and optional Codex CLI use committed npm lockfiles with registry integrity data, including Codex Linux arm64/x64 optional packages. `npm ci` runs in a kit-owned prefix with `--ignore-scripts`, an empty kit npm configuration, a kit cache, and the public registry. No global npm installation occurs. figma-cli comes from the pinned amelie-pierce/figma-cli commit through the committed `manifests/npm-figma` lock, whose only non-registry entry is that commit's codeload archive. Node, Git, GitHub CLI, Claude CLI and python3 are person-installed prerequisites: the kit checks their minimum versions and never installs them (see [Pins and approval](#pins-and-approval)). Other components without a verified adapter or artifact are reported as unverified and skipped. No floating `latest` pin or remote install script is used.

After installation, each person uses the printed vendor commands and documentation to sign in themselves. The kit does not run or capture logins and does not read or store their credentials; its only secret is the optional key in [Optional dispatch key](#optional-dispatch-key). A partial install is not a ready Control Tower.

The result prints kit and npm binary directories; add them to your own shell PATH if you want their commands available by name. The installer does not edit shell startup files or launch the fresh Firstmate home.

## Windows personal devices

On Windows the full stack runs inside WSL2 through the Linux installer above. `install.ps1` ([Install](#install)) is the usual entry; the commands below are the lower-level bootstrap it uses. There is no native Windows or Git Bash installation. The Windows side only checks readiness, prints the steps you run yourself, and hands off into your WSL2 distribution. It never enables Windows features, asks for administrator rights, restarts Windows, or installs Node.

From a normal (not administrator) PowerShell window in a git clone of this repository:

```powershell
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\windows\agent-kit.ps1 check
powershell -NoProfile -ExecutionPolicy RemoteSigned -File .\windows\agent-kit.ps1 install --install-root '~/.agent-kit' --firstmate-home '~/firstmate'
```

`-ExecutionPolicy RemoteSigned` applies only to that PowerShell process; it lets your local clone run and still blocks unsigned scripts marked as downloaded from the internet. `windows\agent-kit.ps1` prints what it will do, checks for Node.js at the `engines` floor in `package.json` and, if Node is missing or older, prints the [official download](https://nodejs.org/en/download) and `winget install --exact --id OpenJS.NodeJS.LTS` instead of installing it. It then runs `node bin\agent-kit.mjs` with your arguments (`check` when none are given). `-DryRun` is the bootstrap's no-change preview: it turns `install` into `install --dry-run` and refuses `--handoff`.

`check` and `plan` on Windows report the Windows version and build (WSL2 needs Windows 10 version 2004, build 19041, or Windows 11), the native architecture (x64 or Arm64; Node running under x64 emulation on an Arm64 PC still plans `wsl2-arm64`, which uses `linux-arm64` artifacts for tools without a WSL2 entry), and WSL state. They query the WSL service registration, then `wsl --status` and `wsl --list` (`--quiet` for names, `--running --quiet` for running ones, `--verbose` for each distribution's WSL version and the `*` default marker), decoding their UTF-16 or UTF-8 output. Localized headers and state words are never parsed, so the result is the same in any Windows display language. `wsl.exe` is not run at all when the WSL service is absent. `docker-desktop` distributions are ignored, and `--distro <name>` picks a distribution other than the default. Windows Terminal (`wt.exe`) and a Windows browser (Chrome passes; Edge or Firefox are reported unknown) are advisories, and a missing WSL adds a firmware virtualization hint. Each missing step is printed with the exact command:

| State | Command you run yourself |
| --- | --- |
| No WSL | `wsl --install -d Ubuntu` in an administrator PowerShell, then restart Windows and open Ubuntu once to create your Linux user |
| WSL2 platform missing | `wsl --install --no-distribution` in an administrator PowerShell, then restart Windows |
| WSL1 default | `wsl --set-default-version 2` |
| WSL1 distribution | `wsl --set-version <distro> 2` |
| No distribution | `wsl --install -d Ubuntu`, then open it once |
| Windows too old | Update through Settings > Windows Update |

`plan` lists the `linux-<arch>` artifacts and Linux-side paths that will be used inside WSL. Global hook and skill changes are previewed by the Linux installer inside WSL before it applies them.

**Handoff.** On Windows, `--install-root` and `--firstmate-home` are Linux paths inside WSL: absolute, or starting with `~/`, using letters, digits, `.`, `_`, `-` and `/`. Windows paths and `/mnt/...` drive mounts are refused so Windows and Linux files and credential stores stay separate. Quote `~` paths in PowerShell. When WSL2 and a distribution are ready, `install` prints one `wsl.exe -d <distro> --exec bash -l -c '...'` command; `install --handoff` runs it. The command fetches this checkout's exact commit of `github.com/amelie-pierce/agent-kit` into `<install-root>/kit/<commit>` inside WSL, checks that commit, and runs the Linux `install` with your harness and Figma choice. The handoff therefore needs a clean git checkout on Windows. Inside WSL, install git and Node.js 24.15.0 or newer so `node` is on PATH for login shells, and sign in to GitHub yourself because the Linux installer requires `gh` authentication. The repository is public. Logins happen inside WSL, or in the Windows browser when a vendor's sign-in flow opens it.

Afterwards, open Windows Terminal with your distribution's profile and run Herdr, the tower and the agent CLIs in that WSL shell. chrome-devtools-axi and Lavish open the browser on the Windows side.

**Needs a real Windows machine (teammate hands-on check).** The steps for that check are in [docs/windows-pilot-check.md](docs/windows-pilot-check.md). CI covers mocked `wsl.exe` fixtures and a read-only `check`/`plan`/`install --dry-run` and bootstrap smoke on the GitHub `windows-latest` runner. It never enables WSL. These remain untested until a person runs them on a real device:

- on a PC without WSL, `check` printing the administrator `wsl --install -d Ubuntu` and restart steps without running them; then enabling WSL2 with that command, the restart, and first-run Linux user creation;
- `wsl --set-default-version 2` and `wsl --set-version` on a WSL1 setup, and non-English `wsl --status` output (the default version then reads as unknown);
- with a running WSL2 Ubuntu and non-English (for example German) `wsl.exe` output, `check` and `plan` reporting ready and `install` printing the pinned `wsl.exe` handoff command with Linux paths;
- `install` refusing `--install-root /mnt/c/kit` and `C:\kit`, so Windows and Linux files stay separate;
- on a real Windows PC with WSL2, a repeated-slash `/mnt` install root such as `//mnt/c/kit` being refused, with nothing written to C:;
- the preflight under Windows PowerShell 5.1 and pwsh leaving your user profile folder unchanged (CI checks this on the `windows-latest` runner only);
- `install --handoff` end to end on a real WSL2 distribution: argument passing through `wsl.exe --exec`, fetching the pinned kit commit of the public repository inside WSL, and the Linux install;
- `install.ps1` end to end on a real PC: the `gh` and `git` fetch on Windows, the `setup --handoff` into `install.sh` inside WSL, questions answered over `wsl.exe --exec`, and flag values with spaces;
- the Windows browser opened from WSL by chrome-devtools-axi, Lavish and vendor sign-in flows;
- the WSL2 tower release installing from its real assets, launcher `doctor`, and `open` from a Herdr pane under Windows Terminal in the WSL shell (x64 and Arm64 both not hands-on confirmed until the first teammates report);
- a clean Windows 11 first run through Windows PowerShell 5.1, and an Arm64 PC.

## Pins and approval

In the manifest, `verified` means the artifact's identity and integrity were checked against the approved upstream: a source commit, a published SHA-256 digest, or registry integrity in a committed npm lock. It does not mean owner approval, and no pin field claims it. The owner approves a release by merging the PR that changes the manifest. `install` installs only `verified` pins. Unverified pins are reported and skipped. Person-installed `kind: "prerequisite"` entries have a minimum version and vendor install link instead of a kit pin or artifact; `install` and `update` never stage them. `check`, `plan` and `doctor` test their `--version` on PATH. Version probes use disposable HOME state, because figma-cli can initialize its own settings even for `--version` and Codex can leave `~/.codex/tmp` behind when the probe times out; figma-cli is now detected by presence only.

### Release changes (`pilot-32` -> `pilot-33`)

- **Firstmate.** The pin advances from `d1212d47` to `74fbbb26` with one change, [PR 58](https://github.com/pikenguyen227/firstmate/pull/58): an idle home starts 17 programs per 15 seconds instead of 184. The supervision host now waits on a pipe for its watcher arm to exit instead of probing it twice a second, and the watcher skips work that has nothing to do, including the inactive-outcome scan in a home that records no task until that scan's own cadence is due. The new source archive digest is in `manifests/pilot-skeleton.json`.
- **Unchanged.** Treehouse 3.1.8 and every other pin and minimum stay as they were.
- **Upgrade.** The Firstmate pin changes, so run `/updatefirstmate` in your Firstmate home first, then rerun upgrade. The plan shows `Release: pilot-32 -> pilot-33` and a Firstmate pin line asking for it. Earlier releases also bring intervening changes; see the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-31` -> `pilot-32`)

- **Figma CLI.** The CLI and Claude marketplace move from `059ee15` to `1d58618` (2.2.5-make.7); make.7 brings back commenting in Make files. The skill folders, dependencies and the node engine are the same, and the npm archive integrity is updated.
- **Unchanged.** Firstmate, Treehouse, the axi tools, the Codex CLI and every other pin stay as they were.
- **Upgrade.** Review the plan showing `Release: pilot-31 -> pilot-32` and, when Figma was selected, the figma-cli pin change. Firstmate and all other pins stay the same; no `/updatefirstmate` is needed for this move. Earlier releases also bring intervening changes; see the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-30` -> `pilot-31`)

- **Figma CLI.** The CLI and Claude marketplace move from `ddcf230` to `059ee15` (2.2.5-make.6). Saves and deploys now attempt to restore the Make chat entry for comments; see the [comment status guidance](docs/user-guide.md#a78-upgrade-your-prototype-to-the-latest-atomicaui). A first Make save and `make mode` also no longer fail when only a changed file's mode was read wrongly. The skill folders, dependencies and the node engine are the same, and the npm archive integrity is updated.
- **Unchanged.** Firstmate, Treehouse, the axi tools, the Codex CLI and every other pin stay as they were.
- **Upgrade.** Review the plan showing `Release: pilot-30 -> pilot-31` and, when Figma was selected, the figma-cli pin change. Firstmate and all other pins stay the same; no `/updatefirstmate` is needed for this move. Earlier releases also bring intervening changes; see the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-29` -> `pilot-30`)

- **Figma CLI.** The CLI and Claude marketplace move from `c02ae6d` to `ddcf230` (2.2.5-make.5). Figma Desktop renamed the marker of the Make Files workspace, which made every figma-cli Make command fail on current Figma; the CLI now finds the workspace from the visible Files pane and its Editor views navigation. Later fixes in the same release line adjust Make file-tree and durable-save handling in the CLI source: flags, skill folders, dependencies and the node engine are the same, and the npm archive integrity is updated.
- **Unchanged.** Firstmate, Treehouse, the axi tools, the Codex CLI and every other pin stay as they were.
- **Upgrade.** Review the plan showing `Release: pilot-29 -> pilot-30` and, when Figma was selected, the figma-cli pin change. Firstmate and all other pins stay the same; no `/updatefirstmate` is needed for this move. Earlier releases also bring intervening changes; see the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-28` -> `pilot-29`)

- **axi tools.** gh-axi moves from 0.1.35 to 0.1.53, chrome-devtools-axi from 0.1.35 to 0.1.46, lavish-axi from 0.1.78 to 0.1.100 and quota-axi from 0.1.53 to 0.1.74, with their npm lock. The only transitive change is quota-axi's `undici`, 6.28.0 to 6.29.2 (security advisories). Their release notes (GitHub releases for each range) add commands and flags only; the binary names, the published skill folders the kit links (`gh-axi`, `chrome-devtools-axi`, `lavish`, `quota-axi`), the session-hook behaviour and the node engines (20, 20, 22 and 22.19) are the same as before, so nothing in the kit's install, hooks or doctor changes.
- **Codex CLI.** The `@openai/codex` pin and its lock move from 0.167.0 to 0.177.4, with every platform package. From 0.175.0, `codex cloud` and `codex apply` are removed (use `codex exec --cloud`) and `-c`/`--config` is deprecated and limited to legacy keys. The kit uses neither: its full-access launcher only passes `--sandbox`, `--ask-for-approval`, `--enable hooks`, `--dangerously-bypass-hook-trust` and the bypass flags, all still present in 0.177.4. At that release, the Codex rows of the shortcut tables had last been checked against 0.164.0.
- **Unchanged.** Firstmate `d1212d47`, Treehouse 3.1.8, tasks-axi, Herdr, no-mistakes, the Zoe pins, OpenCode, figma-cli and the Claude Code floor stay as they were.
- **Upgrade.** The plan shows `Release: pilot-28 -> pilot-29` and the tool lines above. The Firstmate pin does not change, so no `/updatefirstmate` is needed for this move. Earlier releases also bring intervening changes; see the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-27` -> `pilot-28`)

- **Firstmate.** The pin advances from `40c51c9f` to `d1212d47`, the head of Firstmate `main` with two fixes: [PR 56](https://github.com/pikenguyen227/firstmate/pull/56) exports a second mate's own `FM_HOME` into its pane shell, so an agent restarted in that pane keeps it, and [PR 57](https://github.com/pikenguyen227/firstmate/pull/57) keeps the watcher beating and delivering when a shared process-event lock wedges. The new source archive digest is in `manifests/pilot-skeleton.json`.
- **Treehouse.** The pin moves from 3.0.1 to 3.1.8, the version the new Firstmate pins in `bin/fm-install-treehouse.sh`. The minimum stays 3.0.1. The releases in between are pool and Git fixes plus automatic freeing of safe recovered slots; the macOS and Linux release-asset digests match upstream's published checksums.
- **Unchanged.** Every other pin stays.
- **Upgrade.** The Firstmate pin changes, so run `/updatefirstmate` in your Firstmate home first, then rerun upgrade. The plan shows `Release: pilot-27 -> pilot-28`, a Firstmate pin line asking for it and the Treehouse change from 3.0.1 to 3.1.8. Earlier releases also bring intervening changes; see the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-26` -> `pilot-27`)

- **Figma CLI.** The CLI and Claude marketplace move from `6f5e7ea` to `c02ae6d` (2.2.5-make.3). Make deploy's marker and dependency refusals now say what differs and what to do next (the checks and error codes are unchanged), and `make deploy status` and the writer-lock refusals explain an interrupted deploy; the npm archive integrity is updated.
- **Upgrade.** Review the plan showing `Release: pilot-26 -> pilot-27` and, when Figma was selected, the figma-cli pin change. Firstmate and all other pins stay the same; no `/updatefirstmate` is needed for this move. Earlier releases also bring intervening changes; see the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-25` -> `pilot-26`)

- **Figma CLI.** The CLI and Claude marketplace move from `f816d72` to `6f5e7ea`. Make clean checks now recognize pending entries proven identical to saved content; unproven or changed entries remain pending. The package version stays `2.2.5-make.2` and the npm archive integrity is updated.
- **Upgrade.** Review the plan showing `Release: pilot-25 -> pilot-26` and, when Figma was selected, the figma-cli pin change. Firstmate and all other pins stay the same; no `/updatefirstmate` is needed for this move. Earlier releases also bring intervening changes; see the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-24` -> `pilot-25`)

- **Figma CLI.** With Figma selected, the CLI and Claude marketplace move from `21e8322` to `f816d72`. This range improves Make tree scans and reads, batches durable writes, handles Make-managed configuration in save checks, and handles Make checkpoint saves by checking their metadata, sandbox head and saved contents during deploy verification. The package version and dependencies stay the same; the archive integrity is updated in the npm lock.
- **Upgrade.** Review the plan showing `Release: pilot-24 -> pilot-25` and, when Figma was selected, a figma-cli line (`21e8322` -> `f816d72`). Firstmate and all other pins stay the same; no `/updatefirstmate` is needed for this move. From `pilot-23` or older, the plan shows `Release: <old> -> pilot-25` and also brings the `pilot-24` changes below, so its Firstmate pin line asks for `/updatefirstmate` first. See the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-23` -> `pilot-24`)

- **Firstmate.** The pin advances from `453d9ea0` to `40c51c9f`, the head of Firstmate `main` after [PR 55](https://github.com/pikenguyen227/firstmate/pull/55), which merged about 400 upstream Firstmate commits into the fork and kept every fork fix. The new source archive digest is in `manifests/pilot-skeleton.json`.
- **Treehouse.** The pin moves from 2.3.0 to 3.0.1, a major version. The new Firstmate requires Treehouse 3.0.1 or newer, with `treehouse get --lease` and `--root`. 3.0.1 is the newest 3.0 patch and the lowest release that meets that floor; its macOS and Linux release-asset digests match upstream's published checksums. Treehouse 3.0.1 adopts an existing 2.x pool in place, so no migration step is needed, and the kit's `TREEHOUSE_ROOT` wrapper still places pools under `<root>/.treehouse`. A rollback to `pilot-23` brings back Treehouse 2.3.0, which reads the same pool.
- **Checked, no change needed.** The kit's calls into Firstmate (second-mate seeding, strategy, config push, dispatch readiness, the fleet snapshot the tower reads, the OpenCode plugin check and the hook layout) work with the new Firstmate, and the pilot-24 pins meet every floor that Firstmate enforces. The one newer floor, lavish-axi 0.1.80 for confirmed board replies, is optional: pilot-24's 0.1.78 only drew an informational upgrade note (the full list is in the pull request).
- **Unchanged.** Herdr 0.9.3 and its plugin manager, no-mistakes 1.106.1, the Zoe pins, the axi tools, the Codex CLI 0.167.0, OpenCode, figma-cli and the Claude Code floor stay as they were.
- **Upgrade.** The Firstmate pin changes, so run `/updatefirstmate` in your Firstmate home first, then rerun upgrade. The plan shows `Release: pilot-23 -> pilot-24`, a Firstmate pin line asking for it and the Treehouse change from 2.3.0 to 3.0.1. Between `/updatefirstmate` and the upgrade, the new Firstmate may report `OUTDATED: treehouse` and suggest `treehouse update`; do not run that, because it replaces the kit's pinned binary with the newest release and doctor then reports it as changed. Rerun the kit upgrade instead. `pilot-22` and `pilot-21` pin Firstmate `657f0af6`, so from there the plan's Firstmate pin line reads `657f0af6 -> 40c51c9f` and the same steps apply, plus the earlier changes. See the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-22` -> `pilot-23`)

- **Firstmate.** The pin advances from `657f0af6` to `453d9ea0`, the head of Firstmate `main` after [PR 54](https://github.com/pikenguyen227/firstmate/pull/54) ("fix(bin): read codex's glyph-less placeholder composer as empty"), which lets Codex workers be steered again. The new source archive digest is in `manifests/pilot-skeleton.json`.
- **no-mistakes.** The pin moves from 1.79.0 to 1.106.1. Its macOS and Linux release-asset digests match upstream's published checksums.
- **Codex CLI.** The `@openai/codex` pin and its lock move from 0.164.0 to 0.167.0, with every platform package.
- **Unchanged.** Treehouse 2.3.0, Herdr and its plugin manager, the Zoe pins, the axi tools, OpenCode, figma-cli and the Claude Code floor stay as they were.
- **Upgrade.** The Firstmate pin changes, so run `/updatefirstmate` in your Firstmate home first, then rerun upgrade. The plan shows `Release: pilot-22 -> pilot-23` and a Firstmate pin line asking for it. `pilot-21` has the same Firstmate pin as `pilot-22`, so the same applies from there. See the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-21` -> `pilot-22`)

- **Worker choice.** Choose OpenCode as a worker through setup `--reconfigure` or `--harness ...,opencode`. Claude and Codex paths remain unchanged.
- **Model and data.** The kit never selects an OpenCode model. A fresh install may open on a free model that collects data; check `/models` and the provider's terms before use.
- **Lifecycle.** Process checks now scope to the current account.
- **Upgrade.** All pins remain as in `pilot-21`, including Firstmate `657f0af6`; no `/updatefirstmate` is needed from `pilot-21`. From `pilot-19`, the Firstmate pin changes from `b69fcebc` to `657f0af6`: run `/updatefirstmate` first, then rerun upgrade. See the [macOS](docs/user-guide.md#a63-upgrade-update) and [WSL2 Ubuntu](docs/user-guide.md#b63-upgrade-update) instructions.

### Release changes (`pilot-19` -> `pilot-21`)

- **OpenCode 2.** An exact OpenCode 2.3.2 npm lock supplies the third Firstmate CLI choice. The kit checks the major version before global registration, adds its binary to the receipt and PATH, and launches a persistent TUI with `firstmate opencode` or the free `Ctrl+B Shift+O` Herdr key.
- **Worker routing and personal account.** OpenCode can be selected alongside Claude and Codex as a worker. In a mixed home, the existing Claude/Codex strategy remains the default; dispatch an OpenCode task explicitly with `--harness opencode` or choose it in a personal dispatch profile. An OpenCode-only home follows its OpenCode primary by default; switching an existing home to OpenCode only removes the unchanged Claude/Codex strategy or starter rules the kit selected, while routing rules you wrote or changed stay. Each person signs in to OpenCode and chooses a model themselves; the kit does not write OpenCode provider, model or credentials. A free model may have different data terms, so review the chosen model and its terms before sending project data.
- **Lifecycle.** A global OpenCode 2 plugin supplies ambient helper hints and Herdr agent state with receipt ownership, private backups and conflict checks. Firstmate's project plugins own the session digest, supervision wake and turn-end follow-up. Their callbacks are passive and require the persistent TUI. Repair, upgrade and uninstall handle the kit-owned plugin and binary.
- **Firstmate.** The pin advances from `b69fcebc` to `657f0af6`, the head of Firstmate `main` after [PR 52](https://github.com/pikenguyen227/firstmate/pull/52) ported its OpenCode primary plugins and workers to OpenCode 2, and [PR 53](https://github.com/pikenguyen227/firstmate/pull/53) repaired inherited Claude watcher replacement. The new source archive digest is in `manifests/pilot-skeleton.json`. Upgrade requires Firstmate's guarded `/updatefirstmate` handoff. A named Ubuntu 24.04 arm64 lab passed live OpenCode, Claude and Codex captain smokes; macOS package installation and installer preview passed in an isolated HOME, while a macOS live TUI smoke and WSL2 Ubuntu remain unverified.

### Release changes (`pilot-18` -> `pilot-19`)

- **Label.** `pilot-18` -> `pilot-19`.
- **Firstmate.** The approved fork advances from `d6257ae1` to commit `b69fcebc`, the head of Firstmate `main` after [PR 51](https://github.com/pikenguyen227/firstmate/pull/51). That change removes the local-only bot's support from Firstmate: its instruction file, its hooks, and its docs, tests and harness support. The new SHA-256 archive digest (all four platforms share one source archive) is in `manifests/pilot-skeleton.json`.
- **Upgrade path.** The plan shows the changed Firstmate line and `Firstmate pin: run /updatefirstmate in the Firstmate home before applying`. Run `/updatefirstmate` there first; the kit never edits or deletes files in the Firstmate home itself, and the removed files leave through that guarded update.
- **User-level files and settings.** None new. Anything you set up yourself is untouched.
- **Every other pin, digest and prerequisite** (the Zoe tower, Herdr, figma-cli and the others) is unchanged from `pilot-18`. The owner's merge word is required; teammates update only when the owner asks.

### Release changes (`pilot-17` -> `pilot-18`)

- **Label.** `pilot-17` -> `pilot-18`.
- **Launcher.** The generated `firstmate` launcher drops one unused name from its `unset` line (`src/shortcuts.mjs`). The claude and codex launch commands are unchanged. An upgrade rewrites the launcher only while it still matches the digest the receipt recorded for it; a launcher you edited is kept, as before.
- **Kit check.** A new test fails if the kit's shipped sources mention the removed name.
- **User guide.** Section 1 says the removed name is not part of the teammate setup.
- **User-level files and settings.** None new. No `/updatefirstmate` is needed.
- **Every pin, digest and prerequisite** (Firstmate `d6257ae1`, the Zoe tower, Herdr, figma-cli and the others) is unchanged from `pilot-17`. The owner's merge word is required; teammates update only when the owner asks.

### Release changes (`pilot-16` -> `pilot-17`)

- **Label.** `pilot-16` -> `pilot-17`.
- **Firstmate.** The approved fork advances from `98619dc3` to commit `d6257ae1`, the head of Firstmate `main` after [PR 49](https://github.com/pikenguyen227/firstmate/pull/49) (faster fleet snapshots that keep decision evidence) and [PR 50](https://github.com/pikenguyen227/firstmate/pull/50) (coding guidelines in ship worker briefs). The [manifest](manifests/pilot-skeleton.json) owns the pinned commit and source archive SHA-256.
- **Figma CLI.** When Figma was selected, the npm-installed CLI moves from `3ac6dbed` to commit `21e8322`, the head of figma-cli `main` after [PR 37 to PR 51](https://github.com/amelie-pierce/figma-cli/pulls?q=is%3Apr+is%3Amerged). That range includes [PR 48](https://github.com/amelie-pierce/figma-cli/pull/48) (a Make deploy write whose reply is uncertain is confirmed by content hash), [PR 49](https://github.com/amelie-pierce/figma-cli/pull/49) (the deploy save settles on what Make lists and checks every planned file against `main`) and [PR 50](https://github.com/amelie-pierce/figma-cli/pull/50) (entry files are written last, in import order; a first deploy saves in two batches; an existing app is unwired, updated, then rewired) and [PR 51](https://github.com/amelie-pierce/figma-cli/pull/51) (the upgrade skill and the figma-cli docs now say a first deploy saves two Make versions). The [npm lock](manifests/npm-figma/package-lock.json) carries the new archive integrity; the package version stays `2.2.5-make.2` and its dependencies are unchanged. With Claude also selected, the kit-owned Figma plugin marketplace pin moves to the same commit, under the same ownership rules as in `pilot-13`.
- **User guide.** The Make deploy wording in the AtomicAUI prototype upgrade section (A7.8, B7.8) and in the feature list now says a first deploy saves two Make versions and that entry files are written last; it also says the upgrade skill applies a deploy in the foreground and asks before `--resume` or `--abort`, while a deploy through the `figma-make-team` skill runs detached with a status check and resumes a stalled write once.
- **User-level files and settings.** None. The existing guarded Firstmate update and release staging apply.
- **Every other pin, digest and prerequisite** remains as in `pilot-16`. The owner's merge word is required; teammates update only when the owner asks.

### Release changes (`pilot-15` -> `pilot-16`)

- **Label.** `pilot-15` -> `pilot-16`.
- **Firstmate.** The approved fork advances to commit `98619dc3`, the head of Firstmate `main` after [PR 46](https://github.com/pikenguyen227/firstmate/pull/46) and [PR 47](https://github.com/pikenguyen227/firstmate/pull/47). PR 46: the first mate is alerted when a worker inside a second mate's home stays stopped on an undecided validation gate for too long, instead of relying only on that second mate's own status summary. PR 47 is a test-only fix: Firstmate's Herdr recovery test no longer fails at random when two recoveries race for the same session lock, so Firstmate's own checks are green again. It changes nothing a teammate runs. The [manifest](manifests/pilot-skeleton.json) owns the pinned commit and source archive SHA-256.
- **Figma CLI.** When Figma was selected, the npm-installed CLI moves to commit `3ac6dbed`, the head of figma-cli `main` after [PR 32](https://github.com/amelie-pierce/figma-cli/pull/32) (a warning for oversized Make source files and no more status timeouts on large projects), [PR 33](https://github.com/amelie-pierce/figma-cli/pull/33) (the `atomicaui-release` and `atomicaui-upgrade-prototype` skills with offline kit-guide helpers), [PR 36](https://github.com/amelie-pierce/figma-cli/pull/36) (warn-only `make deploy` reminders, and override fixes for a tracked unchanged `.npmrc`, an executable-bit-only difference and backups of kept Make-only files) and [PR 35](https://github.com/amelie-pierce/figma-cli/pull/35) (a test-only fix for Windows). The [npm lock](manifests/npm-figma/package-lock.json) carries the new archive integrity; the package version stays `2.2.5-make.2` and its dependencies are unchanged. With Claude also selected, the kit-owned Figma plugin marketplace pin moves to the same commit, under the same ownership rules as in `pilot-13`.
- **Figma CLI skills.** The Figma CLI links every skill folder it ships, so install, repair and upgrade now link five skills: `atomicaui-release` and `atomicaui-upgrade-prototype` join `figma-cli`, `figma-make` and `figma-make-team`. The kit adds no skill list of its own. Doctor gains one `figma-skills-<agent>` row per chosen agent CLI that names every skill the installed Figma CLI ships and warns when one is not linked (repair links a missing skill but not a changed or foreign folder, which the row tells the person to move or rename first). The user guide explains both workflows in plain words for each OS track ([macOS release](docs/user-guide.md#a77-release-a-new-atomicaui), [macOS upgrade](docs/user-guide.md#a78-upgrade-your-prototype-to-the-latest-atomicaui), [Windows release](docs/user-guide.md#b77-release-a-new-atomicaui), [Windows upgrade](docs/user-guide.md#b78-upgrade-your-prototype-to-the-latest-atomicaui)). Anyone with edit access to the AtomicAUI Make kit can release; the agent asks for the Make link and derives the key, and no organisation identifier is stored in the kit.
- **User-level files and settings.** No new kit-owned files or settings. The two new skill links sit beside the existing three, under the same ownership and uninstall rules. The existing guarded Firstmate update and release staging apply.
- **Every other pin, digest and prerequisite**, including the Zoe tower and Zoetrope, remains as in `pilot-15`. The owner’s merge word is required; teammates update only when the owner asks.

### Release changes (`pilot-14` -> `pilot-15`)

- **Label.** `pilot-14` -> `pilot-15`.
- **Firstmate.** The approved fork advances to the merge of [PR 45](https://github.com/pikenguyen227/firstmate/pull/45), which keeps no-mistakes `--intent` text safe to print in a pull request description. The [manifest](manifests/pilot-skeleton.json) owns the pinned commit and source archive SHA-256.
- **Figma CLI.** When Figma was selected, the npm-installed CLI moves to commit `619a5def`, the merge of [figma-cli PR 31](https://github.com/amelie-pierce/figma-cli/pull/31): component-only AtomicAUI sync without a generation manifest, a read-back after an uncertain Make write, batched release pre-reads, a single-provider guard, and a release-installed `src/vendor/atomic-aui/` folder that direct edits, team commits and deploys refuse to change. The [npm lock](manifests/npm-figma/package-lock.json) carries the new archive integrity; the package version stays `2.2.5-make.2` and its dependencies are unchanged. With Claude also selected, the kit-owned Figma plugin marketplace pin moves to the same commit, under the same ownership rules as in `pilot-13`.
- **User-level files and settings.** No new kit-owned files or settings. The existing guarded Firstmate update and release staging apply.
- **Every other pin, digest and prerequisite**, including the Zoe tower and Zoetrope, remains as in `pilot-14`. The owner’s merge word is required; teammates update only when the owner asks.

### Release changes (`pilot-13` -> `pilot-14`)

- **Label.** `pilot-13` -> `pilot-14`.
- **Firstmate.** The approved fork advances to the merge of [PR 44](https://github.com/pikenguyen227/firstmate/pull/44). Its Herdr pane reads stay passive so monitoring does not scroll or jump worker panes. The [manifest](manifests/pilot-skeleton.json) owns the pinned commit and source archive SHA-256.
- **User-level files and settings.** No new kit-owned files or settings. The existing guarded Firstmate update and release staging apply.
- **Every other pin, digest and prerequisite**, including the Zoe tower, Figma CLI and Zoetrope, remains as in `pilot-13`. The owner’s merge word is required; teammates update only when the owner asks.

### Release changes (`pilot-12` -> `pilot-13`)

For the rollback command below, set `AK` to the installed pilot-13 kit CLI path (replace `<commit>` with its installed commit and `Agentic` if you chose another root): `AK="$HOME/Agentic/.tools/kit/<commit>/bin/agent-kit.mjs"`.

- **Label.** `pilot-12` -> `pilot-13`.
- **Firstmate.** Re-pinned to improve branch-rule finding so discovered repository rules can be enforced when naming ship branches, make second-mate status updates quieter, and add fresh-context validation. The approved commit and source archive checksum are in the [manifest](manifests/pilot-skeleton.json); the archive was downloaded and hashed locally. See the [user guide](docs/user-guide.md#status-of-this-guide) for known branch-rule finder limits.
- **Figma CLI.** When Figma was selected, the npm-installed CLI moves to commit `5ec32192`. With Claude also selected, a kit-owned Figma plugin marketplace refreshes only if its installed revision matches the receipt or, for a pilot-12 receipt, the retained pilot-12 manifest. The previous revision is saved before replacement. A user-added or replaced marketplace stays untouched. `node "$AK" rollback pilot-12` restores the recorded prior pin only while ownership still matches. The npm package version stays `2.2.5-make.2`. See the [user guide](docs/user-guide.md#status-of-this-guide) for override limits.
- **Zoetrope session-graph plugin.** Its source moves to commit `b1736f30`; `herdr-plugin/` is unchanged from the prior pin. The Zoe tower and runtime already use that commit.
- **Every other pin, digest and prerequisite**, including the Zoe tower and runtime, remains as in `pilot-12`. The owner’s merge word is required; teammates update only when the owner asks.

### Release changes (`pilot-11` -> `pilot-12`)

- **Label.** `pilot-11` -> `pilot-12`.
- **Firstmate.** `622311a5` -> `21b21582` from the approved copy, adding the ship-branch naming fix. That release's manifest recorded the commit and source archive checksum; the archive was downloaded and hashed locally.
- **Shell profile.** If the kit detects a profile change before replacing its PATH block, it leaves your edit untouched and the command exits nonzero. A save between the kit's final check and its file replacement can still be lost.
- **Every other pin, digest and prerequisite**, including the Zoe tower and runtime, remains as in `pilot-11`. The owner's merge word is required; teammates update only when the owner asks.

### Release changes (`pilot-10` -> `pilot-11`)

- **Label.** `pilot-10` -> `pilot-11`.
- **Firstmate, Zoe tower and runtime.** That release's manifest recorded the reviewed commits, platform tags, archive names and checksums. Both tower release `SHA256SUMS` files and the pinned archives were verified locally. Linux arm64 hands-on acceptance remains pending.
- **Plan table and docs.** Firstmate's new `plans.json` uses GPT-6 Sol for all Codex Sol routes; GPT-6.1 Terra remains in the lower cost standard routes. The kit's compatibility bridge for older Firstmate homes remains unchanged. The owner's mode definitions remain unchanged.
- **User-level files and settings.** The installer now adds one marked PATH block to the selected zsh or bash profile by default, with an explicit skip choice, and removes an unchanged block on uninstall. On upgrade, an unchanged kit-selected strategy may be re-rendered in the Firstmate home's `config/`; a changed strategy remains yours. No other user-level file or setting is added by this release.
- **Every other pin, digest and prerequisite** remains as in `pilot-10`. The owner's merge word is required; teammates update only when the owner asks.

### Release changes (`pilot-9` -> `pilot-10`)

- **Label.** `pilot-9` -> `pilot-10`.
- **Firstmate.** `e823c61f684bc78cc8f2de4dd92f8b40651c764e` -> `a6bc187783a5921b74c57c800a19ee2135479653`, the head of pikenguyen227/firstmate `main`: the squash merges of pikenguyen227/firstmate#32 (`ad3e31b4`, plan ladders stepped down by live quota, cheaper Max and Codex balanced and lean) and pikenguyen227/firstmate#33 (`a6bc1877`, quiet and away escalations through the Claude and Codex wake paths). Source-archive SHA-256 `636ecdf6…` -> `cd01c5b7bc48234280e2f4806333fd7fd0e262e9ef05d8bf58936680d3e5993f`, the same from two downloads; the old pin's archive reproduced `636ecdf6…`. `approvedUpstream` and `origin` stay on the fork.
- **Plan table.** `manifests/plan-models.json` is unchanged. Firstmate's own `plans.json` renders the ladders through `--plans`; plan names, default modes and `full` warnings did not change upstream. The kit's `check` and `research` rules now follow a ladder tier (see [Starter dispatch rules](#starter-dispatch-rules-and-jev)).
- **Question 2c.** Shows the owner's three one-line definitions before the question; the answer, default and flag are unchanged.
- **User-level files.** None new. On upgrade, an unchanged kit-selected strategy is re-rendered by Firstmate in the home's `config/` (`crew-dispatch.json`, `secondmate-harness`, `strategy`, `fresh-start.json`), as a plan change already did.
- **Every other pin and digest** is unchanged from `pilot-9`.
- **Docs.** The teammate guide is now in the repository: [docs/user-guide.md](docs/user-guide.md) and [docs/features.md](docs/features.md).

#### Earlier: `pilot-8` -> `pilot-9`

> **Security-relevant first: the full-access Codex launch is on by default.** Setup question 2d shows this warning before the answer: "Full-access Codex launch: Codex workers that Firstmate starts can read and write anything your user account can, run any command without asking you first, and run hooks without the hook trust review. This matches the kit owner's own setup. Answer no to keep Codex's normal sandbox and approval prompts." It is asked only with Codex, it is on under `--yes`, the summary shows `ON`, doctor reports it, and uninstall removes `<root>/.tools/bin/codex`.

- **Label.** `pilot-8` -> `pilot-9`.
- **Firstmate.** `976c3ba730b9dafefc159b12a97a084c8c633e8f` -> `e823c61f684bc78cc8f2de4dd92f8b40651c764e`, the squash of pikenguyen227/firstmate#31 with the same tree as its head `2dff464f`. Source-archive SHA-256 `fef93f35…` -> `636ecdf6060fc3890eead54ac5cb01f938a6042633c0e198b11aee4f1e644161`, from two downloads. Its `fm-strategy.sh` takes `--plans`, so setup selects your strategy natively.
- **Tower.** Unchanged and re-verified by download against both releases' `SHA256SUMS`. zoetrope main has changed no runtime or launcher file since `fc45c4d`.
- **New pins.**
  - Zoetrope session-graph plugin: `c80eef89`, SHA-256 `c533e712…`.
  - ray.plugin-manager: `e4fef269`, SHA-256 `3382cd13…`.
  - figma-cli: `cf6883a0`, archive SHA-256 `0dd73755…`, with `manifests/npm-figma`.
  - The [Claude plugin](#claude-plugins) marketplace commits; a teammate who already has one of those marketplaces keeps it, its plugins follow their revision, and doctor warns when it differs from the pin.
  - MCP packages: `@playwright/mcp@0.0.83` (registry integrity `sha512-oNcl+Ae2/IAjhfPeP46BfIkSakfmprY+aOtkv5MjrQ4lPav4/yNtPhL0iq8SlIM90oApWgBDUxaNKvktazUKOg==`), set by the kit's edit of the playwright plugin's `.mcp.json` (pinned original SHA-256 `b6fd7e9c…`) in place of `@latest`; `chrome-devtools-mcp@1.11.0` (registry integrity `sha512-CytJ/5tnzrS+J/74be2P5aCOsS/mmGRHys/Si+IYC4ucrbnWAmES/dYdxGJjeUCECRcoFUilZAysdjlwqUjXIA==`), pinned upstream.
  - python3 3.9 is required on every platform, and figma-cli is no longer a person-installed prerequisite.
- **New user-level files and settings.**
  - The kit launchers in `<root>/.tools` ([list](#kit-launchers-and-commands)).
  - The agent-kit keys and layout blocks in your Herdr `config.toml`, and three local entries in Herdr's `plugins.json`.
  - The Fleet autostart entry in the Firstmate home's `.claude/settings.local.json`, plus one line in that home's `.git/info/exclude`.
  - A starter `data/captain-help.md` when the home has none.
  - Firstmate's own `config/strategy`, `crew-dispatch.json` (with the kit's `check` and `research` rules), `secondmate-harness` and `fresh-start.json` through `fm-strategy.sh`.
  - The figma-cli skills in `~/.claude/skills` and `~/.agents/skills` (with Figma).
  - The Claude plugins in your Claude settings and plugin cache (with Claude).
  - The receipt's new `setup.shortcuts` record and the answers `codexFullAccess` and `herdrLayout`.
- **What a pilot-8 teammate sees on upgrade.** See the PR; the short version is under [Repair, upgrade and uninstall](#repair-upgrade-and-uninstall).

| Person-installed prerequisite | Minimum | Basis and install instructions |
| --- | --- | --- |
| Node.js | `24.15.0` | This is the kit's existing `engines.node` and `nodeMinimum` floor; [Node download](https://nodejs.org/en/download). |
| Git | `2.20.0` | The kit uses `--no-optional-locks` during source verification; the [Git 2.20 manual](https://git-scm.com/docs/git/2.20.0) documents it. [Git download](https://git-scm.com/downloads). |
| GitHub CLI | `2.0.0` | The kit's GitHub workflow needs `gh auth login` and CLI extension support; [GitHub CLI 2.0.0](https://github.com/cli/cli/releases/tag/v2.0.0) includes extensions. [Install instructions](https://github.com/cli/cli#installation). |
| Claude Code (Claude harness) | `2.1.293` | The kit installs `SessionStart` command hooks, and the starter dispatch rules route Opus 5.5, Sonnet 5.5 and Haiku 5.5, which need Claude Code 2.1.280, 2.1.284 and 2.1.293 respectively. Install with the [official native installer](https://code.claude.com/docs/en/setup), then sign in yourself. |
| python3 | `3.9` | The kit's `open-firstmate` and Codex launchers, the tower launcher doctor and the Firstmate fleet snapshot run on it. On macOS the Xcode Command Line Tools provide it; on Linux and in WSL2 install it yourself (`sudo apt install python3`). |

The former exact-version placeholders and their unverified artifact entries are removed: Node `24.15.0`, Git `2.48.1`, GitHub CLI `2.83.2`, Claude Code `2.1.310`, and Figma CLI `2.2.5-make.2`. These values were not approved kit-distributed pins. Other target-specific unverified artifacts still appear for their own targets; the standalone Linux fleet runtime remains reported as an advisory because standalone Linux uses the source-built tower without that runtime.

Earlier releases: `pilot-8` (from `pilot-7`) added only the WSL2 tower and runtime entries in the manifest; no other pin, digest, lock or prerequisite floor changes. Inside WSL2 the tower and its launcher config are installed as on macOS, so a WSL2 install now also writes the launcher config and fleet state listed below; the Windows readiness fixes add no other user-level file or setting, and the user-level writes are otherwise unchanged from `pilot-7`. `pilot-7` moved the Codex CLI pin to `0.164.0` (lock regenerated from registry.npmjs.org, each integrity checked against the registry) and the Claude Code minimum to `2.1.293`. The Firstmate pin and digest change in the manifest comes with `pilot-11`; `pilot-10` had the preceding Firstmate re-pin. For the current user-level writes, including the shell profile block, see the [user guide](docs/user-guide.md#a24-the-questions). Current pins and artifact digests are owned by the [manifest](manifests/pilot-skeleton.json).

| Tool | Version | Source |
| --- | --- | --- |
| Firstmate | [Manifest pin](manifests/pilot-skeleton.json) | Approved Firstmate fork; doctor checks the installed origin |
| Zoetrope session-graph Herdr plugin | [Manifest pin](manifests/pilot-skeleton.json) | github.com/pikenguyen227/zoetrope source archive, `herdr-plugin/` only |
| Herdr Plugin Manager (new) | `e4fef2693728a36cbb389af033a389cad2257869` (0.5.0) | github.com/speardragon/herdr-plugin-manager source archive (SHA-256 `3382cd1342d03e4c171025d9886d9337c63e2873360feef1122532f4e4817c62`), MIT |
| figma-cli (with Figma) | [Manifest pin](manifests/pilot-skeleton.json) | amelie-pierce/figma-cli codeload archive, integrity-pinned in `manifests/npm-figma/package-lock.json` with its registry dependencies (MIT, BSD-3-Clause, ISC) |
| Claude plugins (new, with Claude) | marketplace commits | see [Claude plugins](#claude-plugins) and `manifests/claude-plugins.json` |
| Zoe fleet and runtime (macOS, WSL2, standalone Linux fallback) | [Manifest pins](manifests/pilot-skeleton.json) | Reviewed Zoetrope release archives on macOS and WSL2; source fallback on standalone Linux |
| Herdr | 0.9.3 | github.com/herdrdev/herdr release asset |
| Treehouse | 3.1.8 | github.com/kunchenguid/treehouse release asset |
| no-mistakes | 1.106.1 | github.com/kunchenguid/no-mistakes release asset |
| ShellCheck | 0.11.0 | github.com/koalaman/shellcheck release asset |
| actionlint | 1.7.12 | github.com/rhysd/actionlint release asset |
| gh-axi | 0.1.53 | registry.npmjs.org via `manifests/npm/package-lock.json` |
| chrome-devtools-axi | 0.1.46 | registry.npmjs.org via `manifests/npm/package-lock.json` |
| lavish-axi | 0.1.100 | registry.npmjs.org via `manifests/npm/package-lock.json` |
| quota-axi | 0.1.74 | registry.npmjs.org via `manifests/npm/package-lock.json` |
| tasks-axi | 0.2.6 | registry.npmjs.org via `manifests/npm/package-lock.json` |
| Codex CLI (`@openai/codex`) | 0.177.4 | registry.npmjs.org via `manifests/npm-codex/package-lock.json` |

## Verification and next work

`npm test` runs local `node:test` fixtures without network. They cover the guided setup with a fake HOME and PATH and scripted answers: every prompt, saved and reused answers, `--reconfigure`, `--yes` and `--dry-run` without a terminal, root refusals, the resume summary after a failed step, git identity only after a yes, the Treehouse wrapper and the starter second mate commands. They also cover `install.sh` with stubbed `gh`, `git` and `node` (prerequisite guidance, sign-in, channels, commit reachability, argument pass-through and cleanup), the Windows setup handoff, and Windows preflight from mocked UTF-16 and UTF-8 `wsl.exe` output (no WSL, WSL1 default, WSL2 without a distribution, WSL2 ready, Arm64), handoff command construction and the handoff script in a fake Linux HOME, a no-op second run, interrupted resume, checksum refusal, unsupported OS/architecture/libc/WSL1, Linux and WSL2 artifact selection, WSL2 tower installation from fixture release and runtime archives with launcher configuration, its refusal below glibc 2.35 and of a non-ELF or wrong-architecture binary, `wsl2-<arch>` selection only on a WSL2 kernel, and the python3 and jq tower advisories, fresh source staging and build packaging, macOS tower installation from fixture release and runtime archives with launcher configuration in a fake HOME (no cargo, no-op rerun, config and state conflicts, XDG paths, refused runtime links and missing launcher, cleanup of fleet state after a failed setup, a tower download network failure versus a checksum mismatch, and a `plan` preview under a symlinked parent), the Linux source-build fallback and its rerun over an older source-built tower, Firstmate reruns after local untracked settings, upgrades from `macos-pilot-5`, from `pilot-9` to `pilot-10`, and from `pilot-12` to `pilot-13`, `pilot-13` to `pilot-14`, `pilot-14` to `pilot-15` and `pilot-15` to `pilot-16` in focused Firstmate-pin fixtures (refused until `/updatefirstmate`, then applied), tracked-file conflicts, Firstmate home path refusals, global hook/skill merge behavior in a fake HOME, and the doctor rows that name every skill the installed Figma CLI ships as linked per agent CLI. Every CI job runs the single installer in dry run against the checkout under review: `install.sh` on macOS and Linux in a disposable HOME, and `install.ps1 -DryRun` under Windows PowerShell and pwsh on `windows-latest`, which also checks the saved-channel receipt path for `--root` and `--install-root` values starting with `~/`. Setup refuses `--distro` and `--handoff` off Windows, as the other commands do. The Ubuntu job also runs `shellcheck install.sh`. The `windows-latest` CI job also runs a read-only smoke of `check`, `plan`, `install --dry-run` and the PowerShell bootstrap under Windows PowerShell and pwsh. The Ubuntu job also runs `scripts/wsl2-tower-smoke.mjs`: the installer with a WSL2 kernel identity and the runner's glibc installs Firstmate and the real `wsl2-x64` tower and runtime assets in a disposable HOME, and the script checks their staged digests, that `zoe-fleet` is a Linux x64 ELF whose `--version` runs, the launcher config at mode 0600, and a no-op rerun. The Ubuntu CI smoke uses real downloads in a disposable HOME, verifies staged SHA-256 digests and a no-op rerun, and checks an unrelated HOME file. macOS smoke tests previously downloaded and verified the pinned release assets, Firstmate source archive, and npm lock groups in isolated locations. For the `macos-pilot-6` Firstmate pin, `976c3ba730b9dafefc159b12a97a084c8c633e8f` was confirmed as the head of `main`, two commits ahead of the previous pin, and its GitHub source archive was downloaded once and hashed locally; the previous pin's archive reproduced its recorded digest the same way. For the `macos-pilot-4` tower pin, each release asset was downloaded once and checked against both the given SHA-256 values and the release `SHA256SUMS`. A disposable-HOME macOS run then installed Firstmate, `zoe-fleet` and the runtime from the real `macos-pilot-3` assets and ran the shipped launcher `setup`; its rerun was a no-op. `update --yes` to `macos-pilot-4` then staged the `fleet-v0.2.0-fc45c4d9ea1d` binary and runtime from the real assets, rewrote the launcher config to name the new release's `zoe-fleet` with the same fleet state, and left `macos-pilot-3` in place; a second update was a no-op. No agent or service is started.

Every test and CI smoke that runs the kit in a disposable HOME builds its environment with `test/sandbox-env.mjs`. It points HOME, `CLAUDE_CONFIG_DIR`, `CODEX_HOME` and the XDG folders inside that HOME, passes on nothing else from the caller unless a test names it, and refuses a HOME outside the system temporary folder or a tool folder outside the HOME. A live install or upgrade by hand goes through the same helper: `node scripts/sandbox-run.mjs <disposable-home> -- <command> [args...]` runs the command with only PATH and SHELL kept from your shell, so it cannot reach your own Claude, Codex or XDG configuration.

Hands-on tower acceptance (Zoetrope Phase B: one person opens the tower from a Herdr pane and spawns one second mate) is still pending; the maintainers' automated Phase A passed on the downloaded `fleet-v0.2.0-b1736f30d34e` assets, and the prior release added the Phase B dedicated-account preflight and evidence export. A real Windows device with WSL2 is not yet acceptance tested; see the Windows list above. Linux arm64 hands-on acceptance remains pending on the owner's VM; x64 awaits a teammate test on an x64 PC. [Zoetrope packaging follow-ups](docs/zoetrope-followups.md) record which packaging items this release closes and what remains. The WSL2 tower release `fleet-v0.2.0-b1736f30d34e-linux` was checked the same way: each asset was downloaded and its SHA-256 matched both the release notes and its `SHA256SUMS`, the tag resolves to `b1736f30d34e0ace87eb871b3d6fd1cc79f17c84`, each archive holds `zoe-fleet`, `LICENSE`, `NOTICE` and a `BUILD.txt` naming that commit and glibc 2.35, and the runtime archive reproduced its recorded digest. It has not run on a real WSL2 distribution yet; that is part of the [Windows pilot check](docs/windows-pilot-check.md). Other follow-ups: a generic standalone Linux tower release and an end-to-end personal tower pilot. Windows v1 remains WSL2, with no native or Git Bash installation path.

## Never ship

The kit never packages `.env`, credentials, tokens, passwords, cookies or browser profiles; keychain or credential-manager exports; SSH keys, machine registrations, account pins or global user configuration; existing `data/`, `state/`, or `config/` values; captain preferences or memories; histories, transcripts, databases or sockets; task, backlog or project registries; project clones or worktree pools; validation runs or mirrors; generated review artifacts or personal plugin caches; another person's local backups, absolute-path wrappers, patch files or agent-launch settings. The kit renders its own launchers from each receipt and applies its one reviewed plugin edit in code, and its full-access Codex launch is its own, owner-approved, asked with a warning. Public packages come from approved upstreams, never from another person's installation.
