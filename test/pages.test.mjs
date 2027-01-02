// Titles, descriptions, preview cards and the theme of every public page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const SITE = 'https://ragnar-lothbrok.github.io/answeredbefore/';
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const PAGES = { 'src/ui/index.html': SITE, 'docs/index.html': `${SITE}docs/`, 'docs/formats.html': `${SITE}docs/formats.html` };
const meta = (html, name) => html.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1];

test('pages: every page has its own title, description, address and preview card', async () => {
  const seen = new Set();
  for (const [path, url] of Object.entries(PAGES)) {
    const html = await read(path); const title = html.match(/<title>([^<]*)<\/title>/)[1]; const description = meta(html, 'description');
    assert.ok(title.length < 60 && title.startsWith('Security questionnaire'), `${path}: ${title}`);
    assert.ok(description.length >= 120 && description.length <= 155, `${path}: description has ${description.length} characters`);
    for (const text of [title, description]) { assert.ok(!seen.has(text), text); seen.add(text); }
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), path);
    assert.deepEqual([meta(html, 'og:title'), meta(html, 'og:url'), meta(html, 'twitter:card')], [title, url, 'summary_large_image'], path);
    for (const name of ['og:image', 'twitter:image']) assert.equal(meta(html, name), `${SITE}docs/screenshots/social.png`, path);
    assert.match(html, /<html lang="en">/);
    assert.equal(html.match(/<h1/g).length, 1, path);
    const levels = [...html.matchAll(/<h([1-6])/g)].map((m) => Number(m[1]));
    levels.forEach((n, i) => assert.ok(!i || n <= levels[i - 1] + 1, `${path}: a heading level is skipped`));
    assert.match(html, /<input type="checkbox" id="theme" role="switch">/);
  }
});
test('pages: the preview picture is 1200 by 630, and the sitemap lists every page', async () => {
  const png = await readFile(new URL('../docs/screenshots/social.png', import.meta.url));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  assert.deepEqual([...(await read('src/site/sitemap.xml')).matchAll(/<loc>([^<]*)</g)].map((m) => m[1]), Object.values(PAGES));
  assert.ok((await read('src/site/robots.txt')).includes(`Sitemap: ${SITE}sitemap.xml`));
});
test('pages: the structured data is one valid block without ratings, and the security policy is as strict as before', async () => {
  const html = await read('src/ui/index.html');
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length, 1);
  const data = JSON.parse(blocks[0][1]);
  assert.deepEqual([data['@type'], data.url, data.offers.price], ['WebApplication', SITE, '0']);
  assert.ok(!/aggregateRating|"review|ratingValue/i.test(blocks[0][1]));
  const build = await read('scripts/build.mjs');
  assert.ok(build.includes("`default-src 'none'; script-src ${hash(code)}; style-src ${hash(style)}; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'`"));
});
test('theme: text is readable in light and in dark', async () => {
  const css = await read('docs/theme.css');
  const pair = (name) => { const m = css.match(new RegExp(`--${name}:light-dark\\((#\\w+),(#\\w+)\\)`)); assert.ok(m, name); return [m[1], m[2]]; };
  const light = (hex) => { const h = hex.length === 4 ? hex.replace(/[^#]/g, '$&$&') : hex; const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const check = (front, back, least) => [0, 1].forEach((i) => {
    const [a, b] = [light(pair(front)[i]), light(pair(back)[i])].sort((x, y) => y - x); const ratio = (a + 0.05) / (b + 0.05);
    assert.ok(ratio >= least, `${front} on ${back} in ${i ? 'dark' : 'light'}: ${ratio.toFixed(2)}`);
  });
  for (const front of ['ink', 'soft', 'link', 'ink-ready', 'ink-check', 'ink-trap', 'ink-ok']) for (const back of ['card', 'card-back']) check(front, back, 4.5);
  for (const [front, back] of [['ink', 'cabinet'], ['link', 'cabinet'], ['drawer-ink', 'drawer'], ['drawer-ink', 'drawer-deep'], ['on-main', 'main'], ['ink', 'tint-mark'], ['ink-check', 'tint-check'], ['ink-trap', 'tint-trap'], ['ink-ok', 'tint-ok']]) check(front, back, 4.5);
  check('control', 'card', 3); check('control', 'card-back', 3);
});
