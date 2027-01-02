import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const [sourcePath, outputPath] = process.argv.slice(2);
if (!sourcePath || !outputPath) {
  throw new Error("Usage: node scripts/generate-html-entities.js <WHATWG entities.json> <output module>");
}

const source = readFileSync(sourcePath);
const dataset = JSON.parse(source);
const names = Object.keys(dataset).sort();
if (names.length !== 2231 || names.some(name => !name.startsWith("&"))) {
  throw new Error(`Unexpected WHATWG HTML named reference dataset: ${names.length} entries`);
}

const entries = Object.create(null);
for (const name of names) {
  const entry = dataset[name];
  if (!Array.isArray(entry.codepoints) || String.fromCodePoint(...entry.codepoints) !== entry.characters) {
    throw new Error(`Invalid code point mapping for ${name}`);
  }
  entries[name.slice(1)] = entry.characters;
}

const sourceHash = createHash("sha256").update(source).digest("hex");
const renderedEntries = JSON.stringify(entries, null, 2)
  .replaceAll("\u2028", "\\u2028")
  .replaceAll("\u2029", "\\u2029");
const output = `/**
 * Generated from the WHATWG HTML named character references table.
 * Source: https://html.spec.whatwg.org/entities.json
 * Retrieved: 2027-01-02
 * Source SHA-256: ${sourceHash}
 * Entries: ${names.length} (including 106 legacy semicolonless spellings)
 *
 * Copyright © WHATWG (Apple, Google, Mozilla, Microsoft).
 * HTML Standard: CC BY 4.0; incorporated source-code portions: BSD-3-Clause.
 * https://whatwg.org/ipr-policy#publications
 * SPDX-License-Identifier: BSD-3-Clause
 */
export const HTML_NAMED_REFERENCE_ENTRY_COUNT = ${names.length};
export const HTML_NAMED_REFERENCE_MAX_NAME_LENGTH = ${Math.max(...names.map(name => name.length - 1))};
export const HTML_NAMED_REFERENCES = Object.freeze(Object.assign(Object.create(null), ${renderedEntries}));
`;

writeFileSync(outputPath, output);
process.stdout.write(JSON.stringify({
  entries: names.length,
  semicolonTerminated: names.filter(name => name.endsWith(";")).length,
  legacySemicolonless: names.filter(name => !name.endsWith(";")).length,
  maximumNameLength: Math.max(...names.map(name => name.length - 1)),
  multiCodepointEntries: names.filter(name => dataset[name].codepoints.length > 1).length,
  sourceSha256: sourceHash,
  generatedBytes: Buffer.byteLength(output),
  outputPath
}, null, 2));
