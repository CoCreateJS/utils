import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { NODE_TYPES, parseHTML } from "../src/modules/html/html-parser.js";
import { serializeChildren, serializeHTML, serializeNodes } from "../src/modules/html/html-serializer.js";

const fixture = readFileSync(new URL("./fixtures/html-scanner-document.html", import.meta.url), "utf8");

function structure(root) {
  const records = [];
  const pending = [root];
  while (pending.length) {
    const node = pending.pop();
    records.push({
      nodeType: node.nodeType,
      nodeName: node.nodeName,
      tagName: node.tagName,
      localName: node.localName,
      attributes: node.attributes ? [...node.attributes].map(attribute => [attribute.name, attribute.value]) : undefined,
      data: node.data,
      name: node.name,
      publicId: node.publicId,
      systemId: node.systemId,
      childCount: node.childNodes.length
    });
    for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]);
  }
  return records;
}

test("serializes the comprehensive document and reparses to equivalent structure", () => {
  const original = parseHTML(fixture);
  const before = structure(original);
  const serialized = serializeHTML(original);
  const reparsed = parseHTML(serialized);
  assert.equal(serialized.startsWith("<!DOCTYPE html>\n<html"), true);
  assert.deepEqual(structure(reparsed), before);
  assert.equal(original.source, fixture);
});

test("serializes fragments, multiple roots, individual nodes, and children", () => {
  const document = parseHTML("text<!-- note --><div><b>bold</b><i>italic</i></div>tail");
  assert.equal(serializeHTML(document), "text<!-- note --><div><b>bold</b><i>italic</i></div>tail");
  assert.equal(serializeNodes(document.childNodes.slice(1, 3)), "<!-- note --><div><b>bold</b><i>italic</i></div>");
  const div = document.childNodes[2];
  assert.equal(serializeHTML(div), "<div><b>bold</b><i>italic</i></div>");
  assert.equal(serializeChildren(div), "<b>bold</b><i>italic</i>");
  assert.equal(serializeHTML(document.childNodes[0]), "text");
  assert.equal(serializeHTML(document.childNodes[1]), "<!-- note -->");
});

test("serializes doctypes, public/system identifiers, empty documents, and empty elements", () => {
  const document = parseHTML('<!DOCTYPE html PUBLIC "-//Example//DTD HTML 1.0//EN" "https://example.invalid/html.dtd"><main><empty></empty><br></main>');
  assert.equal(serializeHTML(document.childNodes[0]), '<!DOCTYPE html PUBLIC "-//Example//DTD HTML 1.0//EN" "https://example.invalid/html.dtd">');
  assert.equal(serializeHTML(document.documentElement), "<main><empty></empty><br></main>");
  assert.equal(serializeHTML(parseHTML("")), "");
});

test("serializes native attributes with logical values and preserves legacy source spellings", () => {
  const document = parseHTML(`<div quoted='a "double" quote' entity="&amp; &lt;" angle='a < b' disabled empty="" data.expression="a > b" render-query=".card > [data-x]"></div>`);
  const element = document.documentElement;
  assert.equal(serializeHTML(element), `<div quoted="a &quot;double&quot; quote" entity="&amp; &lt;" angle="a &lt; b" disabled="" empty="" data.expression="a &gt; b" render-query=".card &gt; [data-x]"></div>`);
  element.setAttribute("data-new", `literal & < "quote"`);
  element.setAttribute("entity", "logical &amp;");
  assert.equal(serializeHTML(element), `<div quoted="a &quot;double&quot; quote" entity="logical &amp;amp;" angle="a &lt; b" disabled="" empty="" data.expression="a &gt; b" render-query=".card &gt; [data-x]" data-new="literal &amp; &lt; &quot;quote&quot;"></div>`);
});

test("serializes text data with source-aware entity handling and normal text escaping", () => {
  const document = parseHTML("<p>source &amp; entity</p>");
  const paragraph = document.documentElement;
  const text = paragraph.firstChild;
  assert.equal(serializeHTML(text), "source &amp; entity");
  text.data = `<strong>literal</strong> &amp; λ`;
  assert.equal(serializeHTML(text), "&lt;strong&gt;literal&lt;/strong&gt; &amp;amp; λ");
  assert.equal(serializeHTML(paragraph), "<p>&lt;strong&gt;literal&lt;/strong&gt; &amp;amp; λ</p>");
  assert.equal(text.nodeType, NODE_TYPES.TEXT);
});

test("serializes updated comment data from the same comment node", () => {
  const document = parseHTML("<!-- source -->");
  const comment = document.firstChild;
  comment.data = "updated &amp; <markup>";
  assert.equal(serializeHTML(comment), "<!--updated &amp; <markup>-->");
  assert.equal(document.firstChild, comment);
});

test("preserves raw-text and serializes logical RCDATA with native escaping", () => {
  const document = parseHTML('<script>if (a < b) x("&amp;");</script><style>.x::before{content:"<ok>"}</style><title>A <b>title</b> &amp; more</title><textarea><i>literal</i> &amp;</textarea>');
  assert.equal(serializeHTML(document), '<script>if (a < b) x("&amp;");</script><style>.x::before{content:"<ok>"}</style><title>A &lt;b&gt;title&lt;/b&gt; &amp; more</title><textarea>&lt;i&gt;literal&lt;/i&gt; &amp;</textarea>');
  const textarea = document.childNodes[3];
  textarea.firstChild.data = "<i>new</i> &amp;";
  assert.equal(serializeHTML(textarea), "<textarea>&lt;i&gt;new&lt;/i&gt; &amp;amp;</textarea>");
});

test("serializes templates, SVG, MathML, void elements, and CoCreate attributes", () => {
  const document = parseHTML('<template array="items" object="" key="record" render-query="#template"><svg viewBox="0 0 2 2" preserveAspectRatio="xMidYMid meet"><linearGradient id="g"></linearGradient><circle></circle></svg><math><mi>x</mi></math><img src="/a.png" alt="A"></template>');
  const output = serializeHTML(document);
  assert.equal(output, '<template array="items" object="" key="record" render-query="#template"><svg viewBox="0 0 2 2" preserveAspectRatio="xMidYMid meet"><linearGradient id="g"></linearGradient><circle></circle></svg><math><mi>x</mi></math><img src="/a.png" alt="A"></template>');
  assert.equal(output.includes("</img>"), false);
  assert.equal(structure(parseHTML(output)).length, structure(document).length);
});

test("repeated serialization does not mutate nodes or replace their identity", () => {
  const document = parseHTML("<main>before<p>x</p>after</main>");
  const children = document.documentElement.childNodes;
  const paragraph = document.documentElement.children[0];
  const before = structure(document);
  const first = serializeHTML(document);
  const second = serializeHTML(document);
  assert.equal(first, second);
  assert.equal(document.documentElement.childNodes, children);
  assert.equal(document.documentElement.children[0], paragraph);
  assert.deepEqual(structure(document), before);
});

test("serializes deeply nested nodes iteratively", () => {
  const depth = 12000;
  const source = "<section>".repeat(depth) + "x" + "</section>".repeat(depth);
  const document = parseHTML(source);
  assert.equal(serializeHTML(document), source);
});
