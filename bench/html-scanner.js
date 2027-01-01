import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import { HTMLScanner } from "../src/server.js";
import { makeDocument, countDocument } from "./html-scanner-fixtures.js";

const trials = Number(process.env.BENCH_TRIALS || 5);
const warmups = Number(process.env.BENCH_WARMUPS || 1);
const maxSize = Number(process.env.BENCH_MAX_SIZE || 1000);
const sizes = [100, 1000, 10000, 50000].filter(size => size <= maxSize);
const fixture = readFileSync(new URL("../test/fixtures/html-scanner-document.html", import.meta.url), "utf8");

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return {
    median_ms: +median.toFixed(3),
    min_ms: +sorted[0].toFixed(3),
    max_ms: +sorted.at(-1).toFixed(3),
    p95_ms: +sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * .95) - 1)].toFixed(3),
    operations_per_second: +(1000 / median).toFixed(2)
  };
}

function measure(operation, prepare = () => undefined, operationsPerRun = 1) {
  for (let index = 0; index < warmups; index++) {
    if (globalThis.gc) globalThis.gc();
    const result = operation(prepare());
    if (!result?.ok || (result.verify && !result.verify())) throw new Error("Benchmark warm-up verification failed");
  }
  const samples = [];
  let firstMemoryDelta = null;
  let outputBytes = null;
  for (let index = 0; index < trials; index++) {
    const context = prepare();
    if (globalThis.gc) globalThis.gc();
    const before = process.memoryUsage();
    const start = performance.now();
    const result = operation(context);
    samples.push(performance.now() - start);
    const after = process.memoryUsage();
    if (index === 0) firstMemoryDelta = {
      heap_bytes: after.heapUsed - before.heapUsed,
      rss_bytes: after.rss - before.rss
    };
    if (!result?.ok || (result.verify && !result.verify())) throw new Error("Benchmark output verification failed");
    if (result.output !== undefined) outputBytes = Buffer.byteLength(result.output);
  }
  return {
    ...stats(samples),
    operations_per_run: operationsPerRun,
    output_bytes: outputBytes,
    first_measured_memory_delta: firstMemoryDelta
  };
}

function scannerFor(html) { return new HTMLScanner(html); }
function attributeLength(node) {
  return typeof node.attributes.length === "number" ? node.attributes.length : node.attributes.size;
}
function attributeEntries(node) {
  return [...node.attributes].map(attribute => Array.isArray(attribute)
    ? attribute
    : [attribute.name, attribute.value]);
}
function makeAttributeFreeDocument(targetElements) {
  const elements = Math.max(1, Math.floor(targetElements));
  return `<!doctype html><html><head><title>Empty attributes</title></head><body><main>${"<div>item</div>".repeat(elements)}</main></body></html>`;
}
function verifyOutput(output, predicate = () => true) {
  return { ok: true, verify: () => predicate(output), output };
}
function documentSignature(document) {
  const records = [];
  const pending = [document];
  while (pending.length) {
    const node = pending.pop();
    records.push({
      type: node.nodeType,
      name: node.localName ?? node.name ?? node.nodeName,
      attributes: node.attributes ? attributeEntries(node) : null,
      data: node.data ?? null,
      children: node.childNodes.length
    });
    for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]);
  }
  return JSON.stringify(records);
}
function parsedShape(scanner) {
  const pending = [[scanner.document, 0]];
  let elements = 0, nodes = 0, attributes = 0, maxDepth = 0;
  while (pending.length) {
    const [node, depth] = pending.pop();
    nodes++;
    if (node.nodeType === 1) {
      elements++;
      attributes += typeof node.attributes.length === "number" ? node.attributes.length : node.attributes.size;
      maxDepth = Math.max(maxDepth, depth);
    }
    for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push([node.childNodes[index], depth + 1]);
  }
  return { elements, nodes, attributes, max_depth: maxDepth };
}

