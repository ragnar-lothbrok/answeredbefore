const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');

function iso(y, m, d) {
  y = Number(y); m = Number(m); d = Number(d);
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (y < 1990 || y > 2100 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Returns { date: 'YYYY-MM-DD' | null, unclear: boolean }. */
export function parseDate(value) {
  const s = String(value ?? '').trim().toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g, '$1');
  let m;
  const ok = (date) => ({ date, unclear: false });
  if (!s) return ok(null);
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[t ].*)?$/))) return ok(iso(m[1], m[2], m[3]));
  if ((m = s.match(/^(\d{4})[-/](\d{1,2})$/))) return ok(iso(m[1], m[2], 1));
  if ((m = s.match(/^(\d{4})$/))) return ok(iso(m[1], 1, 1));
  if ((m = s.match(/^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?: .*)?$/))) {
    const dayFirst = iso(m[3], m[2], m[1]);
    const monthFirst = iso(m[3], m[1], m[2]);
    if (dayFirst && monthFirst && dayFirst !== monthFirst) {
      // 03/04/2025 could be March or April. Take the older one so an answer never looks fresher than it is.
      return { date: dayFirst < monthFirst ? dayFirst : monthFirst, unclear: true };
    }
    return ok(dayFirst || monthFirst);
  }
  const month = (w) => MONTHS.indexOf(w.slice(0, 3)) + 1;
  if ((m = s.match(/^(\d{1,2})[-\s,]*([a-z]{3,9})\.?[-\s,]*(\d{4}|\d{2})\b/)) && month(m[2])) return ok(iso(m[3], month(m[2]), m[1]));
  if ((m = s.match(/^([a-z]{3,9})\.?\s*(\d{1,2}),?\s+(\d{4})\b/)) && month(m[1])) return ok(iso(m[3], month(m[1]), m[2]));
  if ((m = s.match(/^([a-z]{3,9})\.?[-\s,]*(\d{4})$/)) && month(m[1])) return ok(iso(m[2], month(m[1]), 1));
  return ok(null);
}

export function serialToIso(serial, date1904 = false) {
  const days = Number(serial) + (date1904 ? 1462 : 0);
  if (!Number.isFinite(days) || days < 61 || days > 80000) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(days) * 86400000).toISOString().slice(0, 10);
}

/** Whole months between two ISO dates. */
export function monthsBetween(from, to) {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
}

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
