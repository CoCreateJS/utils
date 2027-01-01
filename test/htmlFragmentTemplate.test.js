import test from "node:test";
import assert from "node:assert/strict";
import { HTMLScanner } from "../src/modules/html/html-scanner.js";
import { NODE_TYPES, parseHTML } from "../src/modules/html/html-parser.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";

function elementNames(parent) {
  return parent.childNodes.map(node => node.localName ?? node.data);
}

test("createDocumentFragment exposes persistent disconnected node and child properties", () => {
  const document = parseHTML("");
  const fragment = document.createDocumentFragment();
  assert.deepEqual([fragment.nodeType, fragment.nodeName, fragment.nodeValue], [11, "#document-fragment", null]);
  assert.equal(fragment.ownerDocument, document);
  assert.equal(fragment.parentNode, null);
  assert.equal(fragment.parentElement, null);
  assert.equal(fragment.isConnected, false);
  assert.equal(fragment.getRootNode(), fragment);
  assert.equal(fragment.hasChildNodes(), false);
  assert.deepEqual([fragment.firstChild, fragment.lastChild, fragment.firstElementChild, fragment.lastElementChild], [null, null, null, null]);
  assert.equal(fragment.childElementCount, 0);
  assert.equal(fragment.content, undefined);
  const text = document.createTextNode("a & b");
  const element = document.createElement("b");
  element.textContent = "bold";
  fragment.append(text, element, " tail");
  assert.equal(fragment.textContent, "a & bbold tail");
  assert.deepEqual(fragment.children, [element]);
  assert.equal(fragment.firstChild, text);
  assert.equal(fragment.lastElementChild, element);
  assert.equal(text.parentNode, fragment);
  assert.equal(text.getRootNode(), fragment);
  assert.equal(text.isConnected, false);
  assert.equal(serializeHTML(fragment), "a &amp; b<b>bold</b> tail");
  fragment.textContent = "replacement";
  assert.equal(fragment.childNodes.length, 1);
  assert.equal(fragment.firstChild.data, "replacement");
});

test("fragment child methods mutate persistent children and preserve relationships", () => {
  const document = parseHTML("");
  const fragment = document.createDocumentFragment();
  const a = document.createElement("a");
  const b = document.createElement("b");
  const c = document.createElement("c");
  assert.equal(fragment.appendChild(a), a);
  assert.equal(fragment.insertBefore(c, a), c);
  assert.equal(fragment.replaceChild(b, a), a);
  assert.equal(fragment.removeChild(c), c);
  assert.equal(a.parentNode, null);
  assert.deepEqual(fragment.childNodes, [b]);
  fragment.replaceChildren("first", b, "last");
  assert.deepEqual(fragment.childNodes.map(node => node.nodeType), [3, 1, 3]);
  assert.equal(fragment.textContent, "firstlast");
  fragment.prepend(c, "head");
  fragment.append("tail");
  assert.deepEqual(elementNames(fragment), ["c", "head", "first", "b", "last", "tail"]);
  assert.equal(fragment.firstElementChild, c);
  assert.equal(fragment.lastElementChild, b);
  assert.throws(() => fragment.removeChild(a), { name: "NotFoundError" });
  assert.throws(() => fragment.insertBefore(a, document.createElement("x")), { name: "NotFoundError" });
});

