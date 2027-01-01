import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';

if (typeof globalThis.gc !== 'function') throw new Error('Run with node --expose-gc');
const parserPath = resolve(process.argv[2] || 'src/modules/html/html-parser.js');
const parser = await import(pathToFileURL(parserPath));
const serializer = await import(pathToFileURL(resolve(dirname(parserPath), 'html-serializer.js')));
const { parseHTML } = parser;
const sizes = [100, 1000, 10000];
const records = [];
const measure = (name, count, fn, samples = 3) => {
  fn();
  const times = [];
  let memory = null;
  let afterGcMemory = null;
  for (let i = 0; i < samples; i++) {
    globalThis.gc();
    const before = process.memoryUsage();
    const start = performance.now();
    let value = fn();
    times.push(performance.now() - start);
    const during = process.memoryUsage();
    memory = { heapUsedDelta: during.heapUsed - before.heapUsed, rssDelta: during.rss - before.rss };
    value = null;
    globalThis.gc();
    const afterGc = process.memoryUsage();
    afterGcMemory = { heapUsedDelta: afterGc.heapUsed - before.heapUsed, rssDelta: afterGc.rss - before.rss };
  }
  times.sort((a, b) => a - b);
  records.push({ name, count, samples: times, medianMs: times[Math.floor(times.length / 2)], lastTransientMemory: memory, lastAfterGcMemory: afterGcMemory });
};

for (const count of sizes) {
  const source = `<main>${Array.from({ length: count }, (_, i) => `<i id="n${i}" class="item" name="item">x</i>`).join('')}</main>`;
  measure('parse_document_and_window', count, () => parseHTML(source));
  measure('create_independent_empty_documents', count, () => Array.from({ length: count }, () => parseHTML('')), 3);
  const document = parseHTML(source);
  const nodes = document.getElementsByTagName?.('i') ?? document.documentElement.children;
  if (document.getElementById) {
    measure('document_lookups_20x', count, () => {
      for (let i = 0; i < 20; i++) { document.getElementById(`n${count - 1}`); document.getElementsByTagName('i'); document.getElementsByClassName('item'); document.getElementsByName('item'); }
    });
    const target = nodes[Math.floor(nodes.length / 2)];
    measure('node_relationships_100k', count, () => {
      for (let i = 0; i < 100000; i++) { target.contains(nodes[0]); target.isSameNode(target); target.compareDocumentPosition(nodes.at(-1)); }
    });
  }
  measure('render_like_traverse_and_serialize', count, () => {
    let visited = 0; const stack = [document];
    while (stack.length) { const node = stack.pop(); visited++; for (const child of node.childNodes) stack.push(child); }
    const html = serializer.serializeHTML(document);
    if (!html.includes('<main>') || visited < count) throw new Error('render workload failed');
    return html;
  });
}
console.log(JSON.stringify({ runtime: process.version, platform: `${process.platform}-${process.arch}`, parserPath, records }, null, 2));
