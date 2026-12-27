// Finds differences between two similar questions that change what a truthful answer would be.
import { clean } from './text.js';

function plain(text) {
  return ' ' + clean(text)
    .replace(/\bif (?:not applicable|applicable|none|not|no|yes|so)\b[^.?!]*[.?!]?/g, ' ')
    .replace(/\b(?:whether )?or not\b|\bnot (?:limited to|applicable)\b|\byes ?(?:\/|or) ?no\b/g, ' ')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[-/]/g, ' ')
    .replace(/[^\p{L}\p{N}.%:]+/gu, ' ')
    .replace(/[.:](?!\d)/g, ' ')
    .replace(/\s+/g, ' ').trim() + ' ';
}

// ---------- opposites ----------
const NEGATION = /\b(?:not|no|never|without|neither|nor|none|lack|lacks|lacking|unencrypted|unpatched|unsupported|unrestricted|unauthenticated|unmonitored|unprotected|insecure)\b/g;
const OPPOSITES = [
  [/\b(?:allow(?:s|ed)?|permit(?:s|ted)?|enabled?|accepted|acceptable)\b/, /\b(?:prohibit(?:s|ed)?|forbid(?:s|den)?|ban(?:s|ned)?|block(?:s|ed)?|den(?:y|ies|ied)|disallow(?:s|ed)?|restrict(?:s|ed)?|disabled?|prevent(?:s|ed)?)\b/],
  [/\b(?:opt in)\b/, /\b(?:opt out)\b/],
  [/\binclud(?:e|es|ed|ing)\b/, /\bexclud(?:e|es|ed|ing)\b/],
  [/\bsuccess(?:ful)?\b/, /\b(?:failed|failure|unsuccessful)\b/],
  [/\bbefore\b|\bprior to\b/, /\bafter\b|\bfollowing\b/],
  [/\b(?:minimum|at least)\b/, /\b(?:maximum|at most|no more than)\b/],
];

function opposite(a, b) {
  const negA = (a.match(NEGATION) || []).map((w) => w.trim());
  const negB = (b.match(NEGATION) || []).map((w) => w.trim());
  let turns = negA.length + negB.length;
  const why = [];
  if ((negA.length + negB.length) % 2) {
    why.push(negA.length > negB.length ? `Only the new question says "${negA[0]}"` : `Only the past question says "${negB[0]}"`);
  }
  for (const [left, right] of OPPOSITES) {
    const la = a.match(left); const ra = a.match(right); const lb = b.match(left); const rb = b.match(right);
    if (la && !ra && rb && !lb) { turns++; why.push(`"${la[0]}" in the new question, "${rb[0]}" in the past one`); }
    if (ra && !la && lb && !rb) { turns++; why.push(`"${ra[0]}" in the new question, "${lb[0]}" in the past one`); }
  }
  return turns % 2 ? why.join('. ') : '';
}

// ---------- numbers ----------
const HOURS = { minute: 1 / 60, hour: 1, day: 24, week: 168, month: 730, quarter: 2190, year: 8760 };
const NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, 'twenty four': 24, thirty: 30, 'forty eight': 48, sixty: 60, 'seventy two': 72, ninety: 90 };
const FREQUENCY = { hourly: 1, daily: 24, weekly: 168, fortnightly: 336, monthly: 730, quarterly: 2190, annual: 8760, annually: 8760, yearly: 8760, 'semi annually': 4380, 'semi annual': 4380, biannually: 4380, 'half yearly': 4380 };
const NAMED = /\b(iso(?: iec)?|soc|type|tls|ssl|aes|sha|rsa|nist(?: sp)?|level|tier|version|pci dss|pci|fips|article|cvss|wpa) ?v?(\d[\d.]*(?: \d+)?|iii|ii|i)\b(?::\d{4})?(?: bit)?/g;
const ROMAN = { i: '1', ii: '2', iii: '3' };

