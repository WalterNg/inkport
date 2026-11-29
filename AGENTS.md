# Agent instructions

## Repository skills

Project-specific Codex skills are kept under `.codex/skills/<skill-name>/SKILL.md`:

- `.codex/skills/inkport-extension-iteration/SKILL.md`: use when changing `apps/extension` UI or behavior.
- `.codex/skills/inkport-release-packaging/SKILL.md`: use whenever packaging InkPort locally (`package:mac`, `package:win`, `package:extension`) so build outputs are always organized into a new versioned folder `dist/releases/v<X.Y.Z>/`.

Keep generated packages in `dist/`; do not store skill files or working notes at the repository root.

## Release reminders

When handing off InkPort app, extension, or packaging changes intended for release, or when the user asks for push/tag instructions, use `.codex/skills/inkport-release-reminder/SKILL.md` to provide the appropriate `master` push and version-tag reminder. A reminder does not authorize a push or release by itself. Documentation-only or skill-only changes do not require a new application release.