const results = [];
for (const profile of ["fixture", "no-attributes", "realistic", "wide", "attribute-heavy", "text-raw", "deep"]) {
  const profileSizes = profile === "fixture" ? [100] : profile === "deep" ? sizes.filter(size => size <= 1000) : sizes;
  for (const requested of profileSizes) {
    const html = profile === "fixture" ? fixture : profile === "no-attributes" ? makeAttributeFreeDocument(requested) : makeDocument(profile, requested);
    const inputShape = countDocument(html);
    const baseline = scannerFor(html);
    const parsed = parsedShape(baseline);
    const tagOptions = { tags: ["DIV"] };
    const tagCount = baseline.querySelectorAll(tagOptions).length;
    const attrOptions = { attributes: ["data-a0"] };
    const attrCount = baseline.querySelectorAll(attrOptions).length;
    const combinedOptions = {
      tags: [profile === "fixture" ? "SECTION" : "DIV"],
      attributes: [profile === "fixture" ? "class" : profile === "realistic" ? "class" : "data-a0"]
    };
    const combinedCount = baseline.querySelectorAll(combinedOptions).length;
    const attributeLookupName = profile === "fixture" || profile === "realistic" ? "class" : "data-a0";
    const operations = {
      construction: () => {
        const scanner = scannerFor(html);
        return { ok: scanner.document.consumedLength === html.length };
      },
      first_tag_selection: ({ scanner }) => ({ ok: scanner.querySelectorAll(tagOptions).length === tagCount }),
      attribute_selection: ({ scanner }) => ({ ok: scanner.querySelectorAll(attrOptions).length === attrCount }),
      combined_selection: ({ scanner }) => ({ ok: scanner.querySelectorAll(combinedOptions).length === combinedCount }),
      repeated_selection_3x: ({ scanner }) => {
        let count = 0;
        for (let index = 0; index < 3; index++) count += scanner.querySelectorAll(tagOptions).length;
        return { ok: count === tagCount * 3 };
      },
      attribute_collection_access: ({ elements }) => {
        let count = 0;
        for (const element of elements) count += attributeLength(element);
        return { ok: count === parsed.attributes };
      },
      attribute_enumeration: ({ elements }) => {
        let checksum = 0;
        for (const element of elements) {
          for (const [name, value] of attributeEntries(element)) checksum += name.length + String(value).length;
        }
        return { ok: checksum >= 0 };
      },
      attribute_named_lookup: ({ lookupElements, attributeLookupName }) => {
        let found = 0;
        for (const element of lookupElements) {
          const attribute = element.attributes.getNamedItem
            ? element.attributes.getNamedItem(attributeLookupName)
            : { name: attributeLookupName, value: element.attributes.get(attributeLookupName) };
          if (attribute?.name === attributeLookupName && attribute.value === element.getAttribute(attributeLookupName)) found++;
        }
        return { ok: found === lookupElements.length };
      },
      attribute_mutation: ({ elements }) => {
        for (const element of elements) {
          element.setAttribute("data-bench", "one");
          element.setAttribute("data-bench", "two");
          element.removeAttribute("data-bench");
        }
        return { ok: elements.every(element => !element.hasAttribute("data-bench")) };
      },
      attribute_read_write_and_serialize: ({ scanner, element }) => {
        if (element) {
          element.getAttribute("data-a0");
          element.setAttribute("data-bench", "1");
        }
        const output = scanner.toString();
        return verifyOutput(output, value => !element || value.includes('data-bench="1"'));
      },
      inner_html_read_replace_and_serialize: ({ scanner, element }) => {
        if (element && !element.isSelfClosing) {
          element.getInnerHTML();
          element.setInnerHTML("<b data-bench=\"inner\">updated</b>");
        }
        const output = scanner.toString();
        return verifyOutput(output, value => !element || element.isSelfClosing || value.includes('data-bench="inner"'));
      },
      element_replace_and_serialize: ({ scanner, element }) => {
        if (element) element.replaceWith('<aside data-bench="replacement">replacement</aside>');
        const output = scanner.toString();
        return verifyOutput(output, value => !element || value.includes('data-bench="replacement"'));
      },
      independent_mutations_and_serialize: ({ scanner, elements }) => {
        const targets = elements.slice(0, 20);
        targets.forEach((element, index) => element.setAttribute("data-change", String(index)));
        const output = scanner.toString();
        return verifyOutput(output, value => targets.every((element, index) => element.getAttribute("data-change") === String(index)) &&
          (!targets.length || value.includes('data-change="0"')));
      },
      nested_mutations_and_serialize: ({ scanner, elements }) => {
        const parent = elements[0];
        const child = elements.at(-1);
        if (parent && child && parent !== child) {
          child.setAttribute("data-child", "1");
          parent.setInnerHTML("<b data-parent=\"1\">parent</b>");
        }
        const output = scanner.toString();
        return verifyOutput(output, value => !parent || value.includes('data-parent="1"'));
      },
      serialize_unmodified: ({ scanner, signature }) => verifyOutput(scanner.toString(), output =>
        documentSignature(scannerFor(output).document) === signature),
      serialize_after_mutation: ({ scanner, element }) => {
        if (element) element.setAttribute("data-serialized", "yes");
        return verifyOutput(scanner.toString(), output => !element || output.includes('data-serialized="yes"'));
      },
      repeated_serialization: ({ scanner, element }) => {
        if (element) element.setAttribute("data-repeat", "yes");
        const first = scanner.toString();
        const second = scanner.toString();
        return { ok: first === second, output: second };
      }
    };

    for (const [operationName, operation] of Object.entries(operations)) {
      const record = measure(operation, () => {
        if (operationName === "construction") return {};
        const scanner = scannerFor(html);
        return {
          scanner,
          element: scanner.querySelectorAll(tagOptions)[0],
          signature: operationName === "serialize_unmodified" ? documentSignature(scanner.document) : null,
          elements: ["nested_mutations_and_serialize", "attribute_collection_access", "attribute_enumeration", "attribute_mutation"].includes(operationName)
            ? scanner.querySelectorAll({})
            : scanner.querySelectorAll(tagOptions),
          lookupElements: scanner.querySelectorAll({ attributes: [attributeLookupName] }),
          attributeLookupName
        };
      }, operationName === "repeated_selection_3x" ? 3 : 1);
      results.push({
        kind: "operation",
        profile,
        requested_elements: requested,
        input: inputShape,
        parsed,
        operation: operationName,
        ...record
      });
    }
  }
}

