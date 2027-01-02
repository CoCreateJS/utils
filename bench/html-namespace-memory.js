import os from "node:os";
import { pathToFileURL } from "node:url";

const root = process.argv[2];
if (!root) throw new Error("Pass one Utils worktree path");
if (typeof globalThis.gc !== "function") throw new Error("Run with --expose-gc");
const { parseHTML } = await import(pathToFileURL(`${root}/src/modules/html/html-parser.js`));
const runs = Number(process.env.DOM032_MEMORY_RUNS || 5);
function sourceFor(profile, count) {
  const html = Array.from({ length: count }, (_, i) => `<div data-i="${i}"><span>${i}</span></div>`).join("");
  const heavy = Array.from({ length: count }, (_, i) => `<div ${Array.from({ length: 12 }, (_, j) => `data-k${j}="${i}-${j}"`).join(" ")}>${i}</div>`).join("");
  const svg = Array.from({ length: count }, (_, i) => `<linearGradient id="g${i}" viewBox="0 0 1 1"><feGaussianBlur stdDeviation="1"></feGaussianBlur></linearGradient>`).join("");
  const math = Array.from({ length: count }, (_, i) => `<mrow><mi>x${i}</mi><mo>+</mo><mn>${i}</mn></mrow>`).join("");
  const mixed = Array.from({ length: count }, (_, i) => `<section data-i="${i}"><svg><linearGradient id="m${i}" gradientUnits="userSpaceOnUse"><circle></circle></linearGradient></svg><math><mrow><mi>x</mi></mrow></math></section>`).join("");
  return ({ html: `<main>${html}</main>`, svg: `<svg>${svg}</svg>`, mathml: `<math definitionURL="urn:test">${math}</math>`, mixed: `<main>${mixed}</main>`, attribute_heavy: `<main>${heavy}</main>`, attribute_free: `<main>${Array.from({ length: count }, () => "<div><span></span></div>").join("")}</main>` })[profile];
}
function stats(values) { const sorted = [...values].sort((a, b) => a - b); return { median: sorted[Math.floor(sorted.length / 2)], min: sorted[0], max: sorted.at(-1), values }; }
const results = [];
for (const profile of ["html", "svg", "mathml", "mixed", "attribute_heavy", "attribute_free"]) for (const elements of [1000, 10000]) {
  const source = sourceFor(profile, elements);
  const transient = [], retained = [], rssPeak = [], rssPost = [];
  for (let run = 0; run < runs; run++) {
    globalThis.gc();
    const beforeHeap = process.memoryUsage().heapUsed;
    let document = parseHTML(source);
    const peakHeap = process.memoryUsage().heapUsed;
    if (document.consumedLength !== source.length) throw new Error("Incomplete parse");
    transient.push(peakHeap - beforeHeap);
    rssPeak.push(process.memoryUsage().rss);
    document = null;
    globalThis.gc();
    retained.push(process.memoryUsage().heapUsed - beforeHeap);
    rssPost.push(process.memoryUsage().rss);
  }
  results.push({ profile, elements, input_bytes: Buffer.byteLength(source), transient_heap_delta_bytes: stats(transient), post_gc_retained_heap_delta_bytes: stats(retained), rss_peak_bytes: stats(rssPeak), rss_post_gc_bytes: stats(rssPost) });
}
console.log(JSON.stringify({ node: process.version, platform: process.platform, arch: process.arch, kernel: os.release(), flags: process.execArgv, worktree: root, runs, results }, null, 2));
