import { openFile, guessColumns, readAnswers, readQuestions, columnLabel, ROLES } from '../core/table.js';
import { STRONG, createMatcher, suggest, findConflicts, indexConflicts, answerNotes } from '../core/match.js';
import { findTraps } from '../core/traps.js';
import { DEFAULT_SYNONYMS } from '../core/synonyms.js';
import { exportQuestionnaire, describe } from '../core/export.js';
import { saveSession, loadSession, protectSession, isProtected, unlockSession, MIN_PASSPHRASE } from '../core/session.js';
import { fitToOptions, joinParts } from '../core/options.js';
import { buildLibrary } from '../core/library.js';
import { writeCsv } from '../core/csv.js';
import { FileProblem, MAX_CELL } from '../core/xlsx.js';
import { parseSynonyms, tokenize } from '../core/text.js';
import { today } from '../core/dates.js';
import sampleBank from '../../samples/past-orrenfield-bank-2026.xlsx';
import sampleHealth from '../../samples/past-quillmark-health-2026.csv';
import sampleNew from '../../samples/new-tessaby-freight-review.xlsx';

// Everything lives in these variables. Nothing is written to browser storage.
const state = { past: [], fresh: null, decisions: new Map(), settings: { maxMonths: 12, watch: '', synonyms: DEFAULT_SYNONYMS }, filter: 'todo', open: null, page: 0, unsaved: false, message: null, demo: false, stamped: null };
let work = null; // what is worked out from the files: { entries, matcher, conflicts, questions, headings, results }
const drafts = new Map(); // text typed but not accepted yet
const PAGE = 40;

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return el;
}
const say = (text) => { document.getElementById('live').textContent = text; };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const parts = {};
function put(name, node) { const next = node || h('div', { hidden: true }); parts[name].replaceWith(next); parts[name] = next; }

