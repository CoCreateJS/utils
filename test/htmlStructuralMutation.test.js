import test from "node:test";
import assert from "node:assert/strict";
import { HTMLScanner } from "../src/modules/html/html-scanner.js";
import { NODE_TYPES, parseHTML } from "../src/modules/html/html-parser.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

function relations(parent) {
  return parent.childNodes.map((node, index) => ({
    node,
    parent: node.parentNode,
    previous: node.previousSibling,
    next: node.nextSibling,
    previousElement: node.previousElementSibling,
    nextElement: node.nextElementSibling,
    index
  }));
}

test("core child methods return native values and maintain sibling relationships", () => {
  const document = parseHTML("");
  const parent = document.createElement("main");
  const a = document.createElement("a");
  const b = document.createElement("b");
  const c = document.createTextNode("c");
  assert.equal(parent.appendChild(a), a);
  assert.equal(parent.appendChild(c), c);
  assert.equal(parent.insertBefore(b, c), b);
  assert.equal(parent.firstChild, a);
  assert.equal(parent.lastChild, c);
  assert.equal(a.nextSibling, b);
  assert.equal(b.nextSibling, c);
  assert.equal(c.previousSibling, b);
  assert.equal(a.nextElementSibling, b);
  assert.equal(b.previousElementSibling, a);
  assert.equal(parent.childElementCount, 2);
  assert.equal(parent.removeChild(b), b);
  assert.equal(b.parentNode, null);
  assert.equal(parent.replaceChild(b, c), c);
  assert.equal(parent.lastChild, b);
  assert.equal(c.parentNode, null);
});

test("same-parent moves, cross-parent moves and references preserve identity", () => {
  const document = parseHTML("");
  const left = document.createElement("left");
  const right = document.createElement("right");
  const a = document.createElement("a");
  const b = document.createElement("b");
  const c = document.createElement("c");
  left.append(a, b, c);
  assert.equal(left.insertBefore(c, a), c);
  assert.deepEqual(left.childNodes, [c, a, b]);
  right.appendChild(a);
  assert.deepEqual(left.childNodes, [c, b]);
  assert.deepEqual(right.childNodes, [a]);
  assert.equal(a.parentNode, right);
  assert.equal(a.ownerDocument, document);
  assert.equal(a.previousSibling, null);
  assert.equal(a.nextSibling, null);
  assert.equal(a.isConnected, false);
  const beforeNoop = relations(right);
  assert.equal(right.insertBefore(a, a), a);
  assert.deepEqual(relations(right), beforeNoop);
});

test("append, prepend and replaceChildren batch mixed nodes and literal strings", () => {
  const document = parseHTML("");
  const parent = document.createElement("main");
  const a = document.createElement("a");
  const b = document.createElement("b");
  parent.append(a, "<i>literal</i>", b);
  assert.deepEqual(parent.childNodes.map(node => node.nodeType), [1, 3, 1]);
  assert.equal(parent.childNodes[1].data, "<i>literal</i>");
  parent.prepend("first", a);
  assert.deepEqual(parent.childNodes.map(node => node.nodeType), [3, 1, 3, 1]);
  assert.equal(parent.textContent, "first<i>literal</i>");
  parent.replaceChildren(b, "tail", b);
  assert.deepEqual(parent.childNodes.map(node => node.nodeType), [3, 1]);
  assert.equal(parent.lastChild, b);
  assert.equal(parent.textContent, "tail");
  assert.equal(serializeHTML(parent), "<main>tail<b></b></main>");
  parent.replaceChildren();
  assert.equal(parent.childNodes.length, 0);
});

test("before, after and remove support moves, strings, self references and detached no-ops", () => {
  const document = parseHTML("");
  const parent = document.createElement("main");
  const a = document.createElement("a");
  const b = document.createElement("b");
  const c = document.createElement("c");
  parent.append(a, b, c);
  b.before("before", c, b);
  assert.deepEqual(parent.childNodes.map(node => node.nodeType === 3 ? node.data : node.localName), ["a", "before", "c", "b"]);
  a.after(b, "after");
  assert.deepEqual(parent.childNodes.map(node => node.nodeType === 3 ? node.data : node.localName), ["a", "b", "after", "before", "c"]);
  c.before(c);
  assert.equal(parent.lastChild, c);
  c.remove();
  assert.equal(c.parentNode, null);
  const detached = document.createElement("i");
  detached.before("ignored");
  detached.after(a);
  detached.remove();
  assert.equal(a.parentNode, parent);
});

