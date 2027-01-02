import {
  HTML_NAMED_REFERENCE_MAX_NAME_LENGTH,
  HTML_NAMED_REFERENCES
} from "./html-entities-data.js";

const C1_REPLACEMENTS = Object.freeze([
  0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x008d, 0x017d, 0x008f,
  0x0090, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x009d, 0x017e, 0x0178
]);

const isAsciiAlphaNumeric = code => (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
const digitValue = (code, radix) => {
  if (code >= 0x30 && code <= 0x39) return code - 0x30;
  if (radix === 16 && code >= 0x41 && code <= 0x46) return code - 0x41 + 10;
  if (radix === 16 && code >= 0x61 && code <= 0x66) return code - 0x61 + 10;
  return -1;
};

function numericReferenceValue(input, cursor) {
  let radix = 10;
  if (input[cursor] === "x" || input[cursor] === "X") {
    radix = 16;
    cursor++;
  }

  const digitStart = cursor;
  let codePoint = 0;
  let outOfRange = false;
  while (cursor < input.length) {
    const digit = digitValue(input.charCodeAt(cursor), radix);
    if (digit === -1) break;
    if (!outOfRange) {
      codePoint = codePoint * radix + digit;
      if (codePoint > 0x10ffff) outOfRange = true;
    }
    cursor++;
  }
  if (cursor === digitStart) return null;

  if (input[cursor] === ";") cursor++;
  if (outOfRange || codePoint === 0 || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
    return { end: cursor, value: "\ufffd" };
  }
  if (codePoint >= 0x80 && codePoint <= 0x9f) codePoint = C1_REPLACEMENTS[codePoint - 0x80];
  return { end: cursor, value: String.fromCodePoint(codePoint) };
}
function consumeReference(input, ampersandIndex, inAttribute) {
  if (input.charCodeAt(ampersandIndex) !== 0x26 || ampersandIndex + 1 >= input.length) return null;
  let cursor = ampersandIndex + 1;

  if (input[cursor] === "#") return numericReferenceValue(input, cursor + 1);

  const nameStart = cursor;
  const nameLimit = Math.min(input.length, nameStart + HTML_NAMED_REFERENCE_MAX_NAME_LENGTH);
  while (cursor < nameLimit && isAsciiAlphaNumeric(input.charCodeAt(cursor))) cursor++;

  let matchEnd = -1;
  let matchValue;
  if (input.charCodeAt(cursor) === 0x3b) {
    const value = HTML_NAMED_REFERENCES[input.slice(nameStart, cursor + 1)];
    if (value !== undefined) {
      matchEnd = cursor + 1;
      matchValue = value;
    }
  }
  if (matchEnd === -1) {
    for (let candidateEnd = cursor; candidateEnd > nameStart; candidateEnd--) {
      const value = HTML_NAMED_REFERENCES[input.slice(nameStart, candidateEnd)];
      if (value !== undefined) {
        matchEnd = candidateEnd;
        matchValue = value;
        break;
      }
    }
  }

  if (matchEnd === -1) return null;
  const hasSemicolon = input.charCodeAt(matchEnd - 1) === 0x3b;
  const following = input.charCodeAt(matchEnd);
  if (inAttribute && !hasSemicolon && (following === 0x3d || isAsciiAlphaNumeric(following))) return null;
  return { end: matchEnd, value: matchValue };
}
/** Return the end offset of a recognized reference beginning at ampersandIndex. */
export function getHtmlReferenceEnd(input, ampersandIndex, inAttribute = false) {
  const reference = consumeReference(String(input), ampersandIndex, inAttribute);
  return reference?.end ?? -1;
}

/** Check that a string contains exactly one complete recognized HTML reference. */
export function isKnownHtmlReference(reference, inAttribute = false) {
  const source = String(reference);
  return source.startsWith("&") && consumeReference(source, 0, inAttribute)?.end === source.length;
}

/** Decode HTML references with HTML text or attribute-context consumption rules. */
export function decodeHtmlReferences(input, { inAttribute = false } = {}) {
  const source = String(input);
  const firstAmpersand = source.indexOf("&");
  if (firstAmpersand === -1) return source;

  const chunks = [];
  let last = 0;
  for (let index = firstAmpersand; index < source.length; index++) {
    if (source.charCodeAt(index) !== 0x26) continue;
    const reference = consumeReference(source, index, inAttribute);
    if (!reference) continue;
    chunks.push(source.slice(last, index), reference.value);
    last = reference.end;
    index = reference.end - 1;
  }
  if (last === 0) return source;
  chunks.push(source.slice(last));
  return chunks.join("");
}
