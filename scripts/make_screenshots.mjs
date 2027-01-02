// Takes the pictures in docs/screenshots/ from the built page with its sample files.
// Run: npm run build && npm install --no-save playwright@1.66.1 && npx playwright install chromium && node scripts/make_screenshots.mjs
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const out = new URL('../docs/screenshots/', import.meta.url).pathname; await mkdir(out, { recursive: true });
const browser = await chromium.launch();
async function open(width, height, colorScheme, scale = 1) {
  const page = await browser.newPage({ viewport: { width, height }, colorScheme, deviceScaleFactor: scale });
  await page.goto(new URL('../dist/index.html', import.meta.url).href); return page;
}
for (const [name, width, height, scheme] of [['desktop-light', 1440, 1100, 'light'], ['desktop-dark', 1440, 1100, 'dark'], ['phone', 390, 844, 'light']]) {
  const page = await open(width, height, scheme, name === 'phone' ? 2 : 1);
  if (name === 'phone') await page.locator('.q.open').evaluate((el) => { el.scrollIntoView(); scrollBy(0, -150); });
  await page.screenshot({ path: `${out}${name}.png` });
}
await (await open(1440, 1100, 'light', 1.5)).locator('.q.open').screenshot({ path: `${out}review.png` });
// The preview picture for links: the heading and one open card.
const card = await open(1200, 630, 'light');
await card.evaluate(() => {
  const wrap = document.createElement('div'); wrap.className = 'wrap'; wrap.append(document.querySelector('.q.open'));
  for (const el of wrap.querySelectorAll('.write, details, .s > button, .s > p.small')) el.remove();
  for (const el of document.querySelectorAll('main > *, footer, .mast a, .theme')) el.remove();
  document.querySelector('main').append(wrap); wrap.style.paddingTop = '26px'; wrap.style.zoom = '1.2'; document.querySelector('.mast h1').style.fontSize = '44px'; document.querySelector('.mast .lead').style.fontSize = '23px';
});
await card.screenshot({ path: `${out}social.png` });
await browser.close();
