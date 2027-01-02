import { performance } from "node:perf_hooks";
import os from "node:os";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const roots = process.argv.slice(2);
if (roots.length !== 2) throw new Error("Pass the exact DOM03.1 and candidate worktree paths");
const variants = [];
for (const root of roots) variants.push({ root, ...await import(pathToFileURL(`${root}/src/modules/html/html-parser.js`)), serializer: await import(pathToFileURL(`${root}/src/modules/html/html-serializer.js`)) });
const warmups = Number(process.env.DOM032_WARMUPS || 1);
const trials = Number(process.env.DOM032_TRIALS || 3);

function sourceFor(profile, count) {
  if (profile === "html") return `<main>${Array.from({ length: count }, (_, index) => `<div data-i="${index}" aria-label="item ${index}"><span>${index}</span></div>`).join("")}</main>`;
  if (profile === "attribute_heavy") {
    const attributes = Array.from({ length: 12 }, (_, index) => `data-k${index}="value-${index}"`).join(" ");
    return `<main>${Array.from({ length: count }, (_, index) => `<div ${attributes}>${index}</div>`).join("")}</main>`;
  }
  if (profile === "attribute_free") return `<main>${Array.from({ length: count }, (_, index) => `<div><span>${index}</span></div>`).join("")}</main>`;
  if (profile === "svg") return `<svg>${Array.from({ length: count }, (_, index) => `<linearGradient id="g${index}" viewBox="0 0 1 1"><feGaussianBlur stdDeviation="1"></feGaussianBlur></linearGradient>`).join("")}</svg>`;
  if (profile === "mathml") return `<math definitionURL="urn:benchmark">${Array.from({ length: count }, (_, index) => `<mrow><mi>x${index}</mi><mo>+</mo><mn>${index}</mn></mrow>`).join("")}</math>`;
  if (profile === "mixed") return `<main>${Array.from({ length: count }, (_, index) => `<section data-i="${index}"><svg><linearGradient id="m${index}" gradientUnits="userSpaceOnUse"><circle></circle></linearGradient></svg><math><mrow><mi>x</mi></mrow></math></section>`).join("")}</main>`;
  throw new Error(`Unknown fixture profile: ${profile}`);
}
function summary(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return { median_ms: +sorted[Math.floor(sorted.length / 2)].toFixed(4), min_ms: +sorted[0].toFixed(4), max_ms: +sorted.at(-1).toFixed(4), stdev_ms: +Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length).toFixed(4), samples_ms: values.map(value => +value.toFixed(4)) };
}
function time(run) { const start = performance.now(); const value = run(); return { elapsed: performance.now() - start, value }; }
function nodeCount(document) { let count = 0, elements = 0; const pending = [document]; while (pending.length) { const node = pending.pop(); count++; if (node.nodeType === 1) elements++; for (const child of node.childNodes) pending.push(child); } return { count, elements }; }
const records = [];
for (const profile of ["html", "svg", "mathml", "mixed", "attribute_heavy", "attribute_free"]) {
  for (const units of [100, 1000, 10000]) {
    const source = sourceFor(profile, units);
    const parsed = variants.map(variant => {
      const document = variant.parseHTML(source);
      if (document.consumedLength !== source.length) throw new Error(`${variant.root}: parser did not consume ${profile}/${units}`);
      return { variant, document, shape: nodeCount(document), hash: createHash("sha256").update(variant.serializer.serializeHTML(document)).digest("hex") };
    });
    records.push({ kind: "parse", profile, units, input_bytes: Buffer.byteLength(source), shape: parsed.map(({ variant, shape, hash }) => ({ root: variant.root, ...shape, serialized_sha256: hash })), output_hash_equal: new Set(parsed.map(item => item.hash)).size === 1, variants: Object.fromEntries(parsed.map(item => [item.variant.root, { median_ms: 0 }])) });
    const samples = Object.fromEntries(variants.map(variant => [variant.root, []]));
    for (let index = 0; index < warmups + trials; index++) {
      const order = index % 2 ? [...variants].reverse() : variants;
      for (const variant of order) {
        if (globalThis.gc) globalThis.gc();
        const result = time(() => variant.parseHTML(source));
        if (index >= warmups) samples[variant.root].push(result.elapsed);
      }
    }
    for (const variant of variants) records.at(-1).variants[variant.root] = summary(samples[variant.root]);
  }
}

