# Antigravity Chinese Overlay

Turn the English-only Antigravity desktop UI into a bilingual one: **the English stays exactly where it is, and a smaller, semi-transparent Chinese translation appears right after it.**

| Home | Settings |
|---|---|
| ![Home screen with Chinese overlay](docs/images/home.png) | ![Settings page with Chinese overlay](docs/images/settings.png) |

*Every English label keeps its place; the Chinese translation sits beside it in a lighter, smaller face, so you can read either one.*

Nothing is modified on disk inside the app. The overlay lives in the page at runtime and disappears the moment you stop the service.

---

## Why this exists

Antigravity ships an English-only interface, and its own settings have no language option. Two facts make a non-invasive workaround possible:

- It is an **Electron** app, so every window is a Chromium page.
- Chromium can expose those pages over the **DevTools protocol** when launched with `--remote-debugging-port`.

Windows UI Automation cannot see inside an Electron `WebView` — it stops at the widget boundary — so the DevTools protocol is the only way to reach the DOM without patching the app.

---

## Requirements

- **Node.js 22 or newer** (uses the built-in `WebSocket`; there are no npm dependencies)
- **Antigravity** desktop app
- Windows, macOS, or Linux for the service itself; shortcut helpers are Windows-only for now

---

## Install

```bash
git clone <this repo> antigravity-zh
cd antigravity-zh
```

There is nothing to install — it is a dependency-free Node script.

---

## Usage

### 1. Start Antigravity with a debug port

The flag must be part of the launch arguments. The reliable way is to edit the shortcut.

**Windows**

```powershell
powershell -ExecutionPolicy Bypass -File scripts/windows/set-shortcut.ps1
```

This adds `--remote-debugging-port=9222` to the desktop and Start Menu shortcuts, keeping a `.bak-agy-zh` copy of each. To undo:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/windows/set-shortcut.ps1 -Revert
```

**macOS / Linux** — edit your launcher so it runs:

```bash
Antigravity --remote-debugging-port=9222
```

Then start Antigravity from that launcher.

### 2. Run the service

```bash
node bin/agy-zh.js
```

You should see something like:

```
14:08:11 [info] watching 127.0.0.1:9222 (overlay v2)
14:08:12 [info] injected Antigravity -> {"version":"2","dictSize":670,"spans":309,"inserted":309}
```

Every Antigravity window is now bilingual.

### 3. Stop it

Press `Ctrl+C` in the terminal, or from another shell:

```bash
node bin/agy-clean.js
```

Either way the UI returns to plain English. Note that the two do different
things and you usually want both:

| Command | Effect |
|---|---|
| `Ctrl+C` / SIGTERM | Stops watching, and clears the pages it is attached to |
| `agy-clean` | Clears the pages only — useful after the service was killed |

Killing the process outright (`taskkill /F`) leaves the labels in place, because
they live in the page rather than in the service. `agy-clean` is the way back.

### Options

| Flag | Meaning |
|---|---|
| `-p, --port <n>` | Debug port (default `9222`) |
| `--version <v>` | Overlay version tag; bump it to force a re-injection |
| `-q, --quiet` | Only warnings and errors |
| `-h, --help` | Usage |

`agy-clean` takes `-p, --port <n>` as well.

---

## How it works

```
 ┌──────────────┐   DevTools protocol    ┌────────────────────┐
 │  agy-zh.js   │ ─────────────────────► │ Antigravity window │
 │  (Node)      │   Runtime.evaluate     │  (Chromium page)   │
 └──────────────┘                        └────────────────────┘
        │                                          ▲
        │ Page.addScriptToEvaluateOnNewDocument     │ overlay runs
        └──────────────────────────────────────────┘