// ---------- files ----------
function addPast(file) {
  const sheets = file.sheets.map((s) => { const map = guessColumns(s.rows); return { use: !s.hidden && map.question >= 0 && map.answer >= 0, map, date: '' }; });
  state.past.push({ file, sheets });
}
function setFresh(file) {
  const sheets = file.sheets.map((s) => { const map = guessColumns(s.rows, { needAnswer: false }); return { use: !s.hidden && map.question >= 0 && (map.headerRow >= 0 || file.sheets.length === 1), map, includeHeadings: false }; });
  if (!sheets.some((s) => s.use)) sheets.forEach((s, i) => { s.use = s.map.question >= 0 && !file.sheets[i].hidden; });
  state.fresh = { file, sheets }; state.decisions = new Map(); drafts.clear(); state.open = null; state.page = 0; state.filter = 'todo'; state.unsaved = false;
}
function clearAll() {
  Object.assign(state, { past: [], fresh: null, decisions: new Map(), open: null, page: 0, filter: 'todo', unsaved: false, message: null, demo: false });
  state.settings.watch = ''; drafts.clear();
}
async function take(files, kind) {
  const problems = [];
  if (kind === 'fresh' && !state.demo && accepted().size && !confirm('Opening another questionnaire clears the answers you have accepted here. Continue?')) return;
  const busy = document.getElementById('busy'); busy.hidden = false;
  await new Promise((done) => setTimeout(done, 20)); // lets the browser draw the message first
  for (const f of files) {
    try {
      if (kind !== 'session' && /\.json$/i.test(f.name)) throw new FileProblem('This looks like a saved session. Use "Open a saved session" for it.');
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (kind === 'session') { const text = new TextDecoder().decode(bytes); if (isProtected(text)) state.locked = text; else openSession(text); }
      else {
        const file = openFile(f.name, bytes);
        // The samples make room as soon as the first file of your own can be read, so the two never mix.
        if (state.demo) clearAll();
        if (kind === 'fresh') setFresh(file); else addPast(file);
      }
    } catch (e) { problems.push(`${f.name}: ${e instanceof FileProblem ? e.message : 'This file could not be read.'}`); if (!(e instanceof FileProblem)) console.error(e); }
  }
  state.message = problems.length ? { kind, problems } : null;
  update(); busy.hidden = true;
  say(problems.length ? problems.join(' ') : `${plural(files.length, 'file')} opened.`);
}
function openSession(text) {
  const s = loadSession(text, openFile);
  Object.assign(state, { past: s.past, fresh: s.fresh, decisions: s.decisions, open: null, page: 0, filter: 'todo', unsaved: false, demo: false });
  state.settings = { ...s.settings, synonyms: s.settings.synonyms ?? DEFAULT_SYNONYMS };
  drafts.clear();
}
function useSamples(event) {
  if (!state.demo && (state.past.length || state.fresh)) { if (!confirm('This replaces the files you have open with the samples. Continue?')) return; }
  clearAll(); state.demo = true;
  state.settings.watch = 'Quillmark, Orrenfield';
  addPast(openFile('past-orrenfield-bank-2026.xlsx', sampleBank));
  addPast(openFile('past-quillmark-health-2026.csv', sampleHealth));
  setFresh(openFile('new-tessaby-freight-review.xlsx', sampleNew));
  recompute(); state.open = work.questions.find((q) => work.results.get(q.id).status === 'ready')?.id ?? null;
  update();
  if (event) { parts.review.querySelector('h2').focus(); say('Sample files opened.'); }
}
function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h('a', { href: url, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ---------- working out matches ----------
const watchList = () => state.settings.watch.split(/[,\n]/).map((w) => w.trim()).filter((w) => w.length > 1);
function recompute() {
  const entries = []; let blank = 0;
  for (const p of state.past) p.file.sheets.forEach((s, i) => {
    const cfg = p.sheets[i]; if (!cfg.use || cfg.map.question < 0) return;
    const r = readAnswers(p.file, s, cfg.map, cfg.date); entries.push(...r.entries); blank += r.blank;
  });
  const questions = []; const headings = [];
  if (state.fresh) state.fresh.file.sheets.forEach((s, i) => {
    const cfg = state.fresh.sheets[i]; if (!cfg.use || cfg.map.question < 0) return;
    const r = readQuestions(s, i, cfg.map, cfg); questions.push(...r.questions); headings.push(...r.headings);
  });
  const matcher = createMatcher(entries, state.settings.synonyms);
  const conflicts = findConflicts(matcher);
  const options = { now: today(), maxMonths: state.settings.maxMonths, watch: watchList(), conflictIndex: indexConflicts(conflicts) };
  const results = new Map(questions.map((q) => [q.id, suggest(matcher, q.question, options)]));
  work = { entries, blank, questions, headings, matcher, conflicts, options, results, synonyms: parseSynonyms(state.settings.synonyms) };
}
const isAccepted = (q) => { const d = state.decisions.get(q.id); return !!d && d.question === q.question; };
const accepted = () => new Map((work?.questions || []).filter(isAccepted).map((q) => [q.id, state.decisions.get(q.id)]));
function statusOf(q) {
  if (isAccepted(q)) return ['accepted', 'Accepted'];
  const r = work.results.get(q.id); const top = r.suggestions[0];
  if (r.status === 'ready') return top.notes.some((n) => n.kind === 'old') ? ['check', 'Draft, but old'] : ['ready', 'Draft ready to check'];
  if (r.status === 'none') return ['none', 'No match'];
  if (r.parts) return ['check', 'Two-part question'];
  if (top.traps.length) return ['trap', { opposite: 'May mean the opposite', number: 'Different number', scope: 'Different scope' }[top.traps[0].kind]];
  const note = top.notes.find((n) => ['conflict', 'pointer', 'watch', 'words'].includes(n.kind));
  return ['check', note ? { conflict: 'Past answers disagree', pointer: 'Unfinished answer', watch: 'Watch word found', words: 'Key words differ' }[note.kind] : 'Weak match'];
}
/** What colour of ink a suggestion gets. */
const inkOf = (s) => (s.traps.length ? 'trap' : s.score < STRONG || s.notes.some((n) => ['conflict', 'pointer', 'watch', 'words'].includes(n.kind)) ? 'check' : 'ready');
/** Match strength as a row of ten boxes, stamped as far as the score goes. The heavy line stands at the score a draft needs. */
function stamps(score, ink) {
  const n = Math.floor(score * 10 + 1e-9);
  return h('span', { class: `stamps ${ink}`, role: 'img', 'aria-label': score ? `Match ${Math.round(score * 100)} of 100` : 'No match' },
    Array.from({ length: 10 }, (_, i) => h('i', { class: `${i < n ? 'on' : ''}${i === Math.round(STRONG * 10) ? ' bar' : ''}` }, i < n ? String((i + 1) * 10) : '')));
}
function update() { renderTop(); recompute(); renderLocked(); renderPast(); renderFresh(); renderReview(); renderExport(); }

// ---------- parts of the page ----------
function picker(label, kind, { multiple = false, main = false, accept = '.xlsx,.docx,.csv,.tsv,.txt' } = {}) {
  const input = h('input', { type: 'file', accept, multiple, class: 'sr', tabindex: '-1', 'aria-hidden': 'true', onchange: () => { if (input.files.length) take([...input.files], kind); input.value = ''; } });
  return [h('button', { type: 'button', class: main ? 'main' : '', onclick: () => input.click() }, label), input];
}
function dropZone(kind, ...children) {
  const zone = h('div', { class: 'drop' }, ...children);
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); zone.classList.remove('over'); const f = [...e.dataTransfer.files]; if (f.length) take(kind === 'fresh' ? f.slice(0, 1) : f, kind); });
  return zone;
}
const messageFor = (kind) => state.message?.kind === kind && h('div', { class: 'problem', role: 'alert' }, state.message.problems.map((p) => h('p', {}, p)));

