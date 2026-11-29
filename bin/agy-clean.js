#!/usr/bin/env node
/**
 * agy-clean — remove the overlay from every open page without stopping
 * Antigravity.
 *
 * Running the service leaves the overlay registered on each page. Stopping the
 * service removes the registration, but a page that is already open keeps the
 * Chinese spans it was given. This command walks the debug port and tells each
 * page to clean up, which is what "stop" should mean from the user's side.
 */

import process from 'node:process';
import { listTargets, CDPConnection } from '../src/cdp.js';

function parsePort(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' || arg === '-p') return Number(argv[++i]);
    if (arg.startsWith('--port=')) return Number(arg.slice(7));
  }
  return 9222;
}

function isEligible(target) {
  if (target.type !== 'page') return false;
  const url = target.url || '';
  if (url.startsWith('data:')) return false;
  if (url.startsWith('devtools://')) return false;
  return /^https?:\/\/(127\.0\.0\.1|localhost)/.test(url);
}

async function main() {
  const port = parsePort(process.argv.slice(2));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    process.stderr.write(`agy-clean: invalid port ${port}\n`);
    process.exit(2);
  }

  let targets;
  try {
    targets = await listTargets(port);
  } catch (err) {
    process.stderr.write(
      `agy-clean: cannot reach 127.0.0.1:${port} (${err.message}). ` +
        'Is Antigravity running with --remote-debugging-port?\n',
    );
    process.exit(1);
  }

  const pages = targets.filter(isEligible);
  if (pages.length === 0) {
    process.stdout.write('agy-clean: no pages to clean\n');
    return;
  }

  let cleaned = 0;
  for (const page of pages) {
    let conn;
    try {
      conn = await CDPConnection.open(page.webSocketDebuggerUrl, { timeoutMs: 8000 });
      await conn.send('Runtime.enable').catch(() => {});
      const removed = await conn.evaluate(
        `(() => {
           if (!window.__AGY_ZH__ || !window.__AGY_ZH__.stop) return 0;
           const before = document.querySelectorAll('[data-agy-zh]').length;
           window.__AGY_ZH__.stop();
           delete window.__AGY_ZH__;
           return before;
         })()`,
        6000,
      );
      cleaned++;
      process.stdout.write(`cleaned ${page.title || page.url} (${removed} labels removed)\n`);
    } catch (err) {
      process.stderr.write(`skip ${page.title || page.url}: ${err.message}\n`);
    } finally {
      conn?.close();
    }
  }

  process.stdout.write(`agy-clean: ${cleaned}/${pages.length} page(s) cleaned\n`);
}

main().catch((err) => {
  process.stderr.write(`agy-clean: ${err.stack || err.message}\n`);
  process.exit(1);
});
