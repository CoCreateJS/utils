import { serializeChildren, serializeHTML } from "./html-serializer.js";
import { decodeHtmlReferences } from "./entities.js";

/** Lightweight persistent nodes produced by the eager HTML parser. */
export const NODE_TYPES = Object.freeze({
  ELEMENT: 1,
  TEXT: 3,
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
const ATTACH_CHILD = Symbol("attach child");
const REPLACE_CHILDREN = Symbol("replace children");
const SEAL_NODE = Symbol("seal node");
const FOREIGN_CONTENT = Symbol("foreign content");
const SET_SOURCE_ATTRIBUTE = Symbol("set source attribute");
const SET_OWNER_DOCUMENT = Symbol("set owner document");
const EMPTY_CHILDREN = Object.freeze([]);
const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
const XML_NAMESPACE = "http://www.w3.org/XML/1998/namespace";
const XMLNS_NAMESPACE = "http://www.w3.org/2000/xmlns/";
const SOURCE_ENCODED_CHARACTER_DATA = new WeakSet();
const CHARACTER_DATA_STORAGE = new WeakMap();
const ATTRIBUTE_STORAGE = new WeakMap();
const ATTRIBUTE_COLLECTIONS = new WeakMap();
const ATTRIBUTE_COLLECTION_OWNERS = new WeakMap();
const TEMPLATE_CONTENTS = new WeakMap();
const TEMPLATE_CONTENT_HOSTS = new WeakMap();
const TEMPLATE_CONTENT_OWNER_DOCUMENTS = new WeakMap();

/** One persistent object per parsed node, with no secondary public wrapper. */
export class HTMLNode {
  #nodeType;
  #nodeName;
  #childNodes = EMPTY_CHILDREN;
  #children = EMPTY_CHILDREN;
  #parentNode = null;
  #ownerDocument = null;
  #previousSibling = null;
  #nextSibling = null;
  #previousElementSibling = null;
  #nextElementSibling = null;
  #sealed = true;

  constructor(nodeType, nodeName, sourceStart, sourceEnd, ownerDocument = null) {
    this.#nodeType = nodeType;
    this.#nodeName = nodeName;
    this.#ownerDocument = ownerDocument;
    if (nodeType === NODE_TYPES.DOCUMENT || nodeType === NODE_TYPES.ELEMENT || nodeType === NODE_TYPES.DOCUMENT_FRAGMENT) {
      this.#childNodes = [];
      this.#children = [];
      this.#sealed = false;
    }
    this.sourceStart = sourceStart;
    this.sourceEnd = sourceEnd;
  }

  get nodeType() { return this.#nodeType; }
  get nodeName() { return this.#nodeName; }
  get parentNode() { return this.#parentNode; }
  get parentElement() { return this.#parentNode?.nodeType === NODE_TYPES.ELEMENT ? this.#parentNode : null; }
  get ownerDocument() { return this.nodeType === NODE_TYPES.DOCUMENT ? null : this.#ownerDocument; }
  get namespaceURI() { return this.nodeType === NODE_TYPES.ELEMENT ? this._namespaceURI ?? null : null; }
  get prefix() { return this.nodeType === NODE_TYPES.ELEMENT ? this._prefix ?? null : null; }
  get childNodes() { return this.#sealed ? this.#childNodes : Object.freeze(this.#childNodes.slice()); }
  get children() { return this.#sealed ? this.#children : Object.freeze(this.#children.slice()); }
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
    const pending = [...this.childNodes].reverse();
    while (pending.length) {
      const node = pending.pop();
      if (node.nodeType === NODE_TYPES.TEXT) result += node.data;
      else if (node.nodeType === NODE_TYPES.ELEMENT) {
        for (let i = node.childNodes.length - 1; i >= 0; i--) pending.push(node.childNodes[i]);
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
    const fragment = parseHTML(String(html), { contextTagName: this.localName, contextNamespaceURI: this.namespaceURI });
    replaceChildrenInternal(target, fragment.childNodes);
  }
  getOuterHTML() { return this.nodeType === NODE_TYPES.ELEMENT ? serializeHTML(this) : ""; }
  setOuterHTML(html) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !this.parentNode) return;
    const parent = this.parentNode;
    const fragment = parseHTML(String(html), { contextTagName: parent.localName, contextNamespaceURI: parent.namespaceURI });
    validateOuterReplacement(this, fragment.childNodes);
    replaceNode(this, fragment.childNodes);
  }
  replaceWith(html) {
    if (this.nodeType !== NODE_TYPES.ELEMENT) return;
    const fragment = parseHTML(String(html));
    replaceNode(this, fragment.childNodes);
  }

  hasChildNodes() { return this.#childNodes.length > 0; }

  getAttribute(name) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !name) return null;
    const wanted = String(name).toLowerCase();
    for (const [attributeName, value] of ATTRIBUTE_STORAGE.get(this)) {
      if (attributeName.toLowerCase() === wanted) return isSourceEncodedAttribute(ATTRIBUTE_STORAGE.get(this), attributeName) ? decodeHtmlReferences(value) : value;
    }
    return null;
  }

  async getAttributeAsync(name) {
    return this.getAttribute(name);
  }

  getAttributes() {
    if (this.nodeType !== NODE_TYPES.ELEMENT) return {};
    return Object.fromEntries(Array.from(ATTRIBUTE_STORAGE.get(this), ([name, value]) => [name,
      isSourceEncodedAttribute(ATTRIBUTE_STORAGE.get(this), name) ? decodeHtmlReferences(value) : value]));
  }

  hasAttribute(name) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !name) return false;
    const wanted = String(name).toLowerCase();
    for (const attributeName of ATTRIBUTE_STORAGE.get(this).keys()) {
      if (attributeName.toLowerCase() === wanted) return true;
    }
    return false;
  }

  setAttribute(name, value) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !name) return;
    const requestedName = String(name);
    const attributes = ATTRIBUTE_STORAGE.get(this);
    const match = [...attributes.keys()].find(attributeName => attributeName.toLowerCase() === requestedName.toLowerCase());
    const attributeName = match || (this[FOREIGN_CONTENT] ? requestedName : requestedName.toLowerCase());
    attributes.set(attributeName, String(value));
  }

  removeAttribute(name) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !name) return;
    const wanted = String(name).toLowerCase();
    const attributes = ATTRIBUTE_STORAGE.get(this);
    for (const attributeName of attributes.keys()) {
      if (attributeName.toLowerCase() === wanted) attributes.delete(attributeName);
    }
  }

  getRootNode(_options = undefined) {
    let root = this;
    while (root.#parentNode) root = root.#parentNode;
    return root;
  }

  [SET_OWNER_DOCUMENT](document) { this.#ownerDocument = document; }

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
    replaceChildrenInternal(this, this.childNodes.filter(child => child !== node));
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
    if (this.parentNode) replaceChildrenInternal(this.parentNode, this.parentNode.childNodes.filter(child => child !== this));
  }

  cloneNode(deep = false) {
    const ownerDocument = this.nodeType === NODE_TYPES.DOCUMENT ? null : this.ownerDocument;
    return clonePersistentNode(this, Boolean(deep), ownerDocument);
  }

  [ATTACH_CHILD](child) {
    const previous = this.#childNodes.at(-1) ?? null;
    child.#parentNode = this;
    child.#ownerDocument = this.nodeType === NODE_TYPES.DOCUMENT ? this : this.#ownerDocument;
    child.#previousSibling = previous;
    if (previous) previous.#nextSibling = child;
    this.#childNodes.push(child);
    if (child.nodeType === NODE_TYPES.ELEMENT) {
      const previousElement = this.#children.at(-1) ?? null;
      child.#previousElementSibling = previousElement;
      if (previousElement) previousElement.#nextElementSibling = child;
      this.#children.push(child);
    }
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

    const nextElements = [];
    const ownerDocument = this.nodeType === NODE_TYPES.DOCUMENT ? this : this.#ownerDocument;
    let previousElement = null;
    for (let index = 0; index < nextChildren.length; index++) {
      const child = nextChildren[index];
      child.#parentNode = this;
      child.#previousSibling = nextChildren[index - 1] ?? null;
      child.#nextSibling = nextChildren[index + 1] ?? null;
      child.#previousElementSibling = null;
      child.#nextElementSibling = null;
      if (child.nodeType === NODE_TYPES.ELEMENT) {
        child.#previousElementSibling = previousElement;
        if (previousElement) previousElement.#nextElementSibling = child;
        previousElement = child;
        nextElements.push(child);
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
    this.#childNodes = Object.freeze(nextChildren);
    this.#children = Object.freeze(nextElements);
    this.#sealed = true;
  }

  [SEAL_NODE]() {
    Object.freeze(this.#childNodes);
    Object.freeze(this.#children);
    this.#sealed = true;
  }
}

class HTMLCharacterData extends HTMLNode {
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

class HTMLAttr {
  #ownerElement;
  #ownerDocument;
  #name;
  #detachedValue;

  constructor(ownerElement, name, ownerDocument = ownerElement?.ownerDocument ?? null) {
    this.#ownerElement = ownerElement;
    this.#ownerDocument = ownerDocument;
    this.#name = name;
    this.#detachedValue = "";
  }

  get name() { return this.#name; }
  get nodeName() { return this.#name; }
  get localName() { return this.#name; }
  get prefix() { return null; }
  get namespaceURI() { return null; }
  get value() {
    if (!this.#ownerElement) return this.#detachedValue;
    const attributes = ATTRIBUTE_STORAGE.get(this.#ownerElement);
    const value = attributes.get(this.#name);
    return attributes.isSourceEncoded(this.#name) ? decodeHtmlReferences(value) : value;
  }
  set value(value) {
    const stringValue = String(value);
    if (this.#ownerElement) ATTRIBUTE_STORAGE.get(this.#ownerElement).set(this.#name, stringValue);
    else this.#detachedValue = stringValue;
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
    if (this.#ownerElement) ATTRIBUTE_STORAGE.get(this.#ownerElement).delete(this.#name);
    this.#ownerElement = null;
    this.#ownerDocument = document;
    return this;
  }

  detach(value) {
    this.#ownerDocument = this.#ownerElement?.ownerDocument ?? this.#ownerDocument;
    this.#detachedValue = value;
    this.#ownerElement = null;
  }
}

class HTMLAttributes extends Map {
  #sourceEncoded = new Set();
  #attributeObjects = null;

  set(name, value) {
    this.#sourceEncoded.delete(name);
    return super.set(name, value);
  }

  delete(name) {
    if (!super.has(name)) return false;
    const sourceEncoded = this.isSourceEncoded(name);
    this.#sourceEncoded.delete(name);
    const value = sourceEncoded ? decodeHtmlReferences(super.get(name)) : super.get(name);
    const attribute = this.#attributeObjects?.get(name);
    if (attribute) {
      attribute.detach(value);
      this.#attributeObjects.delete(name);
    }
    return super.delete(name);
  }

  clear() {
    if (this.#attributeObjects) {
      for (const [name, attribute] of this.#attributeObjects) attribute.detach(this.isSourceEncoded(name) ? decodeHtmlReferences(super.get(name)) : super.get(name));
      this.#attributeObjects.clear();
    }
    this.#sourceEncoded.clear();
    super.clear();
  }

  [SET_SOURCE_ATTRIBUTE](name, value) {
    super.set(name, value);
    this.#sourceEncoded.add(name);
  }

  isSourceEncoded(name) { return this.#sourceEncoded.has(name); }

  getAttributeObject(ownerElement, name) {
    if (!super.has(name)) return null;
    this.#attributeObjects ??= new Map();
    let attribute = this.#attributeObjects.get(name);
    if (!attribute) {
      attribute = new HTMLAttr(ownerElement, name);
      this.#attributeObjects.set(name, attribute);
    }
    return attribute;
  }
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

  get length() { return ATTRIBUTE_STORAGE.get(ATTRIBUTE_COLLECTION_OWNERS.get(this)).size; }

  item(index) {
    if (!Number.isInteger(index) || index < 0) return null;
    const ownerElement = ATTRIBUTE_COLLECTION_OWNERS.get(this);
    const attributes = ATTRIBUTE_STORAGE.get(ownerElement);
    let current = 0;
    for (const name of attributes.keys()) {
      if (current++ === index) return attributes.getAttributeObject(ownerElement, name);
    }
    return null;
  }

  getNamedItem(name) {
    name = String(name);
    const ownerElement = ATTRIBUTE_COLLECTION_OWNERS.get(this);
    return ATTRIBUTE_STORAGE.get(ownerElement).getAttributeObject(ownerElement, name);
  }

  *[Symbol.iterator]() {
    const ownerElement = ATTRIBUTE_COLLECTION_OWNERS.get(this);
    const attributes = ATTRIBUTE_STORAGE.get(ownerElement);
    for (const name of attributes.keys()) {
      yield attributes.getAttributeObject(ownerElement, name);
    }
  }

  get [Symbol.toStringTag]() { return "NamedNodeMap"; }
}

export function getInternalAttributes(element) {
  return ATTRIBUTE_STORAGE.get(element);
}

function setInternalAttributes(element, attributes) {
  ATTRIBUTE_STORAGE.set(element, attributes);
}

export function isSourceEncodedCharacterData(node) {
  return SOURCE_ENCODED_CHARACTER_DATA.has(node);
}

export function isSourceEncodedAttribute(attributes, name) {
  return attributes instanceof HTMLAttributes && attributes.isSourceEncoded(name);
}

/** Internal structural primitive shared by HTMLScanner content mutations. */
export function replaceChildren(parent, children) {
  const requestedChildren = Array.from(children);
  return replaceChildrenInternal(parent, expandFragmentChildren(requestedChildren, parent));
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
    if (!sourceParents.has(source)) sourceParents.set(source, source.childNodes.filter(sibling => !moving.has(sibling)));
  }
  for (const [source, sourceChildren] of sourceParents) source[REPLACE_CHILDREN](sourceChildren);
  parent[REPLACE_CHILDREN](nextChildren);
  return parent.childNodes;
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
      expanded.push(...child.childNodes);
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
  if (node instanceof HTMLAttr) throw hierarchyError("Attributes cannot be inserted as children");
  if (!(node instanceof HTMLNode)) throw new TypeError("The inserted value must be a persistent node");
  if (node.nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT && !isInsertableNode(node)) throw hierarchyError("This node type cannot be inserted");
  if (referenceNode !== null && (!(referenceNode instanceof HTMLNode) || referenceNode.parentNode !== parent)) {
    throw domError("NotFoundError", "The reference node is not a child of this node");
  }
  if (node === referenceNode) return node;
  if (node.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT) {
    if (parent === node) throw hierarchyError("A fragment cannot be inserted into itself");
    const next = parent.childNodes.slice();
    const index = referenceNode === null ? next.length : next.indexOf(referenceNode);
    next.splice(index, 0, ...node.childNodes);
    replaceChildrenInternal(parent, next);
    return node;
  }
  const next = parent.childNodes.filter(child => child !== node);
  const index = referenceNode === null ? next.length : next.indexOf(referenceNode);
  if (index < 0) throw domError("NotFoundError", "The reference node is not a child of this node");
  next.splice(index, 0, node);
  replaceChildrenInternal(parent, next);
  return node;
}

function replaceChildNode(parent, node, oldChild) {
  if (node instanceof HTMLAttr) throw hierarchyError("Attributes cannot be inserted as children");
  if (!(node instanceof HTMLNode)) throw new TypeError("The replacement value must be a persistent node");
  if (node.nodeType !== NODE_TYPES.DOCUMENT_FRAGMENT && !isInsertableNode(node)) throw hierarchyError("This node type cannot be inserted");
  if (node === oldChild) return oldChild;
  const oldIndex = parent.childNodes.indexOf(oldChild);
  if (node.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT) {
    const next = parent.childNodes.slice();
    next.splice(oldIndex, 1, ...node.childNodes);
    replaceChildrenInternal(parent, next);
    return oldChild;
  }
  const nodeIndex = node.parentNode === parent ? parent.childNodes.indexOf(node) : -1;
  const insertAt = oldIndex - (nodeIndex !== -1 && nodeIndex < oldIndex ? 1 : 0);
  const next = parent.childNodes.filter(child => child !== oldChild && child !== node);
  next.splice(insertAt, 0, node);
  replaceChildrenInternal(parent, next);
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
  const nodes = expandFragmentChildren(convertNodeArguments(parent, values), parent);
  const moving = new Set(nodes.filter(node => node.parentNode === parent));
  const next = parent.childNodes.filter(child => !moving.has(child));
  next.splice(position === "prepend" ? 0 : next.length, 0, ...nodes);
  replaceChildrenInternal(parent, next);
}

function insertRelative(node, values, position) {
  const parent = node.parentNode;
  if (!parent || values.length === 0) return;
  const nodes = expandFragmentChildren(convertNodeArguments(parent, values), parent).filter(candidate => candidate !== node);
  if (nodes.length === 0) return;
  const moving = new Set(nodes.filter(candidate => candidate.parentNode === parent));
  const next = parent.childNodes.filter(child => !moving.has(child));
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
  const nextChildren = [...parent.childNodes];
  const index = nextChildren.indexOf(node);
  if (index === -1) return [];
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

class HTMLDocument extends HTMLNode {
  constructor(source) {
    super(NODE_TYPES.DOCUMENT, "#document", 0, source.length);
    this.source = source;
    this.sourceLength = source.length;
    this.consumedLength = 0;
  }

  get documentElement() { return this.firstElementChild; }

  createElement(tagName) {
    if (arguments.length === 0) throw new TypeError("Failed to execute 'createElement': 1 argument required");
    const name = String(tagName);
    if (!isXMLName(name)) throw domError("InvalidCharacterError", `Invalid element name: ${name}`);
    const localName = name.toLowerCase();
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
    return new HTMLAttr(null, requestedName.toLowerCase(), this);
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
    if (node.parentNode) replaceChildrenInternal(node.parentNode, node.parentNode.childNodes.filter(child => child !== node));
    setOwnerDocument(node, this);
    return node;
  }

  get head() {
    const root = this.documentElement;
    return root?.localName === "html" ? root.children.find(node => node.localName === "head") ?? null : null;
  }

  get body() {
    const root = this.documentElement;
    return root?.localName === "html" ? root.children.find(node => node.localName === "body") ?? null : null;
  }
}

function getTemplateContentsOwnerDocument(document) {
  if (!document) return null;
  let ownerDocument = TEMPLATE_CONTENT_OWNER_DOCUMENTS.get(document);
  if (!ownerDocument) {
    ownerDocument = new HTMLDocument("");
    ownerDocument[SEAL_NODE]();
    TEMPLATE_CONTENT_OWNER_DOCUMENTS.set(document, ownerDocument);
  }
  return ownerDocument;
}

function createDocumentFragment(ownerDocument) {
  return new HTMLNode(NODE_TYPES.DOCUMENT_FRAGMENT, "#document-fragment", -1, -1, ownerDocument);
}

function initializeTemplateContent(element, ownerDocument) {
  if (element.namespaceURI !== HTML_NAMESPACE || element.localName !== "template" || TEMPLATE_CONTENTS.has(element)) return;
  const content = createDocumentFragment(getTemplateContentsOwnerDocument(ownerDocument));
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
    for (const child of node.childNodes) pending.push([child, ownerDocument]);
    const content = getTemplateContent(node);
    if (content) pending.push([content, getTemplateContentsOwnerDocument(ownerDocument)]);
  }
}

function cloneAttribute(attribute, ownerDocument) {
  const clone = new HTMLAttr(null, attribute.name, ownerDocument);
  clone.value = attribute.value;
  return clone;
}

function cloneElement(element, ownerDocument) {
  const attributes = new HTMLAttributes();
  const originalAttributes = ATTRIBUTE_STORAGE.get(element);
  for (const [name, value] of originalAttributes) {
    if (originalAttributes.isSourceEncoded(name)) attributes[SET_SOURCE_ATTRIBUTE](name, value);
    else attributes.set(name, value);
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
  if (clone.isSelfClosing) clone[SEAL_NODE]();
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
    const sourceChildren = sourceParent.childNodes;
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
  if (child.nodeType !== NODE_TYPES.ELEMENT) child[SEAL_NODE]();
  return child;
}

function makeText(value, start, end, comment = false, sourceEncoded = true, ownerDocument = null) {
  const node = new HTMLCharacterData(comment ? NODE_TYPES.COMMENT : NODE_TYPES.TEXT,
    comment ? "#comment" : "#text", start, end, value, ownerDocument);
  if (!sourceEncoded) SOURCE_ENCODED_CHARACTER_DATA.delete(node);
  return node;
}

function createElementNode({ nodeName, tagName, localName, namespaceURI, prefix = null, ownerDocument, isHTML = false, attributes = null }) {
  const element = new HTMLNode(NODE_TYPES.ELEMENT, nodeName, -1, -1, ownerDocument);
  Object.defineProperties(element, {
    tagName: { value: tagName, enumerable: true },
    localName: { value: localName, enumerable: true },
    _namespaceURI: { value: namespaceURI, enumerable: false },
    _prefix: { value: prefix, enumerable: false }
  });
  element[FOREIGN_CONTENT] = namespaceURI !== HTML_NAMESPACE;
  element.isSelfClosing = isHTML && HTML_VOID_ELEMENTS.has(String(localName).toLowerCase());
  setInternalAttributes(element, attributes ?? new HTMLAttributes());
  if (isHTML && localName === "template") initializeTemplateContent(element, ownerDocument);
  if (element.isSelfClosing) element[SEAL_NODE]();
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
  const next = [...parent.childNodes];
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

function parseOpenTag(source, start, preserveAttributeCase = false) {
  let cursor = start + 1;
  const nameStart = cursor;
  while (cursor < source.length && !HTML_SPACE.test(source[cursor]) && source[cursor] !== "/" && source[cursor] !== ">") cursor++;
  if (cursor === nameStart) return null;
  const sourceName = source.slice(nameStart, cursor);
  preserveAttributeCase ||= sourceName.toLowerCase() === "svg" || sourceName.toLowerCase() === "math";
  const attributes = new HTMLAttributes();
  let selfClosing = false;

  while (cursor < source.length) {
    while (cursor < source.length && HTML_SPACE.test(source[cursor])) cursor++;
    if (cursor >= source.length) return null;
    if (source[cursor] === ">") return { sourceName, attributes, selfClosing, end: cursor + 1 };
    if (source[cursor] === "/" && source[cursor + 1] === ">") {
      selfClosing = true;
      return { sourceName, attributes, selfClosing, end: cursor + 2 };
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
    const name = preserveAttributeCase ? rawAttributeName : rawAttributeName.toLowerCase();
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
    if (!attributes.has(name)) attributes[SET_SOURCE_ATTRIBUTE](name, value);
  }
  return null;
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
  const name = source.slice(nameStart, cursor).toLowerCase();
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
  const selfClosingElements = new Set(HTML_VOID_ELEMENTS);
  if (options.selfClosingElements) {
    for (const name of options.selfClosingElements) selfClosingElements.add(String(name).toLowerCase());
  }
  const document = new HTMLDocument(source);
  if (options.contextTagName && (RAW_TEXT_ELEMENTS.has(String(options.contextTagName).toLowerCase()) || RCDATA_ELEMENTS.has(String(options.contextTagName).toLowerCase()))) {
    const contextName = String(options.contextTagName).toLowerCase();
    const text = makeText(source, 0, source.length, false, RCDATA_ELEMENTS.has(contextName));
    append(document, text);
    document[SEAL_NODE]();
    return document;
  }
  const stack = [document];
  let cursor = 0;
  let lowerSource = null;

  while (cursor < source.length) {
    const parent = stack.at(-1);
    const rawTag = parent.nodeType === NODE_TYPES.ELEMENT &&
      (RAW_TEXT_ELEMENTS.has(parent.localName.toLowerCase()) || RCDATA_ELEMENTS.has(parent.localName.toLowerCase()))
      ? parent.localName.toLowerCase() : null;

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
      parent[SEAL_NODE]();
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
          if ((node.nodeType === NODE_TYPES.ELEMENT && node.localName.toLowerCase() === closing.name) ||
              (templateHost && templateHost.localName.toLowerCase() === closing.name)) {
            for (let closingIndex = stack.length - 1; closingIndex >= index; closingIndex--) {
              const closingNode = stack[closingIndex];
              closingNode.sourceEnd = closingIndex === index ? closing.end : cursor;
              closingNode[SEAL_NODE]();
            }
            if (templateHost) {
              templateHost.sourceEnd = closing.end;
              templateHost[SEAL_NODE]();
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
    const parentIsForeign = parentNamespace !== HTML_NAMESPACE;
    const opening = parseOpenTag(source, cursor, parentIsForeign);
    if (opening) {
      const rawName = opening.sourceName;
      const localName = rawName.toLowerCase();
      const namespaceURI = parentNamespace === HTML_NAMESPACE
        ? localName === "svg" ? SVG_NAMESPACE : localName === "math" ? MATHML_NAMESPACE : HTML_NAMESPACE
        : parentNamespace;
      const inForeignContent = parentIsForeign;
      const nodeName = inForeignContent ? rawName : localName.toUpperCase();
      const tagName = inForeignContent ? rawName : localName.toUpperCase();
      const parsedLocalName = inForeignContent ? rawName : localName;
      const element = createElementNode({
        nodeName, tagName, localName: parsedLocalName, namespaceURI,
        ownerDocument: parent.nodeType === NODE_TYPES.DOCUMENT ? parent : parent.ownerDocument,
        isHTML: namespaceURI === HTML_NAMESPACE, attributes: opening.attributes
      });
      append(parent, element);
      cursor = opening.end;
      element.isSelfClosing = Boolean(opening.selfClosing || selfClosingElements.has(localName));
      if (!element.isSelfClosing) stack.push(getTemplateContent(element) ?? element);
      else element[SEAL_NODE]();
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
    node[SEAL_NODE]();
    const templateHost = node.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT ? TEMPLATE_CONTENT_HOSTS.get(node) : null;
    if (templateHost) {
      templateHost.sourceEnd = source.length;
      templateHost[SEAL_NODE]();
    }
  }
  document.consumedLength = cursor;
  document[SEAL_NODE]();
  return document;
}
