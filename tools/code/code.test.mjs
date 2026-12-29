import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { onApplePhone, readCode } from '../../public/code/code.js';

test('the code is six digits after the #, and nothing else is', () => {
  assert.deepEqual(readCode('#347179'), { code: '347179', web: false });
  assert.deepEqual(readCode('#007179-web'), { code: '007179', web: true });
  for (const no of ['', '#', '#34717', '#3471799', '#347179x', '#<b>1</b>', '#call 5015551234', undefined]) assert.equal(readCode(no), null);
});

test('the app is offered only where its link works', () => {
  assert.equal(onApplePhone({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)' }), true);
  assert.equal(onApplePhone({ userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 9)' }), false);
});

test('nothing from outside, no analytics, not in search', () => {
  const html = readFileSync('public/code/index.html', 'utf8');
  const loaded = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(loaded.every((u) => u.startsWith('/') || u === 'nohm://open'), loaded.join(' '));
  assert.match(html, /noindex, nofollow/);
  for (const f of ['index.html', 'page.js', 'code.js'])
    assert.doesNotMatch(readFileSync(`public/code/${f}`, 'utf8'), /fetch\(|sendBeacon|gtag|fbq|analytics\.|track\(/);
  assert.doesNotMatch(readFileSync('public/sitemap.xml', 'utf8'), /nohm\.app\/code/);
});
