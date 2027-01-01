import os from "node:os";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";

const baselineRoot = process.argv[2];
if (!baselineRoot) throw new Error("Usage: node --expose-gc bench/html-mutation-parse-serialization.js <DOM02.1-worktree>");
const baseline = await import(pathToFileURL(`${baselineRoot}/src/modules/html/html-parser.js`));
const candidate = await import(pathToFileURL(`${process.cwd()}/src/modules/html/html-parser.js`));
const serializers = {
  DOM02_1: await import(pathToFileURL(`${baselineRoot}/src/modules/html/html-serializer.js`)),
  DOM02_2: await import(pathToFileURL(`${process.cwd()}/src/modules/html/html-serializer.js`))
};
const sizes = (process.env.DOM22_PARSE_SIZES || "100,1000,10000").split(",").map(Number);
const trials = Number(process.env.DOM22_PARSE_TRIALS || 10);
const warmups = 2;

function fixture(count) {
  const pieces = [];
  for (let index = 0; index < count; index++) {
    pieces.push(`<section data-i="${index}" class="row item-${index % 17}"><b>${index}&amp;</b><!--${index}--><template><i>${index}</i></template></section>`);
  }
  return `<main>${pieces.join("")}</main>`;
}
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
}
function summarize(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return { median_ms: median(values), min_ms: Math.min(...values), max_ms: Math.max(...values),
    mean_ms: mean, stdev_ms: Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length), samples_ms: values };
}

const records = [];
for (const count of sizes) {
  const source = fixture(count);
  const samples = Object.fromEntries(["DOM02_1", "DOM02_2"].map(name => [name, { parse: [], serialize: [] }]));
  const outputs = {};
  const revisions = [{ name: "DOM02_1", module: baseline }, { name: "DOM02_2", module: candidate }];
  for (let warmup = 0; warmup < warmups; warmup++) for (const revision of revisions) {
    const document = revision.module.parseHTML(source);
    serializers[revision.name].serializeHTML(document);
  }
  for (let trial = 0; trial < trials; trial++) for (const revision of (trial % 2 ? [...revisions].reverse() : revisions)) {
    if (global.gc) global.gc();
    const startParse = performance.now();
    const document = revision.module.parseHTML(source);
    samples[revision.name].parse.push(performance.now() - startParse);
    const startSerialize = performance.now();
    outputs[revision.name] = serializers[revision.name].serializeHTML(document);
    samples[revision.name].serialize.push(performance.now() - startSerialize);
  }
  if (outputs.DOM02_1 !== outputs.DOM02_2) throw new Error(`Serialization differs at ${count} elements`);
  records.push({ requested_elements: count, fixture_bytes: Buffer.byteLength(source), trials, warmups,
    output_bytes: Buffer.byteLength(outputs.DOM02_1), output_equal: true,
    timings: Object.fromEntries(Object.entries(samples).map(([name, values]) => [name, { parse: summarize(values.parse), serialize: summarize(values.serialize) }])) });
}
console.log(JSON.stringify({ schema: "dom02.2-parse-serialization-v1", node: process.version,
  platform: process.platform, arch: process.arch, kernel: os.release(), cpu: os.cpus()[0]?.model,
  logical_cpus: os.cpus().length, flags: process.execArgv,
  revisions: { DOM02_1: "2cec17dbd8abff4d86e1bbc03ca6f885696ae976", DOM02_2: "working tree" }, records }, null, 2));
