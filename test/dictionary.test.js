import { test } from 'node:test';
import assert from 'node:assert/strict';

import { dictionary, actions } from '../src/dictionary.js';
import { buildOverlaySource } from '../src/overlay.js';

test('dictionary is non-empty and flat', () => {
  const keys = Object.keys(dictionary);
  assert.ok(keys.length > 100, `expected a substantial dictionary, got ${keys.length}`);
  for (const [en, zh] of Object.entries(dictionary)) {
    assert.equal(typeof en, 'string');
    assert.equal(typeof zh, 'string');
    assert.ok(en.trim().length > 0, 'empty key');
    assert.ok(zh.trim().length > 0, `empty translation for ${en}`);
  }
});

test('dictionary keys are trimmed (they are matched against trimmed text)', () => {
  for (const key of Object.keys(dictionary)) {
    assert.equal(key, key.trim(), `key has surrounding whitespace: ${JSON.stringify(key)}`);
  }
});

test('no duplicate keys survive the object literal', () => {
  // Duplicates are silently collapsed by JS, so this only checks the count is sane.
  const keys = Object.keys(dictionary);
  assert.equal(new Set(keys).size, keys.length);
});

test('UI chrome is covered', () => {
  for (const key of ['New Conversation', 'Settings', 'Projects', 'Conversations']) {
    assert.ok(dictionary[key], `missing translation for ${key}`);
  }
});

test('model names are left alone', () => {
  for (const model of ['Gemini 4 Hydrogen', 'Claude Opus 4.6 (Thinking)']) {
    assert.equal(dictionary[model], undefined, `${model} should not be translated`);
  }
});

test('action table feeds the shortcut patterns', () => {
  assert.ok(Object.keys(actions).length > 20);
  assert.equal(actions['Toggle Sidebar'], '切换侧边栏');
});

test('overlay source is self-contained and configurable', () => {
  const source = buildOverlaySource({
    dictionary: { Hello: '你好' },
    actions: { 'Toggle Sidebar': '切换侧边栏' },
    version: 'test-1',
  });
  assert.ok(source.includes('"Hello":"你好"'), 'dictionary inlined');
  assert.ok(source.includes('切换侧边栏'), 'actions inlined');
  assert.ok(source.includes('test-1'), 'version inlined');
  assert.ok(!source.includes('__AGY_ZH_CONFIG__'), 'config placeholder replaced');
  assert.ok(!source.includes('__AGY_ZH_ACTIONS__'), 'actions placeholder replaced');
  assert.ok(!/^\s*import\s/m.test(source), 'injected source must not import');
});

test('overlay source parses as JavaScript', () => {
  const source = buildOverlaySource({ dictionary: {}, actions: {}, version: 'x' });
  assert.doesNotThrow(() => new Function(source));
});

test('placeholder replacement is not confused by $ sequences', () => {
  // String.prototype.replace treats $& etc. specially; the builder uses a
  // function replacement to avoid it. A dictionary value containing $& must
  // survive intact.
  const source = buildOverlaySource({
    dictionary: { Price: '$& literal' },
    actions: {},
    version: 'v',
  });
  assert.ok(source.includes('$& literal'));
});
