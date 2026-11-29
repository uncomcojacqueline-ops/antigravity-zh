# Contributing

Thanks for wanting to help. This project stays deliberately small — one
dependency-free Node process and a dictionary. Please keep it that way.

## Ground rules

- **No dependencies.** Node 22 ships a `WebSocket` and a `fetch`, which is
  everything this needs. A PR that adds a package needs a very good reason.
- **No build step.** `src/` is what runs. The overlay in particular is kept as a
  string so it can be handed straight to `Page.addScriptToEvaluateOnNewDocument`.
- **Nothing writes to the Antigravity installation directory.** Ever. The whole
  point is that uninstalling is `git rm -rf`.

## Adding translations

This is the most useful contribution and requires no JavaScript.

Open `src/dictionary.js` and add entries:

```js
export const dictionary = {
  "Some English string": "某段中文",
};
```

Rules:

1. Keys match the **trimmed** `textContent` of a DOM text node. Copy the string
   exactly as it appears in the UI, including punctuation and capitalisation.
2. Leave model names, product names, project names, file paths, and email
   addresses untranslated — see the table in the README.
3. Prefer natural Chinese over literal word-for-word rendering. If a button
   says "Proceed in Sandbox", "在沙箱中执行" reads better than "在沙箱中继续".
4. Keep terminology consistent — "智能体" for agent, "对话" for conversation,
   "工作区" for workspace, "项目" for project.

### Finding strings that are still untranslated

With Antigravity running and the service attached, paste this into the page
through the DevTools protocol (or adapt it into a script):

```js
const untranslated = new Set();
const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
  acceptNode(node) {
    const el = node.parentElement;
    if (!el) return NodeFilter.FILTER_REJECT;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE'].includes(el.tagName)) {
      return NodeFilter.FILTER_REJECT;
    }
    if (el.closest('[data-agy-zh]')) return NodeFilter.FILTER_REJECT;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return NodeFilter.FILTER_REJECT;
    return NodeFilter.FILTER_ACCEPT;
  },
});
let node;
while ((node = walker.nextNode())) {
  const text = (node.nodeValue || '').trim();
  if (!text || !/[A-Za-z]/.test(text) || text.length > 160) continue;
  if (window.__AGY_ZH__.dict[text]) continue;
  untranslated.add(text);
}
[...untranslated].sort().join('\n');
```

Note that strings only appear in the DOM once you navigate to the screen that
shows them, so visit the settings pages, dialogs, and menus you care about.

## Changing behaviour

- `src/overlay.js` — what happens inside the page. It must remain a
  self-contained IIFE with no imports. `buildOverlaySource` substitutes the
  dictionary and action table via JSON.
- `src/binder.js` — per-page lifecycle: register the script, inject once, and
  repair when a page loses it.
- `src/service.js` — target discovery and the polling loops.
- `src/cdp.js` — the protocol client. Keep it minimal.

If you change the overlay's behaviour (not just its content), bump the version
you pass to the service, or callers with an older copy registered on a page will
keep running it until they navigate.

## Before opening a PR

```bash
npm test
```

All tests must pass. If you touched `src/overlay.js`, also run the service
against a live Antigravity window and confirm the overlay still appears — the
unit tests cover the builder, not the page.

Describe what you tested manually in the PR body. A screenshot of before/after
is worth more than a paragraph.

## Reporting a bug

Include:

- Antigravity version (visible in **Settings → Application**)
- OS and Node version (`node --version`)
- The service log, and whether the debug port was reachable
  (`curl http://127.0.0.1:9222/json/version`)
- Which screen, and what the text looked like before and after
