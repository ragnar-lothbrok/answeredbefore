// Builds one self-contained HTML file. The page and the offline download are the same file.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const path = (p) => new URL(p, root).pathname;
const js = await build({ entryPoints: [path('src/ui/app.js')], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', charset: 'utf8', legalComments: 'none', loader: { '.xlsx': 'binary', '.csv': 'binary' } });
const css = await build({ entryPoints: [path('src/ui/style.css')], bundle: true, minify: true, write: false });
const fflate = (await readFile(path('node_modules/fflate/LICENSE'), 'utf8')).replace(/\r/g, '').trim();
const notice = `/* answeredbefore, MIT licence. Copyright (c) 2026 Raghunandan Gupta.\nIncludes fflate (github.com/101arrowz/fflate) under this licence:\n${fflate} */\n`;
const code = notice + js.outputFiles[0].text.trim().replaceAll('</script', '<\\/script');
const style = css.outputFiles[0].text.trim();
const hash = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
const csp = `default-src 'none'; script-src ${hash(code)}; style-src ${hash(style)}; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'`;
let html = await readFile(path('src/ui/index.html'), 'utf8');
const icon = `data:image/svg+xml,${encodeURIComponent((await readFile(path('docs/favicon.svg'), 'utf8')).trim())}`;
for (const [key, value] of [['%ICON%', icon], ['%CSP%', csp], ['%CSS%', style], ['%JS%', code]]) html = html.replace(key, () => value);
await rm(path('dist'), { recursive: true, force: true });
await mkdir(path('dist'), { recursive: true });
await writeFile(path('dist/index.html'), html);
await writeFile(path('dist/answeredbefore.html'), html);
await writeFile(path('dist/.nojekyll'), '');
await cp(path('samples'), path('dist/samples'), { recursive: true });
// robots.txt and sitemap.xml
await cp(path('src/site'), path('dist'), { recursive: true });
// The docs pages are plain HTML and are served next to the tool, under docs/.
await cp(path('docs'), path('dist/docs'), { recursive: true });
console.log(`dist/index.html ${(html.length / 1024).toFixed(0)} KB`);
