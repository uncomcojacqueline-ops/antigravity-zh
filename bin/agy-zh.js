#!/usr/bin/env node
/**
 * agy-zh — keep the Antigravity desktop UI translated into Chinese.
 *
 * Antigravity is an Electron app, so its windows are Chromium pages reachable
 * over the DevTools protocol. Start it with --remote-debugging-port and this
 * service will inject a bilingual overlay into every page.
 */

import process from 'node:process';
import { TranslationService } from '../src/service.js';

const DEFAULTS = {
  port: 9222,
  // Bumped whenever the injected overlay source changes, so pages still holding
  // an older copy are repaired instead of being mistaken for healthy.
  version: '2',
};

function parseArgs(argv) {
  const opts = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--port':
      case '-p':
        opts.port = Number(argv[++i]);
        break;
      case '--version':
        opts.version = String(argv[++i]);
        break;
      case '--quiet':
      case '-q':
        opts.quiet = true;
        break;
      case '--help':
      case '-h':
        printHelp();
        process.exit(0);
        break;
      default:
        if (arg.startsWith('--port=')) opts.port = Number(arg.slice(7));
        else if (arg.startsWith('--version=')) opts.version = arg.slice(10);
        break;
    }
  }
  if (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535) {
    throw new Error(`invalid port: ${opts.port}`);
  }
  return opts;
}

function printHelp() {
  process.stdout.write(`agy-zh — Chinese overlay for the Antigravity desktop app

Usage
  agy-zh [--port 9222] [--quiet]

Options
  -p, --port <n>     Debug port Antigravity was started with (default: 9222)
      --version <v>  Overlay version tag, bumps force re-injection
  -q, --quiet        Only log warnings and errors
  -h, --help         Show this help

Before running
  Antigravity must be started with the debug flag, for example via a desktop
  shortcut whose target is:

    Antigravity.exe --remote-debugging-port=9222

  See README.md for a helper script that edits the shortcut for you.
`);
}

function makeLogger(quiet) {
  const stamp = () => new Date().toLocaleTimeString('en-GB');
  return (level, message) => {
    if (quiet && level === 'info') return;
    const stream = level === 'warn' || level === 'error' ? process.stderr : process.stdout;
    stream.write(`${stamp()} [${level}] ${message}\n`);
  };
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`agy-zh: ${err.message}\n`);
    process.exit(2);
  }

  const log = makeLogger(opts.quiet);
  const service = new TranslationService({ port: opts.port, version: opts.version, logger: log });

  const shutdown = async (signal) => {
    log('info', `received ${signal}, shutting down`);
    await service.stop();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  // The service already swallows expected failures, but a stray rejection must
  // not take the process down: the user would see the overlay silently vanish.
  process.on('unhandledRejection', (reason) => {
    log('warn', `unhandled rejection: ${reason?.message || reason}`);
  });
  process.on('uncaughtException', (err) => {
    log('warn', `uncaught exception: ${err?.message || err}`);
  });
  // Leave a trace whenever the process ends: a bare exit with no log line is
  // otherwise indistinguishable from being killed, and hides the real cause.
  process.on('exit', (code) => {
    try {
      log('info', `exit ${code}`);
    } catch {
      /* the streams may already be gone */
    }
  });

  service.start();

  // A one-shot connectivity probe makes the common failure obvious right away
  // instead of leaving the user staring at an untranslated window.
  setTimeout(async () => {
    if (service.bindingCount > 0) return;
    try {
      await fetch(`http://127.0.0.1:${opts.port}/json/version`, {
        signal: AbortSignal.timeout(2000),
      });
      log('warn', `port ${opts.port} is open but no translatable page was found yet`);
    } catch {
      log(
        'warn',
        `nothing is listening on 127.0.0.1:${opts.port} — start Antigravity with ` +
          `--remote-debugging-port=${opts.port}`,
      );
    }
  }, 5000);
}

main().catch((err) => {
  process.stderr.write(`agy-zh: ${err.stack || err.message}\n`);
  process.exit(1);
});