function sheetSettings(owner, i, kind) {
  const sheet = owner.file.sheets[i]; const cfg = owner.sheets[i]; const { map } = cfg;
  const width = Math.max(0, ...sheet.rows.slice(0, 300).map((r) => r.length));
  const roles = kind === 'past' ? ROLES : ROLES.slice(0, 3);
  const id = `${kind}-${kind === 'past' ? state.past.indexOf(owner) : 0}-${i}`;
  const labels = { question: 'Question column', answer: kind === 'past' ? 'Answer column' : 'Column to fill in', comment: 'Comment column', date: 'Date column' };
  const change = (fn, focus) => { fn(); update(); document.getElementById(focus)?.focus(); };
  const select = (role) => h('label', {}, labels[role], h('select', { id: `${id}-${role}`, onchange: (e) => change(() => { map[role] = Number(e.target.value); }, `${id}-${role}`) },
    h('option', { value: '-1' }, role === 'answer' && kind === 'fresh' ? 'Add a new column' : 'None'),
    Array.from({ length: width }, (_, c) => h('option', { value: String(c), selected: map[role] === c }, columnLabel(sheet, map, c)))));
  const rows = cfg.use && map.question >= 0 ? (kind === 'past' ? readAnswers(owner.file, sheet, map, cfg.date).entries : readQuestions(sheet, i, map, cfg).questions) : [];
  return h('div', { class: 'sheet' },
    h('label', { class: 'use' }, h('input', { id: `${id}-use`, type: 'checkbox', checked: cfg.use, onchange: (e) => change(() => { cfg.use = e.target.checked; }, `${id}-use`) }),
      h('span', {}, sheet.name, sheet.hidden ? h('span', { class: 'soft small' }, ' (hidden sheet)') : '', h('span', { class: 'soft small' }, cfg.use ? ` ${plural(rows.length, kind === 'past' ? 'answer' : 'question')}` : ' not used'))),
    cfg.use && h('div', {},
      h('div', { class: 'fields' },
        roles.map(select),
        h('label', {}, 'Heading row', h('input', { id: `${id}-head`, type: 'number', min: '0', max: String(sheet.rows.length), value: String(map.headerRow + 1), onchange: (e) => change(() => { map.headerRow = Math.max(-1, Math.min(sheet.rows.length - 1, Math.floor(Number(e.target.value) || 0) - 1)); }, `${id}-head`) })),
        kind === 'past' && h('label', {}, 'Date for rows without one', h('input', { id: `${id}-date`, type: 'date', value: cfg.date, onchange: (e) => change(() => { cfg.date = e.target.value; }, `${id}-date`) }))),
      map.question < 0 ? h('p', { class: 'notice' }, 'Choose the column that holds the questions.')
        : kind === 'past' && map.answer < 0 ? h('p', { class: 'notice' }, 'Choose the column that holds the answers.')
        : h('div', { class: 'preview' }, rows.slice(0, 2).map((r) => h('p', {}, h('strong', {}, r.question), kind === 'past' ? ` ${r.answer.slice(0, 120)}${r.date ? ` (${r.date})` : ''}` : '')), !rows.length && h('p', {}, 'No rows found with these choices.'))));
}
function filePanel(owner, kind) {
  const used = owner.sheets.filter((s) => s.use).length;
  return h('div', { class: 'file' },
    h('div', { class: 'row' }, h('strong', {}, owner.file.name),
      h('button', { type: 'button', class: 'link', 'aria-label': `Remove ${owner.file.name}`, onclick: () => {
        if (kind === 'fresh') { if (accepted().size && !confirm('Removing this file also clears the answers you have accepted. Continue?')) return; state.fresh = null; state.decisions = new Map(); drafts.clear(); } else state.past.splice(state.past.indexOf(owner), 1);
        update(); say('File removed.');
      } }, 'Remove')),
    owner.file.warning && h('p', { class: 'notice' }, owner.file.warning),
    h('details', { open: owner.expanded ?? !used, ontoggle: (e) => { owner.expanded = e.target.open; } }, h('summary', {}, `Sheets and columns (${used} of ${plural(owner.sheets.length, 'sheet')} used)`),
      owner.sheets.map((_, i) => sheetSettings(owner, i, kind))));
}
function renderPast() {
  const w = work; const s = state.settings;
  const undated = w.entries.filter((e) => !e.date).length;
  put('past', h('section', {}, h('header', {}, h('div', { class: 'plate' }, h('span', { class: 'step' }, 'Step 1'), h('h2', {}, 'Open your past questionnaires'))),
    h('p', { class: 'soft' }, 'Excel (.xlsx), CSV or Word (.docx, tables only) files that already have answers. Add as many as you like.'),
    dropZone('past', h('div', { class: 'row' }, picker('Choose files', 'past', { multiple: true, main: !state.past.length }), h('span', { class: 'soft' }, 'or drop them here'))),
    messageFor('past'),
    state.past.map((p) => filePanel(p, 'past')),
    state.past.length > 0 && h('p', {}, h('strong', {}, plural(w.entries.length, 'past answer')), ' ready to use.', w.blank ? ` ${plural(w.blank, 'question')} had no answer and ${w.blank === 1 ? 'was' : 'were'} left out.` : '', undated ? ` ${plural(undated, 'answer')} had no date.` : ''),
    w.conflicts.length > 0 && h('details', {}, h('summary', {}, `${plural(w.conflicts.length, 'pair')} of past answers disagree`), w.conflicts.slice(0, 100).map((c) => h('div', { class: 'preview' }, h('p', {}, h('strong', {}, c.a.question)), [c.a, c.b].map((e) => h('p', {}, `${e.answer}${e.comment ? ` ${e.comment}` : ''} (${e.source.file}, row ${e.source.row}, ${e.date || 'no date'})`))))),
    state.past.length > 0 && h('details', { open: state.settingsOpen, ontoggle: (e) => { state.settingsOpen = e.target.open; } }, h('summary', {}, 'Matching settings'),
      h('div', { class: 'fields' },
        h('label', {}, 'Mark answers older than (months, 0 for never)', h('input', { id: 'age', type: 'number', min: '0', max: '600', value: String(s.maxMonths), onchange: (e) => { s.maxMonths = Math.max(0, Math.min(600, Math.floor(Number(e.target.value) || 0))); update(); document.getElementById('age')?.focus(); } })),
        h('label', {}, 'Watch words, such as names of other customers (commas between)', h('input', { id: 'watch', type: 'text', value: s.watch, autocomplete: 'off', onchange: (e) => { s.watch = e.target.value; update(); document.getElementById('watch')?.focus(); } }))),
      h('p', {}, h('label', { for: 'syn' }, 'Words that mean the same')),
      h('p', { class: 'soft small' }, 'One group per line. Use = for words that mean the same, and ~ for related words that count in part.'),
      h('textarea', { id: 'syn', rows: '8', spellcheck: 'false', value: state.synDraft ?? s.synonyms, oninput: (e) => { state.synDraft = e.target.value; } }),
      w.matcher.problems.map((p) => h('p', { class: 'notice' }, `Line ${p.line} was ignored. ${p.why}`)),
      h('div', { class: 'row actions' },
        h('button', { type: 'button', onclick: () => { s.synonyms = state.synDraft ?? s.synonyms; state.synDraft = undefined; update(); say('Word list applied.'); document.getElementById('syn')?.focus(); } }, 'Apply word list'),
        h('button', { type: 'button', class: 'link', onclick: () => { s.synonyms = DEFAULT_SYNONYMS; state.synDraft = undefined; update(); say('Word list reset.'); } }, 'Reset to the built-in list')))));
}
function renderFresh() {
  const f = state.fresh; const w = work;
  put('fresh', h('section', {}, h('header', {}, h('div', { class: 'plate' }, h('span', { class: 'step' }, 'Step 2'), h('h2', {}, 'Open the new questionnaire'))),
    !f && dropZone('fresh', h('div', { class: 'row' }, picker('Choose a file', 'fresh', { main: state.past.length > 0 }), h('span', { class: 'soft' }, 'or drop it here'))),
    messageFor('fresh'), f && filePanel(f, 'fresh'),
    f && h('p', {}, h('strong', {}, plural(w.questions.length, 'question')), ' found.'),
    w.headings.length > 0 && h('details', {}, h('summary', {}, `${plural(w.headings.length, 'row')} left out because they look like section headings`),
      h('div', { class: 'preview' }, w.headings.slice(0, 50).map((x) => h('p', {}, `${x.sheetName}, row ${x.row + 1}: ${x.question}`))),
      h('button', { type: 'button', onclick: () => { f.sheets.forEach((s) => { s.includeHeadings = true; }); update(); say('Heading rows are now treated as questions.'); } }, 'Treat them as questions'))));
}

