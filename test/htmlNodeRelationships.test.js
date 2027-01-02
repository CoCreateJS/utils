import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "../src/modules/html/html-parser.js";

const DISCONNECTED = 1;
const PRECEDING = 2;
const FOLLOWING = 4;
const CONTAINS = 8;
const CONTAINED_BY = 16;
const IMPLEMENTATION_SPECIFIC = 32;

function direction(position) {
  return position & (PRECEDING | FOLLOWING);
}

function assertComplementary(left, right) {
  assert.notEqual(direction(left), 0);
  assert.notEqual(direction(right), 0);
  assert.notEqual(direction(left), direction(right));
}

test("contains includes self and preserves ordinary, detached, fragment, and template relationships", () => {
  const document = parseHTML("<main><section><i id='deep'></i></section><b id='sibling'></b></main>");
  const main = document.documentElement;
  const section = main.firstElementChild;
  const deep = section.firstElementChild;
  const sibling = main.lastElementChild;
  const otherDocument = parseHTML("<aside><em></em></aside>");
  const fragment = document.createDocumentFragment();
  const fragmentParent = document.createElement("article");
  const fragmentChild = document.createElement("strong");
  fragmentParent.appendChild(fragmentChild);
  fragment.appendChild(fragmentParent);
  const template = parseHTML("<template><u></u></template>").getElementsByTagName("template")[0];
  const templateChild = template.content.firstChild;
  main.setAttribute("id", "main");
  const mainId = main.attributes.getNamedItem("id");

  assert.equal(main.contains(main), true);
  assert.equal(main.contains(section), true);
  assert.equal(main.contains(deep), true);
  assert.equal(deep.contains(main), false);
  assert.equal(section.contains(sibling), false);
  assert.equal(main.contains(otherDocument.documentElement), false);
  assert.equal(main.contains(null), false);
  assert.throws(() => main.contains({}), TypeError);
  assert.equal(fragment.contains(fragment), true);
  assert.equal(fragment.contains(fragmentChild), true);
  assert.equal(fragmentChild.contains(fragment), false);
  assert.equal(template.contains(template), true);
  assert.equal(template.contains(templateChild), false);
  assert.equal(template.content.contains(templateChild), true);
  assert.equal(main.contains(mainId), false);
  assert.equal(mainId.contains(mainId), true);
  assert.equal(mainId.contains(main), false);
  assert.equal(main.contains(undefined), false);
  assert.throws(() => main.contains(), error => error instanceof TypeError && /1 argument required/.test(error.message));
});

test("connected document positions retain direction and containment flags after mutation", () => {
  const document = parseHTML("<main><section><i></i></section><b></b><u></u></main>");
  const main = document.documentElement;
  const section = main.firstElementChild;
  const deep = section.firstElementChild;
  const [bold, underline] = main.children.slice(1);

  assert.equal(main.compareDocumentPosition(main), 0);
  assert.equal(main.compareDocumentPosition(section), CONTAINED_BY | FOLLOWING);
  assert.equal(section.compareDocumentPosition(main), CONTAINS | PRECEDING);
  assert.equal(main.compareDocumentPosition(deep), CONTAINED_BY | FOLLOWING);
  assert.equal(deep.compareDocumentPosition(main), CONTAINS | PRECEDING);
  assert.equal(bold.compareDocumentPosition(underline), FOLLOWING);
  assert.equal(underline.compareDocumentPosition(bold), PRECEDING);

  main.insertBefore(underline, bold);
  assert.equal(underline.compareDocumentPosition(bold), FOLLOWING);
  assert.equal(bold.compareDocumentPosition(underline), PRECEDING);
  const removed = main.removeChild(underline);
  const disconnected = removed.compareDocumentPosition(bold);
  const reversed = bold.compareDocumentPosition(removed);
  assert.equal(disconnected & (DISCONNECTED | IMPLEMENTATION_SPECIFIC), DISCONNECTED | IMPLEMENTATION_SPECIFIC);
  assertComplementary(disconnected, reversed);
});

test("disconnected comparisons have stable complementary ordering without changing connected order", () => {
  const firstDocument = parseHTML("<main><i></i></main>");
  const secondDocument = parseHTML("<aside><b></b></aside>");
  const first = firstDocument.documentElement.firstElementChild;
  const second = secondDocument.documentElement.firstElementChild;
  const firstPosition = first.compareDocumentPosition(second);
  const reversePosition = second.compareDocumentPosition(first);
  const required = DISCONNECTED | IMPLEMENTATION_SPECIFIC;

  assert.equal(firstPosition & required, required);
  assert.equal(reversePosition & required, required);
  assertComplementary(firstPosition, reversePosition);
  assert.equal(first.compareDocumentPosition(second), firstPosition);
  assert.equal(second.compareDocumentPosition(first), reversePosition);

  const fragment = firstDocument.createDocumentFragment();
  const child = firstDocument.createElement("em");
  fragment.appendChild(child);
  const insideFragment = fragment.compareDocumentPosition(child);
  assert.equal(insideFragment, CONTAINED_BY | FOLLOWING);
  fragment.appendChild(first);
  assert.equal(first.isConnected, false);
  assert.equal(first.compareDocumentPosition(child), PRECEDING);

  const target = parseHTML("<main></main>");
  const insertedFragment = target.createDocumentFragment();
  const insertedChild = target.createElement("em");
  insertedFragment.appendChild(insertedChild);
  target.documentElement.appendChild(insertedFragment);
  assert.equal(insertedFragment.childNodes.length, 0);
  assert.equal(insertedChild.isConnected, true);
  assert.equal(target.documentElement.compareDocumentPosition(insertedChild), CONTAINED_BY | FOLLOWING);
});

