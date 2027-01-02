import { performance } from "node:perf_hooks";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { makeDocument } from "./html-scanner-fixtures.js";

const roots = process.argv.slice(2);
if (roots.length !== 2) throw new Error("Pass the exact DOM02.4 and candidate worktree paths");
const variants = [];
for (const root of roots) {
  const api = await import(pathToFileURL(`${root}/src/modules/html/html-parser.js`));
  variants.push({ root, ...api });
}
const warmups = Number(process.env.DOM031_WARMUPS || 2);
const trials = Number(process.env.DOM031_TRIALS || 10);

function summarize(samples) {
  const ordered = [...samples].sort((a, b) => a - b);
  const mean = samples.reduce((sum, value) => sum + value, 0) / samples.length;
  return {
    median_ms: +ordered[Math.floor(ordered.length / 2)].toFixed(4),
    min_ms: +ordered[0].toFixed(4),
    max_ms: +ordered.at(-1).toFixed(4),
    stdev_ms: +Math.sqrt(samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / samples.length).toFixed(4),
    samples_ms: samples.map(value => +value.toFixed(4))
  };
}

function runPrepared(variant, setup, iterations = 1) {
  const run = setup(variant);
  const start = performance.now();
  let check = 0;
  for (let index = 0; index < iterations; index++) check += Number(run());
  const elapsed = performance.now() - start;
  if (!Number.isFinite(check)) throw new Error("Invalid benchmark result");
  return elapsed;
}

function runParse(variant, elements) {
  const source = makeDocument("realistic", elements);
  const samples = [];
  for (let index = 0; index < warmups + trials; index++) {
    if (globalThis.gc) globalThis.gc();
    const start = performance.now();
    const document = variant.parseHTML(source);
    const elapsed = performance.now() - start;
    if (document.consumedLength !== source.length) throw new Error("Parser did not consume the fixture");
    if (index >= warmups) samples.push(elapsed);
  }
  return { input_bytes: Buffer.byteLength(source), stats: summarize(samples) };
}

function runPair(name, setup, iterations, descriptions = {}) {
  const samples = Object.fromEntries(variants.map(variant => [variant.root, []]));
  for (let index = 0; index < warmups; index++) {
    for (const variant of variants) runPrepared(variant, setup, iterations);
  }
  for (let index = 0; index < trials; index++) {
    const order = index % 2 ? [...variants].reverse() : variants;
    for (const variant of order) {
      if (globalThis.gc) globalThis.gc();
      samples[variant.root].push(runPrepared(variant, setup, iterations));
    }
  }
  return {
    name, iterations, warmups, trials,
    ...descriptions,
    variants: Object.fromEntries(variants.map(variant => [variant.root, summarize(samples[variant.root])]))
  };
}

const records = [];
for (const elements of [100, 1000, 10000]) {
  const source = makeDocument("realistic", elements);
  records.push({
    name: `eager_parse_${elements}`,
    input_bytes: Buffer.byteLength(source),
    warmups, trials,
    variants: Object.fromEntries(variants.map(variant => [variant.root, runParse(variant, elements).stats]))
  });
}

for (const count of [100, 1000, 10000]) {
  records.push(runPair(`detached_element_creation_${count}`, variant => {
    const document = variant.parseHTML("");
    return () => {
      let created = 0;
      for (let index = 0; index < count; index++) created += document.createElement("i").nodeType;
      return created;
    };
  }, 1, { nodes: count }));

  records.push(runPair(`detached_append_${count}`, variant => {
    const document = variant.parseHTML("");
    const parent = document.createElement("main");
    const nodes = Array.from({ length: count }, () => document.createElement("i"));
    return () => {
      for (const node of nodes) parent.appendChild(node);
      return parent.childElementCount;
    };
  }, 1, { nodes: count }));

  records.push(runPair(`cross_parent_move_${count}`, variant => {
    const document = variant.parseHTML("");
    const source = document.createElement("main");
    const destination = document.createElement("aside");
    const nodes = Array.from({ length: count }, () => document.createElement("i"));
    source.append(...nodes);
    return () => {
      for (const node of nodes) destination.appendChild(node);
      return destination.childElementCount;
    };
  }, 1, { nodes: count }));
}

for (const [name, setup, iterations] of [
  ["contains_self", variant => { const node = variant.parseHTML("<i></i>").documentElement; return () => node.contains(node); }, 50000],
  ["contains_shallow", variant => { const root = variant.parseHTML("<main><i></i></main>").documentElement; return () => root.contains(root.firstChild); }, 50000],
  ["contains_deep", variant => {
    const depth = 100;
    const node = variant.parseHTML(`${"<i>".repeat(depth)}x${"</i>".repeat(depth)}`).documentElement;
    let leaf = node;
    while (leaf.firstElementChild) leaf = leaf.firstElementChild;
    return () => node.contains(leaf);
  }, 50000],
  ["connected_position", variant => {
    const document = variant.parseHTML("<main><i></i><b></b></main>");
    const [left, right] = document.documentElement.children;
    return () => left.compareDocumentPosition(right) === 4;
  }, 50000],
  ["attribute_owner_position", variant => {
    const element = variant.parseHTML("<main x='1'></main>").documentElement;
    const attribute = element.attributes.getNamedItem("x");
    return () => attribute.compareDocumentPosition(element) === 10;
  }, 50000],
  ["same_owner_attribute_position", variant => {
    const element = variant.parseHTML("<main x='1' y='2'></main>").documentElement;
    const left = element.attributes.getNamedItem("x");
    const right = element.attributes.getNamedItem("y");
    return () => Boolean(left.compareDocumentPosition(right) & 32);
  }, 50000],
  ["attribute_child_position", variant => {
    const element = variant.parseHTML("<main x='1'><i></i></main>").documentElement;
    const attribute = element.attributes.getNamedItem("x");
    return () => attribute.compareDocumentPosition(element.firstElementChild) === 4;
  }, 50000],
  ["disconnected_position_same_pair", variant => {
    const left = variant.parseHTML("<i></i>").documentElement;
    const right = variant.parseHTML("<b></b>").documentElement;
    return () => left.compareDocumentPosition(right) & 1;
  }, 50000]
]) {
  records.push(runPair(name, setup, iterations));
}

const disconnectedPairSetup = variant => {
  const document = variant.parseHTML("");
  const pairs = Array.from({ length: 10000 }, () => [document.createElement("i"), document.createElement("b")]);
  return () => {
    let checksum = 0;
    for (const [left, right] of pairs) checksum += left.compareDocumentPosition(right) & 1;
    return checksum;
  };
};
records.push(runPair("disconnected_position_10000_fresh_pairs", disconnectedPairSetup, 1, { pairs: 10000 }));

console.log(JSON.stringify({
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  kernel: `${os.release()}`,
  cpu_count: os.availableParallelism?.() ?? os.cpus().length,
  total_memory_bytes: os.totalmem(),
  flags: process.execArgv,
  revisions: Object.fromEntries(variants.map(variant => [variant.root, variant.root])),
  records
}, null, 2));
