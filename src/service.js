/**
 * The service loop: watch the debug port, keep every Antigravity page translated.
 *
 * Antigravity restarts, reloads pages, and drops DevTools connections whenever
 * it feels like it. The loop is written to treat all three as normal events: it
 * never exits on a connection error, and it re-attaches as soon as a target
 * comes back.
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
  // Set once the port has been seen, so the "nothing listening" warning is
  // logged when Antigravity disappears instead of on every poll.
  #sawPort = false;

  constructor({ port = 9222, version = '2', logger } = {}) {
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
      let targets;
      try {
        targets = await listTargets(this.#port);
        if (!this.#sawPort) {
          this.#sawPort = true;
          this.#log('info', `connected to 127.0.0.1:${this.#port}`);
        }
      } catch (err) {
        if (this.#sawPort) {
          this.#log('info', `lost 127.0.0.1:${this.#port}, waiting for Antigravity to come back`);
          this.#sawPort = false;
          for (const binding of this.#bindings.values()) binding.close();
          this.#bindings.clear();
        }
        return;
      }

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
    // Iterate a copy: check() can drop a binding.
    for (const [id, binding] of [...this.#bindings]) {
      try {
        await binding.check(this.#log);
      } catch (err) {
        this.#log('warn', `health check failed ${binding.label}: ${err.message}`);
      }
      if (!binding.isConnected) this.#bindings.delete(id);
    }
  }

  start() {
    this.#stopping = false;
    this.#log('info', `watching 127.0.0.1:${this.#port} (overlay v${this.#version})`);

    // Never let a timer callback reject unhandled: a rejected promise from a
    // timer used to be enough to kill the process (Node exits on an unhandled
    // rejection), and a peer that vanishes mid-request is the normal case here.
    const guard = (promise, what) =>
      promise.catch((err) => this.#log('warn', `${what} failed: ${err.message}`));

    guard(this.#poll(), 'poll');

    // These timers deliberately keep the event loop alive: without them the
    // process would have nothing left to do and exit immediately, which looks
    // exactly like a crash from the outside.
    this.#pollTimer = setInterval(() => guard(this.#poll(), 'poll'), POLL_INTERVAL_MS);
    this.#healthTimer = setInterval(() => guard(this.#health(), 'health'), HEALTH_INTERVAL_MS);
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