test("invalid references, cycles, node types and document structures fail atomically", () => {
  const document = parseHTML("<!doctype html><main><section><b></b></section></main>");
  const root = document.documentElement;
  const section = root.firstChild;
  const child = section.firstChild;
  assert.throws(() => root.insertBefore(child, document.createElement("x")), { name: "NotFoundError" });
  assert.throws(() => section.appendChild(root), { name: "HierarchyRequestError" });
  assert.throws(() => root.appendChild(root), { name: "HierarchyRequestError" });
  assert.throws(() => root.appendChild(document.createAttribute("id")), { name: "HierarchyRequestError" });
  assert.throws(() => document.appendChild(document.createTextNode("x")), { name: "HierarchyRequestError" });
  assert.throws(() => document.appendChild(document.createElement("extra")), { name: "HierarchyRequestError" });
  const documentComment = document.appendChild(document.createComment("<"));
  assert.equal(documentComment.parentNode, document);
  assert.deepEqual(document.childNodes, [document.childNodes[0], root, documentComment]);
  assert.equal(child.parentNode, section);
  assert.throws(() => root.removeChild(child), { name: "NotFoundError" });
  assert.throws(() => root.replaceChild(child, document.createElement("missing")), { name: "NotFoundError" });
  assert.throws(() => root.appendChild(), TypeError);
  assert.throws(() => root.insertBefore(child), TypeError);
});

test("document hierarchy rejects duplicate roots and misplaced doctypes without mutation", () => {
  const document = parseHTML("<!doctype html><main></main>");
  const root = document.documentElement;
  const otherDocument = parseHTML("<aside></aside>");
  const other = otherDocument.documentElement;
  const before = document.childNodes.slice();
  assert.throws(() => document.appendChild(other), { name: "HierarchyRequestError" });
  assert.equal(other.parentNode, otherDocument);
  assert.deepEqual(document.childNodes, before);
  const doctype = document.childNodes[0];
  assert.throws(() => document.appendChild(doctype), { name: "HierarchyRequestError" });
  assert.equal(doctype.parentNode, document);
  root.remove();
  document.appendChild(other);
  assert.equal(document.documentElement, other);
});

test("cross-document insertion transfers subtree and Attr ownership while preserving identity", () => {
  const first = parseHTML("");
  const second = parseHTML("");
  const root = first.createElement("main");
  const child = first.createElement("p");
  child.setAttribute("title", "logical & value");
  root.appendChild(child);
  first.appendChild(root);
  const attr = child.attributes.getNamedItem("title");
  const collection = child.attributes;
  assert.equal(attr.ownerDocument, first);
  second.appendChild(root);
  assert.equal(root.ownerDocument, second);
  assert.equal(child.ownerDocument, second);
  assert.equal(attr.ownerDocument, second);
  assert.equal(child.attributes, collection);
  assert.equal(attr.ownerElement, child);
  assert.equal(first.documentElement, null);
  assert.equal(root.isConnected, true);
  root.remove();
  assert.equal(root.isConnected, false);
  assert.equal(root.getRootNode(), root);
  assert.equal(child.parentNode, root);
});

test("scanner selection and serialization observe completed structural mutations immediately", () => {
  const scanner = new HTMLScanner("<main></main>");
  const parent = scanner.document.documentElement;
  const created = scanner.document.createElement("section");
  created.setAttribute("data-live", "yes");
  parent.append(created);
  assert.deepEqual(scanner.querySelectorAll({ tags: ["section"] }), [created]);
  assert.equal(scanner.toString(), '<main><section data-live="yes"></section></main>');
  created.remove();
  assert.deepEqual(scanner.querySelectorAll({ tags: ["section"] }), []);
});

test("child collection snapshots are cached, immutable, and stable across append invalidation", () => {
  const document = parseHTML("<main><p></p></main>");
  const parent = document.documentElement;
  const originalChildNodes = parent.childNodes;
  const originalChildren = parent.children;

  assert.equal(parent.childNodes, originalChildNodes);
  assert.equal(parent.children, originalChildren);
  assert.ok(Object.isFrozen(originalChildNodes));
  assert.ok(Object.isFrozen(originalChildren));

  const text = document.createTextNode("tail");
  parent.appendChild(text);
  assert.notEqual(parent.childNodes, originalChildNodes);
  assert.equal(parent.children, originalChildren, "text insertion does not change the element-only snapshot");
  assert.deepEqual(originalChildNodes.map(node => node.nodeName), ["P"]);
  assert.deepEqual(parent.childNodes.map(node => node.nodeName), ["P", "#text"]);
  assert.throws(() => originalChildNodes.push(text), TypeError);

  const inserted = document.createElement("aside");
  parent.appendChild(inserted);
  const currentChildNodes = parent.childNodes;
  const currentChildren = parent.children;
  assert.notEqual(currentChildNodes, originalChildNodes);
  assert.notEqual(currentChildren, originalChildren);
  assert.equal(parent.childNodes, currentChildNodes);
  assert.equal(parent.children, currentChildren);
  assert.deepEqual(originalChildren.map(node => node.localName), ["p"]);
  assert.deepEqual(currentChildren.map(node => node.localName), ["p", "aside"]);
});

