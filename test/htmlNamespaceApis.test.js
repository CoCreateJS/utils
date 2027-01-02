import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseHTML } from "../src/modules/html/html-parser.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";
const XML = "http://www.w3.org/XML/1998/namespace";
const XMLNS = "http://www.w3.org/2000/xmlns/";
const XLINK = "http://www.w3.org/1999/xlink";
const CHROME = process.env.CHROME_BIN || "/home/ubuntu/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome";

function errorName(run) {
  try { run(); return null; } catch (error) { return error.name; }
}

test("createAttributeNS exposes detached Attr metadata and native namespace validation", () => {
  const document = parseHTML("");
  const attribute = document.createAttributeNS("urn:sample", "p:label");
  assert.deepEqual([
    attribute.nodeType, attribute.nodeName, attribute.name, attribute.localName, attribute.prefix,
    attribute.namespaceURI, attribute.value, attribute.nodeValue, attribute.ownerDocument,
    attribute.ownerElement, attribute.parentNode, attribute instanceof document.defaultView.Attr
  ], [2, "p:label", "p:label", "label", "p", "urn:sample", "", "", document, null, null, true]);
  attribute.value = "&alpha;";
  assert.equal(attribute.textContent, "&alpha;");

  assert.equal(document.createAttributeNS("", "name").namespaceURI, null);
  assert.deepEqual([document.createAttributeNS("urn:sample", "a:b:c").prefix, document.createAttributeNS("urn:sample", "a:b:c").localName], ["a", "b:c"]);
  assert.equal(document.createAttributeNS("urn:sample", "1label").name, "1label");
  assert.deepEqual([
    errorName(() => document.createAttributeNS(null, "p:label")),
    errorName(() => document.createAttributeNS("urn:sample", "xml:lang")),
    errorName(() => document.createAttributeNS("urn:sample", "xmlns")),
    errorName(() => document.createAttributeNS(XMLNS, "p:label")),
    errorName(() => document.createAttributeNS("urn:sample", ":label")),
    errorName(() => document.createAttributeNS("urn:sample", "label:")),
    errorName(() => document.createAttributeNS("urn:sample", "bad name")),
    errorName(() => document.createAttributeNS(XML, "xml:lang")),
    errorName(() => document.createAttributeNS(XMLNS, "xmlns")),
    errorName(() => document.createAttributeNS(XMLNS, "xmlns:xlink"))
  ], ["NamespaceError", "NamespaceError", "NamespaceError", "NamespaceError", "InvalidCharacterError", "InvalidCharacterError", "InvalidCharacterError", null, null, null]);
  assert.throws(() => document.createAttributeNS("urn:sample"), TypeError);
  assert.throws(() => document.createAttributeNS(Symbol("namespace"), "name"), TypeError);
  assert.throws(() => document.createAttributeNS(null, Symbol("name")), TypeError);
  assert.equal(document.createAttributeNS(null, 17).name, "17");
});

