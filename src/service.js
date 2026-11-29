/**
 * The service loop: watch the debug port, keep every Antigravity page translated.
 */

import { listTargets } from './cdp.js';
import { PageBinding, HEALTH_INTERVAL_MS } from './binder.js';
import { buildOverlaySource } from './overlay.js';
import { dictionary, actions } from './dictionary.js';

const POLL_INTERVAL_MS = 2000;

/** Pages we never touch. */
function isEligible(target) {
  if (target.type !== 'page') return false;
  const url = target.url || '';
  if (url.startsWith('data:')) return false;
  if (url.startsWith('devtools://')) return false;
  if (url.startsWith('chrome-extension://')) return false;
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url)) return false;
  return true;
}

export class TranslationService {
  #port;
  #log;
  #bindings = new Map();
  #pollTimer = null;
  #healthTimer = null;
  #polling = false;
  #stopping = false;
  #version;
  #source;

  constructor({ port = 9222, version = '1', logger } = {}) {
    this.#port = port;
    this.#version = version;
    this.#log = logger || (() => {});
    this.#source = buildOverlaySource({ dictionary, actions, version });
  }

  get port() {
    return this.#port;
  }

  get bindingCount() {
    return this.#bindings.size;
  }

  async #poll() {
    if (this.#polling || this.#stopping) return;
    this.#polling = true;
    try {
      const targets = await listTargets(this.#port).catch((err) => {
        if (!/ECONNREFUSED|aborted|timeout/i.test(err.message)) {
          this.#log('warn', `target list failed: ${err.message}`);
        }
        return [];
      });

      const alive = new Set(targets.map((t) => t.id));
      for (const [id, binding] of this.#bindings) {
        if (!alive.has(id) || !binding.isConnected) {
          binding.close();
          this.#bindings.delete(id);
        }
      }

      for (const target of targets) {
        if (!isEligible(target)) continue;
        if (this.#bindings.has(target.id)) continue;
        const binding = new PageBinding(target, this.#source, this.#version);
        try {
          await binding.attach(this.#log);
          this.#bindings.set(target.id, binding);
        } catch (err) {
          binding.close();
          this.#log('warn', `attach failed ${target.title || target.id}: ${err.message}`);
        }
      }
    } finally {
      this.#polling = false;
    }
  }

  async #health() {
    for (const [id, binding] of [...this.#bindings]) {
      const repaired = await binding.check(this.#log).catch(() => false);
      if (!binding.isConnected) this.#bindings.delete(id);
      void repaired;
    }
  }

  start() {
    this.#stopping = false;
    this.#log('info', `watching 127.0.0.1:${this.#port} (overlay v${this.#version})`);
    void this.#poll();
    this.#pollTimer = setInterval(() => void this.#poll(), POLL_INTERVAL_MS);
    this.#healthTimer = setInterval(() => void this.#health(), HEALTH_INTERVAL_MS);
    return this;
  }

  async stop() {
    this.#stopping = true;
    if (this.#pollTimer) clearInterval(this.#pollTimer);
    if (this.#healthTimer) clearInterval(this.#healthTimer);
    this.#pollTimer = null;
    this.#healthTimer = null;

    // Undo the overlay in every page first, so quitting the service really does
    // return the UI to plain English — leaving the spans behind would make
    // "stop" look broken.
    await Promise.allSettled(
      [...this.#bindings.values()].map((binding) => binding.restore()),
    );
    this.#bindings.clear();
  }
}