test("attribute positions follow native owner, sibling, child, and same-owner rules", () => {
  const document = parseHTML("<main><div id='a' x='1' y='2'><span></span></div><div id='b' z='3'></div></main>");
  const [first, second] = document.documentElement.children;
  const child = first.firstElementChild;
  const x = first.attributes.getNamedItem("x");
  const y = first.attributes.getNamedItem("y");
  const z = second.attributes.getNamedItem("z");

  assert.equal(x.parentNode, null);
  assert.equal(x.ownerElement, first);
  assert.equal(x.ownerDocument, document);
  assert.equal(x.compareDocumentPosition(first), PRECEDING | CONTAINS);
  assert.equal(first.compareDocumentPosition(x), FOLLOWING | CONTAINED_BY);
  assert.equal(x.compareDocumentPosition(document), PRECEDING | CONTAINS);
  assert.equal(document.compareDocumentPosition(x), FOLLOWING | CONTAINED_BY);
  assert.equal(x.compareDocumentPosition(document.documentElement), PRECEDING | CONTAINS);
  assert.equal(document.documentElement.compareDocumentPosition(x), FOLLOWING | CONTAINED_BY);

  const sameOwner = x.compareDocumentPosition(y);
  const sameOwnerReverse = y.compareDocumentPosition(x);
  assert.equal(sameOwner & (DISCONNECTED | IMPLEMENTATION_SPECIFIC), IMPLEMENTATION_SPECIFIC);
  assertComplementary(sameOwner, sameOwnerReverse);
  assert.equal(x.compareDocumentPosition(x), 0);

  assert.equal(x.compareDocumentPosition(child), FOLLOWING);
  assert.equal(child.compareDocumentPosition(x), PRECEDING);
  assert.equal(x.compareDocumentPosition(z), FOLLOWING);
  assert.equal(z.compareDocumentPosition(x), PRECEDING);

  const detached = document.createAttribute("detached");
  const detachedPosition = detached.compareDocumentPosition(x);
  const attachedPosition = x.compareDocumentPosition(detached);
  assert.equal(detachedPosition & (DISCONNECTED | IMPLEMENTATION_SPECIFIC), DISCONNECTED | IMPLEMENTATION_SPECIFIC);
  assertComplementary(detachedPosition, attachedPosition);

  const target = parseHTML("<aside></aside>");
  assert.equal(target.adoptNode(x), x);
  assert.equal(x.ownerElement, null);
  assert.equal(x.ownerDocument, target);
  const adoptedPosition = x.compareDocumentPosition(target.documentElement);
  assert.equal(adoptedPosition & (DISCONNECTED | IMPLEMENTATION_SPECIFIC), DISCONNECTED | IMPLEMENTATION_SPECIFIC);
});

test("template content remains a separate root until a child is moved out", () => {
  const document = parseHTML("<main><template><b></b></template></main>");
  const main = document.documentElement;
  const template = main.firstElementChild;
  const child = template.content.firstChild;

  assert.equal(template.contains(child), false);
  assert.equal(template.content.contains(child), true);
  assert.equal(child.getRootNode(), template.content);
  assert.equal(child.isConnected, false);
  assert.equal(template.compareDocumentPosition(child) & DISCONNECTED, DISCONNECTED);

  main.appendChild(child);
  assert.equal(child.parentNode, main);
  assert.equal(child.ownerDocument, document);
  assert.equal(child.getRootNode(), document);
  assert.equal(child.isConnected, true);
  assert.equal(template.content.childNodes.length, 0);
  assert.equal(template.contains(child), false);
});

test("other implemented relationship accessors retain their existing contracts", () => {
  const document = parseHTML("<main><p>value</p><p>value</p></main>");
  const [first, second] = document.documentElement.children;
  const clone = first.cloneNode(true);

  assert.equal(first.isSameNode(first), true);
  assert.equal(first.isSameNode(clone), false);
  assert.equal(first.isEqualNode(clone), true);
  assert.equal(first.getRootNode(), document);
  assert.equal(first.parentNode, document.documentElement);
  assert.equal(first.parentElement, document.documentElement);
  assert.equal(first.ownerDocument, document);
  assert.equal(first.isConnected, true);

  document.documentElement.removeChild(first);
  assert.equal(first.getRootNode(), first);
  assert.equal(first.parentNode, null);
  assert.equal(first.parentElement, null);
  assert.equal(first.isConnected, false);
  assert.equal(second.isConnected, true);

  const target = parseHTML("<aside></aside>");
  target.adoptNode(second);
  assert.equal(second.ownerDocument, target);
  assert.equal(second.parentNode, null);
  assert.equal(second.isConnected, false);
  assert.ok(second.compareDocumentPosition(document.documentElement) & DISCONNECTED);
  target.documentElement.appendChild(second);
  assert.equal(second.parentNode, target.documentElement);
  assert.equal(second.ownerDocument, target);
  assert.equal(second.isConnected, true);
  assert.equal(target.documentElement.compareDocumentPosition(second), CONTAINED_BY | FOLLOWING);
});