test("namespace-aware value operations coexist with ordinary qualified-name operations", () => {
  const document = parseHTML("");
  const element = document.createElementNS("urn:element", "item");
  element.setAttributeNS("urn:first", "p:key", "first");
  element.setAttribute("title", "middle");
  element.setAttributeNS("urn:second", "p:key", "second");
  const first = element.getAttributeNodeNS("urn:first", "key");
  const second = element.attributes.getNamedItemNS("urn:second", "key");
  assert.equal(element.attributes.length, 3);
  assert.equal(element.attributes[0], first);
  assert.equal(element.attributes.getNamedItem("p:key"), first);
  assert.equal(element.getAttributeNS("urn:first", "key"), "first");
  assert.equal(element.getAttributeNS("urn:second", "key"), "second");
  assert.equal(element.getAttributeNS("", "key"), null);

  element.setAttributeNS("urn:first", "q:key", "updated");
  assert.equal(element.getAttributeNodeNS("urn:first", "key"), first);
  assert.deepEqual([first.name, first.prefix, first.localName, first.value], ["q:key", "q", "key", "updated"]);
  element.setAttribute("p:key", "ordinary update");
  assert.equal(element.getAttributeNodeNS("urn:second", "key"), second);
  assert.equal(element.getAttributeNS("urn:first", "key"), "ordinary update");
  assert.equal(element.getAttributeNS("urn:second", "key"), "second");
  assert.equal(element.getAttribute("p:key"), "ordinary update");
  assert.equal(element.attributes.getNamedItem("p:key"), first);
  assert.deepEqual([...element.attributes].map(attribute => attribute.name), ["p:key", "title", "p:key"]);

  element.setAttributeNS("urn:first", "p:Case", "upper");
  assert.equal(element.getAttributeNS("urn:first", "Case"), "upper");
  assert.equal(element.getAttributeNS("urn:first", "case"), null);
  element.setAttributeNS(null, "literal", "&alpha; &#65; ≂̸");
  assert.equal(element.getAttributeNS(null, "literal"), "&alpha; &#65; ≂̸");
  assert.equal(element.hasAttributeNS("", "literal"), true);
  element.removeAttributeNS(null, "literal");
  assert.equal(element.hasAttributeNS(null, "literal"), false);
  assert.equal(element.getAttributeNS(null, "literal"), null);
  assert.equal(element.getAttributeNS("urn:missing", "key"), null);
  assert.equal(element.hasAttributeNS("urn:missing", "key"), false);
  assert.throws(() => element.setAttributeNS(null, "p:invalid", "x"), { name: "NamespaceError" });
  assert.throws(() => element.getAttributeNS(null), TypeError);
  assert.throws(() => element.getAttributeNS("urn:missing", Symbol("local")), TypeError);
  assert.throws(() => element.setAttributeNS(null, "literal", Symbol("value")), TypeError);
  assert.equal(element.hasAttributeNS(null, "literal"), false);
});

test("namespace-aware Attr and NamedNodeMap insertion preserve identity, ownership, and order", () => {
  const document = parseHTML("");
  const owner = document.createElement("div");
  const collection = owner.attributes;
  const first = document.createAttributeNS("urn:a", "p:id");
  first.value = "&alpha;";
  assert.equal(owner.setAttributeNodeNS(first), null);
  assert.equal(owner.setAttributeNodeNS(first), null);
  assert.equal(collection, owner.attributes);
  assert.equal(collection.getNamedItemNS("urn:a", "id"), first);
  assert.equal(first.ownerElement, owner);
  assert.equal(first.ownerDocument, document);

  owner.setAttributeNS("urn:b", "p:id", "second");
  owner.setAttribute("title", "middle");
  const second = owner.getAttributeNodeNS("urn:b", "id");
  const replacement = document.createAttributeNS("urn:a", "q:id");
  replacement.value = "replacement";
  const replaced = collection.setNamedItemNS(replacement);
  assert.equal(replaced, first);
  assert.equal(replaced.ownerElement, null);
  assert.equal(replaced.ownerDocument, document);
  assert.equal(replaced.value, "&alpha;");
  assert.equal(replacement.ownerElement, owner);
  assert.equal(owner.getAttributeNodeNS("urn:a", "id"), replacement);
  assert.equal(owner.getAttributeNodeNS("urn:b", "id"), second);
  assert.deepEqual([...collection].map(attribute => attribute.name), ["q:id", "p:id", "title"]);

  const other = document.createElement("span");
  assert.throws(() => other.setAttributeNodeNS(second), { name: "InUseAttributeError" });
  const removed = collection.removeNamedItemNS("urn:b", "id");
  assert.equal(removed, second);
  assert.equal(removed.ownerElement, null);
  assert.equal(removed.value, "second");
  assert.equal(collection.setNamedItemNS(removed), null);
  assert.deepEqual([...collection].map(attribute => attribute.name), ["q:id", "title", "p:id"]);
  assert.equal(removed.ownerElement, owner);
  assert.equal(collection.removeNamedItemNS("urn:b", "id"), removed);
  assert.throws(() => collection.removeNamedItemNS("urn:b", "id"), { name: "NotFoundError" });
  assert.throws(() => collection.setNamedItemNS({ name: "nope" }), TypeError);
  assert.throws(() => collection.getNamedItemNS(null), TypeError);

  const foreignDocument = parseHTML("");
  const importedAttribute = foreignDocument.createAttributeNS(XLINK, "xlink:href");
  importedAttribute.value = "#shape";
  owner.attributes.setNamedItemNS(importedAttribute);
  assert.equal(importedAttribute.ownerElement, owner);
  assert.equal(importedAttribute.ownerDocument, document);
  const adopted = foreignDocument.adoptNode(importedAttribute);
  assert.equal(adopted, importedAttribute);
  assert.equal(adopted.ownerElement, null);
  assert.equal(adopted.ownerDocument, foreignDocument);
  assert.equal(owner.hasAttributeNS(XLINK, "href"), false);
});