test("fragment insertion expands once, empties the fragment, and preserves child identities and order", () => {
  const document = parseHTML("<main><before></before><after></after></main>");
  const main = document.documentElement;
  const [before, after] = main.children;
  const fragment = document.createDocumentFragment();
  const first = document.createElement("first");
  const text = document.createTextNode("middle");
  const last = document.createElement("last");
  fragment.append(first, text, last);
  assert.equal(main.insertBefore(fragment, after), fragment);
  assert.equal(fragment.childNodes.length, 0);
  assert.deepEqual(main.childNodes, [before, first, text, last, after]);
  assert.equal(first.parentNode, main);
  assert.equal(text.previousSibling, first);
  assert.equal(last.nextSibling, after);
  assert.equal(first.isConnected, true);

  const replacing = document.createDocumentFragment();
  const replacement = document.createElement("replacement");
  replacing.append(replacement, "!");
  assert.equal(main.replaceChild(replacing, first), first);
  assert.deepEqual(main.childNodes.map(node => node.localName ?? node.data), ["before", "replacement", "!", "middle", "last", "after"]);
  assert.equal(replacing.childNodes.length, 0);
  assert.equal(first.parentNode, null);

  const empty = document.createDocumentFragment();
  assert.equal(main.appendChild(empty), empty);
  assert.equal(main.childNodes.length, 6);
  assert.throws(() => empty.appendChild(empty), { name: "HierarchyRequestError" });
  assert.throws(() => empty.replaceChildren(empty), { name: "HierarchyRequestError" });
});

test("before and after expand fragments around the reference without retaining the fragment", () => {
  const document = parseHTML("<main><target></target></main>");
  const target = document.documentElement.firstChild;
  const before = document.createDocumentFragment();
  const beforeNode = document.createElement("before");
  before.append(beforeNode, " ");
  target.before(before);
  const after = document.createDocumentFragment();
  const afterNode = document.createElement("after");
  after.append(" ", afterNode);
  target.after(after);
  assert.deepEqual(document.documentElement.childNodes.map(node => node.localName ?? node.data), ["before", " ", "target", " ", "after"]);
  assert.equal(before.childNodes.length, 0);
  assert.equal(after.childNodes.length, 0);
  assert.equal(beforeNode.parentNode, document.documentElement);
  assert.equal(afterNode.parentNode, document.documentElement);
});

test("expanded fragment children deduplicate against explicit node arguments by final position", () => {
  const document = parseHTML("");
  const parent = document.createElement("main");
  const fragment = document.createDocumentFragment();
  const first = document.createElement("first");
  const last = document.createElement("last");
  fragment.append(first, last);
  parent.append(fragment, first);
  assert.deepEqual(parent.childNodes, [last, first]);
  assert.equal(fragment.childNodes.length, 0);
  assert.equal(first.parentNode, parent);
  assert.equal(last.parentNode, parent);
});

test("fragment contents are validated atomically against document hierarchy rules", () => {
  const document = parseHTML("<main></main>");
  const root = document.documentElement;
  const fragment = document.createDocumentFragment();
  const text = document.createTextNode("invalid at document root");
  fragment.append(text, document.createElement("second-root"));
  const previousDocument = document.childNodes.slice();
  const previousFragment = fragment.childNodes.slice();
  assert.throws(() => document.appendChild(fragment), { name: "HierarchyRequestError" });
  assert.deepEqual(document.childNodes, previousDocument);
  assert.deepEqual(fragment.childNodes, previousFragment);
  assert.equal(text.parentNode, fragment);
  assert.equal(root.parentNode, document);

  const nested = root.appendChild(document.createDocumentFragment());
  assert.equal(nested.childNodes.length, 0);
  assert.throws(() => root.appendChild(document), { name: "HierarchyRequestError" });
});

test("cross-document fragment insertion updates ownership without moving the fragment", () => {
  const sourceDocument = parseHTML("");
  const targetDocument = parseHTML("<main></main>");
  const fragment = sourceDocument.createDocumentFragment();
  const parent = sourceDocument.createElement("section");
  const child = sourceDocument.createElement("b");
  const attrCollection = parent.attributes;
  parent.append(child);
  fragment.append(parent);
  targetDocument.documentElement.append(fragment);
  assert.equal(fragment.ownerDocument, sourceDocument);
  assert.equal(fragment.childNodes.length, 0);
  assert.equal(parent.ownerDocument, targetDocument);
  assert.equal(child.ownerDocument, targetDocument);
  assert.equal(parent.attributes, attrCollection);
  assert.equal(parent.getRootNode(), targetDocument);
  assert.equal(parent.isConnected, true);
});

