// Makes docs/diagrams/: one draw.io file with a page per diagram, and one SVG picture per page for the README and the docs.
// Run: node scripts/make_diagrams.mjs   (test/docs.test.mjs fails when the files are out of step with this script)
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const LOOK = { group: ['#efebdc', '#8f9a8e'], box: ['#dfe7dc', '#3c5247'], main: ['#2e4137', '#a07a26'], plain: ['#fcfaf1', '#4b564e'], good: ['#d9e2f7', '#2b4a9b'], care: ['#f8e8c4', '#7a4a00'], none: ['#efebdc', '#6f7b70'] };
const INK = '#1d2520';
const box = (id, x, y, w, h, text, look = 'box') => ({ id, x, y, w, h, text, look });
const line = (from, to, points, text = '', more = {}) => ({ from, to, points, text, ...more });

const architecture = { name: 'Architecture', file: 'architecture', w: 960, h: 660,
  title: 'Files go from your computer into the browser tab and come back as downloads. The page load from GitHub Pages is the only request.',
  boxes: [
    box('disk', 20, 20, 210, 430, 'Your computer', 'group'), box('tab', 290, 20, 650, 430, 'Browser tab: memory only, no requests after loading', 'group'), box('out', 290, 510, 650, 130, 'Outside the browser', 'group'),
    box('in', 40, 70, 170, 110, 'Questionnaires\npast ones and the new one\n.xlsx .docx .csv .tsv', 'plain'), box('down', 40, 230, 170, 190, 'Downloads\nfilled questionnaire\nreview copy\nanswer library\nsession file', 'plain'),
    box('read', 310, 90, 160, 70, 'File reading\nsheets, tables, columns'), box('page', 540, 70, 160, 350, 'Page\nthe four steps\nholds all state', 'main'),
    box('match', 770, 90, 150, 70, 'Matching\nwords and synonyms'), box('checks', 770, 230, 150, 70, 'Checks\ntraps, conflicts, age'),
    box('export', 310, 230, 160, 70, 'Export\nfills cells in place'), box('session', 310, 350, 160, 70, 'Session and library\noptional encryption'),
    box('actions', 310, 555, 160, 65, 'GitHub Actions\ntests and build', 'plain'), box('pages', 540, 555, 160, 65, 'GitHub Pages\none HTML file, docs', 'plain')],
  lines: [
    line('in', 'read', [[210, 125], [310, 125]], 'you choose'), line('read', 'page', [[470, 125], [540, 125]]), line('page', 'match', [[700, 125], [770, 125]]),
    line('match', 'checks', [[845, 160], [845, 230]]), line('checks', 'page', [[770, 265], [700, 265]]), line('page', 'export', [[540, 265], [470, 265]]), line('page', 'session', [[540, 385], [470, 385]]),
    line('export', 'down', [[310, 265], [210, 265]], 'you save'), line('session', 'down', [[310, 385], [210, 385]], 'you save'),
    line('actions', 'pages', [[470, 588], [540, 588]]), line('pages', 'page', [[620, 555], [620, 420]], 'page load, the only request')] };

const using = { name: 'How you use it', file: 'how-you-use-it', w: 1020, h: 330,
  title: 'Open past files, open the new file, review each suggestion, download. The answer library is the past file for next time.',
  boxes: [
    box('s1', 20, 20, 210, 90, 'Step 1: Past files\nopen questionnaires\nyou already answered', 'main'), box('s2', 270, 20, 210, 90, 'Step 2: New file\nopen the questionnaire\nyou have to fill in', 'main'), box('s3', 520, 20, 210, 90, 'Step 3: Review\naccept, edit or write\neach answer yourself', 'main'), box('s4', 770, 20, 210, 90, 'Step 4: Download\nthe same file,\nwith your answers in it', 'main'),
    box('lib', 20, 190, 210, 80, 'Answer library\none file to open\ninstead of all the old ones', 'plain'),
    box('r1', 290, 190, 210, 80, 'Draft ready to check\nread it, then accept', 'good'), box('r2', 520, 190, 210, 80, 'Needs care\ncompare both questions first', 'care'), box('r3', 750, 190, 210, 80, 'No match\nsearch, or write the answer', 'none')],
  lines: [
    line('s1', 's2', [[230, 65], [270, 65]]), line('s2', 's3', [[480, 65], [520, 65]]), line('s3', 's4', [[730, 65], [770, 65]]),
    line('s3', 'r2', [[625, 110], [625, 190]]), line('s3', 'r1', [[625, 110], [625, 150], [395, 150], [395, 190]]), line('s3', 'r3', [[625, 110], [625, 150], [855, 150], [855, 190]]),
    line('s4', 'lib', [[980, 65], [1000, 65], [1000, 300], [125, 300], [125, 270]]), line('lib', 's1', [[125, 190], [125, 110]], 'next time')] };