for (const count of [100, 1000, 10000]) {
  const createSamples = Object.fromEntries(variants.map(variant => [variant.root, []]));
  for (let index = 0; index < warmups + trials; index++) for (const variant of (index % 2 ? [...variants].reverse() : variants)) {
    if (globalThis.gc) globalThis.gc();
    const document = variant.parseHTML("");
    const result = time(() => { let checksum = 0; for (let i = 0; i < count; i++) checksum += document.createElement("i").nodeType; return checksum; });
    if (index >= warmups) createSamples[variant.root].push(result.elapsed);
  }
  records.push({ kind: "element_creation", elements: count, variants: Object.fromEntries(variants.map(variant => [variant.root, summary(createSamples[variant.root])])) });

  const mutationSamples = Object.fromEntries(variants.map(variant => [variant.root, []]));
  for (let index = 0; index < warmups + trials; index++) for (const variant of (index % 2 ? [...variants].reverse() : variants)) {
    if (globalThis.gc) globalThis.gc();
    const document = variant.parseHTML(""); const source = document.createElement("main"), destination = document.createElement("aside");
    const nodes = Array.from({ length: count }, () => document.createElement("i")); source.append(...nodes);
    const result = time(() => { for (const node of nodes) destination.appendChild(node); return destination.childElementCount; });
    if (result.value !== count) throw new Error("Mutation fixture did not retain all nodes");
    if (index >= warmups) mutationSamples[variant.root].push(result.elapsed);
  }
  records.push({ kind: "cross_parent_mutation", elements: count, variants: Object.fromEntries(variants.map(variant => [variant.root, summary(mutationSamples[variant.root])])) });
}

for (const profile of ["html", "svg", "mathml", "mixed", "attribute_heavy", "attribute_free"]) {
  for (const units of [100, 1000, 10000]) {
    const source = sourceFor(profile, units);
    const lookup = Object.fromEntries(variants.map(variant => [variant.root, []]));
    const serialization = Object.fromEntries(variants.map(variant => [variant.root, []]));
    const attrAccess = Object.fromEntries(variants.map(variant => [variant.root, []]));
    for (let index = 0; index < warmups + trials; index++) for (const variant of (index % 2 ? [...variants].reverse() : variants)) {
      if (globalThis.gc) globalThis.gc();
      const document = variant.parseHTML(source);
      const query = profile === "html" || profile.startsWith("attribute_") ? "div" : profile === "svg" ? "linearGradient" : profile === "mathml" ? "mi" : "section";
      const lookupResult = time(() => { let found = 0; for (let repeat = 0; repeat < 3; repeat++) found += document.getElementsByTagName(query).length; return found; });
      const serializeResult = time(() => variant.serializer.serializeHTML(document));
      const target = document.getElementsByTagName(profile === "mathml" ? "math" : query)[0];
      const attributeName = profile === "svg" ? "viewBox" : profile === "mathml" ? "definitionURL" : profile === "attribute_heavy" ? "data-k11" : profile === "attribute_free" ? "missing" : "data-i";
      const attributeResult = time(() => { let length = 0; for (let repeat = 0; repeat < 50000; repeat++) length += (target?.getAttribute(attributeName) ?? "").length; return length; });
      if (index >= warmups) { lookup[variant.root].push(lookupResult.elapsed); serialization[variant.root].push(serializeResult.elapsed); attrAccess[variant.root].push(attributeResult.elapsed); }
    }
    records.push({ kind: "tag_name_lookup", profile, units, repetitions: 3, variants: Object.fromEntries(variants.map(variant => [variant.root, summary(lookup[variant.root])])) });
    records.push({ kind: "attribute_access", profile, units, repetitions: 50000, variants: Object.fromEntries(variants.map(variant => [variant.root, summary(attrAccess[variant.root])])) });
    records.push({ kind: "serialization", profile, units, variants: Object.fromEntries(variants.map(variant => [variant.root, summary(serialization[variant.root])])) });
  }
}
console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, kernel: os.release(), cpu_count: os.availableParallelism?.() ?? os.cpus().length, flags: process.execArgv, warmups, trials, revisions: Object.fromEntries(variants.map(variant => [variant.root, variant.root])), records }, null, 2));
