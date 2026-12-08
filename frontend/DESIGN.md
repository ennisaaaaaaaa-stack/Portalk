# Portalk visual system

Portalk is a dark desktop workbench for conversations, agents, project architecture, and files. It should feel quiet, precise, spatial, and slightly otherworldly without becoming a game HUD.

## Locked direction

- Background: replaceable application backdrop; the current calibration asset is
  `src/renderer/src/assets/backgrounds/orbit-glass-calibration-v1.png`, with global intensity controlled by `--orbit-background-alpha`.
- Structure: charcoal glass panels with restrained silver edges.
- Signal: cool blue is reserved for focus, selection, active work, and important actions.
- Metal: liquid or reflective effects appear only at selected frame corners, end caps, icons, or hover states. They do not run continuously across every surface.
- Motion: mostly still. Hover and state changes wake local movement briefly, then return to rest.
- Density: enough negative space to read hierarchy immediately. Detail appears on demand.
- Chinese typography: STZhongsong / 华文中宋. Inter is reserved for Latin text, numbers, time, and dense status data.

## Locked chat-shell geometry

- The upper navigation is a half-open eye embedded into the window edge; the window edge is the upper eyelid and the centered identity sphere is the pupil.
- The conversation list is a structural layer with date, time, weekday, and an interlocking Agent-orbit entry below it.
- Parallel Agent status is a floating upper-right window, not a full-height third column.
- The right context inspector is collapsed by default and appears first as a narrow structural seam.
- The composer is a bottom dock with restrained metallic end-cap treatment.

## Scaling

All interface typography and spacing follow the global UI scale. The app must remain usable at 1280×800 and preserve its intended composition at 1600×1000 and above.

## Data truth

The interface renders typed snapshots supplied by adapters. Fixtures are replaceable development inputs, never component-owned content.

