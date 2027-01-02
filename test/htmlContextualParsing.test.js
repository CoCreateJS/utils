import test from "node:test";
import assert from "node:assert/strict";
import { HTMLScanner } from "../src/modules/html/html-scanner.js";
import { parseHTML } from "../src/modules/html/html-parser.js";

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";

test("table fragments imply one tbody for consecutive rows and preserve whitespace and comments", () => {
  const table = parseHTML("<table></table>").documentElement;
  table.innerHTML = "\n<tr id='a'><td>x</td><td>y</td></tr><!--between--><tr><th>z</th></tr>";
  assert.equal(table.innerHTML, '\n<tbody><tr id="a"><td>x</td><td>y</td></tr><!--between--><tr><th>z</th></tr></tbody>');
  const [space, body] = table.childNodes;
  assert.equal(space.nodeType, 3);
  assert.equal(body.localName, "tbody");
  assert.equal(body.namespaceURI, HTML);
  assert.deepEqual(body.children.map(row => row.localName), ["tr", "tr"]);
  assert.equal(body.firstChild.nextSibling.nodeType, 8);
  assert.equal(body.firstChild.nextSibling.nextSibling.previousSibling.data, "between");
  assert.deepEqual(body.firstElementChild.children.map(cell => cell.localName), ["td", "td"]);
  assert.equal(body.firstElementChild.getAttribute("id"), "a");
});

test("direct table cells imply tbody and tr, while explicit sections stay intact", () => {
  const document = parseHTML("<table></table>");
  const table = document.documentElement;
  table.innerHTML = "<td data-v='1'>x</td><th>y</th>";
  assert.equal(table.innerHTML, '<tbody><tr><td data-v="1">x</td><th>y</th></tr></tbody>');
  assert.equal(table.firstElementChild.firstElementChild.firstElementChild.getAttribute("data-v"), "1");

  table.innerHTML = '<tbody id="explicit"><tr><td>x</td></tr></tbody><thead><tr><th>h</th></tr></thead>';
  assert.equal(table.innerHTML, '<tbody id="explicit"><tr><td>x</td></tr></tbody><thead><tr><th>h</th></tr></thead>');
  assert.equal(table.children[0].getAttribute("id"), "explicit");
  assert.equal(table.children.length, 2);
});

test("table col elements share an implied colgroup and explicit colgroup remains singular", () => {
  const table = parseHTML("<table></table>").documentElement;
  table.innerHTML = "<col span='2'><col>";
  assert.equal(table.innerHTML, '<colgroup><col span="2"><col></colgroup>');
  table.innerHTML = "<colgroup id='given'><col><col></colgroup>";
  assert.equal(table.innerHTML, '<colgroup id="given"><col><col></colgroup>');
  assert.equal(table.children.length, 1);
});

test("implied table nodes participate in persistent mutation, ownership, snapshots, and lookup", () => {
  const document = parseHTML("<table><tbody><tr id='old'><td>old</td></tr></tbody></table>");
  const table = document.documentElement;
  const oldBody = table.firstElementChild;
  const oldRow = oldBody.firstElementChild;
  const previousSnapshot = table.childNodes;
  table.innerHTML = "<tr id='new'><td>new</td></tr>";
  const body = table.firstElementChild;
  const row = body.firstElementChild;
  assert.equal(oldBody.parentNode, null);
  assert.equal(oldRow.parentNode, oldBody);
  assert.deepEqual(previousSnapshot, [oldBody]);
  assert.equal(body.ownerDocument, document);
  assert.equal(row.ownerDocument, document);
  assert.equal(row.previousSibling, null);
  assert.equal(row.nextSibling, null);
  assert.equal(row.firstElementChild.parentNode, row);
  assert.equal(table.getElementsByTagName("tr").length, 1);
  assert.equal(table.getElementsByTagName("td")[0].textContent, "new");
  assert.equal(table.innerHTML, '<tbody><tr id="new"><td>new</td></tr></tbody>');
});

