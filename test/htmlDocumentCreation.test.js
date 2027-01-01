import test from "node:test";
import assert from "node:assert/strict";
import { HTMLScanner } from "../src/modules/html/html-scanner.js";
import { NODE_TYPES, parseHTML } from "../src/modules/html/html-parser.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";

test("createElement returns an initialized detached persistent HTML element", () => {
  const document = parseHTML("<main></main>");
  const element = document.createElement("Section");
  assert.equal(element.nodeType, NODE_TYPES.ELEMENT);
  assert.equal(element.nodeName, "SECTION");
  assert.equal(element.tagName, "SECTION");
  assert.equal(element.localName, "section");
  assert.equal(element.namespaceURI, HTML);
  assert.equal(element.prefix, null);
  assert.equal(element.ownerDocument, document);
  assert.equal(element.parentNode, null);
  assert.equal(element.parentElement, null);
  assert.equal(element.isConnected, false);
  assert.equal(element.getRootNode(), element);
  assert.equal(element.attributes.length, 0);
  assert.equal(element.innerHTML, "");
  element.setAttribute("CLASS", "content");
  element.innerHTML = "<p>Hello</p>";
  assert.equal(element.getAttribute("class"), "content");
  assert.equal(element.firstChild.ownerDocument, document);
  assert.equal(element.firstChild.getRootNode(), element);
  assert.equal(element.firstChild.isConnected, false);
  assert.equal(element.outerHTML, '<section class="content"><p>Hello</p></section>');
  assert.deepEqual(new HTMLScanner(document.source).querySelectorAll({ tags: ["section"] }), []);
});

test("createElement handles custom names, Unicode and string conversion with native errors", () => {
  const document = parseHTML("");
  assert.equal(document.createElement("x-widget").localName, "x-widget");
  assert.equal(document.createElement("λ").localName, "λ");
  assert.equal(document.createElement(null).localName, "null");
  assert.throws(() => document.createElement(), TypeError);
  assert.throws(() => document.createElement(""), { name: "InvalidCharacterError" });
  assert.throws(() => document.createElement("12"), { name: "InvalidCharacterError" });
  assert.throws(() => document.createElement("bad name"), { name: "InvalidCharacterError" });
});

test("createElementNS retains namespace, prefix and qualified-name casing", () => {
  const document = parseHTML("");
  const html = document.createElementNS(HTML, "DIV");
  const svg = document.createElementNS(SVG, "linearGradient");
  const math = document.createElementNS(MATHML, "Mi");
  const plain = document.createElementNS(null, "Widget");
  const other = document.createElementNS("urn:sample", "sample:item");
  assert.deepEqual([html.nodeName, html.tagName, html.localName, html.namespaceURI], ["DIV", "DIV", "DIV", HTML]);
  assert.deepEqual([svg.nodeName, svg.tagName, svg.localName, svg.namespaceURI], ["linearGradient", "linearGradient", "linearGradient", SVG]);
  assert.deepEqual([math.nodeName, math.tagName, math.localName, math.namespaceURI], ["Mi", "Mi", "Mi", MATHML]);
  assert.deepEqual([plain.prefix, plain.localName, plain.namespaceURI], [null, "Widget", null]);
  plain.innerHTML = "<Child></Child>";
  assert.deepEqual([plain.firstChild.localName, plain.firstChild.namespaceURI], ["Child", null]);
  assert.deepEqual([other.prefix, other.localName, other.nodeName, other.namespaceURI], ["sample", "item", "sample:item", "urn:sample"]);
  assert.equal(svg.ownerDocument, document);
  assert.equal(svg.outerHTML, "<linearGradient></linearGradient>");
});

test("created elements retain own tag descriptors and their interface prototypes", () => {
  const document = parseHTML("<div><svg viewBox='0 0 1 1'></svg><template></template></div>");
  const [html, svg, template] = [document.createElement("div"), document.documentElement.childNodes[0], document.documentElement.childNodes[1]];
  for (const element of [html, svg, template]) {
    const tagName = Object.getOwnPropertyDescriptor(element, "tagName");
    const localName = Object.getOwnPropertyDescriptor(element, "localName");
    const namespaceURI = Object.getOwnPropertyDescriptor(element, "_namespaceURI");
    const prefix = Object.getOwnPropertyDescriptor(element, "_prefix");
    assert.deepEqual([tagName.writable, tagName.enumerable, tagName.configurable], [false, true, false]);
    assert.deepEqual([localName.writable, localName.enumerable, localName.configurable], [false, true, false]);
    assert.deepEqual([namespaceURI.writable, namespaceURI.enumerable, namespaceURI.configurable], [false, false, false]);
    assert.deepEqual([prefix.writable, prefix.enumerable, prefix.configurable], [false, false, false]);
  }
  assert.equal(html instanceof document.defaultView.HTMLElement, true);
  assert.equal(svg instanceof document.defaultView.SVGElement, true);
  assert.equal(template instanceof document.defaultView.HTMLTemplateElement, true);
});

