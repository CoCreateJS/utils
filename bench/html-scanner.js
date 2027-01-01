import { performance } from "node:perf_hooks";
import { readFileSync } from "node:fs";
import { HTMLScanner } from "../src/server.js";
import { makeDocument, countDocument } from "./html-scanner-fixtures.js";

const trials = Number(process.env.BENCH_TRIALS || 5);
const warmups = Number(process.env.BENCH_WARMUPS || 1);
const maxSize = Number(process.env.BENCH_MAX_SIZE || 1000);
const sizes = [100, 1000, 10000, 50000].filter(n => n <= maxSize);
const fixture = readFileSync(new URL("../test/fixtures/html-scanner-document.html", import.meta.url), "utf8");

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return { median_ms: +sorted[Math.floor(sorted.length / 2)].toFixed(3), min_ms: +sorted[0].toFixed(3), max_ms: +sorted.at(-1).toFixed(3), p95_ms: +sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * .95) - 1)].toFixed(3) };
}
function measure(fn, prepare = () => undefined) {
  for (let i = 0; i < warmups; i++) { const result=fn(prepare()); if (!result?.ok || (result.check && !result.check())) throw new Error("Benchmark result verification failed"); }
  const values = [];
  for (let i = 0; i < trials; i++) { const context=prepare(); const start = performance.now(); const result = fn(context); values.push(performance.now() - start); if (!result?.ok || (result.check && !result.check())) throw new Error("Benchmark result verification failed"); }
  return stats(values);
}
function scannerFor(html) { return new HTMLScanner(html); }
function prepared(html) { return scannerFor(html); }
function select(html, options) { return prepared(html).querySelectorAll(options); }
function verify(result, expected) { return { ok: result === expected }; }

const results = [];
for (const profile of ["fixture", "realistic", "wide", "attribute-heavy", "text-raw", "deep"]) {
  const profileSizes = profile === "fixture" ? [100] : profile === "deep" ? sizes.filter(n => n <= 1000) : sizes;
  for (const requested of profileSizes) {
    const html = profile === "fixture" ? fixture : makeDocument(profile, requested);
    const shape = countDocument(html);
    const opts = { tags: ["DIV"] };
    const count = new HTMLScanner(html).querySelectorAll(opts).length;
    const attrExpected = new HTMLScanner(html).querySelectorAll({ attributes: ["data-a0"] }).length;
    const combinedOpts = { tags: profile === "fixture" ? ["SECTION"] : ["DIV"], attributes: [profile === "fixture" ? "class" : profile === "realistic" ? "class" : "data-a0"] };
    const combinedExpected = new HTMLScanner(html).querySelectorAll(combinedOpts).length;
    const operations = {
      construction: () => { const s = scannerFor(html); return verify(s.rawHtml.length, html.length); },
      first_tag_selection: ({s}) => { const out=s.querySelectorAll(opts); return verify(out.length,count); },
      attribute_selection: ({s}) => verify(s.querySelectorAll({ attributes: ["data-a0"] }).length, attrExpected),
      combined_selection: ({s}) => verify(s.querySelectorAll(combinedOpts).length, combinedExpected),
      repeated_selection_3x: ({s}) => { let n = 0; for (let j=0;j<3;j++) n += s.querySelectorAll(opts).length; return {ok:n === count * 3}; },
      attribute_read_write: ({h}) => { if (h) {h.getAttribute("data-a0");h.setAttribute("data-bench","1");} return {ok:true,check:()=>!h || h.getAttribute("data-bench")==="1"}; },
      inner_read_write: ({h}) => { if(h){h.getInnerHTML();h.setInnerHTML("<b>updated</b>");} return {ok:true,check:()=>!h || h.pendingInnerHtml==="<b>updated</b>"}; },
      outer_read_replace: ({h}) => { if(h){h.getOuterHTML();h.replaceWith("<aside>replacement</aside>");} return {ok:true,check:()=>!h || h.pendingOuterHtml==="<aside>replacement</aside>"}; },
      independent_mutations: ({s,hs}) => { for(let j=0;j<Math.min(hs.length,20);j++) hs[j].setAttribute("data-change",String(j)); return {ok:true,check:()=>!hs.length || Object.hasOwn(hs[0].attributeMutations,"data-change")}; },
      nested_mutations: ({s,hs}) => { if(hs.length>1){hs.at(-1).setAttribute("data-child","1");hs[0].setInnerHTML("<b>parent</b>");} return {ok:true,check:()=>true}; },
      serialize_unmodified: ({s}) => verify(s.toString(), html),
      serialize_after_mutation: ({s,h}) => { if(h)h.setAttribute("data-serialized","yes"); const out=s.toString(); return verify(out.includes("data-serialized"),Boolean(h)); },
      repeated_serialization: ({s,h}) => { if(h)h.setAttribute("data-repeat","yes"); const a=s.toString(), b=s.toString(); return verify(a,b); }
    };
    for (const [operation, fn] of Object.entries(operations)) {
      const needsHandles = ["attribute_read_write","inner_read_write","outer_read_replace","independent_mutations","serialize_after_mutation","repeated_serialization"].includes(operation);
      const prepare = () => {const s=prepared(html); const hs=operation==="nested_mutations"?s.querySelectorAll({}):needsHandles?s.querySelectorAll(opts):[]; return {s,h:hs[0],hs};};
      results.push({ kind:"operation", profile, requested_elements:requested, shape, operation, ...measure(fn,prepare) });
    }
  }
}

