import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { HTMLScanner } from "../src/server.js";

const fixture = readFileSync(new URL("./fixtures/html-scanner-document.html", import.meta.url), "utf8");
const malformedFixture = readFileSync(new URL("./fixtures/html-scanner-malformed.html", import.meta.url), "utf8");
const fresh = () => new HTMLScanner(fixture);

function structure(root) {
  const records = [];
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    records.push({
      nodeType: node.nodeType,
      nodeName: node.nodeName,
      tagName: node.tagName,
      attributes: node.attributes ? [...node.attributes].map(attribute => [attribute.name, attribute.value]) : undefined,
      data: node.data,
      childCount: node.childNodes.length
    });
    for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]);
  }
  return records;
}

test("fixture structure, comments, whitespace, and resources survive serialization normalization", () => {
  const scanner = fresh();
  const reparsed = new HTMLScanner(scanner.toString()).document;
  assert.deepEqual(structure(reparsed), structure(scanner.document));
  assert.match(scanner.toString(), /<title>Scanner fixture — café &amp; tea<\/title>/);
  assert.match(scanner.toString(), /<!-- <fake id="comment-markup">comment content stays literal<\/fake> -->/);
});

test("selection filters tags and attributes in document order", () => {
  const scanner = fresh();
  assert.deepEqual(scanner.querySelectorAll({ tags: ["section"] }).map(x => x.getAttribute("id")), ["intro", "media", "forms", "table"]);
  assert.equal(scanner.querySelectorAll({ attributes: ["data-item"] }).length, 0);
  assert.deepEqual(scanner.querySelectorAll({ tags: ["section"], attributes: ["class"] }).map(x => x.getAttribute("id")), ["intro", "media", "forms", "table"]);
  assert.equal(scanner.querySelectorAll({ excludeTags: ["section"] }).some(x => x.tagName === "SECTION"), false);
  assert.equal(scanner.querySelectorAll({ tags: ["not-a-tag"] }).length, 0);
  assert.equal(scanner.querySelectorAll({ tags: ["div"] }).length, 4);
});

test("selection handles case, nested identical names, repeated queries, and order", () => {
  const scanner = new HTMLScanner("<DIV id='a'><div id='b'><DIV id='c'></DIV></div><div id='d'></div></DIV>");
  const first = scanner.querySelectorAll({ tags: ["div"] });
  const again = scanner.querySelectorAll({ tags: ["DIV"] });
  assert.deepEqual(first.map(x => x.getAttribute("id")), ["a", "b", "c", "d"]);
  assert.equal(first[0], again[0]);
});

test("attribute reads, presence, replacement, insertion, removal, and serialization", () => {
  const scanner = new HTMLScanner("<div disabled empty='' data-x='old' class=x></div><p></p>");
  const [div, p] = scanner.querySelectorAll({});
  assert.equal(div.hasAttribute("DISABLED"), true);
  assert.equal(div.getAttribute("empty"), "");
  assert.equal(div.getAttribute("missing"), null);
  div.setAttribute("data-x", "a & b \"c\"");
  div.setAttribute("new-flag", "");
  div.removeAttribute("class");
  p.setAttribute("aria-label", "paragraph");
  assert.equal(scanner.toString(), `<div disabled="" empty="" data-x='a &amp; b "c"' new-flag=""></div><p aria-label="paragraph"></p>`);
});

test("content access and independent replacements serialize synchronously", () => {
  const scanner = new HTMLScanner("<main><p>A <b>B</b></p><p>C</p></main>");
  const [main, p1, p2] = scanner.querySelectorAll({ tags: ["main", "p"] });
  assert.equal(p1.getInnerHTML(), "A <b>B</b>");
  assert.equal(p2.getOuterHTML(), "<p>C</p>");
  p1.setInnerHTML("");
  p2.replaceWith("<aside>replacement</aside>");
  assert.equal(scanner.toString(), "<main><p></p><aside>replacement</aside></main>");
  assert.equal(scanner.toString(), "<main><p></p><aside>replacement</aside></main>");
  assert.equal(main.getInnerHTML(), "<p></p><aside>replacement</aside>");
});

test("persistent nodes remain readable after replacement and detached-node mutations", () => {
  const scanner = new HTMLScanner("<main><p id='first'>A</p><p id='second'>B</p></main>");
  const [main, first, second] = scanner.querySelectorAll({ tags: ["main", "p"] });
  first.setAttribute("data-updated", "yes");
  assert.equal(second.getInnerHTML(), "B");
  assert.equal(main.getAttribute("id"), null);
  second.replaceWith("<aside>C</aside>");
  assert.equal(second.parentNode, null);
  second.setAttribute("data-detached", "yes");
  assert.equal(second.getOuterHTML(), '<p id="second" data-detached="yes">B</p>');
  assert.equal(scanner.toString(), '<main><p id="first" data-updated="yes">A</p><aside>C</aside></main>');
  assert.equal(scanner.toString().includes("data-detached"), false);
});

test("read-after-write, repeated selection, ancestor replacement, and raw-text selection are current", () => {
  const scanner = new HTMLScanner("<div><p>before</p></div>");
  const [div, p] = scanner.querySelectorAll({});
  p.setInnerHTML("after");
  assert.equal(p.getInnerHTML(), "after");
  assert.equal(scanner.querySelectorAll({})[0], div);
  const nested = new HTMLScanner("<div><p>x</p><p>y</p></div>");
  const [parent, child] = nested.querySelectorAll({});
  child.setAttribute("data-x", "1");
  parent.setInnerHTML("<strong>replacement</strong>");
  assert.equal(child.parentNode, null);
  assert.equal(parent.getInnerHTML(), "<strong>replacement</strong>");
  assert.equal(nested.querySelectorAll({ tags: ["p"] }).length, 0);
  assert.equal(nested.querySelectorAll({ tags: ["strong"] })[0].parentNode, parent);
  const raw = new HTMLScanner('<script>"<i>text</i>"</script>');
  assert.equal(raw.querySelectorAll({ tags: ["i"] }).length, 0);
  const malformed = new HTMLScanner(malformedFixture);
  assert.equal(malformed.querySelectorAll({ tags: ["div"] }).length, 1); // No browser-style repair.
});

test.todo("Future DOM compatibility: stable identity, read-after-write getters, connectedness, detached nodes, and native tree relationships");