const FILTERS = [['todo', 'Not accepted'], ['ready', 'Drafts'], ['check', 'Needs care'], ['none', 'No match'], ['accepted', 'Accepted'], ['all', 'All']];
function inFilter(q, f) {
  if (f === 'all') return true;
  if (f === 'accepted') return isAccepted(q);
  if (isAccepted(q)) return false;
  return f === 'todo' || work.results.get(q.id).status === f;
}
function renderReview() {
  const head = h('header', {}, h('div', { class: 'plate' }, h('span', { class: 'step' }, 'Step 3'), h('h2', { tabindex: '-1' }, 'Check and accept each answer')));
  if (!state.fresh || !work.questions.length) {
    put('review', h('section', {}, head, h('div', { class: 'empty' }, h('p', {}, h('strong', {}, state.fresh ? 'No questions found yet.' : 'The tray is empty.')),
      h('p', {}, state.fresh ? 'Open "Sheets and columns" in step 2 and choose the column that holds the questions.' : state.past.length ? 'Open the new questionnaire in step 2. Each question becomes a card here, with the closest past answer.' : 'Open your past questionnaires in step 1 and the new one in step 2. Each question becomes a card here, with the closest past answer.'))));
    return;
  }
  const done = accepted().size; const total = work.questions.length;
  const list = work.questions.filter((q) => inFilter(q, state.filter) || q.id === state.open);
  state.page = Math.min(state.page, Math.max(0, Math.ceil(list.length / PAGE) - 1));
  const shown = list.slice(state.page * PAGE, (state.page + 1) * PAGE);
  put('review', h('section', {}, head,
    h('p', { class: 'soft' }, 'Nothing counts as answered until you accept it. A draft is only a past answer to a similar question, so read both questions first.'),
    h('p', { class: 'tally' }, h('b', {}, String(done)), ` of ${total} accepted`), h('progress', { max: String(total), value: done, 'aria-label': 'Accepted answers' }),
    h('div', { class: 'tabs', role: 'group', 'aria-label': 'Show' }, FILTERS.map(([key, label]) => h('button', { type: 'button', id: `f-${key}`, 'aria-pressed': String(state.filter === key), onclick: () => { state.filter = key; state.page = 0; state.open = null; renderReview(); document.getElementById(`f-${key}`)?.focus(); } }, h('b', {}, String(work.questions.filter((q) => inFilter(q, key)).length)), ` ${label}`))),
    !shown.length && h('p', { class: done === total ? 'done' : 'empty' }, done === total ? 'All questions are accepted. Download the file in step 4.' : 'Nothing here.'),
    shown.map((q, i) => [q.sheetName !== shown[i - 1]?.sheetName && h('h3', { class: 'guide' }, q.sheetName), questionCard(q)]),
    list.length > PAGE && h('div', { class: 'row actions' },
      h('button', { type: 'button', disabled: state.page === 0, onclick: () => turn(-1) }, 'Previous'),
      h('span', { class: 'small' }, `${state.page * PAGE + 1} to ${state.page * PAGE + shown.length} of ${list.length}`),
      h('button', { type: 'button', disabled: (state.page + 1) * PAGE >= list.length, onclick: () => turn(1) }, 'Next'))));
}
function turn(by) { state.page += by; state.open = null; renderReview(); parts.review.querySelector('h2').focus(); parts.review.scrollIntoView(); }
const headId = (q) => `q-${q.id.replace(':', '-')}`;
function questionCard(q) {
  const [kind, label] = statusOf(q); const open = state.open === q.id;
  const top = work.results.get(q.id).suggestions[0]; const score = top?.score || 0;
  return h('div', { class: `q${open ? ' open' : ''}` },
    h('button', { type: 'button', class: 'q-head', id: headId(q), 'aria-expanded': String(open), onclick: () => { state.open = open ? null : q.id; renderReview(); document.getElementById(headId(q))?.focus(); } },
      h('span', { class: 'text' }, h('span', { class: 'where' }, `${q.sheetName}, row ${q.row + 1}`), q.question), stamps(score, kind), h('span', { class: `pill ${kind}${state.stamped === q.id ? ' fresh' : ''}` }, label)),
    open && questionBody(q));
}