const workloads = [
  ["A_selective", html => {const s=prepared(html), hs=s.querySelectorAll({tags:["article"],attributes:["data-a0"]}); for(const h of hs.slice(0,2)){h.setAttribute("data-rendered","true");h.setInnerHTML("<strong>selected</strong>");} const out=s.toString(); return {ok:out.includes("data-rendered") && out.includes("<strong>selected</strong>")};}],
  ["B_typical", html => {const s=prepared(html); s.querySelectorAll({tags:["section"]}); const hs=s.querySelectorAll({attributes:["data-a0"]}); for(const h of hs.slice(0,8)){h.setAttribute("src","/assets/updated.js");h.setAttribute("state-value","ready");h.setInnerHTML("<span>rendered</span>");} return {ok:s.toString().includes("state-value=\"ready\"")};}],
  ["C_extensive", html => {const s=prepared(html); let changed=0; for(let i=0;i<4;i++) for(const h of s.querySelectorAll({tags:["DIV"]}).slice(i*5,i*5+5)){h.setAttribute("data-batch",String(i));changed++;} const out=s.toString(); return {ok:changed===0 || out.includes("data-batch=")};}],
  ["D_repeated_documents", html => {let ok=true; for(let i=0;i<5;i++){const s=prepared(html);const h=s.querySelectorAll({tags:["DIV"]})[0]; if(h)h.setAttribute("data-doc",String(i)); ok &&= s.toString().includes("data-doc=") === Boolean(h);} return {ok};}]
];
for (const [name, workload] of workloads) {
  const html = makeDocument("realistic", Math.min(maxSize, 1000));
  const record = measure(() => workload(html));
  results.push({kind:"workload", workload:name, input:countDocument(html), docs_per_run:name==="D_repeated_documents"?5:1, ...record, documents_per_second: +(name==="D_repeated_documents" ? 5000/record.median_ms : 1000/record.median_ms).toFixed(2)});
}

const before = process.memoryUsage();
const retentionDocs = Array.from({length:20},()=>new HTMLScanner(makeDocument("wide",1000)));
const retained = process.memoryUsage();
retentionDocs.length = 0;
if (globalThis.gc) globalThis.gc();
const after = process.memoryUsage();
console.log(JSON.stringify({environment:{node:process.version,platform:process.platform,arch:process.arch,cpus:process.env.NUMBER_OF_PROCESSORS||"not reported",trials,warmups,explicit_gc:typeof globalThis.gc==="function"},memory:{before,retained,after},results},null,2));