test("fragments clone, import, and adopt with native identity and ownership rules", () => {
  const sourceDocument = parseHTML("");
  const targetDocument = parseHTML("");
  const fragment = sourceDocument.createDocumentFragment();
  const template = sourceDocument.createElement("template");
  template.innerHTML = '<p title="&amp;">&copy;</p>';
  fragment.append(template);
  const shallow = fragment.cloneNode();
  const deep = fragment.cloneNode(true);
  const imported = targetDocument.importNode(fragment, true);
  assert.equal(shallow.childNodes.length, 0);
  assert.notEqual(deep.firstChild, template);
  assert.notEqual(deep.firstChild.content.firstChild, template.content.firstChild);
  assert.equal(deep.firstChild.content.firstChild.getAttribute("title"), "&");
  assert.equal(deep.firstChild.content.firstChild.ownerDocument, deep.firstChild.content.ownerDocument);
  assert.notEqual(imported.firstChild, template);
  assert.equal(imported.ownerDocument, targetDocument);
  assert.equal(imported.firstChild.content.ownerDocument, targetDocument.createElement("template").content.ownerDocument);
  const adopted = targetDocument.adoptNode(fragment);
  assert.equal(adopted, fragment);
  assert.equal(adopted.ownerDocument, targetDocument);
  assert.equal(template.ownerDocument, targetDocument);
  assert.equal(template.content.firstChild.ownerDocument, template.content.ownerDocument);
  assert.equal(template.parentNode, fragment);
});

test("template elements separate ordinary children from eager persistent content", () => {
  const document = parseHTML("");
  const template = document.createElement("template");
  assert.equal(template.namespaceURI, HTML);
  assert.equal(template.content.nodeType, NODE_TYPES.DOCUMENT_FRAGMENT);
  assert.equal(template.content, template.content);
  assert.equal(template.childNodes.length, 0);
  assert.equal(template.content.childNodes.length, 0);
  assert.notEqual(template.content.ownerDocument, document);
  assert.equal(template.content.ownerDocument, document.createElement("template").content.ownerDocument);
  template.innerHTML = 'a&amp;<b data-x="1">B</b><!-- c --><textarea>&amp;</textarea><script>if (a < b) c()</script><svg><circle></circle></svg><math><mi>x</mi></math>';
  assert.equal(template.childNodes.length, 0);
  assert.equal(template.content.textContent, "a&B&if (a < b) c()x");
  assert.match(template.innerHTML, /^a&amp;<b data-x="1">B<\/b><!-- c --><textarea>&amp;<\/textarea><script>if \(a < b\) c\(\)<\/script>/);
  assert.equal(template.outerHTML, `<template>${template.innerHTML}</template>`);
  const svg = template.content.childNodes.find(node => node.localName === "svg");
  const math = template.content.childNodes.find(node => node.localName === "math");
  assert.equal(svg.namespaceURI, SVG);
  assert.equal(math.namespaceURI, MATHML);
  assert.equal(template.textContent, "");
  template.content.textContent = "new content";
  assert.equal(template.innerHTML, "new content");
  assert.equal(template.textContent, "");
});

test("template parsing handles nested templates and keeps foreign template names ordinary", () => {
  const document = parseHTML('<main><template>before<div><template><i>nested</i></template></div>after</template><svg><template><circle></circle></template></svg></main>');
  const [main] = document.children;
  const outer = main.firstElementChild;
  const nested = outer.content.childNodes.find(node => node.localName === "div").firstElementChild;
  const foreign = main.lastElementChild.firstElementChild;
  assert.equal(outer.childNodes.length, 0);
  assert.deepEqual(elementNames(outer.content), ["before", "div", "after"]);
  assert.equal(nested.content.firstElementChild.localName, "i");
  assert.equal(foreign.namespaceURI, SVG);
  assert.equal(foreign.content, undefined);
  assert.equal(foreign.firstElementChild.localName, "circle");
  assert.equal(serializeHTML(document), '<main><template>before<div><template><i>nested</i></template></div>after</template><svg><template><circle></circle></template></svg></main>');
});

