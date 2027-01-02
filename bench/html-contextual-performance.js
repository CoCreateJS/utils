import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { parseHTML, replaceChildren } from "../src/modules/html/html-parser.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

const HTML = "http://www.w3.org/1999/xhtml";
const sizes = [100, 1000, 10000];
const warmups = 1;
const trials = 3;
const hash = value => createHash("sha256").update(value).digest("hex");
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

function rowMarkup(count) {
  return Array.from({ length: count }, (_, index) => `<tr data-row="${index}"><td>${index}</td><td>value</td></tr>`).join("");
}

function measure(operation) {
  for (let index = 0; index < warmups; index++) operation();
  const samples = [];
  let output = "";
  for (let index = 0; index < trials; index++) {
    const start = performance.now();
    output = String(operation());
    samples.push(performance.now() - start);
  }
  return { samples_ms: samples, median_ms: median(samples), output_hash: hash(output) };
}

function measureWithSetup(setup, operation) {
  for (let index = 0; index < warmups; index++) operation(setup());
  const samples = [];
  let output = "";
  for (let index = 0; index < trials; index++) {
    const prepared = setup();
    const start = performance.now();
    output = String(operation(prepared));
    samples.push(performance.now() - start);
  }
  return { samples_ms: samples, median_ms: median(samples), output_hash: hash(output) };
}

function memory(operation) {
  const transient = [];
  const retained = [];
  for (let index = 0; index < trials; index++) {
    global.gc?.();
    const before = process.memoryUsage();
    let value = operation();
    transient.push(process.memoryUsage().heapUsed - before.heapUsed);
    value = null;
    global.gc?.();
    retained.push(process.memoryUsage().heapUsed - before.heapUsed);
  }
  return {
    transient_heap_delta_bytes: transient,
    post_gc_retained_heap_delta_bytes: retained,
    rss_bytes: process.memoryUsage().rss
  };
}

const records = [];
for (const units of sizes) {
  const rows = rowMarkup(units);
  const plain = Array.from({ length: units }, (_, index) => `<p data-i="${index}">ordinary</p>`).join("");
  const tableDocument = `<main><table><tbody>${rows}</tbody></table></main>`;
  const record = { units, elements_approx: units * 3, operations: {} };

  record.operations.ordinary_eager_parse = measure(() => serializeHTML(parseHTML(plain)));
  record.operations.table_heavy_document_parse = measure(() => serializeHTML(parseHTML(tableDocument)));
  record.operations.table_context_fragment_parse = measure(() => serializeHTML(parseHTML(rows, {
    active: false, contextTagName: "table", contextNamespaceURI: HTML, contextualFragment: true
  })));
  record.operations.innerHTML_replacement = measure(() => {
    const table = parseHTML("<table></table>").documentElement;
    table.innerHTML = rows;
    return serializeHTML(table);
  });
  record.operations.repeated_innerHTML_replacement = measure(() => {
    const table = parseHTML("<table></table>").documentElement;
    for (let index = 0; index < 3; index++) table.innerHTML = rows;
    return serializeHTML(table);
  });
  record.operations.outerHTML_replacement = measure(() => {
    const table = parseHTML(`<table><tbody>${rows}</tbody><tfoot><tr><td>keep</td></tr></tfoot></table>`).documentElement;
    table.firstElementChild.firstElementChild.outerHTML = '<tr data-replacement="1"><th>new</th></tr>';
    return serializeHTML(table);
  });
  record.operations.large_row_insertion = measureWithSetup(() => ({
    source: parseHTML(rows, { active: false, contextTagName: "tbody", contextNamespaceURI: HTML, contextualFragment: true }),
    body: parseHTML("<table><tbody></tbody></table>").documentElement.firstElementChild
  }), ({ source, body }) => {
    replaceChildren(body, source.childNodes);
    return `${body.childElementCount}:${body.firstElementChild?.getAttribute("data-row") ?? ""}`;
  });
  record.operations.serialization = measure(() => {
    const table = parseHTML(`<table><tbody>${rows}</tbody></table>`).documentElement;
    return serializeHTML(table);
  });

  record.memory = {
    ordinary_parse: memory(() => parseHTML(plain)),
    table_context_fragment_parse: memory(() => parseHTML(rows, {
      active: false, contextTagName: "table", contextNamespaceURI: HTML, contextualFragment: true
    })),
    repeated_innerHTML_replacement: memory(() => {
      const table = parseHTML("<table></table>").documentElement;
      for (let index = 0; index < 3; index++) table.innerHTML = rows;
      return table;
    })
  };
  records.push(record);
}

process.stdout.write(JSON.stringify({
  runtime: { node: process.version, platform: process.platform, arch: process.arch, flags: process.execArgv },
  warmups, trials, sizes, records
}, null, 2));