/** Returns [{ kind, value, text }]. Durations are in hours, so "3 days" equals "72 hours". */
export function quantities(text) {
  const found = [];
  let s = plain(text);
  const take = (re, fn) => { s = s.replace(re, (...m) => { const q = fn(...m); if (!q) return m[0]; found.push(q); return ' '; }); };
  take(/\b(?:24 ?x? ?7(?: ?x? ?365)?|around the clock|round the clock)\b/g, () => ({ kind: 'always', value: '24x7', text: '24x7' }));
  take(NAMED, (m, name, n) => {
    const id = name.replace(' iec', '').replace(' sp', '');
    return { kind: id, value: (ROMAN[n] || n.replace(/\.0$/, '')).trim(), text: m.trim() };
  });
  take(/\btwice (?:a|per|each|every) year\b/g, (m) => ({ kind: 'time', value: 4380, text: m }));
  take(new RegExp(`\\b(${Object.keys(FREQUENCY).sort((x, y) => y.length - x.length).join('|')})\\b`, 'g'), (m) => ({ kind: 'time', value: FREQUENCY[m], text: m }));
  const numberWords = Object.keys(NUMBER_WORDS).sort((x, y) => y.length - x.length).join('|');
  take(new RegExp(`\\b(\\d+(?:\\.\\d+)?|${numberWords}|per|each|every|last|past) ?(business |working |calendar )?(minute|hour|hr|day|week|month|quarter|year)s?\\b`, 'g'), (m, n, working, unit) => {
    const count = NUMBER_WORDS[n] ?? (/\d/.test(n) ? Number(n) : 1);
    const kind = working && !working.startsWith('calendar') ? 'working time' : 'time';
    return { kind, value: count * HOURS[unit === 'hr' ? 'hour' : unit], text: m.trim() };
  });
  take(/\b(\d+(?:\.\d+)?) ?(?:%|percent)/g, (m, n) => ({ kind: 'percent', value: Number(n), text: m.trim() }));
  take(/(?<![\p{L}\d.])(\d+(?:\.\d+)?)(?![\p{L}\d])/gu, (m, n) => ({ kind: 'number', value: Number(n), text: n }));
  return found;
}

export function sameQuantity(x, y) {
  if (x.kind !== y.kind) return false;
  if (typeof x.value === 'number' && typeof y.value === 'number') {
    // 90 days and 3 months are treated as equal; 24 and 72 hours are not.
    return Math.abs(x.value - y.value) <= (x.kind === 'time' ? 0.02 * Math.max(x.value, y.value) : 0);
  }
  return x.value === y.value;
}

const ASKS_FOR_NUMBER = /\bhow (?:often|long|quick|quickly|fast|soon|many|frequent|frequently|much)\b|\bfrequency\b|\bwhat (?:is|are) (?:your|the) .*\b(?:period|timeframe|time frame|timeline|length|sla|rto|rpo|uptime)\b|\bwhat .*\b(?:version|period|timeframe|timeline)\b/i;

function numbers(a, b) {
  const qa = quantities(a); const qb = quantities(b);
  const onlyA = qa.filter((x) => !qb.some((y) => sameQuantity(x, y)));
  const onlyB = qb.filter((x) => !qa.some((y) => sameQuantity(x, y)));
  if (onlyA.length && onlyB.length) return `New question: ${show(onlyA)}. Past question: ${show(onlyB)}`;
  if (onlyA.length && !ASKS_FOR_NUMBER.test(b)) return `Only the new question mentions ${show(onlyA)}`;
  if (onlyB.length && !ASKS_FOR_NUMBER.test(a)) return `Only the past question mentions ${show(onlyB)}`;
  return '';
}
const show = (list) => [...new Set(list.map((x) => x.text))].join(', ');