test("createElementNS validates qualified names and namespace restrictions", () => {
  const document = parseHTML("");
  assert.throws(() => document.createElementNS(SVG), TypeError);
  assert.throws(() => document.createElementNS(SVG, "a:b:c"), { name: "InvalidCharacterError" });
  assert.throws(() => document.createElementNS(null, "x:item"), { name: "NamespaceError" });
  assert.throws(() => document.createElementNS("urn:sample", "xml:item"), { name: "NamespaceError" });
  assert.throws(() => document.createElementNS(HTML, "xmlns"), { name: "NamespaceError" });
  assert.throws(() => document.createElementNS("urn:sample", "bad name"), { name: "InvalidCharacterError" });
});

test("createTextNode and createComment use literal data and preserve owner document", () => {
  const document = parseHTML("");
  const text = document.createTextNode("&amp;");
  const comment = document.createComment(12);
  assert.deepEqual([text.nodeType, text.nodeName, text.data, text.nodeValue, text.textContent, text.length], [3, "#text", "&amp;", "&amp;", "&amp;", 5]);
  assert.deepEqual([comment.nodeType, comment.nodeName, comment.data, comment.nodeValue, comment.textContent, comment.length], [8, "#comment", "12", "12", "12", 2]);
  assert.equal(text.ownerDocument, document);
  assert.equal(comment.ownerDocument, document);
  assert.equal(text.parentNode, null);
  assert.equal(comment.parentNode, null);
  assert.equal(text.isConnected, false);
  assert.equal(comment.isConnected, false);
  assert.equal(text.getRootNode(), text);
  assert.equal(comment.getRootNode(), comment);
  assert.equal(serializeHTML(text), "&amp;amp;");
  assert.equal(serializeHTML(comment), "<!--12-->");
  text.textContent = "λ";
  comment.nodeValue = "updated";
  assert.equal(text.data, "λ");
  assert.equal(comment.textContent, "updated");
  assert.throws(() => document.createTextNode(), TypeError);
  assert.equal(document.createTextNode(null).data, "null");
  assert.equal(document.createComment(null).data, "null");
});

test("createAttribute returns an independent document-owned logical Attr", () => {
  const document = parseHTML("");
  const attribute = document.createAttribute("DATA-Value");
  assert.deepEqual([attribute.nodeType, attribute.nodeName, attribute.name, attribute.localName, attribute.prefix], [2, "data-value", "data-value", "data-value", null]);
  assert.equal(attribute.ownerDocument, document);
  assert.equal(attribute.ownerElement, null);
  assert.equal(attribute.value, "");
  attribute.value = "&amp;";
  assert.equal(attribute.nodeValue, "&amp;");
  assert.equal(attribute.textContent, "&amp;");
  attribute.textContent = "λ";
  assert.equal(attribute.value, "λ");
  assert.throws(() => document.createAttribute(), TypeError);
  assert.throws(() => document.createAttribute("bad name"), { name: "InvalidCharacterError" });
  assert.equal(document.createAttribute(null).name, "null");
  const qualifiedAttribute = document.createAttribute("XML:Lang");
  assert.deepEqual([qualifiedAttribute.name, qualifiedAttribute.localName, qualifiedAttribute.prefix], ["xml:lang", "xml:lang", null]);
  assert.equal(document.createElementNS("", "plain").namespaceURI, null);
});

test("parsed and created nodes share namespace, ownership, attributes and serialization behavior", () => {
  const document = parseHTML("<svg><linearGradient viewBox='0'></linearGradient></svg><math><Mi></Mi></math>");
  const [svg, math] = document.childNodes;
  assert.equal(svg.namespaceURI, SVG);
  assert.equal(svg.firstChild.namespaceURI, SVG);
  assert.equal(svg.firstChild.localName, "linearGradient");
  assert.equal(svg.firstChild.attributes.getNamedItem("viewBox").value, "0");
  assert.equal(math.namespaceURI, MATHML);
  assert.equal(math.firstChild.namespaceURI, MATHML);
  const created = document.createElementNS(SVG, "g");
  created.innerHTML = "<path d='M0'></path>";
  assert.equal(created.firstChild.namespaceURI, SVG);
  assert.equal(created.firstChild.ownerDocument, document);
  assert.equal(created.outerHTML, '<g><path d="M0"></path></g>');
});
