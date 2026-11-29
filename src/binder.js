/**
 * Injecting the overlay into a page and keeping it there.
 *
 * Two mechanisms do the work:
 *   1. Page.addScriptToEvaluateOnNewDocument — runs before any of the app's own
 *      JavaScript on every navigation, so a reloaded page comes back translated
 *      without the service having to notice and patch it.
 *   2. A periodic health check — if a page somehow ends up without the overlay
 *      (renderer crash recovery, a target that predates the registration), the
 *      service re-injects.
 */

import { CDPConnection } from './cdp.js';

const HEALTH_INTERVAL_MS = 2500;

export class PageBinding {
  #target;
  #source;
  #version;
  #conn = null;
  #scriptId = null;
  #failures = 0;

  constructor(target, source, version) {
    this.#target = target;
    this.#source = source;
    this.#version = version;
  }

  get targetId() {
    return this.#target.id;
  }

  get label() {
    return this.#target.title || this.#target.url || this.#target.id;
  }

  get isConnected() {
    return this.#conn !== null && !this.#conn.closed;
  }

  async attach(log) {
    const conn = await CDPConnection.open(this.#target.webSocketDebuggerUrl, {
      timeoutMs: 15000,
    });
    this.#conn = conn;
    conn.on('close', () => {
      this.#conn = null;
    });

    await conn.send('Page.enable').catch(() => {});
    await conn.send('Runtime.enable').catch(() => {});

    try {
      const { identifier } = await conn.send('Page.addScriptToEvaluateOnNewDocument', {
        source: this.#source,
      });
      this.#scriptId = identifier;
    } catch (err) {
      // Not fatal: the periodic check still keeps the current document working.
      log?.('warn', `registration failed on ${this.label}: ${err.message}`);
    }

    const state = await this.#probe();
    if (!this.#isCurrent(state)) {
      await this.#reapply();
      const stats = await this.#stats();
      log?.('info', `injected ${this.label} -> ${JSON.stringify(stats)}`);
    } else {
      log?.('info', `already active ${this.label}`);
    }
    return conn;
  }

  /** True when the page holds this version and its observer is actually running. */
  #isCurrent(state) {
    return state.version === this.#version && state.running;
  }

  async #probe() {
    try {
      // `running` matters: an overlay injected before the document had a body
      // used to stay inert forever, and the version alone looked healthy.
      const raw = await this.#conn.evaluate(
        '(() => {' +
          'const o = window.__AGY_ZH__;' +
          'if (!o) return "none";' +
          'const running = typeof o.running === "function" ? !!o.running()' +
          ' : (o.stats ? !!o.stats().running : true);' +
          'return String(o.version) + "|" + (running ? "on" : "off");' +
        '})()',
        5000,
      );
      const [version, flag] = String(raw).split('|');
      return { version, running: flag === 'on' };
    } catch {
      return { version: 'none', running: false };
    }
  }

  async #stats() {
    try {
      return await this.#conn.evaluate(
        'window.__AGY_ZH__ && window.__AGY_ZH__.stats ? window.__AGY_ZH__.stats() : null',
        5000,
      );
    } catch {
      return null;
    }
  }

  async #reapply() {
    const conn = this.#conn;
    if (!conn) return null;
    // A stale copy of a different version must be removed before re-running.
    await conn
      .evaluate(
        'window.__AGY_ZH__ && window.__AGY_ZH__.stop ? (window.__AGY_ZH__.stop(), 1) : 1',
        5000,
      )
      .catch(() => {});
    return conn.evaluate(`${this.#source}\n;window.__AGY_ZH__ ? window.__AGY_ZH__.stats() : null`, 8000);
  }

  /**
   * Called on the health timer. Returns true when the page needed a repair.
   *
   * A page that is mid-reload rejects every evaluation for a moment, which is
   * normal and must not be mistaken for a dead connection. Only drop the
   * binding after several consecutive failures.
   */
  async check(log) {
    if (!this.isConnected) return false;
    try {
      const state = await this.#probe();
      if (this.#isCurrent(state)) {
        this.#failures = 0;
        return false;
      }
      const stats = await this.#reapply();
      this.#failures = 0;
      log?.('info', `repair ${this.label} -> ${JSON.stringify(stats)}`);
      return true;
    } catch (err) {
      this.#failures += 1;
      if (this.#failures >= 5 || this.#conn?.closed) {
        log?.('warn', `dropping ${this.label}: ${err.message}`);
        this.close();
      }
      return false;
    }
  }

  /**
   * Detach from the page.
   *
   * Removing the registration only stops *future* documents from being
   * translated; the document that is already open keeps its spans. Callers that
   * want the page back to plain English use `restore()` instead, which also
   * tells the overlay to remove what it inserted.
   */
  close() {
    this.#unregister();
    this.#conn?.close();
    this.#conn = null;
  }

  /** Undo the overlay in the live page, then detach. */
  async restore() {
    if (this.isConnected) {
      await this.#conn
        .evaluate(
          'window.__AGY_ZH__ && window.__AGY_ZH__.stop ? (window.__AGY_ZH__.stop(), 1) : 1',
          5000,
        )
        .catch(() => {});
    }
    this.close();
  }

  #unregister() {
    if (!this.#scriptId || !this.isConnected) return;
    const identifier = this.#scriptId;
    this.#scriptId = null;
    this.#conn
      .send('Page.removeScriptToEvaluateOnNewDocument', { identifier })
      .catch(() => {});
  }
}

export { HEALTH_INTERVAL_MS };