/** Marks the words in `text` that take part in the match. */
function marked(text, s, side) {
  const wanted = new Map(s.matched.map((m) => [side === 'new' ? m.text : m.with, m.how]));
  const toks = tokenize(text, work.synonyms).filter((t) => wanted.has(t.text)).sort((a, b) => b.text.length - a.text.length);
  if (!toks.length) return [text];
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${toks.map((t) => t.text.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^\\p{L}\\p{N}]+')).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  const norm = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ');
  return text.split(re).map((part, i) => (i % 2 ? h('mark', { class: wanted.get(norm(part)) === 'related' ? 'near' : '' }, part) : part));
}
function suggestionView(q, s, choose) {
  const e = s.entry;
  return h('div', { class: 's' },
    h('div', { class: 'slip' }, stamps(s.score, inkOf(s)), h('strong', {}, `Score ${Math.round(s.score * 100)} of 100`), h('span', { class: `datestamp${e.date ? s.notes.some((n) => n.kind === 'old') ? ' old' : '' : ' none'}` }, e.date || 'No date')),
    h('div', { class: 'meta' }, h('span', {}, `${e.source.file}, ${e.source.sheet}, row ${e.source.row}`),
      s.alsoIn?.length > 0 && h('span', {}, `Same answer in ${plural(s.alsoIn.length, 'other place')}`)),
    h('p', { class: 'compare' }, h('span', { class: 'soft small' }, 'Past question: '), marked(e.question, s, 'past')),
    h('div', { class: 'answer' }, e.answer, e.comment ? h('div', { class: 'soft' }, e.comment) : ''),
    (s.traps.length > 0 || s.notes.length > 0) && h('ul', {}, s.traps.map((t) => h('li', { class: 'trap' }, `${{ opposite: 'These may mean the opposite. ', number: 'The numbers differ. ', scope: 'The scope differs. ' }[t.kind]}${t.why}.`)),
      s.notes.map((n) => h('li', {}, `${n.why}.`, n.other ? h('span', {}, ` The other answer: "${n.other.answer.slice(0, 200)}${n.other.comment ? ` ${n.other.comment.slice(0, 200)}` : ''}" (${n.other.source.file}, ${n.other.date || 'no date'}).`) : ''))),
    h('p', { class: 'small soft' }, s.matched.length ? ['Matched: ', s.matched.map((m) => (m.text === m.with ? m.text : `${m.text} = ${m.with}${m.how === 'same' ? '' : ` (${m.how})`}`)).join(', '), '. '] : 'No words in common. ',
      s.onlyNew.length ? `Only in the new question: ${s.onlyNew.join(', ')}. ` : '', s.onlyPast.length ? `Only in the past question: ${s.onlyPast.join(', ')}.` : ''),
    h('button', { type: 'button', onclick: () => choose(s), 'aria-label': `Copy this answer to the box: ${e.answer.slice(0, 80)}` }, 'Copy to the answer box'));
}
function questionBody(q) {
  const r = work.results.get(q.id); const d = isAccepted(q) ? state.decisions.get(q.id) : null;
  let draft = drafts.get(q.id);
  if (!draft) {
    draft = d ? { answer: d.answer, comment: d.comment, basis: d.basis, from: d.edited ? null : { answer: d.answer, comment: d.comment } }
      : r.status === 'ready' ? fromSuggestion(r.suggestions[0], q) : { answer: '', comment: '', basis: null, from: null };
  }
  const answer = h('textarea', { id: `${headId(q)}-a`, rows: '3', maxlength: String(MAX_CELL), value: draft.answer, oninput: () => keep() });
  const comment = h('textarea', { id: `${headId(q)}-c`, rows: '2', maxlength: String(MAX_CELL), value: draft.comment, oninput: () => keep() });
  const source = h('p', { class: 'small soft' });
  const listNote = h('p', { class: 'small soft', id: `${headId(q)}-l` });
  const accept = h('button', { type: 'button', class: 'main', onclick: () => acceptAnswer(q, draft) }, d ? 'Accept the change' : 'Accept this answer');
  const refresh = () => {
    accept.disabled = !draft.answer.trim(); source.textContent = draft.basis ? `Taken from ${draft.basis.source}.` : draft.answer ? 'Written by you.' : '';
    if (!q.options) return;
    const typed = draft.answer.trim().toLowerCase();
    listNote.textContent = `This cell has a drop-down list: ${q.options.join(', ')}.${draft.fitted ? ' The past answer was shortened to fit it, and the rest moved to the comment.' : ''}${typed && !q.options.some((o) => o.trim().toLowerCase() === typed) ? ` Your answer is not on the list. ${q.listOnly ? 'This Word list takes nothing else, so the cell would be left as it is.' : 'It will still be written as you typed it.'}${q.hasComment ? '' : ' This sheet has no comment column, so details cannot be moved out of the answer.'}` : ''}`;
  };
  const keep = () => { draft.answer = answer.value; draft.comment = comment.value; if (!draft.answer.trim() && !draft.comment.trim()) { draft.basis = null; draft.from = null; } drafts.set(q.id, draft); refresh(); };
  const use = (next, message) => { draft = next; drafts.set(q.id, draft); answer.value = draft.answer; comment.value = draft.comment; refresh(); answer.focus(); say(message); };
  const useParts = () => { const j = joinParts(r.parts, q.options, q.hasComment); use({ ...j, from: { answer: j.answer, comment: j.comment } }, 'All parts copied to the answer box. Check them, then accept.'); };
  const choose = (s) => { draft = fromSuggestion(s, q); drafts.set(q.id, draft); answer.value = draft.answer; comment.value = draft.comment; refresh(); answer.focus(); say('Copied to the answer box. Check it, then accept.'); };
  refresh();
  const found = h('div');
  const search = h('input', { type: 'search', id: `${headId(q)}-s`, autocomplete: 'off', oninput: () => {
    const hits = search.value.trim() ? work.matcher.search(search.value, { limit: 2 }).slice(0, 5) : [];
    const byIndex = new Map(work.matcher.search(q.question, { limit: Infinity }).map((x) => [x.index, x]));
    found.replaceChildren(...hits.map((x) => {
      // Compare against the real question, not against the search words.
      const s = byIndex.get(x.index) || { ...x, score: 0, matched: [], onlyNew: [], onlyPast: [], traps: findTraps(q.question, x.entry.question) };
      s.notes = answerNotes(s.entry, { ...work.options, conflicts: work.options.conflictIndex.get(s.entry) || [] });
      return suggestionView(q, s, choose);
    }), ...(search.value.trim() && !hits.length ? [h('p', {}, 'No past question uses these words.')] : []));
  } });
  const [first, ...rest] = r.suggestions;
  return h('div', { class: 'q-body' },
    q.existing && !d && h('p', { class: 'notice' }, `This cell already holds "${q.existing.slice(0, 200)}". Accepting an answer replaces it.`),
    first ? [h('p', { class: 'compare' }, h('span', { class: 'soft small' }, 'New question: '), marked(q.question, first, 'new')), suggestionView(q, first, choose)] : h('p', {}, 'No past answer is similar enough. Search with your own words, or write a new answer.'),
    r.parts && h('div', { class: 'parts' },
      h('p', {}, h('strong', {}, 'This question asks about more than one thing. '), 'A past answer was found for each part. Read them, then copy them together if they fit.'),
      r.parts.map((p) => h('div', { class: 'part' }, h('p', {}, h('strong', {}, `${p.term[0].toUpperCase()}${p.term.slice(1)}: `), p.entry.question),
        h('div', { class: 'answer' }, p.entry.answer, p.entry.comment ? h('div', { class: 'soft' }, p.entry.comment) : ''),
        h('div', { class: 'meta' }, h('span', {}, `Score ${Math.round(p.score * 100)} of 100`), h('span', {}, `${p.entry.source.file}, ${p.entry.source.sheet}, row ${p.entry.source.row}`), h('span', {}, p.entry.date || 'No date')),
        p.notes.length > 0 && h('ul', {}, p.notes.map((n) => h('li', {}, `${n.why}.`))))),
      h('button', { type: 'button', onclick: useParts }, `Copy all ${r.parts.length} parts to the answer box`)),
    rest.length > 0 && h('details', {}, h('summary', {}, plural(rest.length, 'other suggestion')), rest.map((s) => suggestionView(q, s, choose))),
    h('details', { open: !first }, h('summary', {}, 'Search past questions'), h('label', { class: 'sr', for: `${headId(q)}-s` }, 'Search words'), search, found),
    h('div', { class: 'write' }, h('label', { for: `${headId(q)}-a` }, 'Your answer'), answer, q.options && listNote, h('label', { for: `${headId(q)}-c` }, 'Your comment (optional)'), comment, source,
      h('div', { class: 'row' }, accept, d && h('button', { type: 'button', onclick: () => { state.decisions.delete(q.id); drafts.delete(q.id); state.unsaved = true; renderReview(); renderExport(); document.getElementById(headId(q))?.focus(); say('Answer no longer accepted.'); } }, 'Undo accept'))));
}
function fromSuggestion(s, q) {
  let answer = s.entry.answer; let comment = s.entry.comment || ''; let fitted = false;
  // A cell with a drop-down list gets the matching choice, when the sheet has a comment column for the rest.
  if (q?.options && q.hasComment) ({ answer, comment, fitted } = fitToOptions(answer, comment, q.options));
  return { answer, comment, fitted, basis: describe(s), from: { answer, comment } };
}
function acceptAnswer(q, draft) {
  state.decisions.set(q.id, { state: 'accepted', question: q.question, answer: draft.answer.trim(), comment: draft.comment.trim(), basis: draft.basis, edited: !!draft.basis && (!draft.from || draft.from.answer.trim() !== draft.answer.trim() || draft.from.comment.trim() !== draft.comment.trim()) });
  drafts.delete(q.id); state.unsaved = true;
  const list = work.questions.filter((x) => inFilter(x, state.filter) || x.id === q.id);
  const next = list[list.findIndex((x) => x.id === q.id) + 1];
  state.open = next ? next.id : null;
  if (next && state.filter !== 'todo' && isAccepted(next)) state.open = null;
  state.stamped = q.id; renderReview(); state.stamped = null; renderExport();
  const target = document.getElementById(next ? headId(next) : 'f-todo');
  target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: 'nearest' });
  say(`Accepted. ${accepted().size} of ${work.questions.length} done.`);
}