const workloads = [
  ["A_selective", html => {
    const scanner = scannerFor(html);
    const targets = scanner.querySelectorAll({ tags: ["ARTICLE"], attributes: ["data-a0"] }).slice(0, 2);
    for (const element of targets) {
      element.setAttribute("data-rendered", "true");
      element.setInnerHTML("<strong>selected</strong>");
    }
    const output = scanner.toString();
    return verifyOutput(output, value => targets.every(element => element.getAttribute("data-rendered") === "true") &&
      (!targets.length || value.includes("<strong>selected</strong>")));
  }],
  ["B_typical", html => {
    const scanner = scannerFor(html);
    scanner.querySelectorAll({ tags: ["SECTION"] });
    const targets = scanner.querySelectorAll({ attributes: ["data-a0"] }).slice(0, 8);
    for (const element of targets) {
      element.setAttribute("src", "/assets/updated.js");
      element.setAttribute("state-value", "ready");
      element.setInnerHTML("<span>rendered</span>");
    }
    const output = scanner.toString();
    return verifyOutput(output, value => !targets.length || value.includes('state-value="ready"'));
  }],
  ["C_extensive", html => {
    const scanner = scannerFor(html);
    const targets = scanner.querySelectorAll({ tags: ["DIV"] }).slice(0, 20);
    for (let index = 0; index < targets.length; index++) targets[index].setAttribute("data-batch", String(Math.floor(index / 5)));
    const output = scanner.toString();
    return verifyOutput(output, value => !targets.length || value.includes('data-batch="0"'));
  }],
  ["D_repeated_documents", html => {
    let valid = true;
    let lastOutput = "";
    for (let index = 0; index < 5; index++) {
      const scanner = scannerFor(html);
      const element = scanner.querySelectorAll({ tags: ["DIV"] })[0];
      if (element) element.setAttribute("data-doc", String(index));
      lastOutput = scanner.toString();
      valid &&= lastOutput.includes("data-doc=") === Boolean(element);
    }
    return { ok: valid, output: lastOutput };
  }]
];

for (const [name, workload] of workloads) {
  for (const requested of sizes) {
    const html = makeDocument("realistic", requested);
    const documentsPerRun = name === "D_repeated_documents" ? 5 : 1;
    const record = measure(() => workload(html), () => undefined, documentsPerRun);
    results.push({
      kind: "workload",
      workload: name,
      requested_elements: requested,
      input: countDocument(html),
      documents_per_run: documentsPerRun,
      ...record,
      documents_per_second: +((documentsPerRun * 1000) / record.median_ms).toFixed(2)
    });
  }
}

const before = process.memoryUsage();
const retentionDocs = Array.from({ length: 20 }, () => new HTMLScanner(makeDocument("wide", 1000)));
const retained = process.memoryUsage();
retentionDocs.length = 0;
if (globalThis.gc) globalThis.gc();
const after = process.memoryUsage();
console.log(JSON.stringify({
  environment: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    trials,
    warmups,
    explicit_gc: typeof globalThis.gc === "function"
  },
  memory: { before, retained, after },
  results
}, null, 2));
