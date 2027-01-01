import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { HTMLNode, NODE_TYPES, parseHTML } from "../src/modules/html/html-parser.js";

const fixture = readFileSync(new URL("./fixtures/html-scanner-document.html", import.meta.url), "utf8");
const malformed = readFileSync(new URL("./fixtures/html-scanner-malformed.html", import.meta.url), "utf8");

function walk(root) {
  const nodes = [];
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    nodes.push(node);
    for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]);
  }
  return nodes;
}

test("builds a document hierarchy with node types, document order, and stable node identity", () => {
  const document = parseHTML("before<!doctype html><html><head><title>T</title></head><body><p>A</p><p>B</p></body></html>after");
  assert.ok(document instanceof HTMLNode);
  assert.equal(document.nodeType, NODE_TYPES.DOCUMENT);
  assert.equal(document.nodeName, "#document");
  assert.equal(document.consumedLength, document.sourceLength);
  assert.deepEqual(document.childNodes.map(node => node.nodeType), [NODE_TYPES.TEXT, NODE_TYPES.DOCUMENT_TYPE, NODE_TYPES.ELEMENT, NODE_TYPES.TEXT]);
  assert.equal(document.childNodes[1].doctypeName, "html");
  assert.equal(document.childNodes[1].publicId, "");
  const html = document.childNodes[2];
  assert.equal(html.tagName, "HTML");
  assert.deepEqual(html.childNodes.map(node => node.tagName), ["HEAD", "BODY"]);
  const paragraphs = walk(document).filter(node => node.localName === "p");
  assert.deepEqual(paragraphs.map(node => node.childNodes[0].data), ["A", "B"]);
  assert.equal(paragraphs[0].parentNode.localName, "body");
  assert.equal(paragraphs[0], walk(document).find(node => node === paragraphs[0]));
});

test("retains document type public and system identifiers", () => {
  const doctype = parseHTML('<!DOCTYPE html PUBLIC "-//Example//DTD HTML 1.0//EN" "https://example.invalid/html.dtd">')
    .childNodes[0];
  assert.equal(doctype.publicId, "-//Example//DTD HTML 1.0//EN");
  assert.equal(doctype.systemId, "https://example.invalid/html.dtd");
});

test("every child points to its persistent parent and retains source order", () => {
  const document = parseHTML(fixture);
  for (const node of walk(document)) {
    for (const child of node.childNodes) assert.equal(child.parentNode, node);
  }
  const ids = walk(document).filter(node => node.nodeType === NODE_TYPES.ELEMENT && node.attributes.has("id"))
    .map(node => node.attributes.get("id"));
  assert.ok(ids.indexOf("top") < ids.indexOf("content"));
  assert.ok(ids.indexOf("content") < ids.indexOf("footer"));
  assert.equal(document.consumedLength, fixture.length);
});

test("extracts quoted, unquoted, boolean, empty, dotted, and CoCreate attributes", () => {
  const document = parseHTML('<div disabled empty="" one=1 data.expression="left > right < edge" state-id="x" render-query="[data-x]" json="{\'a\': 1}"></div>');
  const element = walk(document).find(node => node.nodeType === NODE_TYPES.ELEMENT);
  assert.deepEqual([...element.attributes], [
    ["disabled", ""], ["empty", ""], ["one", "1"], ["data.expression", "left > right < edge"],
    ["state-id", "x"], ["render-query", "[data-x]"], ["json", "{\'a\': 1}"]
  ]);
});

test("preserves text boundaries, whitespace, Unicode, and encoded entities", () => {
  const source = "  λ <b>bold &amp; bright</b> 雪 🚀  ";
  const document = parseHTML(source);
  assert.deepEqual(document.childNodes.map(node => [node.nodeType, node.data ?? node.tagName]), [
    [NODE_TYPES.TEXT, "  λ "], [NODE_TYPES.ELEMENT, "B"], [NODE_TYPES.TEXT, " 雪 🚀  "]
  ]);
  assert.equal(document.childNodes[1].childNodes[0].data, "bold &amp; bright");
  assert.equal(document.source, source);
});