// ---------- scope ----------
// `assume` is what a question means when it does not say.
const SCOPES = [
  { terms: { 'at rest': /\b(?:at rest|stored?|storage)\b/, 'in transit': /\b(?:in transit|in motion|transmi\w+|over (?:the |public )?(?:network|internet)s?)\b/, 'in use': /\bin use\b/ }, only: /encrypt|cipher|protect|cryptograph|tls/ },
  { assume: 'employees', terms: { employees: /\b(?:employees?|staff|personnel|workforce)\b/, contractors: /\b(?:contractors?|temporary workers?|freelancers?|temps)\b/, 'vendors or third parties': /\b(?:vendors?|suppliers?|third part(?:y|ies)|sub ?processors?|subcontractors?|partners?)\b/, 'customers or end users': /\b(?:end users?|(?:customers?|clients?) (?:users?|accounts?|admins?|administrators?|logins?|log|sign)|(?:your|our) customers (?:use|sign|log))\b/, visitors: /\b(?:visitors?|guests?)\b/ } },
  { terms: { production: /(?<!\bnon )\bproduction\b/, 'test or development': /\b(?:non production|staging|test(?:ing)? (?:environments?|systems?|data)|development (?:environments?|systems?)|dev environments?)\b/ } },
  { terms: { internal: /\b(?:internal(?:ly)?|in house)\b/, external: /\b(?:external(?:ly)?|independent(?:ly)?|outside|third party (?:tests?|firm|auditors?|penetration))\b/ } },
  { terms: { physical: /\bphysical(?:ly)?\b/, logical: /\blogical(?:ly)?\b/ } },
  { terms: { inbound: /\b(?:inbound|incoming)\b/, outbound: /\b(?:outbound|outgoing)\b/ } },
  { terms: { 'web application': /\bweb app(?:lication)?s?\b(?! firewall)/, network: /\bnetworks? (?:penetration|pen|vulnerability)\b|\b(?:tests?|scans?) (?:of|on) (?:your |the )?networks?\b/, 'mobile app': /\bmobile app(?:lication)?s?\b/ } },
  { terms: { 'laptops or workstations': /\b(?:laptops?|workstations?|desktops?|computers?)\b/, servers: /\bservers?\b/, 'phones or mobile devices': /\b(?:phones?|smartphones?|tablets?|mobile devices?)\b/, 'removable media': /\b(?:usb|removable media)\b/, backups: /\b(?:backups?|back(?:ed|ing)? up)\b/, databases: /\bdatabases?\b/ } },
  { terms: { 'administrators or privileged users': /\b(?:admins?|administrators?|administrative|privileged(?! access management))\b/, 'all users': /\b(?:all|every) (?:users?|accounts?|staff|employees)\b/ } },
  { terms: { 'personal data': /\b(?:pii|personal (?:data|information)|personally identifiable)\b/, 'health data': /\b(?:phi|health (?:data|information)|medical)\b/, 'card data': /\b(?:card ?holder|payment card|credit card)\b/ } },
  { terms: { 'the EU': /\b(?:eu|eea|europe|european)\b/, 'the UK': /\b(?:uk|united kingdom)\b/, 'the US': /\b(?:usa|united states|u\.s)\b/, India: /\bindian?\b/, Australia: /\baustralian?\b/, Canada: /\bcanad(?:a|ian)\b/ } },
  { terms: { joining: /\b(?:onboard\w*|new hires?|joiners?|on hire|upon hire)\b/, leaving: /\b(?:offboard\w*|terminat\w+|leavers?|leaves?|leaving|depart\w*)\b/ } },
  { terms: { 'an exception': /\b(?:except|exclud(?:e|es|ed|ing)|other than|apart from|only)\b/ } },
];

function scope(a, b) {
  const why = [];
  const list = (names) => names.map((n) => `"${n}"`).join(' and ');
  for (const group of SCOPES) {
    if (group.only && !(group.only.test(a) && group.only.test(b))) continue;
    const names = Object.keys(group.terms);
    let sa = names.filter((n) => group.terms[n].test(a));
    let sb = names.filter((n) => group.terms[n].test(b));
    if (!sa.length && !sb.length) continue;
    if (group.assume) { if (!sa.length) sa = [group.assume]; if (!sb.length) sb = [group.assume]; }
    const onlyA = sa.filter((n) => !sb.includes(n));
    const onlyB = sb.filter((n) => !sa.includes(n));
    if (onlyA.length && onlyB.length) why.push(`New question: ${list(onlyA)}. Past question: ${list(onlyB)}`);
    else if (onlyA.length) why.push(`Only the new question covers ${list(onlyA)}`);
    else if (onlyB.length) why.push(`Only the past question covers ${list(onlyB)}`);
  }
  return why.join('. ');
}

/** Returns [{ kind: 'opposite' | 'number' | 'scope', why }]. An empty list means no known trap was found. */
export function findTraps(newQuestion, pastQuestion) {
  const a = plain(newQuestion); const b = plain(pastQuestion);
  if (a === b) return [];
  const out = [];
  const o = opposite(a, b); if (o) out.push({ kind: 'opposite', why: o });
  const n = numbers(newQuestion, pastQuestion); if (n) out.push({ kind: 'number', why: n });
  const s = scope(a, b); if (s) out.push({ kind: 'scope', why: s });
  return out;
}

const JOIN = '(?:,|\\band\\b|\\bor\\b|\\bas well as\\b|&)';
/**
 * "Is data encrypted at rest and in transit?" asks two things. Returns one narrower question per part,
 * [{ term, question }], or null when the question does not name two scopes of one kind.
 */
export function splitScope(question) {
  const a = plain(question);
  for (const group of SCOPES) {
    if (group.only && !group.only.test(a)) continue;
    const names = Object.keys(group.terms).filter((n) => group.terms[n].test(a));
    if (names.length < 2 || names.includes('an exception')) continue;
    return names.map((term) => {
      let s = a;
      for (const other of names) if (other !== term) s = s.replace(new RegExp(group.terms[other].source, 'g'), '\u0000');
      s = s.replace(new RegExp(`\\s*${JOIN}?\\s*\\u0000\\s*${JOIN}?\\s*`, 'g'), ' ').replace(/\b(?:both|either)\b/g, ' ').replace(/\s+/g, ' ').trim();
      return { term, question: s };
    });
  }
  return null;
}