test("template cloning, importing and adoption preserve independent inert content ownership", () => {
  const firstDocument = parseHTML('<main><template id="x"><section title="&amp;">&#169;<template><b>inner</b></template></section></template></main>');
  const secondDocument = parseHTML("");
  const source = firstDocument.documentElement.firstElementChild;
  const sourceContentDocument = source.content.ownerDocument;
  const shallow = source.cloneNode();
  const deep = source.cloneNode(true);
  const imported = secondDocument.importNode(source, true);
  const adopted = secondDocument.adoptNode(source.cloneNode(true));
  assert.equal(shallow.content.childNodes.length, 0);
  assert.notEqual(deep.content.firstElementChild, source.content.firstElementChild);
  assert.notEqual(deep.content.firstElementChild.firstElementChild, source.content.firstElementChild.firstElementChild);
  assert.equal(imported.content.ownerDocument, secondDocument.createElement("template").content.ownerDocument);
  assert.equal(imported.content.ownerDocument, imported.content.firstChild.ownerDocument);
  assert.equal(adopted.content.ownerDocument, secondDocument.createElement("template").content.ownerDocument);
  assert.equal(adopted.content.textContent, source.content.textContent);
  assert.equal(source.content.ownerDocument, sourceContentDocument);
  assert.equal(source.ownerDocument, firstDocument);
  assert.equal(imported.content.firstElementChild.getAttribute("title"), "&");
  assert.equal(imported.content.firstElementChild.firstChild.data, "©");
});

test("legacy HTMLScanner selection explicitly traverses template contents", () => {
  const source = '<main><template render-query="#card"><section id="inside" render="true"><template><b id="nested"></b></template></section></template><section id="outside"></section></main>';
  const scanner = new HTMLScanner(source);
  const selected = scanner.querySelectorAll({ tags: ["section", "b"] });
  assert.deepEqual(selected.map(node => node.getAttribute("id")), ["inside", "nested", "outside"]);
  const template = scanner.document.documentElement.firstElementChild;
  assert.equal(template.childNodes.length, 0);
  assert.equal(template.content.firstElementChild.getAttribute("id"), "inside");
  assert.equal(scanner.querySelectorAll({ attributes: ["render-query"] })[0], template);
  assert.equal(scanner.toString(), source);
});

test("fragment and template content ownership stays disconnected through repeated moves", () => {
  const firstDocument = parseHTML("");
  const secondDocument = parseHTML("<main></main>");
  const template = firstDocument.createElement("template");
  template.innerHTML = "<div><b>x</b></div>";
  secondDocument.documentElement.append(template);
  const content = template.content;
  assert.equal(template.isConnected, true);
  assert.equal(content.isConnected, false);
  assert.equal(content.getRootNode(), content);
  assert.equal(content.firstElementChild.getRootNode(), content);
  assert.equal(content.firstElementChild.ownerDocument, content.ownerDocument);
  assert.equal(content.ownerDocument, secondDocument.createElement("template").content.ownerDocument);
  const staging = secondDocument.createDocumentFragment();
  staging.append(template.content.firstChild);
  assert.equal(staging.firstChild.getRootNode(), staging);
  assert.equal(staging.firstChild.isConnected, false);
  assert.equal(serializeHTML(template), "<template></template>");
  template.content.append(staging);
  assert.equal(staging.childNodes.length, 0);
  assert.equal(template.innerHTML, "<div><b>x</b></div>");
});

test("deep fragment and template cloning remains iterative", () => {
  const depth = 2500;
  const document = parseHTML("");
  const template = document.createElement("template");
  let current = template.content;
  for (let index = 0; index < depth; index++) {
    const element = document.createElement(index === 0 ? "div" : "n");
    current.append(element);
    current = element;
  }
  current.textContent = "deep";
  const clone = template.cloneNode(true);
  assert.equal(clone.content.textContent, "deep");
  assert.notEqual(clone.content.firstChild, template.content.firstChild);
  assert.equal(serializeHTML(clone).length > depth * 7, true);
});
