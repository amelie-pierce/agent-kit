---
title: Architecture notes
description: Read-only CLI boundaries and platform routing
date: 2026-10-26
---

# Architecture

- [Read-only boundary](read-only-boundary.md) — command evaluation and platform routing.
- [macOS install](macos-install.md) — staging, ownership receipts, source boundaries and partial tower status.
- [Linux and WSL2 install](linux-install.md) — platform checks, Linux artifact selection and CI smoke boundary.
- [Tower release install](tower-release.md) — macOS release archives, runtime launcher configuration and acceptance-pending parity.
- [Global registration](global-registration.md) — owned hook and skill merge, preview and trust boundary.
- [Windows entry and WSL2 handoff](windows-entry.md) — PowerShell bootstrap, read-only WSL preflight, guided steps and the pinned handoff into Linux.
- [Doctor and reviewed updates](doctor-update.md) — receipt health, versioned update staging, deferred activation and template boundary.
- [Kit lifecycle commands](lifecycle.md) — receipt-scoped repair, reviewed upgrade, uninstall and rollback boundaries.
- [Single installer and guided setup](single-installer.md) — install.sh/install.ps1, root-derived layout, prompts and saved answers, summary gate and step resume.
- [Optional dispatch key](optional-dispatch-key.md) — hidden TYPESAFE_API_KEY prompt, private .env write, later update command and lifecycle preservation.
- [Owner stack parity](owner-stack-parity.md) — every piece pilot-9 ships from the owner's stack, its code, lifecycle and exclusions.
- [Keyboard shortcuts and open-firstmate](keyboard-shortcuts.md) — the open-firstmate launcher, the agent-kit Herdr keys block, Herdr 0.9.3 key facts and receipt lifecycle.
- [Shell profile PATH block writer](shell-profile.md) — the marked block, ownership digest, compare-and-replace writes and how each command reports a refusal.
- [Starter dispatch rules and Jev readiness](starter-dispatch-rules.md) — plan- and mode-fitted starter rules after the key, the native fm-strategy --plans selection with its bridge fallback, Firstmate's plan ladders and the owner tiers that follow them, ownership digests and the doctor jev row.
- [figma-cli pin locations](figma-cli-pin.md) — every file that pins a figma-cli commit, why the npm lock and marketplace pin move together, and where the deploy contract lives.
- [Launcher refresh on upgrade](launcher-refresh.md) — how an unchanged kit launcher is rewritten on upgrade and an edited one kept.
- [OpenCode captain](opencode-captain.md) — captain selection, pinned OpenCode 2 install, passive plugin boundaries and receipt ownership.
- [Firstmate sync dependency audit](firstmate-sync-audit.md) — the kit's touchpoints into Firstmate, the audit method for a re-pin and the `pilot-24`, `pilot-28`, `pilot-29` and `pilot-33` findings.
