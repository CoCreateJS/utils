import test from 'node:test';
import assert from 'node:assert/strict';
import { createDocumentEnvironment, parseHTML } from '../src/modules/html/html-parser.js';

test('document and window keep a persistent bidirectional identity', () => {
  const document = parseHTML('<html><head></head><body><p></p></body></html>');
  const window = document.defaultView;
  assert.ok(window);
  assert.equal(window.document, document);
  assert.equal(window.window, window);
  assert.equal(window.self, window);
  assert.equal(document.defaultView, window);
  assert.ok(window instanceof window.Window);
});

test('each parsed environment has independent trees, windows, and explicit metadata', () => {
  const first = createDocumentEnvironment({ html: '<main></main>', metadata: { url: 'https://one.invalid/a', characterSet: 'ISO-8859-1' } });
  const second = createDocumentEnvironment({ html: '<aside></aside>', metadata: { url: 'https://two.invalid/b' } });
  assert.notEqual(first.window, second.window);
  assert.notEqual(first.document, second.document);
  assert.equal(first.document.URL, 'https://one.invalid/a');
  assert.equal(first.document.documentURI, first.document.URL);
  assert.equal(first.document.baseURI, first.document.URL);
  assert.equal(first.document.characterSet, 'ISO-8859-1');
  assert.equal(first.document.charset, 'ISO-8859-1');
  assert.equal(first.document.contentType, 'text/html');
  assert.equal(first.document.compatMode, 'CSS1Compat');
  assert.equal(second.document.URL, 'https://two.invalid/b');
  assert.equal(first.document.documentElement.localName, 'main');
  assert.equal(second.document.documentElement.localName, 'aside');
});

test('interface constructors and prototype chains match persistent node kinds', () => {
  const document = parseHTML('<!doctype html><html><body><template><b></b></template><svg><circle></circle></svg><math><mi></mi></math></body></html>');
  const w = document.defaultView;
  const element = document.createElement('div');
  const text = document.createTextNode('hello');
  const comment = document.createComment('note');
  const attr = document.createAttribute('title');
  const template = document.getElementsByTagName('template')[0];
  const svg = document.getElementsByTagName('svg')[0];
  const math = document.getElementsByTagName('math')[0];
  assert.ok(document instanceof w.Node && document instanceof w.Document && document instanceof w.HTMLDocument);
  assert.ok(element instanceof w.Node && element instanceof w.Element && element instanceof w.HTMLElement);
  assert.equal(element.constructor, w.HTMLElement);
  assert.equal(document.constructor, w.HTMLDocument);
  assert.ok(text instanceof w.Node && text instanceof w.CharacterData && text instanceof w.Text);
  assert.ok(comment instanceof w.Comment && comment instanceof w.CharacterData);
  assert.ok(attr instanceof w.Node && attr instanceof w.Attr);
  assert.ok(document.doctype instanceof w.DocumentType);
  assert.ok(document.createDocumentFragment() instanceof w.DocumentFragment);
  assert.ok(template instanceof w.HTMLTemplateElement && template instanceof w.HTMLElement);
  assert.ok(svg instanceof w.SVGElement && svg instanceof w.Element);
  assert.ok(math instanceof w.MathMLElement && math instanceof w.Element);
  assert.ok(element.attributes instanceof w.NamedNodeMap);
  assert.ok(new w.Text('constructed') instanceof w.Text);
  assert.equal(new w.Text('constructed').data, 'constructed');
  assert.equal(new w.Text('&amp;').data, '&amp;');
  assert.ok(new w.Comment('constructed') instanceof w.Comment);
  for (const name of ['Node', 'Element', 'HTMLElement', 'Document', 'HTMLDocument', 'Text', 'Comment', 'Attr', 'DocumentType', 'DocumentFragment', 'HTMLTemplateElement', 'NamedNodeMap', 'Window', 'CharacterData', 'SVGElement', 'MathMLElement']) {
    assert.equal(typeof w[name], 'function');
  }
  assert.throws(() => new w.Node(), TypeError);
  assert.throws(() => new w.Element(), TypeError);
});

