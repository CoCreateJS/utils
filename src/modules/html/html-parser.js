import { serializeChildren, serializeHTML } from "./html-serializer.js";
import { decodeHtmlReferences } from "./entities.js";

/** Lightweight persistent nodes produced by the eager HTML parser. */
export const NODE_TYPES = Object.freeze({
  ELEMENT: 1,
  ATTRIBUTE: 2,
  TEXT: 3,
  CDATA_SECTION: 4,
  PROCESSING_INSTRUCTION: 7,
  COMMENT: 8,
  DOCUMENT: 9,
  DOCUMENT_TYPE: 10,
  DOCUMENT_FRAGMENT: 11
});

export const HTML_VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr"
]);

const RAW_TEXT_ELEMENTS = new Set(["script", "style"]);
const RCDATA_ELEMENTS = new Set(["textarea", "title"]);
const HTML_SPACE = /[\t\n\f\r ]/;
const ASCII_UPPERCASE = /[A-Z]/;
const NON_ASCII = /[^\x00-\x7f]/;
const ASCII_UPPERCASE_GLOBAL = /[A-Z]/g;
const asciiLower = value => {
  const string = String(value);
  if (!ASCII_UPPERCASE.test(string)) return string;
  return NON_ASCII.test(string) ? string.replace(ASCII_UPPERCASE_GLOBAL, character => String.fromCharCode(character.charCodeAt(0) + 32)) : string.toLowerCase();
};
const ATTACH_CHILD = Symbol("attach child");
const INSERT_CHILD = Symbol("insert child at index");
const DETACH_CHILD = Symbol("detach child");
const GET_CHILD_NODES = Symbol("get internal child nodes");
const GET_CHILDREN = Symbol("get internal element children");
const REPLACE_CHILDREN = Symbol("replace children");
const FOREIGN_CONTENT = Symbol("foreign content");
const SET_SOURCE_ATTRIBUTE = Symbol("set source attribute");
const ATTRIBUTE_RECORD = Symbol("attribute record");
const GET_ATTRIBUTE_RECORD = Symbol("get internal attribute record");
const ATTRIBUTE_OBJECTS = new WeakMap();
const SET_OWNER_DOCUMENT = Symbol("set owner document");
const EMPTY_CHILDREN = Object.freeze([]);
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/";
const XLINK_NAMESPACE = "http://www.w3.org/1999/xlink";
const EMPTY_ATTRIBUTE_RECORDS = Object.freeze([]);
const SVG_ELEMENT_ADJUSTMENTS = Object.freeze(Object.assign(Object.create(null), {
  altglyph: "altGlyph", altglyphdef: "altGlyphDef", altglyphitem: "altGlyphItem",
  animatecolor: "animateColor", animatemotion: "animateMotion", animatetransform: "animateTransform",
  clippath: "clipPath", feblend: "feBlend", fecolormatrix: "feColorMatrix", fecomponenttransfer: "feComponentTransfer",
  fecomposite: "feComposite", feconvolvematrix: "feConvolveMatrix", fediffuselighting: "feDiffuseLighting",
  fedisplacementmap: "feDisplacementMap", fedistantlight: "feDistantLight", fedropshadow: "feDropShadow",
  feflood: "feFlood", fefunca: "feFuncA", fefuncb: "feFuncB", fefuncg: "feFuncG", fefuncr: "feFuncR",
  fegaussianblur: "feGaussianBlur", feimage: "feImage", femerge: "feMerge", femergenode: "feMergeNode",
  femorphology: "feMorphology", feoffset: "feOffset", fepointlight: "fePointLight", fespecularlighting: "feSpecularLighting",
  fespotlight: "feSpotLight", fetile: "feTile", feturbulence: "feTurbulence", foreignobject: "foreignObject",
  glyphref: "glyphRef", lineargradient: "linearGradient", radialgradient: "radialGradient", textpath: "textPath"
}));
const SVG_ATTRIBUTE_ADJUSTMENTS = Object.freeze(Object.assign(Object.create(null), {
  attributename: "attributeName", attributetype: "attributeType", basefrequency: "baseFrequency", baseprofile: "baseProfile",
  calcmode: "calcMode", clippathunits: "clipPathUnits", diffuseconstant: "diffuseConstant", edgemode: "edgeMode",
  filterunits: "filterUnits", glyphref: "glyphRef", gradienttransform: "gradientTransform", gradientunits: "gradientUnits",
  kernelmatrix: "kernelMatrix", kernelunitlength: "kernelUnitLength",
  keypoints: "keyPoints", keysplines: "keySplines", keytimes: "keyTimes", lengthadjust: "lengthAdjust",
  limitingconeangle: "limitingConeAngle", markerheight: "markerHeight", markerunits: "markerUnits", markerwidth: "markerWidth",
  maskcontentunits: "maskContentUnits", maskunits: "maskUnits", numoctaves: "numOctaves", pathlength: "pathLength",
  patterncontentunits: "patternContentUnits", patterntransform: "patternTransform", patternunits: "patternUnits",
  pointsatx: "pointsAtX", pointsaty: "pointsAtY", pointsatz: "pointsAtZ", preservealpha: "preserveAlpha",
  preserveaspectratio: "preserveAspectRatio", primitiveunits: "primitiveUnits", refx: "refX", refy: "refY",
  repeatcount: "repeatCount", repeatdur: "repeatDur", requiredextensions: "requiredExtensions", requiredfeatures: "requiredFeatures",
  specularconstant: "specularConstant", specularexponent: "specularExponent", spreadmethod: "spreadMethod",
  startoffset: "startOffset", stddeviation: "stdDeviation", stitchtiles: "stitchTiles", surfacescale: "surfaceScale",
  systemlanguage: "systemLanguage", tablevalues: "tableValues", targetx: "targetX", targety: "targetY",
  textlength: "textLength", viewbox: "viewBox", viewtarget: "viewTarget", xchannelselector: "xChannelSelector",
  ychannelselector: "yChannelSelector", zoomandpan: "zoomAndPan"
}));
const MATHML_ATTRIBUTE_ADJUSTMENTS = Object.freeze(Object.assign(Object.create(null), { definitionurl: "definitionURL" }));
const SVG_HTML_INTEGRATION_POINTS = new Set(["foreignObject", "desc", "title"]);
const MATHML_TEXT_INTEGRATION_POINTS = new Set(["mi", "mo", "mn", "ms", "mtext"]);
const TABLE_STRUCTURE_ELEMENTS = new Set(["caption", "col", "colgroup", "table", "tbody", "td", "tfoot", "th", "thead", "tr"]);
const SOURCE_ENCODED_CHARACTER_DATA = new WeakSet();
const CHARACTER_DATA_STORAGE = new WeakMap();
const ATTRIBUTE_STORAGE = new WeakMap();
const ATTRIBUTE_COLLECTIONS = new WeakMap();
const ATTRIBUTE_COLLECTION_OWNERS = new WeakMap();
const TEMPLATE_CONTENTS = new WeakMap();
const TEMPLATE_CONTENT_HOSTS = new WeakMap();
const TEMPLATE_CONTENT_OWNER_DOCUMENTS = new WeakMap();
const LEGACY_SCANNER_DOCUMENTS = new WeakSet();
const NODE_COMPARISON_ORDER = new WeakMap();
let nextNodeComparisonOrder = 1;
const EMPTY_DOCUMENT_METADATA = Object.freeze({});

/** One persistent object per parsed node, with no secondary public wrapper. */
export class HTMLNode {
  #nodeType;
  #nodeName;
  #childNodes = EMPTY_CHILDREN;
  #children = EMPTY_CHILDREN;
  #childNodesSnapshot = EMPTY_CHILDREN;
  #childrenSnapshot = EMPTY_CHILDREN;
  #parentNode = null;
  #ownerDocument = null;
  #previousSibling = null;
  #nextSibling = null;
  #previousElementSibling = null;
  #nextElementSibling = null;

  constructor(nodeType, nodeName, sourceStart, sourceEnd, ownerDocument = null) {
    this.#nodeType = nodeType;
    this.#nodeName = nodeName;
    this.#ownerDocument = ownerDocument;
    if (nodeType === NODE_TYPES.DOCUMENT || nodeType === NODE_TYPES.ELEMENT || nodeType === NODE_TYPES.DOCUMENT_FRAGMENT) {
      this.#childNodes = [];
      this.#children = [];
    }
    this.sourceStart = sourceStart;
    this.sourceEnd = sourceEnd;
  }

