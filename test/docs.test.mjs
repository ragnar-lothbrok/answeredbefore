// Keeps the docs pages in step with the code, and free of anything loaded from elsewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { REVIEW_HEADER } from '../src/core/export.js';
import { STRONG, POSSIBLE } from '../src/core/match.js';
import { ROLES } from '../src/core/table.js';
import { saveSession } from '../src/core/session.js';
import { MAX_CELL } from '../src/core/xlsx.js';
import { LIBRARY_HEADER } from '../src/core/library.js';
import { protectSession, MIN_PASSPHRASE } from '../src/core/session.js';

const read = (name) => readFile(new URL(`../docs/${name}`, import.meta.url), 'utf8');
const pages = ['index.html', 'formats.html'];

test('docs: the formats page lists every review column, column role and session field', async () => {
  const html = await read('formats.html');
  for (const column of REVIEW_HEADER) assert.ok(html.includes(`<td>${column}</td>`), `review column "${column}"`);
  for (const role of ROLES) assert.ok(html.includes(`<td>${role}</td>`), `column role "${role}"`);
  const session = JSON.parse(saveSession({ past: [], fresh: null, decisions: new Map(), settings: { maxMonths: 12, watch: '', synonyms: '' } }));
  assert.ok(html.includes(`"format": "${session.format}"`) && html.includes(`"version": ${session.version}`));
  for (const key of [...Object.keys(session), ...Object.keys(session.settings)]) assert.ok(html.includes(`"${key}"`), `session field "${key}"`);
  assert.ok(html.includes(MAX_CELL.toLocaleString('en')));
});
test('docs: the score limits on the overview page are the ones in the code', async () => {
  const html = await read('index.html');
  const strong = Math.round(STRONG * 100); const possible = Math.round(POSSIBLE * 100);
  assert.ok(html.includes(`<td>${strong} to 100</td>`));
  assert.ok(html.includes(`<td>${possible} to ${strong - 1}</td>`));
  assert.ok(html.includes(`<td>Below ${possible}</td>`));
});
test('docs: no scripts, nothing loaded from other sites, and local links point at real files', async () => {
  const css = await read('style.css');
  assert.ok(!/@import|url\(/.test(css));
  for (const page of pages) {
    const html = await read(page);
    assert.ok(!/<script|<iframe|<img|<object|<embed|\son\w+\s*=|style\s*=/i.test(html), page);
    assert.deepEqual([...html.matchAll(/<link[^>]*href="([^"]*)"/g)].map((m) => m[1]), ['style.css'], page);
    for (const [, href] of html.matchAll(/<a[^>]*href="([^"]*)"/g)) {
      if (href.startsWith('https://github.com/ragnar-lothbrok/answeredbefore')) continue;
      assert.ok(!/^[a-z]+:|^\/\//i.test(href), `${page}: outside link ${href}`);
      // "../" is the tool itself, which the build puts one level above the docs.
      const target = href === '../' ? '../src/ui/index.html' : href.startsWith('../samples/') ? `..${href.slice(2)}` : `../docs/${href}`;
      await access(new URL(target.replace(/#.*/, ''), import.meta.url));
      if (href.includes('#')) assert.ok((await read('index.html')).includes(`id="${href.split('#')[1]}"`), `${page}: ${href}`);
    }
  }
});
test('docs: "Run it locally" has the same commands, in the same order, as the README', async () => {
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  const section = readme.slice(readme.indexOf('## Run it locally'), readme.indexOf('## Your files'));
  const fromReadme = [...section.matchAll(/```\n([\s\S]*?)```/g)].flatMap((m) => m[1].split('\n')).map((l) => l.trim()).filter(Boolean);
  const html = await read('index.html');
  const part = html.slice(html.indexOf('id="run-locally"'), html.indexOf('<h2>Limits</h2>'));
  const fromDocs = [...part.matchAll(/<pre><code>([\s\S]*?)<\/code><\/pre>/g)].flatMap((m) => m[1].split('\n')).map((l) => l.trim()).filter(Boolean);
  assert.ok(fromReadme.length >= 6);
  assert.deepEqual(fromDocs, fromReadme);
  // Both state the same test count.
  const said = [section, part].map((t) => t.match(/pass (\d+)/)[1]);
  assert.equal(said[0], said[1]);
});
test('docs: the library columns and the protected session format are the ones the code writes', async () => {
  const html = await read('formats.html');
  const library = html.slice(html.indexOf('The answer library'), html.indexOf('<h3>Formula injection</h3>'));
  for (const column of LIBRARY_HEADER) assert.ok(library.includes(`<td>${column}</td>`), `library column "${column}"`);
  const wrapped = JSON.parse(await protectSession('{}', 'x'.repeat(MIN_PASSPHRASE)));
  for (const [key, value] of Object.entries(wrapped.encrypted)) {
    assert.ok(html.includes(`"${key}": ${['salt', 'iv', 'data'].includes(key) ? '"(' : JSON.stringify(value)}`), `encrypted field "${key}"`);
  }
  assert.ok(html.includes(`at least ${MIN_PASSPHRASE} characters`));
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8');
  assert.ok(readme.includes(`at least ${MIN_PASSPHRASE} characters`) && readme.includes(`${wrapped.encrypted.rounds.toLocaleString('en')} rounds`));
});