test('Node constants are available on constructor and prototype', () => {
  const w = parseHTML('').defaultView;
  const values = { ELEMENT_NODE: 1, ATTRIBUTE_NODE: 2, TEXT_NODE: 3, CDATA_SECTION_NODE: 4,
    PROCESSING_INSTRUCTION_NODE: 7, COMMENT_NODE: 8, DOCUMENT_NODE: 9, DOCUMENT_TYPE_NODE: 10, DOCUMENT_FRAGMENT_NODE: 11,
    DOCUMENT_POSITION_DISCONNECTED: 1, DOCUMENT_POSITION_PRECEDING: 2, DOCUMENT_POSITION_FOLLOWING: 4,
    DOCUMENT_POSITION_CONTAINS: 8, DOCUMENT_POSITION_CONTAINED_BY: 16, DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: 32 };
  for (const [name, value] of Object.entries(values)) {
    assert.equal(w.Node[name], value);
    assert.equal(w.document[name], value);
  }
});

test('document lookups are ordered snapshots and respect subtrees and template boundaries', () => {
  const document = parseHTML('<html><body><div id="a" class="one two"><i name="x"></i></div><div><i id="z"></i></div><template><i id="hidden"></i></template></body></html>');
  const div = document.getElementById('a');
  assert.deepEqual(document.getElementsByTagName('i').map(node => node.getAttribute('id')), [null, 'z']);
  assert.deepEqual(document.getElementsByTagName('*').map(node => node.localName), ['html', 'body', 'div', 'i', 'div', 'i', 'template']);
  assert.deepEqual(document.getElementsByClassName('two one').map(node => node.getAttribute('id')), ['a']);
  assert.equal(document.getElementsByName('x').length, 1);
  assert.equal(div.getElementsByTagName('i').length, 1);
  assert.equal(div.getElementById('a'), null);
  assert.equal(document.getElementById('hidden'), null);
  const snapshot = document.getElementsByTagName('i');
  div.appendChild(document.createElement('i'));
  assert.equal(snapshot.length, 2);
  assert.equal(document.getElementsByTagName('i').length, 3);
});

test('node relationships cover identity, equality, order, and detached roots', () => {
  const document = parseHTML('<main><p id="x">a</p><p id="y">b</p></main>');
  const main = document.documentElement;
  const [first, second] = main.children;
  assert.equal(first.contains(first), false);
  assert.equal(main.contains(first), true);
  assert.equal(first.isSameNode(first), true);
  assert.equal(first.isSameNode(second), false);
  assert.equal(first.compareDocumentPosition(second), document.defaultView.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(second.compareDocumentPosition(first), document.defaultView.Node.DOCUMENT_POSITION_PRECEDING);
  assert.equal(main.compareDocumentPosition(first), 20);
  assert.equal(first.compareDocumentPosition(main), 10);
  assert.equal(first.isEqualNode(document.importNode(first, true)), true);
  const detached = document.createElement('aside');
  assert.ok(detached.compareDocumentPosition(first) & document.defaultView.Node.DOCUMENT_POSITION_DISCONNECTED);
  const fragment = document.createDocumentFragment();
  const child = document.createElement('b'); fragment.appendChild(child);
  assert.equal(fragment.contains(child), true);
  assert.equal(child.isConnected, false);
  const template = parseHTML('<template><b></b></template>').getElementsByTagName('template')[0];
  assert.equal(template.contains(template.content.firstChild), false);
});

test('cross-document import, adoption, and insertion retain isolation and ownership rules', () => {
  const a = parseHTML('<main><p>value</p></main>');
  const b = parseHTML('<aside></aside>');
  const source = a.getElementsByTagName('p')[0];
  const imported = b.importNode(source, true);
  assert.notEqual(imported, source);
  assert.equal(imported.ownerDocument, b);
  b.documentElement.appendChild(imported);
  assert.equal(imported.ownerDocument, b);
  const adopted = a.adoptNode(source);
  assert.equal(adopted, source);
  assert.equal(adopted.ownerDocument, a);
  assert.equal(source.parentNode, null);
});

test('template owner documents stay inert and ordinary document lookup excludes content', () => {
  const document = parseHTML('<template><p id="inside">x</p></template>');
  const template = document.getElementsByTagName('template')[0];
  assert.equal(template.content.ownerDocument.defaultView, null);
  assert.equal(template.content.firstChild.ownerDocument, template.content.ownerDocument);
  assert.equal(document.getElementById('inside'), null);
});

test('initialization and lookups do not write Node.js globals', () => {
  const keys = Reflect.ownKeys(globalThis).map(key => typeof key === "symbol" ? `symbol:${String(key.description)}` : key).sort();
  const document = parseHTML('<div id="global-check"></div>');
  assert.equal(document.getElementById('global-check').ownerDocument, document);
  assert.deepEqual(Reflect.ownKeys(globalThis).map(key => typeof key === "symbol" ? `symbol:${String(key.description)}` : key).sort(), keys);
});
