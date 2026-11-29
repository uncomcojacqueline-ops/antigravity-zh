/**
 * Minimal CDP (Chrome DevTools Protocol) client.
 *
 * Uses Node's built-in WebSocket (Node 22+), so there are no dependencies.
 * Only what this project needs: connect, send commands, receive results.
 */

import { EventEmitter } from 'node:events';

export class CDPConnection extends EventEmitter {
  #ws;
  #nextId = 0;
  #pending = new Map();
  #closed = false;

  constructor(webSocketUrl, { timeoutMs = 20000 } = {}) {
    super();
    this.timeoutMs = timeoutMs;
    this.#ws = new WebSocket(webSocketUrl);
    this.#ws.addEventListener('message', (ev) => this.#onMessage(ev.data));
    this.#ws.addEventListener('close', () => {
      this.#closed = true;
      this.#failPending(new Error('connection closed'));
      // Nobody is required to listen for this, so it must never throw.
      if (this.listenerCount('close') > 0) this.emit('close');
    });
    this.#ws.addEventListener('error', () => {
      this.#closed = true;
      this.#failPending(new Error('websocket error'));
      // 'error' is special on EventEmitter: an unhandled one is rethrown as an
      // uncaught exception and takes the whole process down. The service reacts
      // to the 'close' that always follows, so only emit when someone listens.
      if (this.listenerCount('error') > 0) this.emit('error', new Error('websocket error'));
    });
  }

  /** Reject everything still in flight so callers do not hang until timeout. */
  #failPending(error) {
    for (const { reject, timer } of this.#pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.#pending.clear();
  }

  get closed() {
    return this.#closed;
  }

  static open(url, options) {
    const conn = new CDPConnection(url, options);
    return new Promise((resolve, reject) => {
      const onOpen = () => {
        conn.off('error', onError);
        resolve(conn);
      };
      const onError = (err) => {
        conn.off('open', onOpen);
        reject(err);
      };
      conn.#ws.addEventListener('open', onOpen, { once: true });
      conn.once('error', onError);
    });
  }

  #onMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : Buffer.from(raw).toString('utf8'));
    } catch {
      return;
    }
    if (msg.id && this.#pending.has(msg.id)) {
      const { resolve, reject, timer } = this.#pending.get(msg.id);
      this.#pending.delete(msg.id);
      clearTimeout(timer);
      if (msg.error) {
        reject(new Error(`${msg.error.message || 'CDP error'} ${JSON.stringify(msg.error.data ?? '')}`.trim()));
      } else {
        resolve(msg.result);
      }
      return;
    }
    if (msg.method) this.emit('event', msg.method, msg.params);
  }

  send(method, params = {}, timeoutMs = this.timeoutMs) {
    if (this.#closed) return Promise.reject(new Error('connection closed'));
    const id = ++this.#nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`timeout: ${method}`));
      }, timeoutMs);
      this.#pending.set(id, { resolve, reject, timer });
      this.#ws.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Evaluate an expression in the page, returning its value. */
  async evaluate(expression, timeoutMs) {
    const result = await this.send(
      'Runtime.evaluate',
      { expression, returnByValue: true, awaitPromise: true },
      timeoutMs,
    );
    if (result.exceptionDetails) {
      const desc =
        result.exceptionDetails.exception?.description ||
        result.exceptionDetails.text ||
        'evaluation failed';
      throw new Error(desc);
    }
    return result.result.value;
  }

  close() {
    if (this.#closed) return;
    try {
      this.#ws.close();
    } catch {
      /* ignore */
    }
  }
}

/** Fetch the browser-level /json/version payload. */
export async function browserVersion(port, timeoutMs = 3000) {
  const res = await fetch(`http://127.0.0.1:${port}/json/version`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** List debuggable targets. */
export async function listTargets(port, timeoutMs = 3000) {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
