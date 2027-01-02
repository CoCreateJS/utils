import os from "node:os";
import { pathToFileURL } from "node:url";

const root = process.argv[2];
if (!root) throw new Error("Pass a Utils worktree path");
if (typeof globalThis.gc !== "function") throw new Error("Run with --expose-gc");
const { parseHTML } = await import(pathToFileURL(`${root}/src/modules/html/html-parser.js`));

async function releaseTurn() {
  await new Promise(resolve => setImmediate(resolve));
  globalThis.gc();
}

async function oneDisconnectedBatch() {
  const before = process.memoryUsage();
  const document = parseHTML("");
  let nodes = Array.from({ length: 20000 }, (_, index) => document.createElement(index % 2 ? "i" : "b"));
  let pairs = Array.from({ length: 10000 }, (_, index) => [nodes[index * 2], nodes[index * 2 + 1]]);
  globalThis.gc();
  const retained = process.memoryUsage();
  for (const [left, right] of pairs) left.compareDocumentPosition(right);
  const compared = process.memoryUsage();
  pairs = null;
  nodes = null;
  await releaseTurn();
  const disposed = process.memoryUsage();
  return {
    retained_pair_heap_bytes: retained.heapUsed - before.heapUsed,
    comparison_heap_delta_bytes: compared.heapUsed - retained.heapUsed,
    post_disposal_heap_delta_bytes: disposed.heapUsed - before.heapUsed,
    before_rss_bytes: before.rss,
    compared_rss_bytes: compared.rss,
    post_disposal_rss_delta_bytes: disposed.rss - before.rss,
    document_owner_only: document.nodeType === 9
  };
}

function oneIndependentDocumentBatch() {
  const before = process.memoryUsage();
  for (let index = 0; index < 100; index++) {
    const document = parseHTML(`<main>${"<i></i>".repeat(100)}</main>`);
    if (document.consumedLength === 0) throw new Error("Empty document fixture");
  }
  return before;
}

const disconnectedRuns = [];
const documentRuns = [];
for (let index = 0; index < 5; index++) {
  globalThis.gc();
  disconnectedRuns.push(await oneDisconnectedBatch());
  const before = oneIndependentDocumentBatch();
  await releaseTurn();
  const after = process.memoryUsage();
  documentRuns.push({ post_disposal_heap_delta_bytes: after.heapUsed - before.heapUsed, post_disposal_rss_delta_bytes: after.rss - before.rss });
}

const summarize = values => {
  const ordered = [...values].sort((a, b) => a - b);
  return {
    median: ordered[Math.floor(ordered.length / 2)],
    min: ordered[0],
    max: ordered.at(-1),
    values
  };
};
const summarizeField = (runs, field) => summarize(runs.map(run => run[field]));

console.log(JSON.stringify({
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  kernel: os.release(),
  flags: process.execArgv,
  worktree: root,
  independent_document_disposal: {
    document_count_per_run: 100,
    elements_per_document: 101,
    runs: documentRuns,
    post_disposal_heap_delta_bytes: summarizeField(documentRuns, "post_disposal_heap_delta_bytes"),
    post_disposal_rss_delta_bytes: summarizeField(documentRuns, "post_disposal_rss_delta_bytes")
  },
  disconnected_node_disposal: {
    pair_count_per_run: 10000,
    node_count_per_run: 20000,
    runs: disconnectedRuns,
    retained_pair_heap_bytes: summarizeField(disconnectedRuns, "retained_pair_heap_bytes"),
    comparison_heap_delta_bytes: summarizeField(disconnectedRuns, "comparison_heap_delta_bytes"),
    post_disposal_heap_delta_bytes: summarizeField(disconnectedRuns, "post_disposal_heap_delta_bytes"),
    post_disposal_rss_delta_bytes: summarizeField(disconnectedRuns, "post_disposal_rss_delta_bytes")
  }
}, null, 2));