test("detached append preserves mixed sibling links and snapshot invalidation", () => {
  const document = parseHTML("");
  const parent = document.createElement("main");
  const initial = parent.childNodes;
  const nodes = [
    document.createElement("a"),
    document.createTextNode("text"),
    document.createComment("comment"),
    document.createElement("b"),
    document.createTextNode("tail")
  ];

  for (const node of nodes) parent.appendChild(node);
  const current = parent.childNodes;
  assert.notEqual(current, initial);
  assert.equal(parent.childNodes, current);
  assert.deepEqual(current, nodes);
  assert.equal(parent.firstChild, nodes[0]);
  assert.equal(parent.lastChild, nodes.at(-1));
  assert.equal(parent.firstElementChild, nodes[0]);
  assert.equal(parent.lastElementChild, nodes[3]);
  assert.equal(parent.childElementCount, 2);

  for (let index = 0; index < nodes.length; index++) {
    assert.equal(nodes[index].parentNode, parent);
    assert.equal(nodes[index].previousSibling, nodes[index - 1] ?? null);
    assert.equal(nodes[index].nextSibling, nodes[index + 1] ?? null);
  }
  assert.equal(nodes[0].previousElementSibling, null);
  assert.equal(nodes[0].nextElementSibling, nodes[3]);
  assert.equal(nodes[3].previousElementSibling, nodes[0]);
  assert.equal(nodes[3].nextElementSibling, null);
  assert.equal(serializeHTML(parent), "<main><a></a>text<!--comment--><b></b>tail</main>");
});

test("fragment and template snapshots stay stable while detached content is populated", () => {
  const document = parseHTML("<main><template></template></main>");
  const parent = document.documentElement;
  const template = parent.firstElementChild;
  const fragment = document.createDocumentFragment();
  const oldFragmentSnapshot = fragment.childNodes;
  const fragmentElement = document.createElement("i");
  fragment.appendChild(fragmentElement);
  assert.deepEqual(oldFragmentSnapshot, []);
  assert.deepEqual(fragment.childNodes, [fragmentElement]);

  const oldTemplateSnapshot = template.content.childNodes;
  const templateText = document.createTextNode("content");
  template.content.appendChild(templateText);
  assert.deepEqual(oldTemplateSnapshot, []);
  assert.deepEqual(template.content.childNodes, [templateText]);

  parent.appendChild(fragment);
  assert.deepEqual(fragment.childNodes, []);
  assert.equal(fragmentElement.parentNode, parent);
  assert.equal(fragmentElement.ownerDocument, document);
  assert.equal(template.content.firstChild, templateText);
  assert.equal(serializeHTML(parent), "<main><template>content</template><i></i></main>");
});

test("general structural mutations invalidate current snapshots without changing retained snapshots", () => {
  const document = parseHTML("<main><a></a><b></b></main>");
  const parent = document.documentElement;
  const retained = parent.childNodes;
  const retainedElements = parent.children;
  const c = document.createElement("c");
  parent.insertBefore(c, parent.lastChild);
  assert.deepEqual(retained.map(node => node.localName), ["a", "b"]);
  assert.deepEqual(parent.children.map(node => node.localName), ["a", "c", "b"]);

  const afterInsert = parent.childNodes;
  parent.removeChild(c);
  assert.deepEqual(afterInsert.map(node => node.localName), ["a", "c", "b"]);
  assert.deepEqual(parent.childNodes.map(node => node.localName), ["a", "b"]);
  assert.deepEqual(retainedElements.map(node => node.localName), ["a", "b"]);
  assert.equal(c.parentNode, null);
});

