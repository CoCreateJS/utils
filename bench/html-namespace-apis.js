import os from "node:os";
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

const [baselineRoot, candidateRoot] = process.argv.slice(2);
if (!baselineRoot || !candidateRoot) throw new Error("Pass DOM03.4 and candidate worktree paths");
const variants = [];
for (const root of [baselineRoot, candidateRoot]) variants.push({
  root,
  parseHTML: (await import(pathToFileURL(`${root}/src/modules/html/html-parser.js`))).parseHTML,
  html: await import(pathToFileURL(`${root}/src/modules/html/html-parser.js`)),
  serializer: await import(pathToFileURL(`${root}/src/modules/html/html-serializer.js`))
});
const warmups = Number(process.env.DOM035_WARMUPS || 2);
const trials = Number(process.env.DOM035_TRIALS || 5);
const profiles = ["attribute_free", "html", "attribute_heavy", "svg", "mathml", "mixed", "namespace_heavy"];
const sizes = [100, 1000, 10000];

function sourceFor(profile, count) {
  const rows = Array.from({ length: count }, (_, i) => {
    if (profile === "attribute_free") return `<div><span>${i}</span></div>`;
    if (profile === "html") return `<div data-i="${i}" aria-label="item ${i}"><span>${i}</span></div>`;
    if (profile === "attribute_heavy") return `<div ${Array.from({ length: 12 }, (_, j) => `data-k${j}="${i}-${j}"`).join(" ")}>${i}</div>`;
    if (profile === "svg") return `<linearGradient id="g${i}" viewBox="0 0 1 1" xlink:href="#g${i}"><feGaussianBlur stdDeviation="1"></feGaussianBlur></linearGradient>`;
    if (profile === "mathml") return `<mrow definitionURL="urn:${i}"><mi>x${i}</mi><mo>+</mo><mn>${i}</mn></mrow>`;
    if (profile === "namespace_heavy") return `<g id="g${i}" viewBox="0 0 1 1" xlink:href="#g${i}" xml:lang="en" data-index="${i}"></g>`;
    if (profile === "mixed") return `<section data-i="${i}"><svg><linearGradient id="m${i}" gradientUnits="userSpaceOnUse"></linearGradient></svg><math><mrow><mi>x</mi></mrow></math></section>`;
    return `<item xmlns:a="urn:a" xmlns:b="urn:b" a:key="${i}" b:key="${i}" xml:lang="en" xlink:href="#${i}"></item>`;
  }).join("");
  if (profile === "svg") return `<svg xmlns:xlink="http://www.w3.org/1999/xlink">${rows}</svg>`;
  if (profile === "mathml") return `<math>${rows}</math>`;
  if (profile === "namespace_heavy") return `<svg xmlns:xlink="http://www.w3.org/1999/xlink">${rows}</svg>`;
  return `<main>${rows}</main>`;
}
function stat(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { median_ms: +sorted[Math.floor(sorted.length / 2)].toFixed(4), min_ms: +sorted[0].toFixed(4), max_ms: +sorted.at(-1).toFixed(4), samples_ms: values.map(x => +x.toFixed(4)) };
}
function time(run) { const start = performance.now(); const result = run(); return { ms: performance.now() - start, result }; }
function sourceNs(profile) { return profile === "svg" ? "http://www.w3.org/2000/svg" : profile === "mathml" ? "http://www.w3.org/1998/Math/MathML" : null; }
function pickTarget(doc, profile) {
  const tag = profile === "svg" ? "linearGradient" : profile === "mathml" ? "mi" : profile === "mixed" ? "section" : profile === "namespace_heavy" ? "g" : "div";
  return doc.getElementsByTagName(tag)[0] ?? doc.documentElement;
}
const records = [];
for (const profile of profiles) for (const elements of sizes) {
  const source = sourceFor(profile, elements);
  const parsed = variants.map(v => ({ v, doc: v.parseHTML(source) }));
  const hashes = parsed.map(({ v, doc }) => createHash("sha256").update(v.serializer.serializeHTML(doc)).digest("hex"));
  const ops = ["parse", "ordinary_read", "ordinary_write", "namespace_read", "namespace_write", "collection_enumeration", "element_lookup", "namespace_element_lookup", "serialization"];
  const samples = Object.fromEntries(variants.map(v => [v.root, Object.fromEntries(ops.map(op => [op, []]))]));
  let shape = null;
  for (let round = 0; round < warmups + trials; round++) for (const v of (round % 2 ? [...variants].reverse() : variants)) {
    if (globalThis.gc) globalThis.gc();
    let measurement = time(() => v.parseHTML(source));
    const doc = measurement.result;
    if (round >= warmups) samples[v.root].parse.push(measurement.ms);
    if (profile === "namespace_heavy" && typeof doc.createElementNS === "function") {
      const custom = doc.createElementNS("urn:a", "item");
      doc.documentElement.appendChild(custom);
    }
    const serialization = time(() => v.serializer.serializeHTML(doc));
    if (round >= warmups) samples[v.root].serialization.push(serialization.ms);
    if (!shape) shape = { elements: doc.getElementsByTagName("*").length, serialized_bytes: Buffer.byteLength(serialization.result) };
    const target = pickTarget(doc, profile);
    if (profile === "namespace_heavy" && typeof target.setAttributeNS === "function") {
      target.setAttributeNS("urn:a", "a:key", "namespace-value");
      target.setAttributeNS("urn:b", "b:key", "other-value");
    }
    const attrName = profile === "attribute_heavy" ? "data-k11" : profile === "svg" ? "viewBox" : profile === "mathml" ? "definitionURL" : profile === "namespace_heavy" ? "id" : "data-i";
    measurement = time(() => { let n = 0; for (let i = 0; i < 25000; i++) n += (target.getAttribute(attrName) ?? "").length; return n; });
    if (round >= warmups) samples[v.root].ordinary_read.push(measurement.ms);
    const writable = v.parseHTML(source);
    const writeTarget = pickTarget(writable, profile);
    measurement = time(() => { for (let i = 0; i < 5000; i++) writeTarget.setAttribute("data-bench", String(i)); return writeTarget.getAttribute("data-bench"); });
    if (round >= warmups) samples[v.root].ordinary_write.push(measurement.ms);
    const namespace = profile === "namespace_heavy" ? "urn:a" : sourceNs(profile);
    const local = profile === "namespace_heavy" ? "key" : profile === "svg" ? "viewBox" : profile === "mathml" ? "definitionURL" : "missing";
    if (typeof target.getAttributeNS === "function") {
      measurement = time(() => { let n = 0; for (let i = 0; i < 25000; i++) n += (target.getAttributeNS(namespace, local) ?? "").length; return n; });
      if (round >= warmups) samples[v.root].namespace_read.push(measurement.ms);
      if (typeof target.setAttributeNS === "function") {
        measurement = time(() => { for (let i = 0; i < 5000; i++) target.setAttributeNS(namespace, namespace === "urn:a" ? "a:key" : local, String(i)); return target.getAttributeNS(namespace, local); });
        if (round >= warmups) samples[v.root].namespace_write.push(measurement.ms);
      }
    }
    measurement = time(() => { let n = 0; for (const attr of target.attributes) n += attr.name.length; return n; });
    if (round >= warmups) samples[v.root].collection_enumeration.push(measurement.ms);
    measurement = time(() => doc.getElementsByTagName(profile === "svg" ? "linearGradient" : profile === "mathml" ? "mi" : profile === "mixed" ? "section" : profile === "namespace_heavy" ? "g" : "div").length);
    if (round >= warmups) samples[v.root].element_lookup.push(measurement.ms);
    if (typeof doc.getElementsByTagNameNS === "function") {
      measurement = time(() => doc.getElementsByTagNameNS(namespace === "urn:a" ? "urn:a" : namespace ?? "*", profile === "namespace_heavy" ? "item" : "*").length);
      if (round >= warmups) samples[v.root].namespace_element_lookup.push(measurement.ms);
    }
  }
  records.push({ profile, elements, input_bytes: Buffer.byteLength(source), shape, serialized_sha256: Object.fromEntries(variants.map((v, i) => [v.root, hashes[i]])), output_hash_equal: new Set(hashes).size === 1,
    measurements: Object.fromEntries(variants.map(v => [v.root, Object.fromEntries(ops.map(op => [op, samples[v.root][op].length ? stat(samples[v.root][op]) : null]))])) });
}

const memory = [];
if (typeof globalThis.gc === "function") for (const profile of profiles) for (const elements of sizes) for (const v of variants) {
  const source = sourceFor(profile, elements), transient = [], retained = [];
  for (let i = 0; i < 3; i++) {
    globalThis.gc(); const before = process.memoryUsage().heapUsed;
    let doc = v.parseHTML(source); transient.push(process.memoryUsage().heapUsed - before);
    globalThis.gc(); retained.push(process.memoryUsage().heapUsed - before);
    doc = null; globalThis.gc();
  }
  memory.push({ profile, elements, root: v.root, transient_heap_delta_bytes: stat(transient), post_gc_retained_heap_delta_bytes: stat(retained) });
}
console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, kernel: os.release(), cpu_count: os.availableParallelism?.() ?? os.cpus().length, flags: process.execArgv, warmups, trials, baseline_revision: "e609e8077409ecc5285bc81bf4a5b92730d8dd48", candidate_revision: "working tree", namespace_apis_in_baseline: false, records, memory }, null, 2));
