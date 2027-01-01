import { performance } from "node:perf_hooks";
import { HTMLScanner } from "../src/server.js";

const trials = Number(process.env.BENCH_TRIALS || 7);
const width = Number(process.env.BENCH_WIDTH || 400);
const depth = Number(process.env.BENCH_DEPTH || 250);
const attrs = Number(process.env.BENCH_ATTRIBUTES || 4);
const attrText = Array.from({ length: attrs }, (_, i) => ` data-a${i}="value &amp; ${i}"`).join("");
const wideHTML = `<main>${`<section${attrText}>alpha &amp; beta <b>gamma</b></section>`.repeat(width)}</main>`;
const deepHTML = `${"<n>".repeat(depth)}deep &amp; text${"</n>".repeat(depth)}`;
const mixedHTML = `<article>${wideHTML}${deepHTML}</article>`;

function median(values) {
  values.sort((a, b) => a - b);
  return Number(values[Math.floor(values.length / 2)].toFixed(3));
}
function run(name, operation, setup = () => undefined) {
  const samples = [];
  let value;
  for (let i = 0; i < trials; i++) {
    const context = setup();
    globalThis.gc?.();
    const before = process.memoryUsage();
    const start = performance.now();
    value = operation(context);
    samples.push(performance.now() - start);
    const retained = process.memoryUsage();
    globalThis.gc?.();
    const reclaimed = process.memoryUsage();
    if (i === trials - 1) {
      run.lastMemory = {
        heap_delta_bytes: retained.heapUsed - before.heapUsed,
        rss_delta_bytes: retained.rss - before.rss,
        post_gc_heap_delta_bytes: reclaimed.heapUsed - before.heapUsed,
        post_gc_rss_delta_bytes: reclaimed.rss - before.rss
      };
    }
  }
  return { name, median_ms: median(samples), result_bytes: typeof value === "string" ? Buffer.byteLength(value) : undefined, memory: run.lastMemory };
}
function scanner(html) { return new HTMLScanner(html); }
function textFallback(node) {
  let text = "";
  const pending = [...node.childNodes].reverse();
  while (pending.length) {
    const next = pending.pop();
    if (next.nodeType === 3) text += next.data;
    else for (let i = next.childNodes.length - 1; i >= 0; i--) pending.push(next.childNodes[i]);
  }
  return text;
}
function contentRead(node) { return "innerHTML" in node ? node.innerHTML : node.getInnerHTML(); }
function outerRead(node) { return "outerHTML" in node ? node.outerHTML : node.getOuterHTML(); }
function contentWrite(node, html) { if ("innerHTML" in node) node.innerHTML = html; else node.setInnerHTML(html); return contentRead(node); }
function outerWrite(node, html) { if ("outerHTML" in node) node.outerHTML = html; else node.replaceWith(html); return node.parentNode?.childNodes.length ?? 0; }
function textRead(node) { return "textContent" in node ? node.textContent : textFallback(node); }
function textWrite(node, text) { if ("textContent" in node) node.textContent = text; else node.textContent = text; return textRead(node); }

const source = mixedHTML;
const results = [
  run("eager_construction", html => scanner(html), () => source),
  run("innerHTML_read", node => contentRead(node.document.documentElement), () => scanner(source)),
  run("innerHTML_assignment", ({ node, html }) => contentWrite(node, html), () => ({ node: scanner("<main></main>").document.documentElement, html: wideHTML })),
  run("outerHTML_read", node => outerRead(node.document.documentElement), () => scanner(source)),
  run("outerHTML_assignment", ({ node, html }) => outerWrite(node, html), () => ({ node: scanner("<main><i>x</i></main>").document.documentElement.firstChild, html: "<b>x</b><b>y</b>" })),
  run("textContent_read_deep", node => textRead(node.document.documentElement), () => scanner(deepHTML)),
  run("textContent_assignment", ({ node, text }) => textWrite(node, text), () => ({ node: scanner("<main><b>x</b></main>").document.documentElement, text: "some & literal text" })),
  run("repeated_content_reads_100", node => { let bytes = 0; for (let i = 0; i < 100; i++) bytes += contentRead(node.document.documentElement).length; return String(bytes); }, () => scanner(source)),
  run("complete_serialization", node => node.toString(), () => scanner(source)),
  run("render_like_read_write", node => { const value = contentRead(node.document.documentElement); contentWrite(node.document.documentElement, value); return node.toString(); }, () => scanner(source))
];
console.log(JSON.stringify({ node: process.version, width, depth, attributes_per_element: attrs, trials, gc_available: Boolean(globalThis.gc), results }, null, 2));