  get nodeType() { return this.#nodeType; }
  get ELEMENT_NODE() { return 1; } get ATTRIBUTE_NODE() { return 2; } get TEXT_NODE() { return 3; }
  get CDATA_SECTION_NODE() { return 4; } get PROCESSING_INSTRUCTION_NODE() { return 7; }
  get COMMENT_NODE() { return 8; } get DOCUMENT_NODE() { return 9; } get DOCUMENT_TYPE_NODE() { return 10; }
  get DOCUMENT_FRAGMENT_NODE() { return 11; }
  get DOCUMENT_POSITION_DISCONNECTED() { return 1; } get DOCUMENT_POSITION_PRECEDING() { return 2; }
  get DOCUMENT_POSITION_FOLLOWING() { return 4; } get DOCUMENT_POSITION_CONTAINS() { return 8; }
  get DOCUMENT_POSITION_CONTAINED_BY() { return 16; } get DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC() { return 32; }
  get nodeName() { return this.#nodeName; }
  get parentNode() { return this.#parentNode; }
  get parentElement() { return this.#parentNode?.nodeType === NODE_TYPES.ELEMENT ? this.#parentNode : null; }
  get ownerDocument() { return this.nodeType === NODE_TYPES.DOCUMENT ? null : this.#ownerDocument; }
  get namespaceURI() { return this.nodeType === NODE_TYPES.ELEMENT ? this._namespaceURI ?? null : null; }
  get prefix() { return this.nodeType === NODE_TYPES.ELEMENT ? this._prefix ?? null : null; }
  get childNodes() {
    if (this.#childNodesSnapshot === null) this.#childNodesSnapshot = Object.freeze(this.#childNodes.slice());
    return this.#childNodesSnapshot;
  }
  get children() {
    if (this.#childrenSnapshot === null) this.#childrenSnapshot = Object.freeze(this.#children.slice());
    return this.#childrenSnapshot;
  }
  get firstChild() { return this.#childNodes[0] ?? null; }
  get lastChild() { return this.#childNodes.at(-1) ?? null; }
  get firstElementChild() { return this.#children[0] ?? null; }
  get lastElementChild() { return this.#children.at(-1) ?? null; }
  get previousSibling() { return this.#previousSibling; }
  get nextSibling() { return this.#nextSibling; }
  get previousElementSibling() { return this.#previousElementSibling; }
  get nextElementSibling() { return this.#nextElementSibling; }
  get childElementCount() { return this.#children.length; }
  get isConnected() { return this.getRootNode().nodeType === NODE_TYPES.DOCUMENT; }
  get attributes() {
    if (this.nodeType !== NODE_TYPES.ELEMENT) return undefined;
    let collection = ATTRIBUTE_COLLECTIONS.get(this);
    if (!collection) {
      collection = new HTMLNamedNodeMap(this);
      ATTRIBUTE_COLLECTIONS.set(this, collection);
    }
    return collection;
  }
  get nodeValue() {
    return this.nodeType === NODE_TYPES.TEXT || this.nodeType === NODE_TYPES.COMMENT ? this.data : null;
  }
  set nodeValue(value) {
    if (this.nodeType === NODE_TYPES.TEXT || this.nodeType === NODE_TYPES.COMMENT) this.data = value == null ? "" : String(value);
  }

  get innerHTML() { return this.nodeType === NODE_TYPES.ELEMENT ? this.getInnerHTML() : undefined; }
  set innerHTML(value) { this.setInnerHTML(value); }
  get outerHTML() { return this.nodeType === NODE_TYPES.ELEMENT ? this.getOuterHTML() : undefined; }
  set outerHTML(value) { this.setOuterHTML(value); }
  get textContent() {
    if (this.nodeType === NODE_TYPES.DOCUMENT || this.nodeType === NODE_TYPES.DOCUMENT_TYPE) return null;
    if (this.nodeType === NODE_TYPES.TEXT || this.nodeType === NODE_TYPES.COMMENT) return this.data;
    let result = "";
    const pending = [...this.#childNodes].reverse();
    while (pending.length) {
      const node = pending.pop();
      if (node.nodeType === NODE_TYPES.TEXT) result += node.data;
      else if (node.nodeType === NODE_TYPES.ELEMENT) {
        for (let i = node.#childNodes.length - 1; i >= 0; i--) pending.push(node.#childNodes[i]);
      }
    }
    return result;
  }
  set textContent(value) {
    if (this.nodeType === NODE_TYPES.TEXT || this.nodeType === NODE_TYPES.COMMENT) { this.data = value == null ? "" : String(value); return; }
    if (this.nodeType !== NODE_TYPES.ELEMENT && this.nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT) return;
    const text = value == null ? "" : String(value);
    replaceChildrenInternal(this, text ? [makeText(text, -1, -1, false, false)] : []);
  }

  getInnerHTML() {
    if (this.nodeType !== NODE_TYPES.ELEMENT) return "";
    const templateContent = getTemplateContent(this);
    return templateContent ? serializeHTML(templateContent) : serializeChildren(this);
  }
  setInnerHTML(html) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || this.isSelfClosing) return;
    const target = getTemplateContent(this) ?? this;
    const contextualFragment = !LEGACY_SCANNER_DOCUMENTS.has(this.ownerDocument);
    const fragment = parseHTML(String(html), {
      active: false, contextTagName: this.localName, contextNamespaceURI: this.namespaceURI,
      contextEncoding: this.getAttribute("encoding"), contextualFragment
    });
    replaceChildrenInternal(target, internalChildNodes(fragment));
  }
  getOuterHTML() { return this.nodeType === NODE_TYPES.ELEMENT ? serializeHTML(this) : ""; }
  setOuterHTML(html) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !this.parentNode) return;
    const parent = this.parentNode;
    const contextElement = parent.nodeType === NODE_TYPES.ELEMENT ? parent : null;
    const contextualFragment = !LEGACY_SCANNER_DOCUMENTS.has(this.ownerDocument);
    const fragment = parseHTML(String(html), {
      active: false, contextTagName: contextElement?.localName ?? "body",
      contextNamespaceURI: contextElement?.namespaceURI ?? HTML_NAMESPACE,
      contextEncoding: contextElement?.getAttribute("encoding"), contextualFragment
    });
    validateOuterReplacement(this, internalChildNodes(fragment));
    replaceNode(this, internalChildNodes(fragment));
  }
  replaceWith(html) {
    if (this.nodeType !== NODE_TYPES.ELEMENT) return;
    const fragment = parseHTML(String(html), { active: false });
    replaceNode(this, internalChildNodes(fragment));
  }

  hasChildNodes() { return this.#childNodes.length > 0; }

  getAttribute(name) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !name) return null;
    const wanted = this[FOREIGN_CONTENT] ? String(name) : asciiLower(name);
    const attributes = getElementAttributes(this);
    if (attributes instanceof HTMLAttributes) {
      const record = attributes.findByQualifiedName(wanted);
      if (!record) return null;
      return record.sourceEncoded ? decodeHtmlReferences(record.value, { inAttribute: true }) : record.value;
    }
    return null;
  }

  getAttributeNS(namespaceURI, localName) {
    if (arguments.length < 2) throw new TypeError("Failed to execute 'getAttributeNS': 2 arguments required");
    if (this.nodeType !== NODE_TYPES.ELEMENT) return null;
    const attributes = getElementAttributes(this);
    const namespace = normalizeNamespaceURI(namespaceURI);
    const local = toDOMString(localName);
    const record = attributes instanceof HTMLAttributes
      ? attributes.findByNamespace(namespace, local) : null;
    if (!record) return null;
    return record.sourceEncoded ? decodeHtmlReferences(record.value, { inAttribute: true }) : record.value;
  }

  getAttributeNodeNS(namespaceURI, localName) {
    if (arguments.length < 2) throw new TypeError("Failed to execute 'getAttributeNodeNS': 2 arguments required");
    if (this.nodeType !== NODE_TYPES.ELEMENT) return null;
    const namespace = normalizeNamespaceURI(namespaceURI);
    const local = toDOMString(localName);
    const attributes = getElementAttributes(this);
    return attributes instanceof HTMLAttributes
      ? attributes.getAttributeObjectNS(this, namespace, local) : null;
  }

  setAttributeNS(namespaceURI, qualifiedName, value) {
    if (this.nodeType !== NODE_TYPES.ELEMENT) return;
    if (arguments.length < 3) throw new TypeError("Failed to execute 'setAttributeNS': 3 arguments required");
    const namespace = normalizeNamespaceURI(namespaceURI);
    const name = toDOMString(qualifiedName);
    const stringValue = toDOMString(value);
    const parsed = parseAttributeQualifiedName(name);
    if (!parsed) throw domError("InvalidCharacterError", `Invalid qualified name: ${name}`);
    validateNamespace(namespace, parsed.prefix, name);
    ensureElementAttributes(this).updateNamespaceAttribute(namespace, name, parsed.localName, parsed.prefix, stringValue);
  }

  hasAttributeNS(namespaceURI, localName) {
    if (arguments.length < 2) throw new TypeError("Failed to execute 'hasAttributeNS': 2 arguments required");
    if (this.nodeType !== NODE_TYPES.ELEMENT) return false;
    const attributes = getElementAttributes(this);
    const namespace = normalizeNamespaceURI(namespaceURI);
    const local = toDOMString(localName);
    return attributes instanceof HTMLAttributes && Boolean(attributes.findByNamespace(namespace, local));
  }

  removeAttributeNS(namespaceURI, localName) {
    if (arguments.length < 2) throw new TypeError("Failed to execute 'removeAttributeNS': 2 arguments required");
    if (this.nodeType !== NODE_TYPES.ELEMENT) return;
    const namespace = normalizeNamespaceURI(namespaceURI);
    const local = toDOMString(localName);
    const attributes = ATTRIBUTE_STORAGE.get(this);
    const record = attributes?.findByNamespace(namespace, local);
    if (record) attributes.removeRecord(record);
  }

  setAttributeNodeNS(attribute) {
    if (arguments.length < 1) throw new TypeError("Failed to execute 'setAttributeNodeNS': 1 argument required");
    if (this.nodeType !== NODE_TYPES.ELEMENT) throw new TypeError("setAttributeNodeNS expects an element");
    return this.attributes.setNamedItemNS(attribute);
  }

  async getAttributeAsync(name) {
    return this.getAttribute(name);
  }

  getAttributes() {
    if (this.nodeType !== NODE_TYPES.ELEMENT) return {};
    const attributes = getElementAttributes(this);
    if (!(attributes instanceof HTMLAttributes)) return {};
    return Object.fromEntries(Array.from(attributes.records(), record => [record.name,
      record.sourceEncoded ? decodeHtmlReferences(record.value, { inAttribute: true }) : record.value]));
  }

  hasAttribute(name) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !name) return false;
    const wanted = this[FOREIGN_CONTENT] ? String(name) : asciiLower(name);
    const attributes = getElementAttributes(this);
    return attributes instanceof HTMLAttributes && Boolean(attributes.findByQualifiedName(wanted));
  }

  setAttribute(name, value) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !name) return;
    const requestedName = String(name);
    const attributes = ensureElementAttributes(this);
    const attributeName = this[FOREIGN_CONTENT] ? requestedName : asciiLower(requestedName);
    attributes.set(attributeName, String(value));
  }

  removeAttribute(name) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !name) return;
    const wanted = this[FOREIGN_CONTENT] ? String(name) : asciiLower(name);
    const attributes = ATTRIBUTE_STORAGE.get(this);
    if (attributes) attributes.delete(wanted);
  }

  getRootNode(_options = undefined) {
    let root = this;
    while (root.#parentNode) root = root.#parentNode;
    return root;
  }

  contains(other) {
    if (arguments.length === 0) throw new TypeError("Failed to execute 'contains' on 'Node': 1 argument required, but only 0 present.");
    if (other == null) return false;
    if (!(other instanceof HTMLNode)) throw new TypeError("contains expects a Node");
    if (other === this) return true;
    for (let node = other.parentNode; node; node = node.parentNode) if (node === this) return true;
    return false;
  }
  isSameNode(other) {
    if (other != null && !(other instanceof HTMLNode)) throw new TypeError("isSameNode expects a Node");
    return this === other;
  }
  isEqualNode(other) {
    if (other != null && !(other instanceof HTMLNode)) throw new TypeError("isEqualNode expects a Node");
    return nodesEqual(this, other);
  }
  compareDocumentPosition(other) {
    if (!(other instanceof HTMLNode)) throw new TypeError("compareDocumentPosition expects a Node");
    return compareNodes(this, other);
  }
  getElementById(id) { return findElements(this, element => element.getAttribute("id") === String(id))[0] ?? null; }
  getElementsByTagName(name) {
    const wanted = String(name);
    if (wanted === "*") return findElements(this, () => true);
    const wantedHTML = asciiLower(wanted);
    return findElements(this, element => element.namespaceURI === HTML_NAMESPACE
      ? element.localName === wantedHTML || asciiLower(element.localName) === wantedHTML
      : element.localName === wanted);
  }
  getElementsByTagNameNS(namespaceURI, localName) {
    if (arguments.length < 2) throw new TypeError("Failed to execute 'getElementsByTagNameNS': 2 arguments required");
    const normalizedNamespace = normalizeNamespaceURI(namespaceURI);
    const namespace = normalizedNamespace === "*" ? "*" : normalizedNamespace;
    const local = toDOMString(localName);
    return findElements(this, element => (namespace === "*" || element.namespaceURI === namespace) &&
      (local === "*" || element.localName === local));
  }
  getElementsByClassName(names) { const wanted = String(names).trim().split(/[\t\n\f\r ]+/).filter(Boolean); return findElements(this, element => { const classes = new Set((element.getAttribute("class") || "").split(/[\t\n\f\r ]+/)); return wanted.every(name => classes.has(name)); }); }
  getElementsByName(name) { const wanted = String(name); return findElements(this, element => element.getAttribute("name") === wanted); }

  [SET_OWNER_DOCUMENT](document) { this.#ownerDocument = document; }
  [GET_CHILD_NODES]() { return this.#childNodes; }
  [GET_CHILDREN]() { return this.#children; }

  appendChild(node) {
    if (arguments.length === 0) throw new TypeError("appendChild requires a node");
    return insertNode(this, node, null);
  }

  insertBefore(node, referenceNode) {
    if (arguments.length < 2) throw new TypeError("insertBefore requires a node and a reference node");
    return insertNode(this, node, referenceNode ?? null);
  }

  removeChild(node) {
    if (arguments.length === 0) throw new TypeError("removeChild requires a node");
    if (node?.parentNode !== this) throw domError("NotFoundError", "The node to be removed is not a child of this node");
    this[DETACH_CHILD](node);
    return node;
  }

  replaceChild(node, child) {
    if (arguments.length < 2) throw new TypeError("replaceChild requires a node and a child");
    if (child?.parentNode !== this) throw domError("NotFoundError", "The node to be replaced is not a child of this node");
    return replaceChildNode(this, node, child);
  }

  append(...nodes) { insertSequence(this, nodes, "append"); }
  prepend(...nodes) { insertSequence(this, nodes, "prepend"); }
  replaceChildren(...nodes) {
    replaceChildrenInternal(this, expandFragmentChildren(convertNodeArguments(this, nodes), this));
  }

  before(...nodes) { insertRelative(this, nodes, "before"); }
  after(...nodes) { insertRelative(this, nodes, "after"); }
  remove() {
    if (this.parentNode) this.parentNode[DETACH_CHILD](this);
  }

  cloneNode(deep = false) {
    const ownerDocument = this.nodeType === NODE_TYPES.DOCUMENT ? null : this.ownerDocument;
    return clonePersistentNode(this, Boolean(deep), ownerDocument);
  }

  [ATTACH_CHILD](child) {
    const previous = this.#childNodes.at(-1) ?? null;
    const previousElement = this.#children.at(-1) ?? null;
    child.#parentNode = this;
    child.#ownerDocument = this.nodeType === NODE_TYPES.DOCUMENT ? this : this.#ownerDocument;
    child.#previousSibling = previous;
    child.#nextSibling = null;
    child.#previousElementSibling = previousElement;
    child.#nextElementSibling = null;
    if (previous) previous.#nextSibling = child;
    this.#childNodes.push(child);
    if (child.nodeType === NODE_TYPES.ELEMENT) {
      if (previousElement) previousElement.#nextElementSibling = child;
      for (let current = previous; current && current.nodeType !== NODE_TYPES.ELEMENT; current = current.#previousSibling) {
        current.#nextElementSibling = child;
      }
      this.#children.push(child);
    }
    this.#childNodesSnapshot = null;
    if (child.nodeType === NODE_TYPES.ELEMENT) this.#childrenSnapshot = null;
  }

  [INSERT_CHILD](child, index) {
    const previous = this.#childNodes[index - 1] ?? null;
    const next = this.#childNodes[index] ?? null;
    child.#parentNode = this;
    child.#previousSibling = previous;
    child.#nextSibling = next;
    child.#previousElementSibling = previous?.nodeType === NODE_TYPES.ELEMENT
      ? previous : previous?.#previousElementSibling ?? null;
    child.#nextElementSibling = next?.nodeType === NODE_TYPES.ELEMENT
      ? next : next?.#nextElementSibling ?? null;
    if (previous) previous.#nextSibling = child;
    if (next) next.#previousSibling = child;
    if (child.nodeType === NODE_TYPES.ELEMENT) {
      for (let current = previous; current; current = current.#previousSibling) {
        current.#nextElementSibling = child;
        if (current.nodeType === NODE_TYPES.ELEMENT) break;
      }
      for (let current = next; current; current = current.#nextSibling) {
        current.#previousElementSibling = child;
        if (current.nodeType === NODE_TYPES.ELEMENT) break;
      }
      if (child.#previousElementSibling) child.#previousElementSibling.#nextElementSibling = child;
      if (child.#nextElementSibling) child.#nextElementSibling.#previousElementSibling = child;
      const elementIndex = child.#previousElementSibling
        ? this.#children.indexOf(child.#previousElementSibling) + 1
        : 0;
      this.#children.splice(elementIndex, 0, child);
      this.#childrenSnapshot = null;
    }
    this.#childNodes.splice(index, 0, child);
    this.#childNodesSnapshot = null;
  }

  [DETACH_CHILD](child) {
    const index = this.#childNodes.indexOf(child);
    if (index < 0) return false;
    const previous = this.#childNodes[index - 1] ?? null;
    const next = this.#childNodes[index + 1] ?? null;
    if (previous) previous.#nextSibling = next;
    if (next) next.#previousSibling = previous;
    if (child.nodeType === NODE_TYPES.ELEMENT) {
      const elementIndex = this.#children.indexOf(child);
      if (elementIndex !== -1) this.#children.splice(elementIndex, 1);
      if (child.#previousElementSibling) child.#previousElementSibling.#nextElementSibling = child.#nextElementSibling;
      if (child.#nextElementSibling) child.#nextElementSibling.#previousElementSibling = child.#previousElementSibling;
      for (let current = previous; current; current = current.#previousSibling) {
        current.#nextElementSibling = child.#nextElementSibling;
        if (current.nodeType === NODE_TYPES.ELEMENT) break;
      }
      for (let current = next; current; current = current.#nextSibling) {
        current.#previousElementSibling = child.#previousElementSibling;
        if (current.nodeType === NODE_TYPES.ELEMENT) break;
      }
      this.#childrenSnapshot = null;
    }
    this.#childNodes.splice(index, 1);
    child.#parentNode = null;
    child.#previousSibling = null;
    child.#nextSibling = null;
    child.#previousElementSibling = null;
    child.#nextElementSibling = null;
    this.#childNodesSnapshot = null;
    return true;
  }

  #invalidateChildSnapshots() {
    this.#childNodesSnapshot = null;
    this.#childrenSnapshot = null;
  }

  [REPLACE_CHILDREN](children) {
    if (this.nodeType !== NODE_TYPES.DOCUMENT && this.nodeType !== NODE_TYPES.ELEMENT && this.nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT) {
      throw new TypeError("Only documents, elements, and fragments can contain children");
    }
    const nextChildren = Array.from(children);
    const uniqueChildren = new Set(nextChildren);
    if (uniqueChildren.size !== nextChildren.length) throw new TypeError("A node cannot appear more than once in a child list");
    for (const child of nextChildren) {
      if (!(child instanceof HTMLNode) || child.nodeType === NODE_TYPES.DOCUMENT || child === this) {
        throw new TypeError("Child lists can contain only non-document nodes");
      }
      for (let ancestor = this; ancestor; ancestor = ancestor.#parentNode) {
        if (ancestor === child) throw new TypeError("A node cannot contain itself or an ancestor");
      }
    }

    for (const child of this.#childNodes) {
      if (!uniqueChildren.has(child)) {
        child.#parentNode = null;
        child.#previousSibling = null;
        child.#nextSibling = null;
        child.#previousElementSibling = null;
        child.#nextElementSibling = null;
      }
    }

    const ownerDocument = this.nodeType === NODE_TYPES.DOCUMENT ? this : this.#ownerDocument;
    let previousElement = null;
    for (let index = 0; index < nextChildren.length; index++) {
      const child = nextChildren[index];
      child.#parentNode = this;
      child.#previousSibling = nextChildren[index - 1] ?? null;
      child.#nextSibling = nextChildren[index + 1] ?? null;
      child.#previousElementSibling = previousElement;
      child.#nextElementSibling = null;
      if (previousElement) previousElement.#nextElementSibling = child;
      if (child.nodeType === NODE_TYPES.ELEMENT) {
        previousElement = child;
      }
      if (child.#ownerDocument !== ownerDocument) {
        const pending = [[child, ownerDocument]];
        while (pending.length) {
          const [current, currentOwnerDocument] = pending.pop();
          current.#ownerDocument = currentOwnerDocument;
          for (const descendant of current.#childNodes) pending.push([descendant, currentOwnerDocument]);
          const content = getTemplateContent(current);
          if (content) {
            pending.push([content, getTemplateContentsOwnerDocument(currentOwnerDocument)]);
          }
        }
      }
    }
    this.#childNodes = nextChildren;
    this.#children = nextChildren.filter(child => child.nodeType === NODE_TYPES.ELEMENT);
    let nextElement = null;
    for (let index = nextChildren.length - 1; index >= 0; index--) {
      const child = nextChildren[index];
      child.#nextElementSibling = nextElement;
      if (child.nodeType === NODE_TYPES.ELEMENT) nextElement = child;
    }
    this.#invalidateChildSnapshots();
  }
}

class CharacterData extends HTMLNode {}
class HTMLCharacterData extends CharacterData {
  constructor(nodeType, nodeName, sourceStart, sourceEnd, data, ownerDocument = null) {
    super(nodeType, nodeName, sourceStart, sourceEnd, ownerDocument);
    CHARACTER_DATA_STORAGE.set(this, String(data));
    SOURCE_ENCODED_CHARACTER_DATA.add(this);
  }

  get data() {
    const raw = CHARACTER_DATA_STORAGE.get(this);
    return this.nodeType === NODE_TYPES.TEXT && !RAW_TEXT_ELEMENTS.has(this.parentNode?.localName?.toLowerCase()) && SOURCE_ENCODED_CHARACTER_DATA.has(this)
      ? decodeHtmlReferences(raw) : raw;
  }
  set data(value) {
    CHARACTER_DATA_STORAGE.set(this, value == null ? "" : String(value));
    SOURCE_ENCODED_CHARACTER_DATA.delete(this);
  }
  get length() { return this.data.length; }
}

class HTMLAttr extends HTMLNode {
  #ownerElement;
  #ownerDocument;
  #record;

  constructor(ownerElement, name, ownerDocument = ownerElement?.ownerDocument ?? null, metadata = null) {
    const record = name?.[ATTRIBUTE_RECORD] ? name : createAttributeRecord(name, "", metadata);
    super(NODE_TYPES.ATTRIBUTE, record.name, -1, -1, ownerDocument);
    this.#ownerElement = ownerElement;
    this.#ownerDocument = ownerDocument;
    this.#record = record;
    ATTRIBUTE_OBJECTS.set(record, this);
  }

  get name() { return this.#record.name; }
  get nodeName() { return this.#record.name; }
  get localName() { return recordLocalName(this.#record); }
  get prefix() { return recordPrefix(this.#record); }
  get namespaceURI() { return recordNamespace(this.#record); }
  get value() {
    return this.#record.sourceEncoded
      ? decodeHtmlReferences(this.#record.value, { inAttribute: true }) : this.#record.value;
  }
  set value(value) {
    this.#record.value = String(value);
    this.#record.sourceEncoded = false;
  }
  get nodeValue() { return this.value; }
  set nodeValue(value) { this.value = value; }
  get textContent() { return this.value; }
  set textContent(value) { this.value = value; }
  get nodeType() { return 2; }
  get ownerElement() { return this.#ownerElement; }
  get ownerDocument() { return this.#ownerElement?.ownerDocument ?? this.#ownerDocument; }

  cloneNode() { return cloneAttribute(this, this.ownerDocument); }
  adopt(document) {
    if (this.#ownerElement) ATTRIBUTE_STORAGE.get(this.#ownerElement).removeRecord(this.#record);
    this.#ownerElement = null;
    this.#ownerDocument = document;
    return this;
  }

  detach(value) {
    this.#ownerDocument = this.#ownerElement?.ownerDocument ?? this.#ownerDocument;
    this.#record.value = value;
    this.#record.sourceEncoded = false;
    this.#ownerElement = null;
  }

  attach(ownerElement) {
    this.#ownerElement = ownerElement;
    this.#ownerDocument = ownerElement.ownerDocument;
  }

  [GET_ATTRIBUTE_RECORD]() { return this.#record; }
}

class HTMLAttributes extends Map {
  // Ordered lookup indexes are allocated only when names collide across expanded names.
  #qualifiedNameRecords = null;
  #localNameRecords = null;
  #nextOrder = 0;
  #hasNamespaceRecords = false;

  set(name, value) {
    const qualifiedName = String(name);
    const parsed = qualifiedName.includes(":") ? parseAttributeQualifiedName(qualifiedName) : null;
    const namespacedMatch = parsed && this.findByLocalName(parsed.localName, record => recordNamespace(record) !== null);
    const record = namespacedMatch ?? this.findByQualifiedName(qualifiedName);
    if (record) {
      this.renameRecord(record, qualifiedName, parsed?.prefix ?? null);
      record.value = value;
      record.sourceEncoded = false;
      return this;
    }
    this.addRecord(createAttributeRecord(String(name), value));
    return this;
  }

  delete(name) {
    const record = this.findByQualifiedName(String(name));
    if (!record) return false;
    this.removeRecord(record);
    return true;
  }

  clear() {
    for (const record of this.records()) this.detachRecord(record);
    super.clear();
    this.#qualifiedNameRecords = null;
    this.#localNameRecords = null;
    this.#nextOrder = 0;
    this.#hasNamespaceRecords = false;
  }

  get(name) { return this.findByQualifiedName(String(name))?.value; }
  has(name) { return Boolean(this.findByQualifiedName(String(name))); }

  *records() { yield* super.values(); }
  *keys() { for (const record of this.records()) yield record.name; }
  *values() { for (const record of this.records()) yield record.value; }
  *entries() { for (const record of this.records()) yield [record.name, record.value]; }
  [Symbol.iterator]() { return this.entries(); }

  forEach(callback, thisArg = undefined) {
    for (const record of this.records()) callback.call(thisArg, record.value, record.name, this);
  }

  findByQualifiedName(name) {
    if (this.#qualifiedNameRecords) return this.#qualifiedNameRecords.get(name)?.[0] ?? null;
    const direct = super.get(attributeNamespaceKey(null, name));
    if (direct) return direct;
    for (const record of this.records()) if (record.name === name) return record;
    return null;
  }

  findByNamespace(namespaceURI, localName) {
    return super.get(attributeNamespaceKey(namespaceURI, localName)) ?? null;
  }

  findByLocalName(localName, predicate = null) {
    const records = this.#localNameRecords?.get(localName);
    if (records) return predicate ? records.find(predicate) ?? null : records[0] ?? null;
    const record = super.get(attributeNamespaceKey(null, localName)) ?? null;
    if (record && (!predicate || predicate(record))) return record;
    for (const candidate of this.records()) {
      if (recordLocalName(candidate) === localName && (!predicate || predicate(candidate))) return candidate;
    }
    return null;
  }

  addRecord(record) {
    const namespaceURI = recordNamespace(record), localName = recordLocalName(record);
    const key = attributeNamespaceKey(namespaceURI, localName);
    const existing = super.get(key);
    if (existing) return existing;
    if (!this.#qualifiedNameRecords && (namespaceURI !== null || record.name !== localName || this.#hasNamespaceRecords)) {
      const qualifiedMatch = this.findByQualifiedName(record.name);
      const localMatch = this.findByLocalName(localName);
      if (qualifiedMatch || localMatch) this.#ensureLookupIndexes();
    }
    if (namespaceURI !== null) this.#hasNamespaceRecords = true;
    if (this.#qualifiedNameRecords) record.order = this.#nextOrder++;
    super.set(key, record);
    if (this.#qualifiedNameRecords) {
      this.#addToIndex(this.#qualifiedNameRecords, record.name, record);
      this.#addToIndex(this.#localNameRecords, localName, record);
    }
    return record;
  }

  updateNamespaceAttribute(namespaceURI, qualifiedName, localName, prefix, value) {
    let record = this.findByNamespace(namespaceURI, localName);
    if (!record) {
      record = createAttributeRecord(qualifiedName, value, { namespaceURI, localName, prefix });
      this.addRecord(record);
      return record;
    }
    this.renameRecord(record, qualifiedName, prefix);
    record.value = value;
    record.sourceEncoded = false;
    return record;
  }

  replaceNamespaceRecord(record) {
    const namespaceURI = recordNamespace(record), localName = recordLocalName(record);
    const key = attributeNamespaceKey(namespaceURI, localName);
    const existing = super.get(key);
    if (!existing) {
      this.addRecord(record);
      return null;
    }
    if (existing === record) return null;
    if (!this.#qualifiedNameRecords &&
        ((this.findByQualifiedName(record.name) && this.findByQualifiedName(record.name) !== existing) ||
         (this.findByLocalName(localName) && this.findByLocalName(localName) !== existing))) this.#ensureLookupIndexes();
    if (this.#qualifiedNameRecords) {
      this.#removeFromIndex(this.#qualifiedNameRecords, existing.name, existing);
      this.#removeFromIndex(this.#localNameRecords, recordLocalName(existing), existing);
    }
    this.detachRecord(existing);
    if (this.#qualifiedNameRecords) record.order = existing.order;
    super.set(key, record);
    if (this.#qualifiedNameRecords) {
      this.#addToIndex(this.#qualifiedNameRecords, record.name, record);
      this.#addToIndex(this.#localNameRecords, localName, record);
    }
    return existing;
  }

  removeRecord(record) {
    const key = attributeNamespaceKey(recordNamespace(record), recordLocalName(record));
    if (super.get(key) !== record) return false;
    if (this.#qualifiedNameRecords) {
      this.#removeFromIndex(this.#qualifiedNameRecords, record.name, record);
      this.#removeFromIndex(this.#localNameRecords, recordLocalName(record), record);
    }
    this.detachRecord(record);
    const removed = super.delete(key);
    if (removed && recordNamespace(record) !== null) {
      this.#hasNamespaceRecords = false;
      for (const current of this.records()) if (recordNamespace(current) !== null) {
        this.#hasNamespaceRecords = true;
        break;
      }
    }
    return removed;
  }

  renameRecord(record, name, prefix) {
    if (record.name !== name) {
      const localName = recordLocalName(record);
      if (!this.#qualifiedNameRecords &&
          ((this.findByQualifiedName(name) && this.findByQualifiedName(name) !== record) ||
           (this.findByLocalName(localName) && this.findByLocalName(localName) !== record))) this.#ensureLookupIndexes();
      if (this.#qualifiedNameRecords) this.#removeFromIndex(this.#qualifiedNameRecords, record.name, record);
      record.name = name;
      if (this.#qualifiedNameRecords) this.#addToIndex(this.#qualifiedNameRecords, record.name, record);
    }
    if (prefix == null) delete record.prefix;
    else record.prefix = prefix;
  }

  #addToIndex(index, key, record) {
    let records = index.get(key);
    if (!records) index.set(key, records = []);
    let position = records.length;
    while (position > 0 && records[position - 1].order > record.order) position--;
    records.splice(position, 0, record);
  }

  #ensureLookupIndexes() {
    if (this.#qualifiedNameRecords) return;
    this.#qualifiedNameRecords = new Map();
    this.#localNameRecords = new Map();
    this.#nextOrder = 0;
    for (const record of this.records()) {
      record.order = this.#nextOrder++;
      this.#addToIndex(this.#qualifiedNameRecords, record.name, record);
      this.#addToIndex(this.#localNameRecords, recordLocalName(record), record);
    }
  }

  #removeFromIndex(index, key, record) {
    const records = index.get(key);
    if (!records) return;
    const position = records.indexOf(record);
    if (position !== -1) records.splice(position, 1);
    if (!records.length) index.delete(key);
  }

  detachRecord(record) {
    const attribute = ATTRIBUTE_OBJECTS.get(record);
    if (attribute?.ownerElement) {
      const value = record.sourceEncoded ? decodeHtmlReferences(record.value, { inAttribute: true }) : record.value;
      attribute.detach(value);
    } else {
      record.sourceEncoded = false;
    }
  }

  [SET_SOURCE_ATTRIBUTE](name, value, metadata = null) {
    const record = createAttributeRecord(name, value, metadata);
    record.sourceEncoded = true;
    this.addRecord(record);
  }

  isSourceEncoded(name) {
    return typeof name === "object" && name?.[ATTRIBUTE_RECORD]
      ? name.sourceEncoded : Boolean(this.findByQualifiedName(String(name))?.sourceEncoded);
  }

  getAttributeObject(ownerElement, name) {
    const record = this.findByQualifiedName(String(name));
    return record ? this.getAttributeObjectForRecord(ownerElement, record) : null;
  }

  getAttributeObjectNS(ownerElement, namespaceURI, localName) {
    const record = this.findByNamespace(namespaceURI, toDOMString(localName));
    return record ? this.getAttributeObjectForRecord(ownerElement, record) : null;
  }

  getAttributeObjectForRecord(ownerElement, record) {
    let attribute = ATTRIBUTE_OBJECTS.get(record);
    if (!attribute) attribute = new HTMLAttr(ownerElement, record, ownerElement?.ownerDocument ?? null);
    return attribute;
  }
}

function attributeNamespaceKey(namespaceURI, localName) {
  // Null-namespace names are legal qualified names; the JSON marker cannot be a valid XML name.
  return namespaceURI === null ? localName : JSON.stringify([namespaceURI, localName]);
}

function createAttributeRecord(name, value, metadata = null) {
  const record = {
    [ATTRIBUTE_RECORD]: true,
    name: String(name),
    value,
    sourceEncoded: false
  };
  const namespaceURI = metadata?.namespaceURI ?? null;
  const localName = metadata?.localName ?? record.name;
  const prefix = metadata?.prefix ?? null;
  if (namespaceURI !== null) record.namespaceURI = namespaceURI;
  if (localName !== record.name) record.localName = localName;
  if (prefix !== null) record.prefix = prefix;
  return record;
}

function recordNamespace(record) { return record.namespaceURI ?? null; }
function recordLocalName(record) { return record.localName ?? record.name; }
function recordPrefix(record) { return record.prefix ?? null; }

function attributeRecordFor(attribute) { return attribute[GET_ATTRIBUTE_RECORD](); }

const EMPTY_ATTRIBUTES = Object.freeze({
  size: 0,
  has() { return false; },
  get() { return undefined; },
  *keys() {},
  *[Symbol.iterator]() {},
  getAttributeObject() { return null; }
});

function getElementAttributes(element) {
  return ATTRIBUTE_STORAGE.get(element) ?? EMPTY_ATTRIBUTES;
}

function ensureElementAttributes(element) {
  let attributes = ATTRIBUTE_STORAGE.get(element);
  if (!attributes) {
    attributes = new HTMLAttributes();
    ATTRIBUTE_STORAGE.set(element, attributes);
  }
  return attributes;
}

class HTMLNamedNodeMap {
  constructor(ownerElement) {
    ATTRIBUTE_COLLECTION_OWNERS.set(this, ownerElement);
    return new Proxy(this, {
      get(target, property) {
        if (typeof property === "string" && /^(0|[1-9]\d*)$/.test(property)) {
          return target.item(Number(property));
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
  }

  get length() { return getElementAttributes(ATTRIBUTE_COLLECTION_OWNERS.get(this)).size; }

  item(index) {
    if (!Number.isInteger(index) || index < 0) return null;
    const ownerElement = ATTRIBUTE_COLLECTION_OWNERS.get(this);
    const attributes = getElementAttributes(ownerElement);
    let current = 0;
    if (attributes instanceof HTMLAttributes) for (const record of attributes.records()) {
      if (current++ === index) return attributes.getAttributeObjectForRecord(ownerElement, record);
    }
    return null;
  }

  getNamedItem(name) {
    name = String(name);
    const ownerElement = ATTRIBUTE_COLLECTION_OWNERS.get(this);
    return getElementAttributes(ownerElement).getAttributeObject(ownerElement, name);
  }

  getNamedItemNS(namespaceURI, localName) {
    if (arguments.length < 2) throw new TypeError("Failed to execute 'getNamedItemNS': 2 arguments required");
    const ownerElement = ATTRIBUTE_COLLECTION_OWNERS.get(this);
    const attributes = getElementAttributes(ownerElement);
    const namespace = normalizeNamespaceURI(namespaceURI);
    const local = toDOMString(localName);
    return attributes instanceof HTMLAttributes
      ? attributes.getAttributeObjectNS(ownerElement, namespace, local) : null;
  }

  setNamedItemNS(attribute) {
    const ownerElement = ATTRIBUTE_COLLECTION_OWNERS.get(this);
    if (!(attribute instanceof HTMLAttr)) throw new TypeError("setNamedItemNS expects an Attr");
    if (attribute.ownerElement && attribute.ownerElement !== ownerElement) {
      throw domError("InUseAttributeError", "The attribute is already in use by another element");
    }
    const attributes = ensureElementAttributes(ownerElement);
    const record = attributeRecordFor(attribute);
    const existing = attributes.findByNamespace(recordNamespace(record), recordLocalName(record));
    if (existing === record) return null;
    const replaced = existing ? attributes.getAttributeObjectForRecord(ownerElement, existing) : null;
    if (existing) attributes.replaceNamespaceRecord(record);
    else attributes.addRecord(record);
    attribute.attach(ownerElement);
    return replaced;
  }

  removeNamedItemNS(namespaceURI, localName) {
    if (arguments.length < 2) throw new TypeError("Failed to execute 'removeNamedItemNS': 2 arguments required");
    const ownerElement = ATTRIBUTE_COLLECTION_OWNERS.get(this);
    const namespace = normalizeNamespaceURI(namespaceURI);
    const local = toDOMString(localName);
    const attributes = getElementAttributes(ownerElement);
    if (!(attributes instanceof HTMLAttributes)) throw domError("NotFoundError", `The attribute ${local} was not found`);
    const record = attributes.findByNamespace(namespace, local);
    if (!record) throw domError("NotFoundError", `The attribute ${local} was not found`);
    const attribute = attributes.getAttributeObjectForRecord(ownerElement, record);
    attributes.removeRecord(record);
    return attribute;
  }

  *[Symbol.iterator]() {
    const ownerElement = ATTRIBUTE_COLLECTION_OWNERS.get(this);
    const attributes = getElementAttributes(ownerElement);
    if (attributes instanceof HTMLAttributes) for (const record of attributes.records()) {
      yield attributes.getAttributeObjectForRecord(ownerElement, record);
    }
  }

  get [Symbol.toStringTag]() { return "NamedNodeMap"; }
}

export function getInternalAttributes(element, createIfMissing = true) {
  if (!(element instanceof HTMLNode) || element.nodeType !== NODE_TYPES.ELEMENT) return ATTRIBUTE_STORAGE.get(element);
  let attributes = ATTRIBUTE_STORAGE.get(element);
  if (!attributes && createIfMissing) {
    attributes = new HTMLAttributes();
    ATTRIBUTE_STORAGE.set(element, attributes);
  }
  return attributes ?? EMPTY_ATTRIBUTES;
}

export function getInternalAttributeRecords(element) {
  const attributes = ATTRIBUTE_STORAGE.get(element);
  return attributes instanceof HTMLAttributes ? attributes.records() : EMPTY_ATTRIBUTE_RECORDS;
}

function setInternalAttributes(element, attributes) {
  if (attributes?.size) ATTRIBUTE_STORAGE.set(element, attributes);
  else ATTRIBUTE_STORAGE.delete(element);
}

export function isSourceEncodedCharacterData(node) {
  return SOURCE_ENCODED_CHARACTER_DATA.has(node);
}

export function isLegacyScannerNode(node) {
  const ownerDocument = node?.nodeType === NODE_TYPES.DOCUMENT ? node : node?.ownerDocument;
  return LEGACY_SCANNER_DOCUMENTS.has(ownerDocument);
}

export function isSourceEncodedAttribute(attributes, name) {
  return attributes instanceof HTMLAttributes && attributes.isSourceEncoded(name);
}

/** Internal structural primitive shared by HTMLScanner content mutations. */
export function replaceChildren(parent, children) {
  const requestedChildren = Array.from(children);
  replaceChildrenInternal(parent, expandFragmentChildren(requestedChildren, parent));
  return parent.childNodes;
}

function internalChildNodes(node) { return node[GET_CHILD_NODES](); }
function internalChildren(node) { return node[GET_CHILDREN](); }

function appendDetachedNode(parent, node) {
  if (!(parent instanceof HTMLNode) ||
      (parent.nodeType !== NODE_TYPES.ELEMENT && parent.nodeType !== NODE_TYPES.DOCUMENT && parent.nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT) ||
      node.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT || node.parentNode !== null) return false;

  const ownerDocument = parent.nodeType === NODE_TYPES.DOCUMENT ? parent : parent.ownerDocument;
  if (node.ownerDocument !== ownerDocument) return false;
  for (let ancestor = parent; ancestor; ancestor = ancestor.parentNode) {
    if (ancestor === node) throw hierarchyError("A node cannot contain itself or an ancestor");
  }

  if (parent.nodeType === NODE_TYPES.DOCUMENT) {
    if (node.nodeType === NODE_TYPES.TEXT) throw hierarchyError("A document cannot contain text nodes");
    if (node.nodeType === NODE_TYPES.ELEMENT && parent.documentElement) {
      throw hierarchyError("A document can contain only one element");
    }
    if (node.nodeType === NODE_TYPES.DOCUMENT_TYPE) {
      for (const child of internalChildNodes(parent)) {
        if (child.nodeType === NODE_TYPES.DOCUMENT_TYPE || child.nodeType === NODE_TYPES.ELEMENT) {
          throw hierarchyError("A document can contain one doctype before its element");
        }
      }
    }
  } else if (node.nodeType === NODE_TYPES.DOCUMENT_TYPE) {
    throw hierarchyError("A document type can only be a child of a document");
  }

  parent[ATTACH_CHILD](node);
  return true;
}

function replaceChildrenInternal(parent, nextChildren) {
  if (!(parent instanceof HTMLNode) || (parent.nodeType !== NODE_TYPES.ELEMENT && parent.nodeType !== NODE_TYPES.DOCUMENT && parent.nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT)) {
    throw hierarchyError("Only documents, elements, and fragments can contain children");
  }
  if (new Set(nextChildren).size !== nextChildren.length) throw hierarchyError("A node cannot appear more than once in a child list");
  for (const child of nextChildren) {
    if (!(child instanceof HTMLNode) || !isInsertableNode(child)) throw hierarchyError("This node type cannot be inserted into a child list");
    for (let ancestor = parent; ancestor; ancestor = ancestor.parentNode) {
      if (ancestor === child) throw hierarchyError("A node cannot contain itself or an ancestor");
    }
  }

  validateDocumentChildren(parent, nextChildren);
  const moving = new Set(nextChildren.filter(child => child.parentNode && child.parentNode !== parent));
  const sourceParents = new Map();
  for (const child of moving) {
    const source = child.parentNode;
    if (!sourceParents.has(source)) sourceParents.set(source, internalChildNodes(source).filter(sibling => !moving.has(sibling)));
  }
  for (const [source, sourceChildren] of sourceParents) source[REPLACE_CHILDREN](sourceChildren);
  parent[REPLACE_CHILDREN](nextChildren);
  return parent;
}

function isChildContainer(parent) {
  return parent instanceof HTMLNode && (parent.nodeType === NODE_TYPES.ELEMENT ||
    parent.nodeType === NODE_TYPES.DOCUMENT || parent.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT);
}

function validateSingleInsertion(parent, node, referenceNode) {
  if (!isChildContainer(parent)) throw hierarchyError("Only documents, elements, and fragments can contain children");
  if (!(node instanceof HTMLNode) || !isInsertableNode(node)) throw hierarchyError("This node type cannot be inserted");
  for (let ancestor = parent; ancestor; ancestor = ancestor.parentNode) {
    if (ancestor === node) throw hierarchyError("A node cannot contain itself or an ancestor");
  }
  if (referenceNode !== null && referenceNode.parentNode !== parent) {
    throw domError("NotFoundError", "The reference node is not a child of this node");
  }
  if (parent.nodeType === NODE_TYPES.DOCUMENT) {
    const children = internalChildNodes(parent).slice();
    if (node.parentNode === parent) children.splice(children.indexOf(node), 1);
    const index = referenceNode === null ? children.length : children.indexOf(referenceNode);
    children.splice(index, 0, node);
    validateDocumentChildren(parent, children);
  } else if (node.nodeType === NODE_TYPES.DOCUMENT_TYPE) {
    throw hierarchyError("A document type can only be a child of a document");
  }
}

function detachNode(node) {
  const parent = node.parentNode;
  if (parent) parent[DETACH_CHILD](node);
  return parent;
}

function insertAt(parent, node, index) {
  const ownerDocument = parent.nodeType === NODE_TYPES.DOCUMENT ? parent : parent.ownerDocument;
  if (node.ownerDocument !== ownerDocument) setOwnerDocument(node, ownerDocument);
  parent[INSERT_CHILD](node, index);
}

function isInsertableNode(node) {
  return node.nodeType === NODE_TYPES.ELEMENT || node.nodeType === NODE_TYPES.TEXT ||
    node.nodeType === NODE_TYPES.COMMENT || node.nodeType === NODE_TYPES.DOCUMENT_TYPE;
}

function expandFragmentChildren(children, parent) {
  let expanded = null;
  for (let index = 0; index < children.length; index++) {
    const child = children[index];
    if (child === parent) throw hierarchyError("A node cannot contain itself");
    if (child instanceof HTMLNode && child.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT) {
      if (!expanded) expanded = children.slice(0, index);
      expanded.push(...internalChildNodes(child));
    } else if (expanded) {
      expanded.push(child);
    }
  }
  if (!expanded) return children;
  const lastNodeArgument = new Map();
  for (let index = 0; index < expanded.length; index++) lastNodeArgument.set(expanded[index], index);
  return expanded.filter((child, index) => lastNodeArgument.get(child) === index);
}

function validateDocumentChildren(parent, children) {
  if (parent.nodeType !== NODE_TYPES.DOCUMENT) {
    if (children.some(child => child.nodeType === NODE_TYPES.DOCUMENT_TYPE)) throw hierarchyError("A document type can only be a child of a document");
    return;
  }
  let elementCount = 0;
  let doctypeCount = 0;
  let sawElement = false;
  for (const child of children) {
    if (child.nodeType === NODE_TYPES.TEXT) throw hierarchyError("A document cannot contain text nodes");
    if (child.nodeType === NODE_TYPES.ELEMENT && ++elementCount > 1) throw hierarchyError("A document can contain only one element");
    if (child.nodeType === NODE_TYPES.DOCUMENT_TYPE) {
      if (++doctypeCount > 1 || sawElement) throw hierarchyError("A document can contain one doctype before its element");
    }
    if (child.nodeType === NODE_TYPES.ELEMENT) sawElement = true;
  }
}

function insertNode(parent, node, referenceNode) {
  if (!isChildContainer(parent)) throw hierarchyError("Only documents, elements, and fragments can contain children");
  if (node instanceof HTMLAttr) throw hierarchyError("Attributes cannot be inserted as children");
  if (!(node instanceof HTMLNode)) throw new TypeError("The inserted value must be a persistent node");
  if (node.nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT && !isInsertableNode(node)) throw hierarchyError("This node type cannot be inserted");
  if (referenceNode !== null && (!(referenceNode instanceof HTMLNode) || referenceNode.parentNode !== parent)) {
    throw domError("NotFoundError", "The reference node is not a child of this node");
  }
  if (node === referenceNode) return node;
  if (referenceNode === null && appendDetachedNode(parent, node)) return node;
  if (node.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT) {
    if (parent === node) throw hierarchyError("A fragment cannot be inserted into itself");
    const next = internalChildNodes(parent).slice();
    const index = referenceNode === null ? next.length : next.indexOf(referenceNode);
    next.splice(index, 0, ...internalChildNodes(node));
    replaceChildrenInternal(parent, next);
    return node;
  }
  validateSingleInsertion(parent, node, referenceNode);
  if (node.parentNode === parent && (node.nextSibling === referenceNode || (referenceNode === null && node === parent.lastChild))) return node;
  detachNode(node);
  const index = referenceNode === null ? internalChildNodes(parent).length : internalChildNodes(parent).indexOf(referenceNode);
  insertAt(parent, node, index);
  return node;
}

function replaceChildNode(parent, node, oldChild) {
  if (node instanceof HTMLAttr) throw hierarchyError("Attributes cannot be inserted as children");
  if (!(node instanceof HTMLNode)) throw new TypeError("The replacement value must be a persistent node");
  if (node.nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT && !isInsertableNode(node)) throw hierarchyError("This node type cannot be inserted");
  if (node === oldChild) return oldChild;
  const oldIndex = internalChildNodes(parent).indexOf(oldChild);
  if (node.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT) {
    const next = internalChildNodes(parent).slice();
    next.splice(oldIndex, 1, ...internalChildNodes(node));
    replaceChildrenInternal(parent, next);
    return oldChild;
  }
  if (oldIndex < 0) throw domError("NotFoundError", "The node to be replaced is not a child of this node");
  if (!isChildContainer(parent)) throw hierarchyError("Only documents, elements, and fragments can contain children");
  if (!isInsertableNode(node)) throw hierarchyError("This node type cannot be inserted");
  for (let ancestor = parent; ancestor; ancestor = ancestor.parentNode) {
    if (ancestor === node) throw hierarchyError("A node cannot contain itself or an ancestor");
  }
  const nodeIndex = node.parentNode === parent ? internalChildNodes(parent).indexOf(node) : -1;
  const insertIndex = oldIndex - (nodeIndex !== -1 && nodeIndex < oldIndex ? 1 : 0);
  if (parent.nodeType === NODE_TYPES.DOCUMENT) {
    const next = internalChildNodes(parent).filter(child => child !== oldChild && child !== node);
    next.splice(insertIndex, 0, node);
    validateDocumentChildren(parent, next);
  } else if (node.nodeType === NODE_TYPES.DOCUMENT_TYPE) {
    throw hierarchyError("A document type can only be a child of a document");
  }
  detachNode(node);
  detachNode(oldChild);
  insertAt(parent, node, Math.min(insertIndex, internalChildNodes(parent).length));
  return oldChild;
}

function convertNodeArguments(parent, values) {
  const document = parent.nodeType === NODE_TYPES.DOCUMENT ? parent : parent.ownerDocument;
  const converted = [];
  const lastNodeArgument = new Map();
  for (let index = 0; index < values.length; index++) {
    if (values[index] instanceof HTMLNode) lastNodeArgument.set(values[index], index);
  }
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    let node;
    if (value instanceof HTMLNode) {
      if (lastNodeArgument.get(value) !== index) continue;
      node = value;
    }
    else if (value instanceof HTMLAttr) throw hierarchyError("Attributes cannot be inserted as children");
    else if (value && typeof value.nodeType === "number") throw hierarchyError("Only persistent DOM nodes can be inserted");
    else node = document.createTextNode(String(value));
    converted.push(node);
  }
  return converted;
}

function insertSequence(parent, values, position) {
  if (parent.nodeType !== NODE_TYPES.ELEMENT && parent.nodeType !== NODE_TYPES.DOCUMENT && parent.nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT) {
    throw hierarchyError("Only documents, elements, and fragments can contain children");
  }
  if (values.length === 0) return;
  if (position === "append" && values.length === 1 && values[0] instanceof HTMLNode) {
    insertNode(parent, values[0], null);
    return;
  }
  const nodes = expandFragmentChildren(convertNodeArguments(parent, values), parent);
  const moving = new Set(nodes.filter(node => node.parentNode === parent));
  const next = internalChildNodes(parent).filter(child => !moving.has(child));
  next.splice(position === "prepend" ? 0 : next.length, 0, ...nodes);
  replaceChildrenInternal(parent, next);
}

function insertRelative(node, values, position) {
  const parent = node.parentNode;
  if (!parent || values.length === 0) return;
  const nodes = expandFragmentChildren(convertNodeArguments(parent, values), parent).filter(candidate => candidate !== node);
  if (nodes.length === 0) return;
  if (nodes.length === 1 && nodes[0].nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT) {
    insertNode(parent, nodes[0], position === "before" ? node : node.nextSibling);
    return;
  }
  const moving = new Set(nodes.filter(candidate => candidate.parentNode === parent));
  const next = internalChildNodes(parent).filter(child => !moving.has(child));
  const referenceIndex = next.indexOf(node);
  if (referenceIndex < 0) return;
  next.splice(position === "before" ? referenceIndex : referenceIndex + 1, 0, ...nodes);
  replaceChildrenInternal(parent, next);
}

/** Internal node replacement primitive; a detached node remains detached. */
export function replaceNode(node, replacements) {
  if (!(node instanceof HTMLNode)) throw new TypeError("replaceNode expects a persistent node");
  const replacementNodes = Array.from(replacements);
  const parent = node.parentNode;
  if (!parent) return [];
  const children = internalChildNodes(parent);
  const index = children.indexOf(node);
  if (index === -1) return [];
  if (replacementNodes.length === 0) {
    detachNode(node);
    return [];
  }
  if (replacementNodes.length === 1 && replacementNodes[0] instanceof HTMLNode && replacementNodes[0].nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT) {
    replaceChildNode(parent, replacementNodes[0], node);
    return replacementNodes;
  }
  const nextChildren = children.slice();
  nextChildren.splice(index, 1, ...replacementNodes);
  replaceChildrenInternal(parent, nextChildren);
  return replacementNodes;
}

class HTMLDocumentType extends HTMLNode {
  constructor(name, publicId, systemId, sourceStart, sourceEnd, ownerDocument = null) {
    super(NODE_TYPES.DOCUMENT_TYPE, name, sourceStart, sourceEnd, ownerDocument);
    Object.defineProperties(this, {
      name: { value: name, enumerable: true },
      publicId: { value: publicId, enumerable: true },
      systemId: { value: systemId, enumerable: true }
    });
  }
}

class HTMLDocumentFragment extends HTMLNode {
  constructor(ownerDocument) { super(NODE_TYPES.DOCUMENT_FRAGMENT, "#document-fragment", -1, -1, ownerDocument); }
}

class Document extends HTMLNode {
  constructor(source, metadata = {}, active = true) {
    super(NODE_TYPES.DOCUMENT, "#document", 0, source.length);
    this.source = source;
    this.sourceLength = source.length;
    this.consumedLength = 0;
    this._metadata = Object.keys(metadata).length ? Object.freeze({ ...metadata }) : EMPTY_DOCUMENT_METADATA;
    this._defaultView = active ? new HTMLWindow(this) : null;
  }

  get defaultView() { return this._defaultView; }
  get doctype() { return internalChildNodes(this).find(node => node.nodeType === NODE_TYPES.DOCUMENT_TYPE) ?? null; }
  get contentType() { return this._metadata.contentType ?? "text/html"; }
  get characterSet() { return this._metadata.characterSet ?? this._metadata.charset ?? "UTF-8"; }
  get charset() { return this.characterSet; }
  get compatMode() { return this._metadata.compatMode ?? "CSS1Compat"; }
  get URL() { return this._metadata.url ?? this._metadata.URL ?? ""; }
  get documentURI() { return this._metadata.documentURI ?? this.URL; }
  get baseURI() { return this._metadata.baseURI ?? this.documentURI; }

  get documentElement() { return this.firstElementChild; }

  createElement(tagName) {
    if (arguments.length === 0) throw new TypeError("Failed to execute 'createElement': 1 argument required");
    const name = String(tagName);
    if (!isXMLName(name)) throw domError("InvalidCharacterError", `Invalid element name: ${name}`);
    const localName = asciiLower(name);
    return createElementNode({
      nodeName: localName.toUpperCase(), tagName: localName.toUpperCase(), localName,
      namespaceURI: HTML_NAMESPACE, ownerDocument: this, isHTML: true
    });
  }

  createElementNS(namespaceURI, qualifiedName) {
    if (arguments.length < 2) throw new TypeError("Failed to execute 'createElementNS': 2 arguments required");
    const namespaceValue = namespaceURI == null ? null : String(namespaceURI);
    const namespace = namespaceValue === "" ? null : namespaceValue;
    const name = String(qualifiedName);
    const parsed = parseQualifiedName(name);
    if (!parsed) throw domError("InvalidCharacterError", `Invalid qualified name: ${name}`);
    validateNamespace(namespace, parsed.prefix, name);
    return createElementNode({
      nodeName: name, tagName: name, localName: parsed.localName,
      prefix: parsed.prefix, namespaceURI: namespace, ownerDocument: this,
      isHTML: namespace === HTML_NAMESPACE
    });
  }

  createTextNode(data) {
    if (arguments.length === 0) throw new TypeError("Failed to execute 'createTextNode': 1 argument required");
    return makeText(String(data), -1, -1, false, false, this);
  }

  createComment(data) {
    if (arguments.length === 0) throw new TypeError("Failed to execute 'createComment': 1 argument required");
    return makeText(String(data), -1, -1, true, false, this);
  }

  createDocumentFragment() {
    return createDocumentFragment(this);
  }

  createAttribute(name) {
    if (arguments.length === 0) throw new TypeError("Failed to execute 'createAttribute': 1 argument required");
    const requestedName = String(name);
    if (!isXMLName(requestedName)) throw domError("InvalidCharacterError", `Invalid attribute name: ${requestedName}`);
    return new HTMLAttr(null, asciiLower(requestedName), this);
  }

  createAttributeNS(namespaceURI, qualifiedName) {
    if (arguments.length < 2) throw new TypeError("Failed to execute 'createAttributeNS': 2 arguments required");
    const namespace = normalizeNamespaceURI(namespaceURI);
    const name = toDOMString(qualifiedName);
    const parsed = parseAttributeQualifiedName(name);
    if (!parsed) throw domError("InvalidCharacterError", `Invalid qualified name: ${name}`);
    validateNamespace(namespace, parsed.prefix, name);
    return new HTMLAttr(null, name, this, {
      namespaceURI: namespace, localName: parsed.localName, prefix: parsed.prefix
    });
  }

  importNode(node, deep = false) {
    if (arguments.length === 0) throw new TypeError("importNode requires a node");
    if (node?.nodeType === NODE_TYPES.DOCUMENT) throw domError("NotSupportedError", "Documents cannot be imported");
    if (!(node instanceof HTMLNode) && !(node instanceof HTMLAttr)) throw new TypeError("importNode expects a persistent node");
    return clonePersistentNode(node, Boolean(deep), this);
  }

  adoptNode(node) {
    if (arguments.length === 0) throw new TypeError("adoptNode requires a node");
    if (node?.nodeType === NODE_TYPES.DOCUMENT) throw domError("NotSupportedError", "Documents cannot be adopted");
    if (node instanceof HTMLAttr) return node.adopt(this);
    if (!(node instanceof HTMLNode)) throw new TypeError("adoptNode expects a persistent node");
    if (node.parentNode) detachNode(node);
    setOwnerDocument(node, this);
    return node;
  }

  get head() {
    const root = this.documentElement;
    return root?.localName === "html" ? internalChildren(root).find(node => node.localName === "head") ?? null : null;
  }

  get body() {
    const root = this.documentElement;
    return root?.localName === "html" ? internalChildren(root).find(node => node.localName === "body") ?? null : null;
  }
}

class HTMLDocument extends Document {}

class Element extends HTMLNode {}
class HTMLElement extends Element {}
class HTMLTemplateElement extends HTMLElement {}
class SVGElement extends Element {}
class MathMLElement extends Element {}
class Text extends HTMLCharacterData {
  constructor(data = "", start = -1, end = -1, ownerDocument = null, sourceEncoded = false) {
    super(NODE_TYPES.TEXT, "#text", start, end, data, ownerDocument);
    if (!sourceEncoded) SOURCE_ENCODED_CHARACTER_DATA.delete(this);
  }
}
class Comment extends HTMLCharacterData {
  constructor(data = "", start = -1, end = -1, ownerDocument = null, sourceEncoded = false) {
    super(NODE_TYPES.COMMENT, "#comment", start, end, data, ownerDocument);
    if (!sourceEncoded) SOURCE_ENCODED_CHARACTER_DATA.delete(this);
  }
}

class HTMLWindow {
  constructor(document) {
    this.document = document;
    this.window = this;
    this.self = this;
  }
}

const NODE_CONSTANTS = Object.freeze({ ELEMENT_NODE: 1, ATTRIBUTE_NODE: 2, TEXT_NODE: 3, CDATA_SECTION_NODE: 4,
  PROCESSING_INSTRUCTION_NODE: 7, COMMENT_NODE: 8, DOCUMENT_NODE: 9, DOCUMENT_TYPE_NODE: 10, DOCUMENT_FRAGMENT_NODE: 11,
  DOCUMENT_POSITION_DISCONNECTED: 1, DOCUMENT_POSITION_PRECEDING: 2, DOCUMENT_POSITION_FOLLOWING: 4,
  DOCUMENT_POSITION_CONTAINS: 8, DOCUMENT_POSITION_CONTAINED_BY: 16, DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC: 32 });

const WINDOW_INTERFACES = Object.freeze(Object.fromEntries(Object.entries({
  Node: HTMLNode.prototype, Element: Element.prototype, HTMLElement: HTMLElement.prototype,
  Document: Document.prototype, HTMLDocument: HTMLDocument.prototype, CharacterData: CharacterData.prototype,
  Text: Text.prototype, Comment: Comment.prototype, Attr: HTMLAttr.prototype,
  DocumentType: HTMLDocumentType.prototype, DocumentFragment: HTMLDocumentFragment.prototype,
  HTMLTemplateElement: HTMLTemplateElement.prototype, SVGElement: SVGElement.prototype,
  MathMLElement: MathMLElement.prototype, NamedNodeMap: HTMLNamedNodeMap.prototype, Window: HTMLWindow.prototype
}).map(([name, prototype]) => {
  const ctor = function DOMInterface(...args) {
    if (name === "Text" && new.target) return new Text(args[0] ?? "");
    if (name === "Comment" && new.target) return new Comment(args[0] ?? "");
    throw new TypeError(`Illegal constructor: ${name}`);
  };
  Object.defineProperty(ctor, "name", { value: name });
  ctor.prototype = prototype;
  Object.defineProperty(prototype, "constructor", { value: ctor, writable: true, configurable: true });
  if (name === "Node") for (const [constant, value] of Object.entries(NODE_CONSTANTS)) Object.defineProperty(ctor, constant, { value, enumerable: true });
  return [name, ctor];
})));

for (const [name, value] of Object.entries(NODE_CONSTANTS)) Object.defineProperty(HTMLNode.prototype, name, { value, configurable: true });
for (const name of Object.keys(WINDOW_INTERFACES)) {
  Object.defineProperty(HTMLWindow.prototype, name, { get() { return WINDOW_INTERFACES[name]; }, enumerable: true, configurable: false });
}

function getTemplateContentsOwnerDocument(document) {
  if (!document) return null;
  let ownerDocument = TEMPLATE_CONTENT_OWNER_DOCUMENTS.get(document);
  if (!ownerDocument) {
    ownerDocument = new HTMLDocument("", {}, false);
    TEMPLATE_CONTENT_OWNER_DOCUMENTS.set(document, ownerDocument);
  }
  return ownerDocument;
}

function createDocumentFragment(ownerDocument) {
  return new HTMLDocumentFragment(ownerDocument);
}

function initializeTemplateContent(element, ownerDocument) {
  if (element.namespaceURI !== HTML_NAMESPACE || element.localName !== "template" || TEMPLATE_CONTENTS.has(element)) return;
  const contentOwnerDocument = getTemplateContentsOwnerDocument(ownerDocument);
  if (LEGACY_SCANNER_DOCUMENTS.has(ownerDocument)) LEGACY_SCANNER_DOCUMENTS.add(contentOwnerDocument);
  const content = createDocumentFragment(contentOwnerDocument);
  TEMPLATE_CONTENTS.set(element, content);
  TEMPLATE_CONTENT_HOSTS.set(content, element);
  Object.defineProperty(element, "content", { get: () => content, enumerable: true });
}

export function getTemplateContent(element) {
  return TEMPLATE_CONTENTS.get(element) ?? null;
}

function setOwnerDocument(root, document) {
  const pending = [[root, document]];
  while (pending.length) {
    const [node, ownerDocument] = pending.pop();
    node[SET_OWNER_DOCUMENT](ownerDocument);
    for (const child of internalChildNodes(node)) pending.push([child, ownerDocument]);
    const content = getTemplateContent(node);
    if (content) pending.push([content, getTemplateContentsOwnerDocument(ownerDocument)]);
  }
}

function cloneAttribute(attribute, ownerDocument) {
  const clone = new HTMLAttr(null, attribute.name, ownerDocument, {
    namespaceURI: attribute.namespaceURI,
    localName: attribute.localName,
    prefix: attribute.prefix
  });
  clone.value = attribute.value;
  return clone;
}

function cloneElement(element, ownerDocument) {
  const originalAttributes = getElementAttributes(element);
  let attributes = null;
  if (originalAttributes.size) {
    attributes = new HTMLAttributes();
    for (const record of originalAttributes.records()) {
      const clone = createAttributeRecord(record.name, record.value, record);
      clone.sourceEncoded = record.sourceEncoded;
      attributes.addRecord(clone);
    }
  }
  const clone = createElementNode({
    nodeName: element.nodeName,
    tagName: element.tagName,
    localName: element.localName,
    namespaceURI: element.namespaceURI,
    prefix: element.prefix,
    ownerDocument,
    isHTML: element.namespaceURI === HTML_NAMESPACE,
    attributes
  });
  clone.isSelfClosing = Boolean(element.isSelfClosing);
  if (getTemplateContent(element)) initializeTemplateContent(clone, ownerDocument);
  return clone;
}

function cloneNodeShallow(node, ownerDocument) {
  if (node instanceof HTMLAttr) return cloneAttribute(node, ownerDocument);
  if (node.nodeType === NODE_TYPES.ELEMENT) return cloneElement(node, ownerDocument);
  if (node.nodeType === NODE_TYPES.TEXT || node.nodeType === NODE_TYPES.COMMENT) {
    const sourceEncoded = isSourceEncodedCharacterData(node);
    const value = sourceEncoded ? getRawCharacterData(node) : node.data;
    return makeText(value, -1, -1, node.nodeType === NODE_TYPES.COMMENT, sourceEncoded, ownerDocument);
  }
  if (node.nodeType === NODE_TYPES.DOCUMENT_TYPE) {
    return new HTMLDocumentType(node.name, node.publicId, node.systemId, -1, -1, ownerDocument);
  }
  if (node.nodeType === NODE_TYPES.DOCUMENT) return new HTMLDocument("");
  if (node.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT) return createDocumentFragment(ownerDocument);
  throw new TypeError("Unsupported node type for cloning");
}

function clonePersistentNode(node, deep, ownerDocument) {
  const clone = cloneNodeShallow(node, ownerDocument);
  if (!deep || !(node instanceof HTMLNode) || (node.nodeType !== NODE_TYPES.ELEMENT && node.nodeType !== NODE_TYPES.DOCUMENT && node.nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT)) return clone;
  const childOwnerDocument = clone.nodeType === NODE_TYPES.DOCUMENT ? clone : ownerDocument;
  const pending = [[node, clone]];
  while (pending.length) {
    const [sourceParent, cloneParent] = pending.pop();
    const sourceChildren = internalChildNodes(sourceParent);
    const clonedChildren = sourceChildren.map(child => cloneNodeShallow(child, childOwnerDocument));
    replaceChildrenInternal(cloneParent, clonedChildren);
    for (let index = sourceChildren.length - 1; index >= 0; index--) {
      const child = sourceChildren[index];
      if (child.nodeType === NODE_TYPES.ELEMENT || child.nodeType === NODE_TYPES.DOCUMENT || child.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT) {
        pending.push([child, clonedChildren[index]]);
      }
    }
    for (let index = sourceChildren.length - 1; index >= 0; index--) {
      const sourceContent = getTemplateContent(sourceChildren[index]);
      const cloneContent = getTemplateContent(clonedChildren[index]);
      if (sourceContent && cloneContent) pending.push([sourceContent, cloneContent]);
    }
    const sourceContent = getTemplateContent(sourceParent);
    const cloneContent = getTemplateContent(cloneParent);
    if (sourceContent && cloneContent && deep) pending.push([sourceContent, cloneContent]);
  }
  return clone;
}

function append(parent, child) {
  parent[ATTACH_CHILD](child);
  return child;
}

function makeText(value, start, end, comment = false, sourceEncoded = true, ownerDocument = null) {
  const DataClass = comment ? Comment : Text;
  return new DataClass(value, start, end, ownerDocument, sourceEncoded);
}

function findElements(root, predicate) {
  const result = [];
  const pending = [...(root ? internalChildNodes(root) : [])].reverse();
  while (pending.length) {
    const node = pending.pop();
    if (node.nodeType !== NODE_TYPES.ELEMENT) continue;
    if (predicate(node)) result.push(node);
    for (let i = internalChildNodes(node).length - 1; i >= 0; i--) pending.push(internalChildNodes(node)[i]);
  }
  return result;
}

function nodesEqual(left, right) {
  if (left === right) return true;
  if (!right || left.nodeType !== right.nodeType || left.nodeName !== right.nodeName) return false;
  if (left.nodeType === NODE_TYPES.TEXT || left.nodeType === NODE_TYPES.COMMENT) return left.data === right.data;
  if (left.nodeType === NODE_TYPES.ATTRIBUTE) return left.name === right.name && left.value === right.value && left.namespaceURI === right.namespaceURI;
  if (left.nodeType === NODE_TYPES.DOCUMENT_TYPE && (left.name !== right.name || left.publicId !== right.publicId || left.systemId !== right.systemId)) return false;
  if (left.nodeType === NODE_TYPES.ELEMENT) {
    if (left.namespaceURI !== right.namespaceURI || left.localName !== right.localName || left.attributes.length !== right.attributes.length) return false;
    for (const attr of left.attributes) {
      const other = right.attributes.getNamedItemNS(attr.namespaceURI, attr.localName);
      if (!other || attr.value !== other.value) return false;
    }
  }
  const a = internalChildNodes(left), b = internalChildNodes(right);
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!nodesEqual(a[i], b[i])) return false;
  const ac = getTemplateContent(left), bc = getTemplateContent(right);
  return (!ac && !bc) || Boolean(ac && bc && nodesEqual(ac, bc));
}

function comparisonDirection(left, right) {
  const orderFor = node => {
    let order = NODE_COMPARISON_ORDER.get(node);
    if (order === undefined) {
      order = nextNodeComparisonOrder++;
      NODE_COMPARISON_ORDER.set(node, order);
    }
    return order;
  };
  const PRECEDING = 2, FOLLOWING = 4;
  return orderFor(left) < orderFor(right) ? FOLLOWING : PRECEDING;
}

function disconnectedPosition(left, right) {
  const DISCONNECTED = 1, SPECIFIC = 32;
  return DISCONNECTED | SPECIFIC | comparisonDirection(left, right);
}

function compareConnectedTreeNodes(left, right) {
  if (left === right) return 0;
  const PRECEDING = 2, FOLLOWING = 4, CONTAINS = 8, CONTAINED_BY = 16;
  if (left.contains(right)) return CONTAINED_BY | FOLLOWING;
  if (right.contains(left)) return CONTAINS | PRECEDING;
  const path = node => { const list = []; while (node?.parentNode) { list.push(node); node = node.parentNode; } return list.reverse(); };
  const a = path(left), b = path(right);
  let index = 0;
  while (a[index] === b[index]) index++;
  const siblings = a[index - 1] ? internalChildNodes(a[index - 1]) : EMPTY_CHILDREN;
  return siblings.indexOf(a[index]) < siblings.indexOf(b[index]) ? FOLLOWING : PRECEDING;
}

function compareTreeNodes(left, right) {
  if (left === right) return 0;
  const rootOf = node => { while (node?.parentNode) node = node.parentNode; return node; };
  if (rootOf(left) !== rootOf(right)) return disconnectedPosition(left, right);
  return compareConnectedTreeNodes(left, right);
}

function compareAttributeNodes(left, right) {
  const PRECEDING = 2, FOLLOWING = 4, CONTAINS = 8, CONTAINED_BY = 16, SPECIFIC = 32;
  const leftIsAttribute = left.nodeType === NODE_TYPES.ATTRIBUTE;
  const rightIsAttribute = right.nodeType === NODE_TYPES.ATTRIBUTE;
  const leftOwner = leftIsAttribute ? left.ownerElement : left;
  const rightOwner = rightIsAttribute ? right.ownerElement : right;

  if (leftIsAttribute && rightIsAttribute && leftOwner && leftOwner === rightOwner) {
    return SPECIFIC | comparisonDirection(left, right);
  }

  if (!leftOwner || !rightOwner) return disconnectedPosition(left, right);
  const rootOf = node => { while (node?.parentNode) node = node.parentNode; return node; };
  if (rootOf(leftOwner) !== rootOf(rightOwner)) return disconnectedPosition(left, right);

  if (leftIsAttribute && !rightIsAttribute) {
    if (leftOwner === rightOwner) return PRECEDING | CONTAINS;
    const position = compareConnectedTreeNodes(leftOwner, rightOwner);
    return position & CONTAINS ? position : position & (PRECEDING | FOLLOWING);
  }
  if (rightIsAttribute && !leftIsAttribute) {
    if (leftOwner === rightOwner) return FOLLOWING | CONTAINED_BY;
    const position = compareConnectedTreeNodes(leftOwner, rightOwner);
    return position & CONTAINED_BY ? position : position & (PRECEDING | FOLLOWING);
  }

  const position = compareConnectedTreeNodes(leftOwner, rightOwner);
  return position & (PRECEDING | FOLLOWING);
}

function compareNodes(left, right) {
  if (left === right) return 0;
  if (left.nodeType === NODE_TYPES.ATTRIBUTE || right.nodeType === NODE_TYPES.ATTRIBUTE) {
    return compareAttributeNodes(left, right);
  }
  return compareTreeNodes(left, right);
}

function createElementNode({ nodeName, tagName, localName, namespaceURI, prefix = null, ownerDocument, isHTML = false, attributes = null }) {
  const ElementClass = namespaceURI === SVG_NAMESPACE ? SVGElement : namespaceURI === MATHML_NAMESPACE ? MathMLElement :
    isHTML && localName === "template" ? HTMLTemplateElement : isHTML ? HTMLElement : Element;
  const element = new ElementClass(NODE_TYPES.ELEMENT, nodeName, -1, -1, ownerDocument);
  Object.defineProperty(element, "tagName", { value: tagName, enumerable: true });
  Object.defineProperty(element, "localName", { value: localName, enumerable: true });
  Object.defineProperty(element, "_namespaceURI", { value: namespaceURI, enumerable: false });
  Object.defineProperty(element, "_prefix", { value: prefix, enumerable: false });
  element[FOREIGN_CONTENT] = namespaceURI !== HTML_NAMESPACE;
  element.isSelfClosing = isHTML && HTML_VOID_ELEMENTS.has(asciiLower(localName));
  setInternalAttributes(element, attributes);
  if (isHTML && localName === "template") initializeTemplateContent(element, ownerDocument);
  return element;
}

function domError(name, message) {
  if (typeof DOMException === "function") return new DOMException(message, name);
  const error = new Error(message);
  error.name = name;
  return error;
}

const XML_NAME = /^[\p{L}_:][\p{L}\p{N}_.:\-\u00b7\u0300-\u036f\u203f-\u2040]*$/u;
function isXMLName(name) { return XML_NAME.test(name); }

function parseQualifiedName(name) {
  if (!isXMLName(name)) return null;
  const firstColon = name.indexOf(":");
  if (firstColon === -1) return { prefix: null, localName: name };
  if (firstColon === 0 || firstColon === name.length - 1 || name.indexOf(":", firstColon + 1) !== -1) return null;
  return { prefix: name.slice(0, firstColon), localName: name.slice(firstColon + 1) };
}

const XML_ATTRIBUTE_NAME = /^[\p{L}\p{N}_:][\p{L}\p{N}_.:\-\u00b7\u0300-\u036f\u203f-\u2040]*$/u;

function parseAttributeQualifiedName(name) {
  if (!XML_ATTRIBUTE_NAME.test(name)) return null;
  const separator = name.indexOf(":");
  if (separator === -1) return { prefix: null, localName: name };
  if (separator === 0 || separator === name.length - 1) return null;
  return { prefix: name.slice(0, separator), localName: name.slice(separator + 1) };
}

function normalizeNamespaceURI(namespaceURI) {
  if (namespaceURI == null) return null;
  const namespace = toDOMString(namespaceURI);
  return namespace === "" ? null : namespace;
}

function toDOMString(value) {
  return `${value}`;
}

function validateNamespace(namespace, prefix, qualifiedName) {
  if (prefix && namespace === null) throw domError("NamespaceError", `A prefix requires a namespace: ${qualifiedName}`);
  if (prefix === "xml" && namespace !== XML_NAMESPACE) throw domError("NamespaceError", `The xml prefix requires ${XML_NAMESPACE}`);
  if ((prefix === "xmlns" || qualifiedName === "xmlns") && namespace !== XMLNS_NAMESPACE) {
    throw domError("NamespaceError", `The xmlns name requires ${XMLNS_NAMESPACE}`);
  }
  if (namespace === XMLNS_NAMESPACE && prefix !== "xmlns" && qualifiedName !== "xmlns") {
    throw domError("NamespaceError", `The ${XMLNS_NAMESPACE} namespace requires an xmlns name`);
  }
}

export function getRawCharacterData(node) { return CHARACTER_DATA_STORAGE.get(node); }

function validateOuterReplacement(node, replacements) {
  const parent = node.parentNode;
  if (parent.nodeType !== NODE_TYPES.DOCUMENT) {
    if (replacements.some(item => item.nodeType === NODE_TYPES.DOCUMENT_TYPE)) throw hierarchyError();
    return;
  }
  const next = [...internalChildNodes(parent)];
  next.splice(next.indexOf(node), 1, ...replacements);
  const elements = next.filter(item => item.nodeType === NODE_TYPES.ELEMENT);
  const doctypes = next.filter(item => item.nodeType === NODE_TYPES.DOCUMENT_TYPE);
  if (elements.length > 1 || doctypes.length > 1 || next.some(item => item.nodeType === NODE_TYPES.TEXT) ||
      (doctypes.length && elements.length && next.indexOf(doctypes[0]) > next.indexOf(elements[0]))) throw hierarchyError();
}

function hierarchyError(message = "The operation would yield an incorrect document tree") {
  if (typeof DOMException === "function") return new DOMException(message, "HierarchyRequestError");
  const error = new Error(message);
  error.name = "HierarchyRequestError";
  return error;
}

function findTagEnd(source, cursor) {
  let quote = "";
  for (let i = cursor; i < source.length; i++) {
    const char = source[i];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === "\"" || char === "'") {
      quote = char;
    } else if (char === ">") {
      return i;
    }
  }
  return -1;
}

function parseOpenTag(source, start, parent, parentNamespace, contextTagName = "", contextEncoding = "") {
  let cursor = start + 1;
  const nameStart = cursor;
  while (cursor < source.length && !HTML_SPACE.test(source[cursor]) && source[cursor] !== "/" && source[cursor] !== ">") cursor++;
  if (cursor === nameStart) return null;
  const sourceName = source.slice(nameStart, cursor);
  const tokenName = asciiLower(sourceName);
  const namespaceURI = parserChildNamespace(parent, parentNamespace, tokenName, contextTagName, contextEncoding);
  let attributes = null;
  let selfClosing = false;

  while (cursor < source.length) {
    while (cursor < source.length && HTML_SPACE.test(source[cursor])) cursor++;
    if (cursor >= source.length) return null;
    if (source[cursor] === ">") return { sourceName, tokenName, namespaceURI, attributes, selfClosing, end: cursor + 1 };
    if (source[cursor] === "/" && source[cursor + 1] === ">") {
      selfClosing = true;
      return { sourceName, tokenName, namespaceURI, attributes, selfClosing, end: cursor + 2 };
    }

    const attrStart = cursor;
    while (cursor < source.length && !HTML_SPACE.test(source[cursor]) && source[cursor] !== "=" && source[cursor] !== ">") {
      if (source[cursor] === "/" && source[cursor + 1] === ">") break;
      cursor++;
    }
    if (cursor === attrStart) {
      cursor++;
      continue;
    }
    const rawAttributeName = source.slice(attrStart, cursor);
    const sourceAttributeName = asciiLower(rawAttributeName);
    const name = namespaceURI === SVG_NAMESPACE ? SVG_ATTRIBUTE_ADJUSTMENTS[sourceAttributeName] ?? sourceAttributeName :
      namespaceURI === MATHML_NAMESPACE ? MATHML_ATTRIBUTE_ADJUSTMENTS[sourceAttributeName] ?? sourceAttributeName : sourceAttributeName;
    while (cursor < source.length && HTML_SPACE.test(source[cursor])) cursor++;
    let value = "";
    if (source[cursor] === "=") {
      cursor++;
      while (cursor < source.length && HTML_SPACE.test(source[cursor])) cursor++;
      const quote = source[cursor];
      if (quote === "\"" || quote === "'") {
        cursor++;
        const valueStart = cursor;
        while (cursor < source.length && source[cursor] !== quote) cursor++;
        value = source.slice(valueStart, cursor);
        if (cursor < source.length) cursor++;
      } else {
        const valueStart = cursor;
        while (cursor < source.length && !HTML_SPACE.test(source[cursor]) && source[cursor] !== ">") cursor++;
        value = source.slice(valueStart, cursor);
      }
    }
    // HTML keeps the first duplicate attribute. Map insertion order retains
    // source order for the unique attributes this parser exposes.
    if (!attributes?.has(name)) {
      attributes ??= new HTMLAttributes();
      const metadata = namespaceURI !== HTML_NAMESPACE && (name === "xmlns" || name.includes(":"))
        ? foreignAttributeMetadata(name) : null;
      attributes[SET_SOURCE_ATTRIBUTE](name, value, metadata);
    }
  }
  return null;
}

function foreignAttributeMetadata(name) {
  if (name === "xmlns") return { namespaceURI: XMLNS_NAMESPACE, localName: "xmlns", prefix: null };
  const separator = name.indexOf(":");
  if (separator === -1) return null;
  const prefix = name.slice(0, separator);
  const localName = name.slice(separator + 1);
  const namespaceURI = prefix === "xlink" ? XLINK_NAMESPACE : prefix === "xml" ? XML_NAMESPACE : prefix === "xmlns" ? XMLNS_NAMESPACE : null;
  return namespaceURI ? { namespaceURI, localName, prefix } : null;
}

function parserChildNamespace(parent, parentNamespace, childName, contextTagName = "", contextEncoding = "") {
  if (parentNamespace === HTML_NAMESPACE) return childName === "svg" ? SVG_NAMESPACE : childName === "math" ? MATHML_NAMESPACE : HTML_NAMESPACE;
  let namespace = parentNamespace;
  const parentName = parent?.nodeType === NODE_TYPES.ELEMENT ? parent.localName : contextTagName;
  if (namespace === SVG_NAMESPACE && SVG_HTML_INTEGRATION_POINTS.has(parentName)) namespace = HTML_NAMESPACE;
  else if (namespace === MATHML_NAMESPACE) {
    if (MATHML_TEXT_INTEGRATION_POINTS.has(parentName)) {
      namespace = ["mglyph", "malignmark"].includes(childName) ? MATHML_NAMESPACE : HTML_NAMESPACE;
    } else if (parentName === "annotation-xml") {
      const encoding = (parent?.nodeType === NODE_TYPES.ELEMENT ? parent.getAttribute("encoding") : contextEncoding)?.toLowerCase();
      if (encoding === "text/html" || encoding === "application/xhtml+xml") namespace = HTML_NAMESPACE;
    }
  }
  if (namespace === HTML_NAMESPACE) {
    if (childName === "svg") return SVG_NAMESPACE;
    if (childName === "math") return MATHML_NAMESPACE;
  }
  return namespace;
}

function parseDoctype(source, start, end) {
  const body = source.slice(start + 9, end).trim();
  const tokens = body.match(/"[^"]*"|'[^']*'|[^\s]+/g) || [];
  const name = tokens.shift() || "";
  let publicId = "", systemId = "";
  if (tokens[0]?.toLowerCase() === "public") {
    publicId = (tokens[1] || "").replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, double, single) => double ?? single);
    systemId = (tokens[2] || "").replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, double, single) => double ?? single);
  } else if (tokens[0]?.toLowerCase() === "system") {
    systemId = (tokens[1] || "").replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, double, single) => double ?? single);
  }
  return new HTMLDocumentType(name, publicId, systemId, start, end + 1);
}

function findRawClosingTag(lowerSource, cursor, tagName) {
  const needle = `</${tagName}`;
  let found = lowerSource.indexOf(needle, cursor);
  while (found !== -1) {
    const boundary = lowerSource[found + needle.length];
    if (boundary === ">" || boundary === "/" || (boundary !== undefined && HTML_SPACE.test(boundary))) return found;
    found = lowerSource.indexOf(needle, found + 2);
  }
  return -1;
}

function parseEndTag(source, start) {
  let cursor = start + 2;
  while (cursor < source.length && HTML_SPACE.test(source[cursor])) cursor++;
  const nameStart = cursor;
  while (cursor < source.length && !HTML_SPACE.test(source[cursor]) && source[cursor] !== ">" && source[cursor] !== "/") cursor++;
  const name = asciiLower(source.slice(nameStart, cursor));
  const end = findTagEnd(source, cursor);
  return { name, end: end === -1 ? source.length : end + 1 };
}

/**
 * Eagerly parse an HTML string into persistent document, element, text,
 * comment, and doctype nodes. The cursor only advances, and nodes are attached
 * directly to their final parent while parsing.
 *
 * Entity references remain in their source spelling in `data` and attribute
 * values. `document.source` and parser offsets are retained as provenance;
 * serialization and all later scanner reads use the persistent node tree.
 */
export function parseHTML(input = "", options = {}) {
  const source = String(input ?? "");
  const contextualFragment = options.contextualFragment === true;
  const contextualContextTagName = contextualFragment ? asciiLower(options.contextTagName ?? "") : "";
  const selfClosingElements = new Set(HTML_VOID_ELEMENTS);
  if (options.selfClosingElements) {
    for (const name of options.selfClosingElements) selfClosingElements.add(asciiLower(name));
  }
  const document = new HTMLDocument(source, options.metadata ?? {}, options.active !== false);
  if (options.legacyScanner) LEGACY_SCANNER_DOCUMENTS.add(document);
  if ((options.contextNamespaceURI === undefined || options.contextNamespaceURI === HTML_NAMESPACE) && options.contextTagName &&
      (RAW_TEXT_ELEMENTS.has(asciiLower(options.contextTagName)) || RCDATA_ELEMENTS.has(asciiLower(options.contextTagName)))) {
    const contextName = asciiLower(options.contextTagName);
    const text = makeText(source, 0, source.length, false, RCDATA_ELEMENTS.has(contextName));
    append(document, text);
    return document;
  }
  const stack = [document];
  let cursor = 0;
  let lowerSource = null;

  while (cursor < source.length) {
    let parent = stack.at(-1);
    const rawTag = parent.nodeType === NODE_TYPES.ELEMENT && parent.namespaceURI === HTML_NAMESPACE &&
      (RAW_TEXT_ELEMENTS.has(parent.localName) || RCDATA_ELEMENTS.has(parent.localName)) ? parent.localName : null;

    if (rawTag) {
      // Lower only ASCII letters so offsets remain aligned with the source;
      // build the comparison buffer once, on the first raw-text element.
      lowerSource ??= source.replace(/[A-Z]/g, character => character.toLowerCase());
      const closeStart = findRawClosingTag(lowerSource, cursor, rawTag);
      if (closeStart === -1) {
        append(parent, makeText(source.slice(cursor), cursor, source.length));
        cursor = source.length;
        break;
      }
      if (closeStart > cursor) append(parent, makeText(source.slice(cursor, closeStart), cursor, closeStart));
      cursor = closeStart;
      const closing = parseEndTag(source, cursor);
      cursor = closing.end;
      parent.sourceEnd = cursor;
      stack.pop();
      continue;
    }

    if (source[cursor] !== "<") {
      let end = source.indexOf("<", cursor);
      if (end === -1) end = source.length;
      append(parent, makeText(source.slice(cursor, end), cursor, end));
      cursor = end;
      continue;
    }

    if (source.startsWith("<!--", cursor)) {
      const closeStart = source.indexOf("-->", cursor + 4);
      const end = closeStart === -1 ? source.length : closeStart + 3;
      const dataEnd = closeStart === -1 ? source.length : closeStart;
      append(parent, makeText(source.slice(cursor + 4, dataEnd), cursor, end, true));
      cursor = end;
      continue;
    }

    if (source.slice(cursor, cursor + 9).toLowerCase() === "<!doctype" &&
        (source[cursor + 9] === ">" || HTML_SPACE.test(source[cursor + 9] || ""))) {
      const end = findTagEnd(source, cursor + 2);
      if (end !== -1) {
        append(parent, parseDoctype(source, cursor, end));
        cursor = end + 1;
        continue;
      }
    }

    if (source.startsWith("</", cursor)) {
      const closing = parseEndTag(source, cursor);
      if (closing.name) {
        for (let index = stack.length - 1; index > 0; index--) {
          const node = stack[index];
          const templateHost = node.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT ? TEMPLATE_CONTENT_HOSTS.get(node) : null;
          if ((node.nodeType === NODE_TYPES.ELEMENT && asciiLower(node.localName) === closing.name) ||
              (templateHost && asciiLower(templateHost.localName) === closing.name)) {
            for (let closingIndex = stack.length - 1; closingIndex >= index; closingIndex--) {
              const closingNode = stack[closingIndex];
              closingNode.sourceEnd = closingIndex === index ? closing.end : cursor;
            }
            if (templateHost) {
              templateHost.sourceEnd = closing.end;
            }
            stack.length = index;
            break;
          }
        }
        cursor = closing.end;
        continue;
      }
    }

    const parentNamespace = parent.nodeType === NODE_TYPES.ELEMENT
      ? parent.namespaceURI : parent.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT && TEMPLATE_CONTENT_HOSTS.has(parent)
        ? HTML_NAMESPACE : options.contextNamespaceURI === undefined ? HTML_NAMESPACE : options.contextNamespaceURI;
    const contextTagName = parent.nodeType === NODE_TYPES.DOCUMENT ? options.contextTagName ?? "" : "";
    const opening = parseOpenTag(source, cursor, parent, parentNamespace, contextTagName, options.contextEncoding);
    if (opening) {
      if (contextualFragment && parent.nodeType === NODE_TYPES.DOCUMENT &&
          contextualContextTagName === "caption" &&
          TABLE_STRUCTURE_ELEMENTS.has(opening.tokenName)) {
        cursor = opening.end;
        continue;
      }
      if (contextualFragment && opening.namespaceURI === HTML_NAMESPACE) {
        const tableContext = parent.nodeType === NODE_TYPES.ELEMENT && parent.namespaceURI === HTML_NAMESPACE && parent.localName === "table"
          ? parent
          : parent.nodeType === NODE_TYPES.DOCUMENT && parentNamespace === HTML_NAMESPACE && contextualContextTagName === "table"
            ? parent : null;
        if (tableContext) {
          const ownerDocument = tableContext.nodeType === NODE_TYPES.DOCUMENT ? tableContext : tableContext.ownerDocument;
          const addImpliedElement = name => {
            const element = createElementNode({
              nodeName: name.toUpperCase(), tagName: name.toUpperCase(), localName: name,
              namespaceURI: HTML_NAMESPACE, ownerDocument, isHTML: true
            });
            append(parent, element);
            stack.push(element);
            parent = element;
          };
          if (opening.tokenName === "tr") {
            addImpliedElement("tbody");
          } else if (opening.tokenName === "td" || opening.tokenName === "th") {
            addImpliedElement("tbody");
            addImpliedElement("tr");
          } else if (opening.tokenName === "col") {
            addImpliedElement("colgroup");
          }
        }
      }
      const rawName = opening.sourceName;
      const tokenName = opening.tokenName;
      const namespaceURI = opening.namespaceURI;
      const parsedLocalName = namespaceURI === SVG_NAMESPACE ? SVG_ELEMENT_ADJUSTMENTS[tokenName] ?? tokenName :
        namespaceURI === HTML_NAMESPACE || namespaceURI === MATHML_NAMESPACE ? tokenName : rawName;
      const nodeName = namespaceURI === HTML_NAMESPACE ? parsedLocalName.toUpperCase() : parsedLocalName;
      const tagName = nodeName;
      const element = createElementNode({
        nodeName, tagName, localName: parsedLocalName, namespaceURI,
        ownerDocument: parent.nodeType === NODE_TYPES.DOCUMENT ? parent : parent.ownerDocument,
        isHTML: namespaceURI === HTML_NAMESPACE, attributes: opening.attributes
      });
      append(parent, element);
      cursor = opening.end;
      element.isSelfClosing = Boolean(opening.selfClosing || (namespaceURI === HTML_NAMESPACE && selfClosingElements.has(tokenName)));
      if (!element.isSelfClosing) stack.push(getTemplateContent(element) ?? element);
      continue;
    }

    // Invalid or incomplete markup becomes literal text. Advance at least one
    // code unit on every fallback so malformed input cannot stall the parser.
    append(parent, makeText("<", cursor, cursor + 1));
    cursor++;
  }

  for (let index = stack.length - 1; index > 0; index--) {
    const node = stack[index];
    node.sourceEnd = source.length;
    const templateHost = node.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT ? TEMPLATE_CONTENT_HOSTS.get(node) : null;
    if (templateHost) {
      templateHost.sourceEnd = source.length;
    }
  }
  document.consumedLength = cursor;
  return document;
}

/** Experimental internal factory for an isolated persistent document and Window pair. */
export function createDocumentEnvironment({ html = "", metadata = {} } = {}) {
  const document = parseHTML(html, { metadata });
  return Object.freeze({ document, window: document.defaultView });
}
