import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { HTMLScanner } from "../src/server.js";

const fixture = readFileSync(new URL("./fixtures/html-scanner-document.html", import.meta.url), "utf8");
const malformedFixture = readFileSync(new URL("./fixtures/html-scanner-malformed.html", import.meta.url), "utf8");
const fresh = () => new HTMLScanner(fixture);

test("fixture round-trips unchanged with comments, whitespace, and resources intact", () => {
  assert.equal(fresh().toString(), fixture);
});

test("selection filters tags and attributes in document order", () => {
  const scanner = fresh();
  assert.deepEqual(scanner.querySelectorAll({ tags: ["section"] }).map(x => x.getAttribute("id")), ["intro", "media", "forms", "table"]);
  assert.equal(scanner.querySelectorAll({ attributes: ["data-item"] }).length, 0);
  assert.deepEqual(scanner.querySelectorAll({ tags: ["section"], attributes: ["class"] }).map(x => x.getAttribute("id")), ["intro", "media", "forms", "table"]);
  assert.equal(scanner.querySelectorAll({ excludeTags: ["section"] }).some(x => x.tagName === "SECTION"), false);
  assert.equal(scanner.querySelectorAll({ tags: ["not-a-tag"] }).length, 0);
  assert.equal(scanner.querySelectorAll({ tags: ["div"] }).length, 5); // Includes raw script and nested template markup.
});

test("selection handles case, nested identical names, repeated queries, and order", () => {
  const scanner = new HTMLScanner("<DIV id='a'><div id='b'><DIV id='c'></DIV></div><div id='d'></div></DIV>");
  const first = scanner.querySelectorAll({ tags: ["div"] });
  const again = scanner.querySelectorAll({ tags: ["DIV"] });
  assert.deepEqual(first.map(x => x.getAttribute("id")), ["a", "b", "c", "d"]);
  assert.notEqual(first[0], again[0]);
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
  assert.equal(scanner.toString(), '<div disabled empty=\'\' data-x="a & b &quot;c&quot;" new-flag=""></div><p aria-label="paragraph"></p>');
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
  assert.equal(main.getInnerHTML(), "<p>A <b>B</b></p><p>C</p>");
});

test("handles remain tied to original offsets after unrelated edits and replacement", () => {
  const scanner = new HTMLScanner("<main><p id='first'>A</p><p id='second'>B</p></main>");
  const [main, first, second] = scanner.querySelectorAll({ tags: ["main", "p"] });
  first.setAttribute("data-updated", "yes");
  assert.equal(second.getInnerHTML(), "B");
  assert.equal(main.getAttribute("id"), null);
  second.replaceWith("<aside>C</aside>");
  assert.equal(second.getOuterHTML(), "<p id='second'>B</p>");
  assert.equal(scanner.toString(), '<main><p id=\'first\' data-updated="yes">A</p><aside>C</aside></main>');
});

test("known limitations remain explicitly characterized", () => {
  const scanner = new HTMLScanner("<div><p>before</p></div>");
  const [div, p] = scanner.querySelectorAll({});
  p.setInnerHTML("after");
  assert.equal(p.getInnerHTML(), "before"); // Existing stale-read behavior.
  assert.equal(scanner.querySelectorAll({})[0] === div, false); // New handles per query.
  const nested = new HTMLScanner("<div><p>x</p><p>y</p></div>");
  const [parent, child] = nested.querySelectorAll({});
  child.setAttribute("data-x", "1");
  parent.setInnerHTML("<strong>replacement</strong>");
  assert.match(nested.toString(), /<\/strong>\/p>/); // Existing offset conflict.
  const raw = new HTMLScanner('<script>"<i>text</i>"</script>');
  assert.equal(raw.querySelectorAll({ tags: ["i"] }).length, 1); // Raw-text false positive.
  const malformed = new HTMLScanner(malformedFixture);
  assert.equal(malformed.toString(), malformedFixture);
  assert.equal(malformed.querySelectorAll({ tags: ["div"] }).length, 1); // No browser-style repair.
});

test.todo("Future DOM compatibility: stable identity, read-after-write getters, connectedness, detached nodes, and native tree relationships");
