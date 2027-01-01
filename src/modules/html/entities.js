// Dependency-free HTML reference decoding for the common named references and
// all numeric references. Unknown names are preserved verbatim.
const NAMED = new Map(Object.entries({
  amp: "&", AMP: "&", lt: "<", LT: "<", gt: ">", GT: ">", quot: '"', QUOT: '"', apos: "'",
  nbsp: "\u00a0", copy: "\u00a9", reg: "\u00ae", trade: "\u2122", hellip: "\u2026",
  ndash: "\u2013", mdash: "\u2014", lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d",
  laquo: "\u00ab", raquo: "\u00bb", euro: "\u20ac", pound: "\u00a3", yen: "\u00a5", cent: "\u00a2",
  eacute: "\u00e9", Eacute: "\u00c9", aacute: "\u00e1", Aacute: "\u00c1",
  bull: "\u2022", middot: "\u00b7", deg: "\u00b0", plusmn: "\u00b1", times: "\u00d7", divide: "\u00f7",
  frac12: "\u00bd", frac14: "\u00bc", frac34: "\u00be", micro: "\u00b5", para: "\u00b6", sect: "\u00a7"
}));

const C1 = [0x20ac,0x81,0x201a,0x192,0x201e,0x2026,0x2020,0x2021,0x2c6,0x2030,0x160,0x2039,0x152,0x8d,0x17d,0x8f,0x90,0x2018,0x2019,0x201c,0x201d,0x2022,0x2013,0x2014,0x2dc,0x2122,0x161,0x203a,0x153,0x9d,0x17e,0x178];

export function isKnownHtmlReference(reference) {
  const match = /^&(#(?:x[\da-f]+|\d+)|[a-z][a-z\d]+);?$/i.exec(reference);
  if (!match) return false;
  if (match[1][0] !== "#") return NAMED.has(match[1]);
  return true;
}

export function decodeHtmlReferences(input) {
  return String(input).replace(/&(#(?:x[\da-f]+|\d+)|[a-z][a-z\d]+);?/gi, (match, body) => {
    if (body[0] !== "#") {
      const name = match.endsWith(";") ? body : body;
      return NAMED.get(name) ?? match;
    }
    const hex = /^#x/i.test(body);
    let code = Number.parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
    if (!Number.isFinite(code) || code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "\ufffd";
    if (code >= 0x80 && code <= 0x9f) code = C1[code - 0x80];
    return String.fromCodePoint(code);
  });
}
