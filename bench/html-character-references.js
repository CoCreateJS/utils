import { writeFileSync } from "node:fs";
import { parseHTML } from "../src/modules/html/html-parser.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";
import { decodeHtmlReferences } from "../src/modules/html/entities.js";

const outputPath = process.argv[2];
const sizes = [100, 1000, 10000];
const cases = {
  noReferences: "plain words and punctuation",
  sparse: "plain &amp; words",
  heavyText: "&amp;&lt;&gt;&quot;&copy;&NotEqualTilde;&#x1f680;",
  heavyAttributes: '<p data-x="&amp;&lt;&gt;&quot;&copy;&NotEqualTilde;&#x1f680;">x</p>',
  mixed: "&amp; &notin &copy= &#65; &#x80; &#x110000;",
  unknownMalformed: "&unknown; &#x; &#99999999999999999999999; &ampx &notit;",
  rcdataHeavy: "<title>&amp;&lt;&gt;&copy; &lt;/title&gt;</title><textarea>&amp;&lt;&gt;&copy;</textarea>",
  rawTextHeavy: "<script>const x='&amp; <tag> &#65;';</script><style>.x{content:'&copy; <tag>'}</style>"
};

function measure(fn, iterations) {
  for (let index = 0; index < 2; index++) {
    if (global.gc) global.gc();
    fn();
  }
  const samples = [];
  for (let index = 0; index < iterations; index++) {
    if (global.gc) global.gc();
    const start = process.hrtime.bigint();
    fn();
    samples.push(Number(process.hrtime.bigint() - start) / 1e6);
  }
  samples.sort((a, b) => a - b);
  return { medianMs: samples[Math.floor(samples.length / 2)], samplesMs: samples };
}

const results = [];
for (const [caseName, unit] of Object.entries(cases)) {
  for (const size of sizes) {
    const source = caseName === "heavyAttributes"
      ? `<main>${unit.repeat(size)}</main>`
      : `<main>${`<div>${unit}</div>`.repeat(size)}</main>`;
    const document = parseHTML(source);
    const elements = document.getElementsByTagName(caseName === "heavyAttributes" ? "p" : "div");
    const repetitions = 5;
    const operations = {
      decode: () => decodeHtmlReferences(unit),
      parse: () => parseHTML(source),
      attributeAccess: () => elements.reduce((sum, element) => sum + (element.getAttribute("data-x")?.length ?? 0), 0),
      serialize: () => serializeHTML(document),
      parseSerialize: () => serializeHTML(parseHTML(source))
    };
    if (global.gc) global.gc();
    const retainedBefore = process.memoryUsage().heapUsed;
    const transientStart = process.memoryUsage().heapUsed;
    const row = { case: caseName, elements: size, sourceBytes: Buffer.byteLength(source), repetitions, operationsMs: {}, operationsSamplesMs: {} };
    for (const [name, operation] of Object.entries(operations)) {
      const measured = measure(operation, repetitions);
      row.operationsMs[name] = measured.medianMs;
      row.operationsSamplesMs[name] = measured.samplesMs;
    }
    row.preGcHeapDeltaBytes = Math.max(0, process.memoryUsage().heapUsed - transientStart);
    if (global.gc) global.gc();
    row.postGcRetainedHeapDeltaBytes = process.memoryUsage().heapUsed - retainedBefore;
    results.push(row);
  }
}

const result = {
  runtime: process.version,
  platform: `${process.platform}-${process.arch}`,
  gcExposed: Boolean(global.gc),
  staticReferenceDataBytes: 46111,
  rows: results
};
const json = `${JSON.stringify(result, null, 2)}\n`;
if (outputPath) writeFileSync(outputPath, json);
process.stdout.write(json);