/** messages: [from, to, text, 'back'?] or a string, which draws a labelled divider. */
function sequence(name, file, title, people, messages) {
  const gap = 210; const x = (i) => 95 + i * gap; const top = 70; const step = 46;
  const w = x(people.length - 1) + 95; const h = top + step * (messages.length + 1);
  const boxes = people.map((p, i) => box(`p${i}`, x(i) - 75, 15, 150, 40, p, 'main')); const lines = [];
  people.forEach((_, i) => lines.push(line(null, null, [[x(i), 55], [x(i), h - 15]], '', { dashed: true, arrow: false, faint: true })));
  messages.forEach((m, k) => {
    const y = top + step * (k + 1) - 8;
    if (typeof m === 'string') lines.push(line(null, null, [[20, y], [w - 20, y]], m, { arrow: false, faint: true }));
    else lines.push(line(null, null, [[x(m[0]), y], [x(m[1]), y]], m[2], { dashed: m[3] === 'back', above: true }));
  });
  return { name, file, title, w, h, boxes, lines };
}
const filling = sequence('Filling in a questionnaire', 'filling-in', 'How a questionnaire is filled in, from opening the past files to the download.', ['You', 'Page', 'File reading', 'Matching and checks', 'Export'], [
  [0, 1, 'choose past files'], [1, 2, 'open, guess columns'], [2, 1, 'past answers, sources', 'back'], [0, 1, 'choose the new file'], [1, 2, 'open, find questions'], [2, 1, 'questions, list choices', 'back'],
  [1, 3, 'score every question against the past answers'], [3, 1, 'suggestions: ready, check or none', 'back'], [0, 1, 'read, edit, accept'], [1, 0, 'progress, next question', 'back'], [0, 1, 'download'], [1, 4, 'accepted answers and the original file'], [4, 0, 'the same file with only the answer cells changed, and a list of any cell that could not be filled', 'back']]);
const saving = sequence('Protected session file', 'session-file', 'How a session file is encrypted with a passphrase and opened again.', ['You', 'Page', 'Session', 'Browser crypto'], [
  [0, 1, 'passphrase, download'], [1, 2, 'files, answers, settings'], [2, 3, 'make key, encrypt'], [3, 2, 'encrypted data', 'back'], [2, 0, 'session file', 'back'],
  'later', [0, 1, 'open the session file'], [1, 0, 'ask for the passphrase', 'back'], [0, 1, 'passphrase'], [1, 2, 'unlock'], [2, 3, 'make key, decrypt'],
  'if the passphrase is right', [3, 2, 'session data', 'back'], [2, 1, 'files and answers', 'back'], 'if it is wrong, or the file was changed', [3, 2, 'failure', 'back'], [2, 1, 'one message, no data', 'back']]);