```

1. **Discover** — poll `http://127.0.0.1:<port>/json/list` for page targets, skipping `data:` and `devtools://` URLs.
2. **Register** — for each page, call `Page.addScriptToEvaluateOnNewDocument` with the overlay source. Chromium then runs it *before any of the app's own scripts* on every navigation, so a reload comes back already translated.
3. **Inject now** — the same source is evaluated once in the current document so the open window updates immediately.
4. **Observe** — inside the page, a `TreeWalker` finds text nodes, looks each trimmed string up in the dictionary, and on a hit inserts `<span data-agy-zh>` **after** the original node. The original is never rewritten, which is what keeps the English visible.
5. **Repair** — React re-renders blow our spans away. A `MutationObserver` handles the common case immediately, and a 1.2 s sweep catches the rest.
6. **Health check** — the service re-probes each page every 2.5 s. If the overlay is missing or the wrong version, it is re-injected.

### The overlay's rules

- Skips `SCRIPT`, `STYLE`, `NOSCRIPT`, `CODE`, `PRE`, `TEXTAREA`, `INPUT`, `SVG`.
- Skips anything inside `[contenteditable="true"]` — typing in the composer must not be disturbed.
- Skips already-processed spans, and any subtree marked `data-agy-zh-ignore`.
- Styling is `opacity: 0.55`, `font-size: 0.88em`, `margin-left: 0.35em`, `pointer-events: none` — readable but clearly secondary.

---

## Adding translations

Everything lives in [`src/dictionary.js`](src/dictionary.js):

```js
export const dictionary = {
  "New Conversation": "新建对话",
  "Copied to clipboard": "已复制到剪贴板",
};
```

Keys are matched against the **trimmed text content** of a node, so they are exact and case-sensitive. Anything missing just stays English — a partial dictionary degrades gracefully.

After editing, restart the service (or bump `--version`).

### Runtime-assembled strings

Some strings never appear as literals: shortcut help is built as `Shortcut Ctrl+B for Toggle Sidebar`. Those are handled by `actions` plus three pattern rules in `src/overlay.js`:

```
Shortcut <keys> for <action>          →  「<action>」的快捷键：<keys>
Add shortcut for <action>             →  为「<action>」添加快捷键
Remove shortcut <keys> for <action>   →  移除「<action>」的快捷键 <keys>
```

---

## Deliberately not translated

| What | Why |
|---|---|
| Model names (`Gemini 4 Hydrogen`, `Claude Opus 4.6`) | Product names; translating them makes the UI harder to map onto the docs |
| Project names, file paths, emails | User data |
| Marketplace marketing copy | Third-party vendor descriptions, not app chrome |
| Terminal, PDF preview, code editor | Rendered to `<canvas>` — there are no text nodes to replace |
| `placeholder` attributes | Changing them interferes with input behaviour |
| Cross-origin plugin panels | Separate origins; the overlay cannot reach into them |

---

## Security

`--remote-debugging-port` binds to `127.0.0.1` only, so nothing on the network can reach it. It does mean **any local process can read and drive those pages** while the flag is set. If that trade is unacceptable, revert the shortcut and don't run the service — the two together are the feature, so removing either disables it.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `nothing is listening on 127.0.0.1:9222` | Antigravity was not started with the flag | Start it from the patched shortcut |
| Started but nothing translated | Only `data:` targets — the app is still booting | Wait a few seconds; the poll picks it up |
| Translations vanish for a moment | React re-render | Expected; repaired within ~1.2 s |
| Some strings stay English | Not in the dictionary yet | Add them to `src/dictionary.js` |
| Everything broke after an app update | New UI strings, or the port changed | Re-check the shortcut arguments and add entries |

---

## Development

```bash
node --test test/        # unit tests for the dictionary and pattern rules
node bin/agy-zh.js -p 9333
```

The project is plain ESM with no build step:
- `bin/agy-zh.js` — CLI entry
- `src/cdp.js` — a small DevTools-protocol client over the built-in `WebSocket`
- `src/overlay.js` — the injected script (kept as a string, no imports)
- `src/binder.js` — one page: register, inject, repair
- `src/service.js` — target discovery and the polling loops
- `src/dictionary.js` — the translations

---

## License

MIT — see [LICENSE](LICENSE).

This project is not affiliated with Google. It only reads the app's rendered DOM at runtime and writes nothing to the installation directory.
