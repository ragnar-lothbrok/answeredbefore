export function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

export function sniffDelimiter(text) {
  const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let quoted = false;
  for (let i = 0, lines = 0; i < text.length && lines < 20; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === '\n') lines++;
    else if (!quoted && c in counts) counts[c]++;
  }
  // A comma inside a sentence is common, so another separator only has to be as frequent to win.
  return ['\t', ';', '|', ','].reduce((best, c) => (counts[c] > 0 && counts[c] >= counts[best] ? (best === ',' || counts[c] > counts[best] ? c : best) : best), ',');
}

export function parseCsv(text, delimiter = sniffDelimiter(text)) {
  text = text.replace(/^\ufeff/, '');
  const rows = []; let row = []; let cell = ''; let quoted = false; let wasQuoted = false;
  const endCell = () => { row.push(cell); cell = ''; wasQuoted = false; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"' && !cell && !wasQuoted) { quoted = true; wasQuoted = true; }
    else if (c === delimiter) endCell();
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; endCell(); rows.push(row); row = []; }
    else cell += c;
  }
  if (cell || row.length || wasQuoted) { endCell(); rows.push(row); }
  return { rows, delimiter, unclosedQuote: quoted };
}

/** True when a spreadsheet program could run this text as a formula. */
export function looksLikeFormula(value) {
  const s = String(value ?? '');
  if (/^[+-]?\d+(?:[.,]\d+)*%?$/.test(s.trim())) return false;
  return /^[\s\u0000-\u001f\u00a0\ufeff]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(s) || /^[\t\r\n]/.test(s);
}

/** An apostrophe in front makes spreadsheet programs treat the cell as text. */
export const guard = (value) => (looksLikeFormula(value) ? `'${value}` : String(value ?? ''));

/** Removes the apostrophe that `guard` adds, so a file written here reads back as it was. */
export const unguard = (value) => (value[0] === "'" && looksLikeFormula(value.slice(1)) ? value.slice(1) : value);

export function writeCsv(rows, delimiter = ',') {
  return '\ufeff' + rows.map((r) => r.map((v) => {
    const s = guard(v);
    return /[",;\t|\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(delimiter)).join('\r\n') + '\r\n';
}