test("section and row contexts parse rows and cells without duplicate wrappers", () => {
  const document = parseHTML("<table><tbody></tbody><thead></thead><tr></tr></table>");
  const [body, head, row] = document.documentElement.children;
  body.innerHTML = "<tr><td>a</td></tr><tr><td>b</td></tr>";
  head.innerHTML = "<tr><th>h</th></tr>";
  row.innerHTML = "<td>x</td><td>y</td>";
  assert.equal(body.innerHTML, "<tr><td>a</td></tr><tr><td>b</td></tr>");
  assert.equal(head.innerHTML, "<tr><th>h</th></tr>");
  assert.equal(row.innerHTML, "<td>x</td><td>y</td>");
  assert.equal(body.firstChild.firstChild.parentNode, body.firstChild);
  assert.equal(row.children.length, 2);

  const caption = parseHTML("<caption></caption>").documentElement;
  caption.innerHTML = "<tr><td>x</td></tr>";
  assert.equal(caption.innerHTML, "x");
  assert.equal(caption.firstChild.nodeType, 3);
});

test("nested tables use contextual fragments while legacy scanner source parsing stays unchanged", () => {
  const doc = parseHTML("<main><table></table></main>");
  const table = doc.documentElement.firstElementChild;
  table.innerHTML = "<caption>label</caption><tr><td>nested</td></tr>";
  assert.equal(table.innerHTML, "<caption>label</caption><tbody><tr><td>nested</td></tr></tbody>");

  const scanner = new HTMLScanner("<table><tr><td>x</td></tr></table>");
  assert.equal(scanner.toString(), "<table><tr><td>x</td></tr></table>");
  const legacyTable = scanner.document.documentElement;
  legacyTable.innerHTML = "<tr><td>legacy</td></tr>";
  assert.equal(legacyTable.innerHTML, "<tr><td>legacy</td></tr>");
  legacyTable.firstElementChild.outerHTML = "<tr><td>still legacy</td></tr>";
  assert.equal(scanner.toString(), "<table><tr><td>still legacy</td></tr></table>");

  const legacyTemplate = new HTMLScanner("<template><table></table></template>").document.documentElement;
  legacyTemplate.content.firstElementChild.innerHTML = "<tr><td>legacy template</td></tr>";
  assert.equal(legacyTemplate.innerHTML, "<table><tr><td>legacy template</td></tr></table>");
});

test("outerHTML parses replacements in the parent context and preserves unaffected nodes", () => {
  const table = parseHTML("<table><tbody><tr id='old'><td>old</td></tr></tbody><tfoot><tr><td>keep</td></tr></tfoot></table>").documentElement;
  const body = table.firstElementChild;
  const oldRow = body.firstElementChild;
  const foot = table.lastElementChild;
  const keptRow = foot.firstElementChild;
  const oldSnapshot = table.childNodes;
  oldRow.outerHTML = '<tr id="new"><th>N</th></tr>';
  assert.equal(body.innerHTML, '<tr id="new"><th>N</th></tr>');
  assert.equal(oldRow.parentNode, null);
  assert.equal(table.lastElementChild, foot);
  assert.equal(foot.firstElementChild, keptRow);
  assert.deepEqual(oldSnapshot, [body, foot]);

  body.outerHTML = "<tr><td>replacement</td></tr>";
  assert.equal(table.innerHTML, "<tbody><tr><td>replacement</td></tr></tbody><tfoot><tr><td>keep</td></tr></tfoot>");
  assert.equal(table.firstElementChild.localName, "tbody");
  assert.equal(table.firstElementChild.firstElementChild.firstElementChild.textContent, "replacement");
});

test("ordinary and detached outerHTML replacements keep their existing behavior", () => {
  const document = parseHTML("<main><p>old</p></main>");
  const main = document.documentElement;
  main.firstElementChild.outerHTML = "before<b>new</b>after";
  assert.equal(main.innerHTML, "before<b>new</b>after");
  const detached = document.createElement("p");
  detached.outerHTML = "<i>ignored</i>";
  assert.equal(detached.outerHTML, "<p></p>");

  const fragment = document.createDocumentFragment();
  const old = document.createElement("p");
  fragment.append(old);
  old.outerHTML = "<b>x</b><i>y</i>";
  assert.deepEqual(fragment.children.map(node => node.localName), ["b", "i"]);
  assert.equal(fragment.firstElementChild.namespaceURI, HTML);
  assert.equal(old.parentNode, null);

  const foreignFragment = document.createDocumentFragment();
  const foreign = document.createElementNS(SVG, "circle");
  foreignFragment.append(foreign);
  foreign.outerHTML = "<span>html context</span>";
  assert.equal(foreignFragment.firstElementChild.localName, "span");
  assert.equal(foreignFragment.firstElementChild.namespaceURI, HTML);
});