test("cloneNode copies supported nodes iteratively with independent identity and source metadata", () => {
  const document = parseHTML('<!doctype html><svg><g viewBox="0"><text>A &amp; B</text><!--note--></g></svg>');
  const source = document.documentElement;
  const shallow = source.cloneNode();
  const deep = source.cloneNode(true);
  assert.notEqual(shallow, source);
  assert.equal(shallow.childNodes.length, 0);
  assert.equal(shallow.getAttribute("missing"), null);
  assert.equal(deep.ownerDocument, document);
  assert.notEqual(deep.firstChild, source.firstChild);
  assert.notEqual(deep.firstChild.attributes.getNamedItem("viewBox"), source.firstChild.attributes.getNamedItem("viewBox"));
  assert.equal(deep.outerHTML, source.outerHTML);
  deep.firstChild.setAttribute("viewBox", "changed");
  deep.firstChild.firstChild.firstChild.data = "changed";
  assert.equal(source.firstChild.getAttribute("viewBox"), "0");
  assert.equal(source.textContent, "A & B");
  assert.equal(deep.firstChild.namespaceURI, "http://www.w3.org/2000/svg");
  const text = document.createTextNode("&amp;");
  const comment = document.createComment("note");
  assert.equal(text.cloneNode().data, "&amp;");
  assert.equal(comment.cloneNode().data, "note");
  assert.equal(document.childNodes[0].cloneNode().name, "html");
  const documentClone = document.cloneNode(true);
  assert.equal(documentClone.documentElement.outerHTML, source.outerHTML);
  assert.notEqual(documentClone.documentElement, source);
  assert.equal(documentClone.documentElement.ownerDocument, documentClone);
});

test("deep cloning and mutation remain iterative on deeply nested trees", () => {
  const depth = 3000;
  const source = parseHTML(`${"<n>".repeat(depth)}x${"</n>".repeat(depth)}`).documentElement;
  const clone = source.cloneNode(true);
  assert.equal(clone.textContent, "x");
  assert.equal(clone.outerHTML, source.outerHTML);
  assert.notEqual(clone.firstChild, source.firstChild);
});

test("importNode clones into the target document and adoptNode transfers identity", () => {
  const sourceDocument = parseHTML("<main><p title='a &amp; b'>text</p></main>");
  const targetDocument = parseHTML("");
  const source = sourceDocument.documentElement;
  const originalChild = source.firstChild;
  const imported = targetDocument.importNode(source, true);
  assert.notEqual(imported, source);
  assert.equal(imported.ownerDocument, targetDocument);
  assert.equal(imported.firstChild.ownerDocument, targetDocument);
  assert.equal(imported.firstChild.attributes.getNamedItem("title").ownerDocument, targetDocument);
  assert.equal(source.firstChild, originalChild);
  assert.equal(source.firstChild.parentNode, source);
  assert.equal(imported.outerHTML, source.outerHTML);
  const attr = source.firstChild.attributes.getNamedItem("title");
  const copiedAttr = targetDocument.importNode(attr);
  assert.notEqual(copiedAttr, attr);
  assert.equal(copiedAttr.value, "a & b");
  assert.equal(copiedAttr.ownerDocument, targetDocument);
  assert.equal(copiedAttr.ownerElement, null);
  assert.equal(attr.cloneNode().value, "a & b");
  const adoptedAttr = targetDocument.adoptNode(attr);
  assert.equal(adoptedAttr, attr);
  assert.equal(attr.ownerElement, null);
  assert.equal(attr.ownerDocument, targetDocument);
  assert.equal(source.firstChild.hasAttribute("title"), false);
  const adopted = targetDocument.adoptNode(source);
  assert.equal(adopted, source);
  assert.equal(source.parentNode, null);
  assert.equal(source.ownerDocument, targetDocument);
  assert.equal(source.firstChild.ownerDocument, targetDocument);
  assert.throws(() => targetDocument.importNode(targetDocument, true), { name: "NotSupportedError" });
  assert.throws(() => targetDocument.adoptNode(targetDocument), { name: "NotSupportedError" });
});

test("adoption and import preserve namespace metadata and deep ownership", () => {
  const sourceDocument = parseHTML("");
  const targetDocument = parseHTML("");
  const svg = sourceDocument.createElementNS("http://www.w3.org/2000/svg", "svg:g");
  const child = sourceDocument.createElementNS("http://www.w3.org/2000/svg", "path");
  svg.appendChild(child);
  const imported = targetDocument.importNode(svg, true);
  assert.equal(imported.prefix, "svg");
  assert.equal(imported.namespaceURI, "http://www.w3.org/2000/svg");
  assert.equal(imported.firstChild.namespaceURI, "http://www.w3.org/2000/svg");
  targetDocument.adoptNode(svg);
  assert.equal(svg.ownerDocument, targetDocument);
  assert.equal(child.ownerDocument, targetDocument);
});