const shape = (id, x, y, fields) => ({ ...box(id, x, y, 200, 32 + 17 * fields.length, [id, ...fields].join('\n'), 'plain'), fields });
const model = { name: 'Data model', file: 'data-model', w: 1080, h: 640,
  title: 'The structures the code holds in memory and how they refer to each other. There is no database.',
  boxes: [
    shape('Opened file', 20, 20, ['name', 'type', 'bytes', 'delimiter', 'warning']), shape('Sheet', 20, 190, ['name', 'hidden', 'rows', 'lists']), shape('Sheet choice', 20, 345, ['use', 'date', 'includeHeadings']), shape('Column map', 20, 480, ['headerRow', 'question', 'answer', 'comment', 'date']),
    shape('Past answer', 300, 40, ['question', 'answer', 'comment', 'date', 'unclearDate', 'source']), shape('New question', 300, 250, ['id', 'sheet', 'sheetName', 'row', 'question', 'existing', 'options', 'listOnly', 'hasComment']),
    shape('Suggestion', 580, 20, ['score', 'matched', 'traps', 'notes', 'onlyNew', 'onlyPast', 'alsoIn']), shape('Result', 580, 250, ['status', 'parts']),
    shape('Settings', 860, 20, ['maxMonths', 'watch', 'synonyms']), shape('Decision', 860, 330, ['state', 'question', 'answer', 'comment', 'edited']), shape('Basis', 860, 495, ['question', 'source', 'date', 'score', 'matched', 'warnings'])],
  lines: [
    line('Opened file', 'Sheet', [[120, 137], [120, 190]], 'one or more'), line('Sheet', 'Sheet choice', [[120, 290], [120, 345]], 'one'), line('Sheet choice', 'Column map', [[120, 428], [120, 480]], 'map'),
    line('Sheet', 'Past answer', [[220, 215], [260, 215], [260, 110], [300, 110]], 'many'), line('Sheet', 'New question', [[220, 272], [300, 272]], 'many'), line('New question', 'Result', [[500, 280], [580, 280]], 'one'),
    line('Result', 'Suggestion', [[680, 250], [680, 171]], 'up to five'), line('Suggestion', 'Past answer', [[580, 100], [500, 100]], 'entry'), line('New question', 'Decision', [[500, 400], [860, 400]], 'none or one, once accepted'), line('Decision', 'Basis', [[960, 447], [960, 495]], 'none or one')] };

export const DIAGRAMS = [architecture, using, filling, saving, model];

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The middle of a line, measured along it. draw.io puts labels in the same place. */
function middle(points) {
  const parts = points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));
  let left = parts.reduce((a, b) => a + b, 0) / 2; let i = 0;
  while (left > parts[i]) left -= parts[i++];
  const [a, b] = [points[i], points[i + 1]]; const f = left / parts[i];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