test("getElementsByTagNameNS matches exact namespaces and local names in snapshot order", () => {
  const document = parseHTML("<main><svg><linearGradient><circle></circle></linearGradient></svg><math><mi></mi></math><template></template></main>");
  const root = document.documentElement;
  const template = root.lastElementChild;
  template.content.appendChild(document.createElementNS("urn:inside", "x:item"));
  const custom = document.createElementNS("urn:custom", "c:item");
  root.appendChild(custom);
  const namespaceItems = root.getElementsByTagNameNS("*", "item");
  assert.deepEqual(namespaceItems.map(element => element.nodeName), ["c:item"]);
  assert.deepEqual(document.getElementsByTagNameNS(SVG, "*").map(element => element.localName), ["svg", "linearGradient", "circle"]);
  assert.deepEqual(document.getElementsByTagNameNS("*", "mi").map(element => element.namespaceURI), [MATHML]);
  assert.deepEqual(document.getElementsByTagNameNS(null, "linearGradient"), []);
  assert.deepEqual(document.getElementsByTagNameNS("", "linearGradient"), []);
  assert.deepEqual(document.getElementsByTagNameNS(null, "*"), []);
  const nullNamespace = document.createElementNS(null, "plain");
  root.appendChild(nullNamespace);
  assert.deepEqual(document.getElementsByTagNameNS(null, "*").map(element => element.localName), ["plain"]);
  assert.deepEqual(root.getElementsByTagNameNS("*", "main"), []);
  const before = document.getElementsByTagNameNS("urn:custom", "item");
  root.appendChild(document.createElementNS("urn:custom", "item"));
  assert.equal(before.length, 1);
  assert.equal(document.getElementsByTagNameNS("urn:custom", "item").length, 2);
  const detached = document.createElementNS("urn:custom", "box");
  detached.appendChild(document.createElementNS("urn:custom", "item"));
  assert.equal(detached.getElementsByTagNameNS("urn:custom", "item").length, 1);
  assert.throws(() => root.getElementsByTagNameNS(null), TypeError);
});

test("namespace attributes serialize, clone, import, and adopt with metadata intact", () => {
  const parsed = parseHTML('<svg xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="&#35;shape&amp;detail"></use></svg>');
  const parsedUse = parsed.getElementsByTagNameNS(SVG, "use")[0];
  assert.equal(parsedUse.getAttributeNS(XLINK, "href"), "#shape&detail");
  assert.equal(parsedUse.getAttributeNodeNS(XLINK, "href").value, "#shape&detail");

  const document = parseHTML("");
  const root = document.createElementNS("urn:element", "e:root");
  root.setAttributeNS("urn:a", "p:key", "A & < \"quote\"");
  root.setAttributeNS("urn:b", "p:key", "B");
  root.setAttributeNS(XML, "xml:lang", "en");
  root.setAttributeNS(XMLNS, "xmlns:xlink", XLINK);
  root.setAttributeNS(XLINK, "xlink:href", "#shape");
  assert.equal(serializeHTML(root), '<e:root p:key="A &amp; &lt; &quot;quote&quot;" p:key="B" xml:lang="en" xmlns:xlink="http://www.w3.org/1999/xlink" xlink:href="#shape"></e:root>');
  const clone = root.cloneNode(true);
  assert.equal(clone.isEqualNode(root), true);
  assert.notEqual(clone.getAttributeNodeNS("urn:a", "key"), root.getAttributeNodeNS("urn:a", "key"));
  const target = parseHTML("");
  const imported = target.importNode(root, true);
  assert.equal(imported.isEqualNode(root), true);
  assert.equal(imported.getAttributeNodeNS("urn:b", "key").ownerDocument, target);
  const moved = target.adoptNode(clone);
  assert.equal(moved, clone);
  assert.equal(moved.getAttributeNS("urn:a", "key"), 'A & < "quote"');
  assert.equal(moved.getAttributeNodeNS("urn:a", "key").ownerDocument, target);

  const template = document.createElement("template");
  template.content.appendChild(root.cloneNode(true));
  const templateClone = template.cloneNode(true);
  const nestedRoot = templateClone.content.firstElementChild;
  assert.equal(nestedRoot.getAttributeNodeNS("urn:b", "key").name, "p:key");
  assert.equal(document.getElementsByTagNameNS("urn:element", "root").length, 0);
  assert.equal(templateClone.content.getElementsByTagNameNS("urn:element", "root").length, 1);
});

