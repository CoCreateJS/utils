import test from "node:test";
import assert from "node:assert/strict";
import { parseHTML, NODE_TYPES } from "../src/modules/html/html-parser.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

test("innerHTML and textContent expose logical values and synchronously share the tree", () => {
  const root = parseHTML('<div id="x">Tom &amp; Jerry<!--skip--><b> &copy; &#x1F680;</b></div>').documentElement;
  const attrs = root.attributes;
  assert.equal(root.innerHTML, 'Tom &amp; Jerry<!--skip--><b> &copy; &#x1F680;</b>');
  assert.equal(root.textContent, "Tom & Jerry © 🚀");
  const old = root.firstChild;
  root.innerHTML = '<i>A &amp; B</i>tail';
  assert.equal(old.parentNode, null);
  assert.equal(root.textContent, "A & Btail");
  assert.equal(root.attributes, attrs);
  assert.equal(root.firstChild.ownerDocument, root.ownerDocument);
  assert.equal(root.firstChild.nextSibling.previousSibling, root.firstChild);
});

test("entity decoding covers named and numeric references while preserving unknown text", () => {
  const root = parseHTML("<p>&amp; &copy; &#169; &#x1F680; &bogus; &#xZZ;</p>").documentElement;
  assert.equal(root.textContent, "& © © 🚀 &bogus; &#xZZ;");
  assert.equal(root.innerHTML, "&amp; &copy; &#169; &#x1F680; &amp;bogus; &amp;#xZZ;");
});

test("textContent assignment is literal and empty assignment detaches old children", () => {
  const root = parseHTML("<div><b>old</b></div>").documentElement;
  const old = root.firstChild;
  root.textContent = "<strong>Tom & Jerry</strong>";
  assert.equal(root.childNodes.length, 1);
  assert.equal(root.firstChild.nodeType, NODE_TYPES.TEXT);
  assert.equal(root.innerHTML, "&lt;strong>Tom &amp; Jerry&lt;/strong>");
  assert.equal(old.parentNode, null);
  root.textContent = "";
  assert.equal(root.childNodes.length, 0);
});

test("outerHTML replaces in place, supports mixed roots and leaves replaced identity detached", () => {
  const doc = parseHTML("<main><p>old</p><aside>keep</aside></main>");
  const [old, kept] = doc.documentElement.childNodes;
  old.outerHTML = "before<b>new</b>after";
  assert.equal(doc.documentElement.innerHTML, "before<b>new</b>after<aside>keep</aside>");
  assert.equal(old.parentNode, null);
  assert.equal(doc.documentElement.lastChild, kept);
  kept.outerHTML = "";
  assert.equal(doc.documentElement.childNodes.length, 3);
  assert.equal(kept.parentNode, null);
  const detached = parseHTML("<p>alone</p>").documentElement;
  detached.outerHTML = "<i>ignored</i>";
  assert.equal(detached.outerHTML, "<p>alone</p>");
});

test("document root replacements enforce document hierarchy constraints", () => {
  const doc = parseHTML("<!doctype html><html></html>");
  const root = doc.documentElement;
  assert.throws(() => { root.outerHTML = "<a></a><b></b>"; }, { name: "HierarchyRequestError" });
  assert.throws(() => { root.outerHTML = "text"; }, { name: "HierarchyRequestError" });
  root.outerHTML = "<main></main>";
  assert.equal(doc.documentElement.localName, "main");
});

test("character data, document and doctype use applicable native textContent behavior", () => {
  const doc = parseHTML("<!doctype html><p>A<!--comment-->B</p>");
  const [doctype, paragraph] = doc.childNodes;
  assert.equal(doc.textContent, null);
  assert.equal(doctype.textContent, null);
  doctype.textContent = "ignored";
  assert.equal(paragraph.textContent, "AB");
  const text = paragraph.firstChild;
  text.textContent = "λ &";
  assert.equal(text.data, "λ &");
  assert.equal(text.nodeValue, "λ &");
  assert.equal(paragraph.innerHTML, "λ &amp;<!--comment-->B");
  paragraph.lastChild.textContent = "changed";
  assert.equal(paragraph.lastChild.nodeValue, "changed");
});

test("raw text, RCDATA, SVG and MathML fragments retain context behavior", () => {
  const doc = parseHTML("<script></script><textarea></textarea><svg></svg><math></math>");
  const [script, textarea, svg, math] = doc.childNodes;
  script.innerHTML = "if (a < b) x = '&amp;';";
  assert.equal(script.textContent, "if (a < b) x = '&amp;';");
  assert.equal(script.innerHTML, "if (a < b) x = '&amp;';");
  textarea.innerHTML = "A &amp; B <b>";
  assert.equal(textarea.textContent, "A & B <b>");
  assert.equal(textarea.innerHTML, "A &amp; B <b>");
  svg.innerHTML = "<linearGradient viewBox='0'></linearGradient>";
  math.innerHTML = "<Mi>X</Mi>";
  assert.equal(svg.firstChild.localName, "linearGradient");
  assert.equal(svg.firstChild.attributes.getNamedItem("viewBox").name, "viewBox");
  assert.equal(math.firstChild.localName, "Mi");
});

test("deep text aggregation and outer serialization are iterative", () => {
  const depth = 3500;
  const source = `${"<n>".repeat(depth)}z${"</n>".repeat(depth)}`;
  const root = parseHTML(source).documentElement;
  assert.equal(root.textContent, "z");
  assert.equal(root.outerHTML, source);
});
