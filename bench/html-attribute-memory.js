import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";

if (typeof globalThis.gc !== "function") {
  throw new Error("Run this benchmark with node --expose-gc");
}

const defaultRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.resolve(process.argv[2] || defaultRoot);
const { HTMLScanner } = await import(pathToFileURL(path.join(root, "src/modules/html/html-scanner.js")));
const { makeDocument } = await import(pathToFileURL(path.join(root, "bench/html-scanner-fixtures.js")));

function noAttributes(count) {
  return `<!doctype html><html><body><main>${"<div>item</div>".repeat(count)}</main></body></html>`;
}

function profileSource(profile) {
  if (profile === "no-attributes") return noAttributes(1000);
  return makeDocument(profile, 1000);
}

function touchAttributes(scanner) {
  let checksum = 0;
  for (const element of scanner.querySelectorAll({})) {
    for (const attribute of element.attributes) {
      checksum += Array.isArray(attribute) ? attribute[0].length : attribute.name.length;
    }
  }
  return checksum;
}

const results = {
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    cpu_model: os.cpus()[0]?.model || "unknown",
    logical_cpus: os.cpus().length,
    explicit_gc: true,
    target_elements: 1000,
    documents_processed: 50,
    retained_documents: 20
  },
  note: "Each processed and retained document enumerates every element attribute, materializing the candidate lazy collection and Attr objects.",
  profiles: {}
};

for (const profile of ["no-attributes", "realistic", "attribute-heavy"]) {
  const source = profileSource(profile);
  globalThis.gc();
  const heapBeforeBytes = process.memoryUsage().heapUsed;
  let peakSampledHeapBytes = heapBeforeBytes;
  let checksum = 0;
  const start = performance.now();
  for (let index = 0; index < 50; index++) {
    checksum += touchAttributes(new HTMLScanner(source));
    if (index % 5 === 0) peakSampledHeapBytes = Math.max(peakSampledHeapBytes, process.memoryUsage().heapUsed);
  }
  const processingMs = performance.now() - start;
  const beforeCollectionGc = process.memoryUsage();
  globalThis.gc();
  const afterCollectionGc = process.memoryUsage();

  const retained = [];
  for (let index = 0; index < 20; index++) {
    const scanner = new HTMLScanner(source);
    checksum += touchAttributes(scanner);
    retained.push(scanner);
  }
  globalThis.gc();
  const retainedMemory = process.memoryUsage();
  retained.length = 0;
  globalThis.gc();
  const releasedMemory = process.memoryUsage();

  results.profiles[profile] = {
    checksum,
    processing_ms: +processingMs.toFixed(2),
    documents_per_second: +(50 * 1000 / processingMs).toFixed(1),
    heap_before_bytes: heapBeforeBytes,
    peak_sampled_heap_bytes: peakSampledHeapBytes,
    heap_before_collection_gc_bytes: beforeCollectionGc.heapUsed,
    heap_after_collection_gc_bytes: afterCollectionGc.heapUsed,
    rss_after_collection_gc_bytes: afterCollectionGc.rss,
    heap_with_retained_documents_bytes: retainedMemory.heapUsed,
    rss_with_retained_documents_bytes: retainedMemory.rss,
    heap_after_release_gc_bytes: releasedMemory.heapUsed,
    rss_after_release_gc_bytes: releasedMemory.rss
  };
}

console.log(JSON.stringify(results, null, 2));