test("creates comment nodes without parsing apparent elements inside comments", () => {
  const document = parseHTML("a<!-- <div>not an element</div> -->b");
  assert.deepEqual(document.childNodes.map(node => node.nodeType), [NODE_TYPES.TEXT, NODE_TYPES.COMMENT, NODE_TYPES.TEXT]);
  assert.equal(document.childNodes[1].data, " <div>not an element</div> ");
  assert.equal(walk(document).filter(node => node.localName === "div").length, 0);
});

test("keeps script and style raw text and title and textarea RCDATA as text", () => {
  const document = parseHTML('<script>"<div>fake</div>"</script><style>.x{content:"<i>fake</i>"}</style><title>A <b>title</b></title><textarea><em>literal</em></textarea>');
  const elements = walk(document).filter(node => node.nodeType === NODE_TYPES.ELEMENT);
  assert.deepEqual(elements.map(node => node.localName), ["script", "style", "title", "textarea"]);
  assert.equal(elements[0].childNodes[0].nodeType, NODE_TYPES.TEXT);
  assert.equal(elements[0].childNodes[0].data, '"<div>fake</div>"');
  assert.equal(elements[2].childNodes[0].data, "A <b>title</b>");
  assert.equal(elements[3].childNodes[0].data, "<em>literal</em>");
});

test("void elements do not capture following siblings", () => {
  const document = parseHTML("<main><area><base><br><col><embed><hr><img><input><link><meta><param><source><track><wbr><p>after</p></main>");
  const main = walk(document).find(node => node.localName === "main");
  assert.equal(main.childNodes.length, 15);
  for (const child of main.childNodes.slice(0, 14)) assert.equal(child.childNodes.length, 0, child.localName);
  assert.equal(main.childNodes.at(-1).localName, "p");
});

test("retains nested templates, SVG and MathML element structure", () => {
  const document = parseHTML('<template><div><template><span>x</span></template></div></template><svg viewBox="0 0 1 1"><svg><linearGradient id="g"></linearGradient><circle></circle></svg></svg><math><mi>x</mi></math>');
  const templates = walk(document).filter(node => node.localName === "template");
  assert.equal(templates.length, 2);
  assert.equal(templates[1].parentNode.localName, "div");
  const gradient = walk(document).find(node => node.localName === "linearGradient");
  assert.equal(gradient.tagName, "linearGradient");
  assert.equal(gradient.parentNode.localName, "svg");
  const circle = walk(document).find(node => node.localName === "circle");
  assert.equal(circle.parentNode.localName, "svg");
  assert.equal(gradient.parentNode, circle.parentNode);
  assert.equal(walk(document).find(node => node.localName === "mi").parentNode.localName, "math");
});

test("malformed and incomplete input is deterministic and always consumed", () => {
  for (const input of [malformed, "<div><span>x</div>tail", "<!-- never closed", "<div attr='unfinished", "<>text", "<div></unknown></div>"]) {
    const first = parseHTML(input);
    const second = parseHTML(input);
    assert.equal(first.consumedLength, input.length);
    assert.equal(first.source, input);
    assert.deepEqual(walk(first).map(node => [node.nodeType, node.nodeName, node.data]),
      walk(second).map(node => [node.nodeType, node.nodeName, node.data]));
  }
});

test("empty input produces an empty document", () => {
  const document = parseHTML();
  assert.equal(document.nodeType, NODE_TYPES.DOCUMENT);
  assert.equal(document.sourceLength, 0);
  assert.equal(document.consumedLength, 0);
  assert.deepEqual(document.childNodes, []);
});

test("deep nesting is parsed iteratively without recursion", () => {
  const depth = 12000;
  const source = "<section>".repeat(depth) + "x" + "</section>".repeat(depth);
  const document = parseHTML(source);
  assert.equal(document.consumedLength, source.length);
  let node = document.childNodes[0];
  for (let index = 1; index < depth; index++) node = node.childNodes[0];
  assert.equal(node.localName, "section");
  assert.equal(node.childNodes[0].data, "x");
});
