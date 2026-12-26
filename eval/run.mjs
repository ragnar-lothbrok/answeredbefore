// node eval/run.mjs [tune|held-out] [--misses]
import { createMatcher, suggest } from '../src/core/match.js';
import { DEFAULT_SYNONYMS } from '../src/core/synonyms.js';
import { library, tune, heldOut } from './pairs.mjs';

export function measure(pairs) {
  const entries = library.map(([id, question, answer], i) => ({ id, question, answer, comment: '', date: '2026-06-01', source: { file: 'library', sheet: 'library', row: i + 2 } }));
  const matcher = createMatcher(entries, DEFAULT_SYNONYMS);
  const r = {
    same: { total: 0, topRight: 0, drafted: 0, shownToCheck: 0, wrongTop: 0, wrongDraft: 0, nothing: 0, inTop3: 0 },
    none: { total: 0, nothing: 0, shownToCheck: 0, drafted: 0 },
    trap: { total: 0, flagged: 0, notSuggested: 0, heldForWeakScore: 0, missed: 0, byType: {} },
    misses: [],
  };
  for (const p of pairs) {
    const { status, suggestions } = suggest(matcher, p.q, { now: '2026-12-01', maxMonths: 12 });
    const top = suggestions[0];
    const note = (what) => r.misses.push(`${what}: "${p.q}" -> ${top ? `${top.entry.id} ${Math.round(top.score * 100)} ${top.traps.map((t) => t.why).join('; ')}` : 'nothing'}`);
    const g = r[p.kind]; g.total++;
    if (p.kind === 'same') {
      if (suggestions.slice(0, 3).some((s) => s.entry.id === p.match)) g.inTop3++;
      if (!top) { g.nothing++; note('no suggestion'); }
      else if (top.entry.id === p.match) { g.topRight++; if (status === 'ready') g.drafted++; else { g.shownToCheck++; note('right, held for checking'); } }
      else { g.wrongTop++; if (status === 'ready') g.wrongDraft++; note(`wrong top, wanted ${p.match}`); }
    } else if (p.kind === 'none') {
      if (!top) g.nothing++; else { g[status === 'ready' ? 'drafted' : 'shownToCheck']++; note('no match exists'); }
    } else {
      const t = (g.byType[p.type] ??= { total: 0, caught: 0 }); t.total++;
      const hit = suggestions.find((s) => s.entry.id === p.match);
      if (status === 'ready') { g.missed++; note('TRAP MISSED'); }
      else if (!hit) { g.notSuggested++; t.caught++; note('trap not suggested'); }
      else if (hit.traps.length) { g.flagged++; t.caught++; }
      else { g.heldForWeakScore++; note('trap held only because of a weak score'); }
    }
  }
  return r;
}

const print = (name, r) => {
  const { same: s, none: n, trap: t } = r;
  console.log(`\n${name}: ${s.total + n.total + t.total} questions`);
  console.log(`  Reworded questions (${s.total}): right answer on top ${s.topRight}, in the top 3 ${s.inTop3}, wrong on top ${s.wrongTop}, no suggestion ${s.nothing}`);
  console.log(`    of the right ones, ${s.drafted} were offered as a draft and ${s.shownToCheck} held for checking. Wrong drafts: ${s.wrongDraft}`);
  console.log(`  No match exists (${n.total}): nothing suggested ${n.nothing}, wrongly shown for checking ${n.shownToCheck}, wrongly drafted ${n.drafted}`);
  console.log(`  Traps (${t.total}): flagged with the reason ${t.flagged}, not suggested at all ${t.notSuggested}, held for a weak score only ${t.heldForWeakScore}, missed ${t.missed}`);
  console.log(`    by type: ${Object.entries(t.byType).map(([k, v]) => `${k} ${v.caught}/${v.total}`).join(', ')}`);
};

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const only = process.argv[2];
  for (const [name, pairs] of [['tune', tune], ['held-out', heldOut]]) {
    if (only && !only.startsWith('--') && only !== name) continue;
    const r = measure(pairs); print(name, r);
    if (process.argv.includes('--misses')) r.misses.forEach((m) => console.log('   -', m));
  }
}