function toSvg(d) {
  const text = (x, y, s, more = '') => `<text x="${x}" y="${y}"${more}>${xml(s)}</text>`;
  const shapes = d.boxes.map((b) => {
    const [fill, stroke] = LOOK[b.look]; const rows = b.text.split('\n'); const ink = b.look === 'main' ? '#ffffff' : INK;
    const rect = `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="3" fill="${fill}" stroke="${stroke}"${b.look === 'group' ? ' stroke-dasharray="6 4"' : ''}/>`;
    if (b.look === 'group') return rect + text(b.x + 14, b.y + 24, b.text, ' font-weight="bold"');
    if (b.fields) return `${rect}<path d="M${b.x} ${b.y + 26}h${b.w}" stroke="${stroke}"/>${text(b.x + b.w / 2, b.y + 18, rows[0], ' font-weight="bold" text-anchor="middle"')}${b.fields.map((f, i) => text(b.x + 10, b.y + 43 + 17 * i, f)).join('')}`;
    const first = b.y + b.h / 2 - ((rows.length - 1) * 17) / 2 + 5;
    return rect + rows.map((r, i) => text(b.x + b.w / 2, first + i * 17, r, ` fill="${ink}" text-anchor="middle"${i ? '' : ' font-weight="bold"'}`)).join('');
  });
  const lines = d.lines.map((l) => {
    const stroke = l.faint ? '#8f9a8e' : INK;
    return `<polyline points="${l.points.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${stroke}" stroke-width="1.5"${l.dashed ? ' stroke-dasharray="5 4"' : ''}${l.arrow === false ? '' : ' marker-end="url(#a)"'}/>`;
  });
  const labels = d.lines.filter((l) => l.text).map((l) => {
    const [x, y] = middle(l.points); const w = l.text.length * 6.2 + 8; const at = l.above ? y - 11 : y;
    return `<rect x="${(x - w / 2).toFixed(1)}" y="${at - 9}" width="${w.toFixed(1)}" height="17" fill="#ffffff"/>${text(x, at + 4, l.text, ' font-size="12" text-anchor="middle"')}`;
  });
  const groups = shapes.filter((_, i) => d.boxes[i].look === 'group'); const rest = shapes.filter((_, i) => d.boxes[i].look !== 'group');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${d.w} ${d.h}" width="${d.w}" height="${d.h}" role="img" aria-label="${xml(d.title)}" font-family="Helvetica, Arial, sans-serif" font-size="13" fill="${INK}">\n<title>${xml(d.title)}</title>\n<defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z"/></marker></defs>\n<rect width="${d.w}" height="${d.h}" fill="#ffffff"/>\n${[...groups, ...lines, ...rest, ...labels].join('\n')}\n</svg>\n`;
}

function toDrawio(list) {
  const pages = list.map((d, n) => {
    const key = (id) => `d${n}-${id.toLowerCase().replace(/\W+/g, '-')}`;
    const boxes = d.boxes.map((b) => {
      const [fill, stroke] = LOOK[b.look]; const [head, ...rest] = b.text.split('\n').map(xml);
      const value = b.fields ? `<b>${head}</b><hr size="1" style="margin:3px 0;width:184px">${rest.join('<br>')}` : `<b>${head}</b>${rest.map((r) => `<br>${r}`).join('')}`;
      const style = `html=1;whiteSpace=wrap;fontSize=13;fillColor=${fill};strokeColor=${stroke};fontColor=${b.look === 'main' ? '#ffffff' : INK};${b.fields ? 'align=left;verticalAlign=top;spacingLeft=6;' : 'rounded=1;absoluteArcSize=1;arcSize=6;'}${b.look === 'group' ? 'dashed=1;align=left;spacingLeft=10;verticalAlign=top;' : ''}`;
      return `<mxCell id="${key(b.id)}" value="${xml(value)}" style="${style}" vertex="1" parent="1"><mxGeometry x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" as="geometry"/></mxCell>`;
    });
    const at = (id) => d.boxes.find((b) => b.id === id);
    const pin = (b, [x, y], side) => `${side}X=${((x - b.x) / b.w).toFixed(3)};${side}Y=${((y - b.y) / b.h).toFixed(3)};${side}Dx=0;${side}Dy=0;`;
    const lines = d.lines.map((l, i) => {
      const first = l.points[0]; const last = l.points[l.points.length - 1]; const point = ([x, y], as) => `<mxPoint x="${x}" y="${y}"${as ? ` as="${as}"` : ''}/>`;
      const style = `html=1;rounded=0;fontSize=12;strokeColor=${l.faint ? '#8f9a8e' : INK};endArrow=${l.arrow === false ? 'none' : 'block'};labelBackgroundColor=#ffffff;${l.dashed ? 'dashed=1;' : ''}${l.above ? 'verticalAlign=bottom;' : ''}${l.from ? pin(at(l.from), first, 'exit') + pin(at(l.to), last, 'entry') : ''}`;
      const bends = l.points.slice(1, -1);
      return `<mxCell id="d${n}-line-${i + 1}" value="${xml(xml(l.text))}" style="${style}" edge="1" parent="1"${l.from ? ` source="${key(l.from)}" target="${key(l.to)}"` : ''}><mxGeometry relative="1" as="geometry">${point(first, 'sourcePoint')}${point(last, 'targetPoint')}${bends.length ? `<Array as="points">${bends.map((p) => point(p)).join('')}</Array>` : ''}</mxGeometry></mxCell>`;
    });
    const groups = boxes.filter((_, i) => d.boxes[i].look === 'group'); const rest = boxes.filter((_, i) => d.boxes[i].look !== 'group');
    return `<diagram id="page-${n + 1}" name="${xml(d.name)}"><mxGraphModel dx="1000" dy="700" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="${d.w}" pageHeight="${d.h}" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>\n${[...groups, ...rest, ...lines].join('\n')}\n</root></mxGraphModel></diagram>`;
  });
  return `<mxfile host="app.diagrams.net">\n${pages.join('\n')}\n</mxfile>\n`;
}

/** File name to content, for every file this script makes. */
export const render = () => ({ 'answeredbefore.drawio': toDrawio(DIAGRAMS), ...Object.fromEntries(DIAGRAMS.map((d) => [`${d.file}.svg`, toSvg(d)])) });

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const dir = new URL('../docs/diagrams/', import.meta.url);
  await mkdir(dir, { recursive: true });
  for (const [name, content] of Object.entries(render())) { await writeFile(new URL(name, dir), content); console.log(`docs/diagrams/${name}`); }
}
