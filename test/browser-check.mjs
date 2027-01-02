// Goes through the whole page in Chromium, Firefox and WebKit: samples, answers, downloads, Word files and a protected session.
// Run: npm run build && npm install --no-save playwright@1.66.1 && npx playwright install && node test/browser-check.mjs
// Name engines to run only those: node test/browser-check.mjs firefox
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import * as playwright from 'playwright';
import { openFile } from '../src/core/table.js';

const page = await readFile(new URL('../dist/index.html', import.meta.url));
const fixture = new URL('./fixtures/brindlewick-review.docx', import.meta.url).pathname;
const server = createServer((req, res) => { res.writeHead(req.url === '/' ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }); res.end(req.url === '/' ? page : ''); });
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const address = `http://127.0.0.1:${server.address().port}/`;

async function check(name) {
  const browser = await playwright[name].launch();
  try {
    const tab = await browser.newPage({ acceptDownloads: true });
    const problems = []; const requests = [];
    tab.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('favicon')) problems.push(m.text()); });
    tab.on('pageerror', (e) => problems.push(String(e)));
    tab.on('request', (r) => { if (!/^(data|blob):|favicon/.test(r.url())) requests.push(r.url()); });
    const press = (text) => tab.getByRole('button', { name: text }).first().click();
    const save = async (text) => { const [d] = await Promise.all([tab.waitForEvent('download'), press(text)]); return { name: d.suggestedFilename(), path: await d.path(), bytes: new Uint8Array(await readFile(await d.path())) }; };

    await tab.goto(address);
    await press('Start with your own files');
    assert.equal(await tab.locator('.q-head').count(), 0);
    await press('Try it with sample files');
    assert.equal(await tab.locator('.q-head').count(), 19);
    assert.equal(await tab.locator('.q-head', { hasText: 'SSO' }).getAttribute('aria-expanded'), 'true', 'the samples should start with a draft open');
    await press('Accept this answer');
    await tab.locator('.q-head', { hasText: 'at rest and in transit' }).click();
    await press(/^Copy all 2 parts/);
    await press('Accept this answer');
    const book = await save('Download questionnaire');
    const sheets = openFile(book.name, book.bytes).sheets;
    assert.ok(sheets.some((s) => s.rows.some((r) => /at rest and in transit/.test(r.join()) && r.includes('Yes'))), 'answer missing in the workbook');
    const library = await save('Download answer library');
    assert.match(library.name, /^answer-library-.*\.csv$/);

    await tab.fill('#pass', 'correct horse battery staple');
    const session = await save('Download session file');
    assert.ok(JSON.parse(new TextDecoder().decode(session.bytes)).encrypted);
    await tab.reload();
    await tab.setInputFiles('input[type=file][accept=".json"]', session.path);
    await tab.fill('#unlock', 'not the passphrase');
    await press('Open session');
    await tab.getByText('Wrong passphrase').waitFor();
    await tab.fill('#unlock', 'correct horse battery staple');
    await press('Open session');
    await tab.getByText('2 of 19 accepted').first().waitFor();

    await tab.reload();
    await tab.setInputFiles('input[type=file][multiple]', { name: library.name, mimeType: 'text/csv', buffer: Buffer.from(library.bytes) });
    await tab.locator('.file', { hasText: library.name }).waitFor();
    assert.equal(await tab.locator('.file').count(), 1, 'the samples were not cleared');
    await tab.locator('input[type=file]:not([multiple]):not([accept=".json"])').setInputFiles(fixture);
    await tab.locator('.q-head', { hasText: 'at rest and in transit' }).click();
    await press('Accept this answer');
    const word = await save('Download questionnaire');
    assert.equal(word.name, 'brindlewick-review - answered.docx');
    assert.match(openFile(word.name, word.bytes).sheets[0].rows[2][2], /^Yes/);

    for (const width of [360, 768, 1440]) {
      await tab.setViewportSize({ width, height: 812 });
      assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `the page is wider than ${width} px`);
    }
    for (const colorScheme of ['light', 'dark']) {
      await tab.emulateMedia({ colorScheme });
      const paper = () => tab.evaluate(() => getComputedStyle(document.body).backgroundColor);
      const before = await paper(); await tab.locator('#theme').click();
      assert.notEqual(await paper(), before, `the theme switch does nothing in ${colorScheme}`);
      await tab.locator('#theme').click(); assert.equal(await paper(), before);
    }
    assert.equal(await tab.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length), 0);
    assert.deepEqual(problems, []);
    assert.deepEqual([...new Set(requests)], [address], 'the page asked for something else');
    return `${name} ${browser.version()} ok`;
  } finally { await browser.close(); }
}
const names = process.argv.slice(2);
const results = await Promise.allSettled((names.length ? names : ['chromium', 'firefox', 'webkit']).map(check));
server.close();
for (const r of results) console.log(r.status === 'fulfilled' ? r.value : `FAILED ${r.reason.stack}`);
if (results.some((r) => r.status === 'rejected')) process.exitCode = 1;
