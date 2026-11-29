# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.2]

### Fixed

- The service no longer dies when a page's DevTools socket closes. `CDPConnection`
  extends `EventEmitter`, and an `error` event with no listener is rethrown by
  Node as an uncaught exception, so closing or restarting Antigravity killed the
  process and left the UI English-only until the service was started by hand.
  The event is now emitted only when something listens, in-flight requests are
  rejected on close instead of hanging, and the entry point logs stray
  exceptions instead of exiting.
- Pages that were attached before their document had a body stayed inert: the
  overlay returned without arming its observer, yet reported the right version,
  so the health check never repaired them. `start()` now retries until the body
  exists, and the health check also verifies the observer is running.
- Timer callbacks no longer raise unhandled rejections; the poll and health
  passes log the failure and keep running.

## [1.0.1]

### Fixed

- Stopping the service now removes the overlay from pages that are already open.
  Previously only the registration for future navigations was removed, so a
  window that had been translated kept its Chinese labels until it was
  reloaded — which made "stop" look like it had done nothing.
- `Page.removeScriptToEvaluateOnNewDocument` was called with a cleared
  identifier, so the registration it was meant to remove stayed behind.

### Added

- `agy-clean` (`bin/agy-clean.js`): strip the overlay from every open page
  without stopping the service. Useful after a hard kill.

## [1.0.0]

First release.

### Added

- Bilingual overlay for the Antigravity desktop UI: English text is left in
  place and a smaller, semi-transparent Chinese translation is inserted after
  it.
- Dependency-free service (`bin/agy-zh.js`) that discovers Antigravity pages
  over the DevTools protocol and keeps the overlay attached.
- Overlay registration via `Page.addScriptToEvaluateOnNewDocument`, so a
  reloaded page comes back already translated.
- Self-healing: a `MutationObserver`, a 1.2 s sweep, and a 2.5 s health check
  put the overlay back after React re-renders delete it.
- Dictionary of ~670 UI strings covering the sidebar, home screen, all settings
  pages, permissions, keyboard shortcuts, and feedback form.
- Pattern rules for runtime-assembled shortcut help strings
  (`Shortcut <keys> for <action>`).
- Windows shortcut helper (`scripts/windows/set-shortcut.ps1`) that adds
  `--remote-debugging-port` and keeps a `.bak-agy-zh` backup; `-Revert` undoes it.
- Unit tests for the dictionary and the overlay source builder.

### Known limitations

- Requires the app to be launched with `--remote-debugging-port`.
- Canvas-rendered surfaces (terminal, PDF preview, code editor), cross-origin
  plugin panels, and `placeholder` attributes are not translated.
- Third-party marketplace marketing copy is intentionally left alone.
