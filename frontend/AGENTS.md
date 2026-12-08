# Portalk frontend working rules

## Product boundary

- This repository owns the Electron desktop frontend, visual system, interaction design, and frontend adapters.
- Backend integration must go through typed adapters. UI components must not call backend endpoints directly.
- Architecture and chat contracts are versioned at the boundary; local absolute paths must never become runtime dependencies.

## Non-negotiable frontend rules

- Never hard-code demo records inside React components. Put fixtures under `src/renderer/src/data/fixtures` and consume them through a data source.
- Every colour, font, surface alpha, glow alpha, radius, and shared scale comes from `design-system/tokens.css`.
- Do not use literal colours outside token declarations. Do not use `transition: all`.
- Components use semantic primitives and shared tokens. New one-off components must still match the same visual system.
- UI scale is global. Prefer `rem`, `clamp()`, flexible tracks, and container queries over fixed pixel layouts.
- Transparent surfaces use the global alpha tiers; do not invent per-component opacity values.
- The background is a replaceable layer. Content components must not own the application background.
- Every animation has a `prefers-reduced-motion` fallback. Continuous WebGL animation is opt-in and local, never the default.
- Validate the interface in a real Electron BrowserWindow at compact, standard, and reference desktop sizes.
- Chinese UI text uses STZhongsong / 华文中宋 or a bundled close serif substitute. Never fall back to Microsoft YaHei, KaiTi, SimSun, or FangSong.
- The authoritative layout references live in the user's Desktop folder: `Portalk设计文档\Portalk前端-Emergence Orbit` (under the home directory). Read its package index and current core references before structural UI work.
- The main chat screen is not a permanent conventional three-column dashboard: the conversation layer is structural, parallel-agent status floats at the upper right, and the context inspector is collapsed by default.
- Multi-file edits are verified per file: touch each file individually, wait, and curl the dev-server URL to confirm the new content before trusting the page. The vite watcher silently drops batched write events (three incidents; see docs/glass-appearance-system.md).

## Design quality

- Hallmark is a review gate, not a theme generator for this product. Portalk's locked direction is black field, restrained silver structure, and sparse cool-blue signals.
- Preserve one dominant purpose per screen and avoid decorative density that competes with the user's work.

