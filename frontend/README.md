# Portalk Front v2

Electron + React + TypeScript desktop frontend for Portalk.

## Development

```bash
npm install
npm run dev
```

`npm run dev` opens the renderer inside a real Electron `BrowserWindow` with hot reload. In development, the viewport inspector can switch between the compact, standard, and reference desktop sizes.
The renderer uses the fixed development port `4175` with strict port checking; `5173` remains free for other projects.
Development also exposes a CDP endpoint on `127.0.0.1:9223` for visual QA page screenshots (no desktop focus steal).

For a production-style desktop check that does not depend on a browser tab, run:

```bash
npm run preview:desktop
```

To reproduce one of the exact desktop review sizes in PowerShell, set
`PORTALK_WINDOW_PRESET` to `compact`, `standard`, or `reference` before running the preview.

## Architecture

- `src/main`: Electron main process and desktop window behavior
- `src/preload`: minimal context bridge
- `src/renderer/src/app`: application shell and screens
- `src/renderer/src/components`: reusable visual primitives and product components
- `src/renderer/src/design-system`: global tokens and base styles
- `src/renderer/src/data/contracts`: frontend boundary types
- `src/renderer/src/data/adapters`: mock/backend adapter seam
- `src/renderer/src/data/fixtures`: replaceable development data

See `AGENTS.md` for non-negotiable implementation rules and `DESIGN.md` for the locked visual direction.