test("select, option, and optgroup contexts retain observed native structure", () => {
  const select = parseHTML("<select></select>").documentElement;
  select.innerHTML = '<option selected>A</option><!--c--><optgroup disabled><option>B</option></optgroup><b>x</b>';
  assert.equal(select.innerHTML, '<option selected="">A</option><!--c--><optgroup disabled=""><option>B</option></optgroup><b>x</b>');
  assert.deepEqual(select.children.map(child => child.localName), ["option", "optgroup", "b"]);
  assert.equal(select.firstElementChild.hasAttribute("selected"), true);
  assert.equal(select.children[1].hasAttribute("disabled"), true);

  const option = select.firstElementChild;
  option.innerHTML = "A<b>B</b>&amp;";
  assert.equal(option.innerHTML, "A<b>B</b>&amp;");
  assert.equal(option.textContent, "AB&");
  const group = select.children[1];
  group.innerHTML = "<option>C</option><option>D</option>";
  assert.equal(group.innerHTML, "<option>C</option><option>D</option>");
});

test("raw-text and RCDATA contexts preserve literal data, decoding, identity, and escaping", () => {
  const document = parseHTML("<script></script><style></style><title></title><textarea></textarea>");
  const [script, style, title, textarea] = document.children;
  script.innerHTML = "if (a < b) x = '&amp;';";
  style.innerHTML = "a<b{content:'&amp;'}";
  title.innerHTML = "A&amp;<b>B</b>";
  textarea.innerHTML = "A&amp;<b>B</b>";
  assert.equal(script.innerHTML, "if (a < b) x = '&amp;';");
  assert.equal(style.innerHTML, "a<b{content:'&amp;'}");
  assert.equal(title.textContent, "A&<b>B</b>");
  assert.equal(textarea.textContent, "A&<b>B</b>");
  assert.equal(title.innerHTML, "A&amp;&lt;b&gt;B&lt;/b&gt;");
  assert.equal(textarea.innerHTML, "A&amp;&lt;b&gt;B&lt;/b&gt;");
});

test("templates retain separate inert content and contextual table and foreign parsing", () => {
  const document = parseHTML("<template></template>");
  const template = document.documentElement;
  const content = template.content;
  template.innerHTML = '<tr><td>T</td></tr><svg><lineargradient viewbox="0"></lineargradient></svg><math><Mi>M</Mi></math><template><b>N</b></template>';
  assert.equal(template.childNodes.length, 0);
  assert.equal(template.content, content);
  assert.equal(content.ownerDocument.defaultView, null);
  assert.equal(template.innerHTML, '<tr><td>T</td></tr><svg><linearGradient viewBox="0"></linearGradient></svg><math><mi>M</mi></math><template><b>N</b></template>');
  assert.equal(content.firstElementChild.localName, "tr");
  const [svg, math, nested] = content.children.slice(1);
  assert.equal(svg.firstElementChild.localName, "linearGradient");
  assert.equal(svg.firstElementChild.namespaceURI, SVG);
  assert.equal(svg.firstElementChild.attributes.getNamedItem("viewBox").name, "viewBox");
  assert.equal(math.firstElementChild.namespaceURI, MATHML);
  assert.equal(math.firstElementChild.localName, "mi");
  assert.equal(nested.content.textContent, "N");
});

test("foreign and integration-point fragments keep namespace semantics without table adjustment", () => {
  const document = parseHTML("<svg></svg><math></math><svg><foreignObject></foreignObject></svg>");
  const [svg, math, foreignObject] = [document.children[0], document.children[1], document.children[2].firstElementChild];
  svg.innerHTML = "<lineargradient viewbox='0'></lineargradient>";
  math.innerHTML = "<Mi><mglyph/></Mi>";
  foreignObject.innerHTML = "<table><tr><td>H</td></tr></table>";
  assert.equal(svg.firstElementChild.localName, "linearGradient");
  assert.equal(svg.firstElementChild.namespaceURI, SVG);
  assert.equal(svg.firstElementChild.getAttribute("viewBox"), "0");
  assert.equal(math.firstElementChild.localName, "mi");
  assert.equal(math.firstElementChild.namespaceURI, MATHML);
  assert.equal(math.firstElementChild.firstElementChild.localName, "mglyph");
  assert.equal(math.firstElementChild.firstElementChild.namespaceURI, MATHML);
  assert.equal(foreignObject.firstElementChild.namespaceURI, HTML);
  assert.equal(foreignObject.firstElementChild.innerHTML, "<tbody><tr><td>H</td></tr></tbody>");
});
