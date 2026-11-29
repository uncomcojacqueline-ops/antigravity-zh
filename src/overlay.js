/**
 * The overlay that runs inside the Antigravity renderer.
 *
 * This source is serialised and injected through
 * Page.addScriptToEvaluateOnNewDocument, so it must be a self-contained IIFE:
 * no imports, no build step, no references to this module's scope.
 *
 * Strategy
 *   - Walk visible text nodes, look each one up in the dictionary.
 *   - On a hit, insert a <span data-agy-zh> *after* the original text node and
 *     leave the original untouched, so the English stays readable.
 *   - React re-renders delete our spans; a MutationObserver plus a slow sweep
 *     puts them back.
 */

const OVERLAY_SOURCE = String.raw`
(function () {
  'use strict';

  var CONFIG = __AGY_ZH_CONFIG__;
  var DICT = CONFIG.dictionary || {};
  var VERSION = CONFIG.version;

  var SKIP_TAGS = { SCRIPT:1, STYLE:1, NOSCRIPT:1, CODE:1, PRE:1, TEXTAREA:1, INPUT:1, SVG:1, PATH:1 };

  // Shortcut help strings are assembled at runtime, so they cannot live in the
  // dictionary verbatim. These rules translate the action name inside them.
  var ACTION_ZH = __AGY_ZH_ACTIONS__;

  function translatePattern(text) {
    var m;
    if ((m = /^Add shortcut for (.+)$/.exec(text))) {
      var a = ACTION_ZH[m[1]];
      return a ? 'Add a shortcut for "' + a + '"' : null;
    }
    if ((m = /^Remove shortcut (.+) for (.+)$/.exec(text))) {
      var b = ACTION_ZH[m[2]];
      return b ? 'Remove the shortcut ' + m[1] + ' for "' + b + '"' : null;
    }
    if ((m = /^Shortcut (.+) for (.+)$/.exec(text))) {
      var c = ACTION_ZH[m[2]];
      return c ? '"' + c + '" shortcut: ' + m[1] : null;
    }
    return null;
  }

  function lookup(text) {
    var direct = DICT[text];
    if (direct) return direct;
    return translatePattern(text);
  }

  var spans = new WeakMap();
  var enabled = false;
  var observer = null;
  var sweepTimer = null;
  var startTimer = null;
  var insertCount = 0;

  var SPAN_STYLE = [
    'display:inline',
    'margin-left:0.35em',
    'opacity:0.55',
    'font-size:0.88em',
    'font-weight:400',
    'color:inherit',
    'letter-spacing:0.02em',
    'white-space:nowrap',
    'pointer-events:none',
    'user-select:none'
  ].join(';');

  function usable(node) {
    var el = node.parentElement;
    if (!el) return false;
    if (SKIP_TAGS[el.tagName]) return false;
    if (el.closest('[data-agy-zh]')) return false;
    if (el.closest('[contenteditable="true"]')) return false;
    if (el.closest('[data-agy-zh-ignore]')) return false;
    if (el.isContentEditable) return false;
    return true;
  }

  function makeSpan(zh) {
    var s = document.createElement('span');
    s.setAttribute('data-agy-zh', '1');
    s.textContent = zh;
    s.style.cssText = SPAN_STYLE;
    return s;
  }

  function apply(node) {
    var raw = node.nodeValue;
    if (!raw) return;
    var text = raw.trim();
    if (!text) return;
    var zh = lookup(text);
    if (!zh) return;

    var existing = spans.get(node);
    if (existing) {
      if (existing.isConnected) return;
      try {
        var again = makeSpan(zh);
        node.parentNode.insertBefore(again, node.nextSibling);
        spans.set(node, again);
        insertCount++;
      } catch (e) {}
      return;
    }

    if (!usable(node)) return;
    try {
      var span = makeSpan(zh);
      node.parentNode.insertBefore(span, node.nextSibling);
      spans.set(node, span);
      insertCount++;
    } catch (e) {}
  }

  function sweep(root) {
    if (!enabled) return;
    var host = root || document.body;
    if (!host) return;
    var walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, null);
    var node;
    var guard = 0;
    while ((node = walker.nextNode())) {
      if (guard++ > 20000) break;
      var t = (node.nodeValue || '').trim();
      if (!t || !lookup(t)) continue;
      if (!usable(node)) continue;
      apply(node);
    }
  }

  function onChange(mutations) {
    if (!enabled) return;
    for (var i = 0; i < mutations.length; i++) {
      var m = mutations[i];
      if (m.type === 'characterData') {
        var t = (m.target.nodeValue || '').trim();
        if (t && lookup(t) && usable(m.target)) apply(m.target);
        continue;
      }
      for (var j = 0; j < m.addedNodes.length; j++) {
        var node = m.addedNodes[j];
        if (node.nodeType === 3) {
          var tn = (node.nodeValue || '').trim();
          if (tn && lookup(tn) && usable(node)) apply(node);
        } else if (node.nodeType === 1) {
          if (node.hasAttribute && node.hasAttribute('data-agy-zh')) continue;
          sweep(node);
        }
      }
    }
  }

  function stats() {
    return {
      version: VERSION,
      dictSize: Object.keys(DICT).length,
      spans: document.querySelectorAll('[data-agy-zh]').length,
      inserted: insertCount,
      running: enabled
    };
  }

  function start() {
    if (enabled) return stats();
    if (!document.body) {
      // Injected before the document has a body (a reload, or an attach that
      // raced the parser). Without a retry the overlay would sit there inert
      // while every later check sees the right version and does nothing, which
      // is how a page ends up English-only after a restart.
      if (!startTimer) {
        startTimer = setTimeout(function () {
          startTimer = null;
          start();
        }, 100);
      }
      return stats();
    }
    enabled = true;
    sweep(document.body);

    observer = new MutationObserver(onChange);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });

    sweepTimer = setInterval(function () {
      if (enabled && document.body) sweep(document.body);
    }, 1200);

    if (document.title && lookup(document.title)) {
      document.title = lookup(document.title);
    }
    return stats();
  }

  function stop() {
    enabled = false;
    if (startTimer) { clearTimeout(startTimer); startTimer = null; }
    if (observer) { observer.disconnect(); observer = null; }
    if (sweepTimer) { clearInterval(sweepTimer); sweepTimer = null; }
    document.querySelectorAll('[data-agy-zh]').forEach(function (el) { el.remove(); });
    return stats();
  }

  window.__AGY_ZH__ = {
    version: VERSION,
    start: start,
    stop: stop,
    stats: stats,
    running: function () { return enabled; },
    lookup: lookup,
    dict: DICT
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
`;

/**
 * Build the source injected into the page.
 *
 * @param {object} options
 * @param {Record<string,string>} options.dictionary
 * @param {Record<string,string>} options.actions  Runtime-assembled string parts.
 * @param {string} options.version
 * @returns {string}
 */
export function buildOverlaySource({ dictionary, actions = {}, version }) {
  return OVERLAY_SOURCE.replace('__AGY_ZH_CONFIG__', () =>
    JSON.stringify({ dictionary, version }),
  ).replace('__AGY_ZH_ACTIONS__', () => JSON.stringify(actions));
}