function renderExport() {
  if (!state.fresh && !state.past.length) { put('export', null); return; }
  const saved = h('p', { role: 'status' });
  const done = accepted(); const total = work.questions.length; const type = state.fresh?.file.type; const csv = type !== 'xlsx';
  const canProtect = !!globalThis.crypto?.subtle;
  const save = (internal) => {
    const out = exportQuestionnaire(state.fresh.file, state.fresh.sheets.map((s) => s.map), work.questions, done, work.results, { internal });
    download(out.name, out.bytes, out.type);
    skipped.replaceChildren(...(out.skipped.length ? [h('div', { class: 'problem', role: 'alert' }, h('p', {}, `${plural(out.skipped.length, 'cell')} could not be filled in:`), out.skipped.slice(0, 30).map((s) => h('p', {}, `${state.fresh.file.sheets[s.sheet].name}, row ${s.row + 1}: ${s.why}.`)))] : []));
    saved.className = 'done'; saved.textContent = `${out.name} is in your downloads.`;
  };
  const skipped = h('div');
  put('export', h('section', {}, h('header', {}, h('div', { class: 'plate' }, h('span', { class: 'step' }, 'Step 4'), h('h2', {}, 'Download'))),
    state.fresh && total > 0 && [h('p', {}, done.size === total ? 'Every question has an accepted answer.' : `${plural(total - done.size, 'question')} without an accepted answer will be left as ${total - done.size === 1 ? 'it is' : 'they are'} in the file.`),
      h('div', { class: 'two' },
        h('div', {}, h('h3', {}, 'To send'), h('p', { class: 'small soft' }, type === 'docx' ? 'The same Word document with only the answer and comment cells changed.' : csv ? 'Your CSV with the accepted answers filled in.' : 'The same workbook with only the answer and comment cells changed.'), h('button', { type: 'button', class: 'main', disabled: !done.size, onclick: () => save(false) }, 'Download questionnaire')),
        h('div', {}, h('h3', {}, 'For your team only'), h('p', { class: 'small soft' }, `${csv ? 'A separate review table (CSV)' : 'The same workbook plus a review sheet'} with the source, score and warnings for each answer. It names your past files, so do not send it to the customer.`), h('button', { type: 'button', onclick: () => save(true) }, 'Download review copy'))),
      saved, skipped],
    (work.entries.length > 0 || done.size > 0) && [h('h3', { class: 'actions' }, 'Keep an answer library'),
      h('p', { class: 'soft small' }, 'One CSV with every past answer in use plus the answers you accepted here, dated today. An accepted answer replaces older answers to the same question. Next time, open this one file in step 1 instead of all the old ones. It is for your team only.'),
      h('div', { class: 'row' }, h('button', { type: 'button', onclick: () => {
        const lib = buildLibrary(work.entries, work.questions, done, { today: today(), fileName: state.fresh?.file.name || '' });
        download(`answer-library-${today()}.csv`, writeCsv(lib.rows), 'text/csv;charset=utf-8');
        say(`Answer library downloaded with ${plural(lib.total, 'answer')}.`);
      } }, 'Download answer library'))],
    h('h3', { class: 'actions' }, 'Carry on later'),
    h('p', { class: 'soft small' }, `This page forgets everything when you close it. A session file holds all the files you opened and the answers you accepted.${canProtect ? ` Give a passphrase of at least ${MIN_PASSPHRASE} characters to encrypt it. Without one it is saved as plain text. A forgotten passphrase cannot be recovered, and a short or guessable one gives little protection.` : ' It is not encrypted, so keep it somewhere safe.'}`),
    h('div', { class: 'row' }, canProtect && h('label', { for: 'pass' }, 'Passphrase (optional)'), canProtect && h('input', { id: 'pass', type: 'password', autocomplete: 'new-password' }),
      h('button', { type: 'button', onclick: async () => {
        const pass = document.getElementById('pass')?.value || ''; const note = document.getElementById('pass-note');
        try {
          const text = pass ? await protectSession(saveSession(state), pass) : saveSession(state);
          download(`answeredbefore-session-${today()}.json`, text, 'application/json'); state.unsaved = false;
          note.textContent = pass ? 'Saved with your passphrase.' : 'Saved without a passphrase, as plain text.'; note.className = 'small soft';
          say('Session file downloaded.');
        } catch (e) { note.textContent = e instanceof FileProblem ? e.message : 'The session could not be saved.'; note.className = 'problem'; say(note.textContent); }
      } }, 'Download session file')),
    h('p', { id: 'pass-note', class: 'small soft', role: 'status' })));
}

