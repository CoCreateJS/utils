import assert from "node:assert/strict";
import test from "node:test";
import { getAttributes } from "../src/modules/dom/attributes.js";
import { getData } from "../src/modules/dom/getData.js";
import { queryElements } from "../src/modules/dom/queryElements.js";
import { getInternalAttributes, parseHTML } from "../src/modules/html/html-parser.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";
import { getValueAttribute, transformValue, transformValueAsync } from "../src/modules/valueHandler.js";

test("exposes a stable live NamedNodeMap with stable Attr identity", () => {
  const document = parseHTML('<p id="first" title="before"></p>');
  const element = document.documentElement;
  const attributes = element.attributes;
  assert.equal(element.attributes, attributes);
  assert.equal(attributes.length, 2);
  assert.equal(attributes[0], attributes.item(0));
  assert.equal(attributes[0], attributes.getNamedItem("id"));
  assert.equal(attributes[0].name, "id");
  assert.equal(attributes[0].nodeName, "id");
  assert.equal(attributes[0].nodeType, 2);
  assert.equal(attributes[0].ownerElement, element);
  assert.equal(attributes[0].ownerDocument, document);
  assert.equal(attributes.item(-1), null);
  assert.equal(attributes.item(2), null);
  assert.equal(attributes.getNamedItem("missing"), null);
  assert.equal(attributes.set, undefined);
  assert.deepEqual([...attributes].map(attribute => [attribute.name, attribute.value]), [
    ["id", "first"], ["title", "before"]
  ]);

  const title = attributes.getNamedItem("title");
  element.setAttribute("title", "after");
  assert.equal(attributes.getNamedItem("title"), title);
  assert.equal(title.value, "after");
  assert.equal(attributes[1], title);

  element.setAttribute("data-new", "added");
  assert.equal(attributes.length, 3);
  assert.equal(attributes[2].name, "data-new");
  const removed = attributes.getNamedItem("title");
  element.removeAttribute("title");
  assert.equal(attributes.length, 2);
  assert.equal(attributes.getNamedItem("title"), null);
  assert.equal(removed.ownerElement, null);
  assert.equal(removed.ownerDocument, document);
  assert.equal(removed.value, "after");
  removed.value = "detached update";
  assert.equal(removed.nodeValue, "detached update");
  assert.equal(element.hasAttribute("title"), false);
  assert.equal(serializeHTML(element), '<p id="first" data-new="added"></p>');
});

test("Attr value and nodeValue setters update the authoritative store and serialization", () => {
  const element = parseHTML('<p title="before"></p>').documentElement;
  const attribute = element.attributes.getNamedItem("title");
  attribute.value = "after & value";
  assert.equal(element.getAttribute("TITLE"), "after & value");
  assert.equal(attribute.nodeValue, "after & value");
  attribute.nodeValue = "final";
  assert.equal(attribute.value, "final");
  assert.equal(serializeHTML(element), '<p title="final"></p>');
});

test("empty and live collections preserve attribute order and HTML/foreign casing", () => {
  const document = parseHTML('<div></div><svg viewBox="0 0 1 1" preserveAspectRatio="xMidYMid"></svg>');
  const [html, svg] = document.children;
  const empty = html.attributes;
  assert.equal(empty.length, 0);
  assert.equal(empty.item(0), null);
  html.setAttribute("CLASS", "one");
  html.setAttribute("data-x", "two");
  assert.deepEqual([...empty].map(attribute => attribute.name), ["class", "data-x"]);
  html.setAttribute("class", "updated");
  assert.deepEqual([...empty].map(attribute => attribute.name), ["class", "data-x"]);

  assert.equal(svg.attributes.getNamedItem("viewBox").value, "0 0 1 1");
  assert.equal(svg.attributes.getNamedItem("viewbox"), null);
  svg.setAttribute("dataFoo", "kept");
  assert.equal(svg.attributes.item(2).name, "dataFoo");
  assert.equal(serializeHTML(svg), '<svg viewBox="0 0 1 1" preserveAspectRatio="xMidYMid" dataFoo="kept"></svg>');
});

test("attribute-free elements retain isolated internal maps when the helper is requested", () => {
  const document = parseHTML("<div></div><span></span>");
  const [div, span] = document.childNodes;
  assert.equal(getInternalAttributes(document), undefined);
  const attributes = getInternalAttributes(div);
  assert.ok(attributes instanceof Map);
  assert.equal(getInternalAttributes(div), attributes);
  attributes.set("data-internal", "one");
  assert.equal(div.getAttribute("data-internal"), "one");
  assert.equal(span.getAttribute("data-internal"), null);
  assert.equal(getInternalAttributes(span).size, 0);
  assert.equal(serializeHTML(div), '<div data-internal="one"></div>');
});

test("exposes decoded logical Attr values while serialization preserves source spelling", () => {
  const element = parseHTML('<p title="&amp;">source &amp;</p>').documentElement;
  const attribute = element.attributes.getNamedItem("title");
  assert.equal(attribute.value, "&");
  assert.equal(element.getAttribute("title"), "&");
  assert.equal(element.getAttributes().title, "&");
  assert.equal(serializeHTML(element), '<p title="&amp;">source &amp;</p>');
  attribute.value = "&amp;";
  assert.equal(serializeHTML(element), '<p title="&amp;amp;">source &amp;</p>');
  element.removeAttribute("title");
  assert.equal(attribute.ownerElement, null);
  assert.equal(attribute.value, "&amp;");
});

test("shared value utilities consume persistent elements through the native attribute surface", async () => {
  const element = parseHTML('<p value-replace="NAME" value-replacement="set" set-value-replace="NAME" set-value-replacement="setter" value-evaluate="false"></p>').documentElement;
  assert.equal(getValueAttribute(element, "replace", "value", true), "NAME");
  assert.equal(transformValue(element, "NAME"), "set");
  assert.equal(await transformValueAsync(element, "NAME", "set-value"), "setter");
});

test("queryElements, getData, and getAttributes consume persistent Attr records", async () => {
  const element = parseHTML('<div state-query="$this" api.name="Frankie" id="target"></div>').documentElement;
  assert.deepEqual(queryElements({ element, prefix: "state-" }), [element]);
  assert.deepEqual(await getData({ elements: [element], prefix: "api" }), { name: "Frankie" });

  const previousWindow = globalThis.window;
  globalThis.window = { CoCreateConfig: { attributes: { id: "identifier", "api.name": "name" } } };
  try {
    assert.deepEqual(getAttributes(element), { identifier: "target", name: "Frankie" });
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