test("namespace collision and validation behavior matches Chromium", { skip: !existsSync(CHROME) }, () => {
  const nativeCode = `(() => {
    const d = document.implementation.createHTMLDocument('');
    const e = d.createElementNS('urn:element', 'item');
    e.setAttributeNS('urn:first', 'p:key', 'first');
    e.setAttribute('title', 'middle');
    e.setAttributeNS('urn:second', 'p:key', 'second');
    const first = e.getAttributeNodeNS('urn:first', 'key');
    const second = e.getAttributeNodeNS('urn:second', 'key');
    e.setAttributeNS('urn:first', 'q:key', 'updated');
    e.setAttribute('p:key', 'ordinary update');
    const attr = d.createAttributeNS('urn:sample', 'a:b:c');
    const report = {
      collision: {
        stable: first === e.getAttributeNodeNS('urn:first', 'key') && second === e.getAttributeNodeNS('urn:second', 'key'),
        order: [...e.attributes].map(x => [x.name, x.namespaceURI, x.localName, x.value]),
        firstValue: e.getAttributeNS('urn:first', 'key'),
        secondValue: e.getAttributeNS('urn:second', 'key'),
        ordinaryValue: e.getAttribute('p:key')
      },
      qualifiedName: { name: attr.name, prefix: attr.prefix, localName: attr.localName },
      validation: [
        (() => { try { d.createAttributeNS(null, 'p:x'); return null } catch (x) { return x.name } })(),
        (() => { try { d.createAttributeNS('urn:x', 'xml:lang'); return null } catch (x) { return x.name } })(),
        (() => { try { d.createAttributeNS('urn:x', 'xmlns'); return null } catch (x) { return x.name } })(),
        (() => { try { d.createAttributeNS('urn:x', ':x'); return null } catch (x) { return x.name } })()
      ]
    };
    return report;
  })()`;
  const encoded = Buffer.from(nativeCode).toString("base64");
  const directory = mkdtempSync(join(tmpdir(), "dom035-native-"));
  try {
    const page = `<!doctype html><meta charset=utf-8><pre id=r></pre><script>document.querySelector('#r').textContent=JSON.stringify(eval(atob('${encoded}')))</script>`;
    const path = join(directory, "probe.html");
    writeFileSync(path, page);
    const dumped = execFileSync(CHROME, ["--headless", "--no-sandbox", "--disable-gpu", "--dump-dom", `file://${path}`], { encoding: "utf8", maxBuffer: 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    const native = JSON.parse(parseHTML(dumped).getElementById("r").textContent);

    const document = parseHTML("");
    const element = document.createElementNS("urn:element", "item");
    element.setAttributeNS("urn:first", "p:key", "first");
    element.setAttribute("title", "middle");
    element.setAttributeNS("urn:second", "p:key", "second");
    const first = element.getAttributeNodeNS("urn:first", "key");
    const second = element.getAttributeNodeNS("urn:second", "key");
    element.setAttributeNS("urn:first", "q:key", "updated");
    element.setAttribute("p:key", "ordinary update");
    const attribute = document.createAttributeNS("urn:sample", "a:b:c");
    const candidate = {
      collision: {
        stable: first === element.getAttributeNodeNS("urn:first", "key") && second === element.getAttributeNodeNS("urn:second", "key"),
        order: [...element.attributes].map(x => [x.name, x.namespaceURI, x.localName, x.value]),
        firstValue: element.getAttributeNS("urn:first", "key"),
        secondValue: element.getAttributeNS("urn:second", "key"),
        ordinaryValue: element.getAttribute("p:key")
      },
      qualifiedName: { name: attribute.name, prefix: attribute.prefix, localName: attribute.localName },
      validation: [
        errorName(() => document.createAttributeNS(null, "p:x")),
        errorName(() => document.createAttributeNS("urn:x", "xml:lang")),
        errorName(() => document.createAttributeNS("urn:x", "xmlns")),
        errorName(() => document.createAttributeNS("urn:x", ":x"))
      ]
    };
    assert.deepEqual(candidate, native);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