function renderLocked() {
  if (!state.locked) { put('locked', null); return; }
  const input = h('input', { id: 'unlock', type: 'password', autocomplete: 'off' });
  const note = h('p', { role: 'alert' });
  const open = async () => {
    try { openSession(await unlockSession(state.locked, input.value)); state.locked = null; state.message = null; update(); say('Session opened.'); } catch (e) { note.textContent = e instanceof FileProblem ? e.message : 'The session could not be opened.'; note.className = 'problem'; input.focus(); }
  };
  put('locked', h('section', {}, h('header', {}, h('div', { class: 'plate' }, h('h2', {}, 'This session file is protected'))),
    h('form', { class: 'row actions', onsubmit: (e) => { e.preventDefault(); open(); } }, h('label', { for: 'unlock' }, 'Passphrase'), input,
      h('button', { type: 'submit', class: 'main' }, 'Open session'), h('button', { type: 'button', onclick: () => { state.locked = null; renderLocked(); } }, 'Cancel')), note));
  input.focus();
}

// ---------- start ----------
const local = location.protocol === 'file:';
const root = document.getElementById('app');
for (const name of ['top', 'locked', 'past', 'fresh', 'review', 'export']) parts[name] = h('div');
function renderTop() {
  put('top', h('div', { class: 'top' },
    state.demo && h('div', { class: 'sample' }, h('p', {}, h('strong', {}, 'You are looking at sample files. '), 'The companies in them are invented. Opening a file of your own clears them.'),
      h('button', { type: 'button', class: 'main', onclick: () => { clearAll(); update(); say('The samples are cleared.'); parts.past.querySelector('button')?.focus(); } }, 'Start with your own files')),
    h('p', {}, h('strong', {}, 'Your files stay in this browser tab. '), 'The page has no server, no account and no outside service. Its security policy blocks it from sending or loading anything, and it saves nothing in browser storage. Close the tab and everything is gone. ',
      local ? 'You are using the offline copy.' : ['For sensitive files, ', h('a', { href: 'answeredbefore.html', download: 'answeredbefore.html' }, 'download this page as one HTML file'), ' and open it with your network off. It works the same.']),
    h('div', { class: 'row' }, !state.demo && h('button', { type: 'button', onclick: useSamples }, 'Try it with sample files'), picker('Open a saved session', 'session', { accept: '.json' })), messageFor('session')));
}
root.replaceChildren(parts.top, parts.locked, h('div', { class: 'bench' }, h('div', {}, parts.past, parts.fresh), h('div', {}, parts.review, parts.export)));
addEventListener('beforeunload', (e) => { if (state.unsaved && !state.demo) e.preventDefault(); });
// A file dropped outside the drop areas would otherwise replace this page.
addEventListener('dragover', (e) => e.preventDefault()); addEventListener('drop', (e) => e.preventDefault());
useSamples();
