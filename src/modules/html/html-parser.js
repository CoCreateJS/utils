/** Lightweight persistent nodes produced by the eager HTML parser. */
export const NODE_TYPES = Object.freeze({
  ELEMENT: 1,
  TEXT: 3,
  COMMENT: 8,
  DOCUMENT: 9,
  DOCUMENT_TYPE: 10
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
const EMPTY_CHILDREN = Object.freeze([]);
const SOURCE_ENCODED_CHARACTER_DATA = new WeakSet();
const ATTRIBUTE_STORAGE = new WeakMap();
const ATTRIBUTE_COLLECTIONS = new WeakMap();
const ATTRIBUTE_COLLECTION_OWNERS = new WeakMap();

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

  constructor(nodeType, nodeName, sourceStart, sourceEnd) {
    this.#nodeType = nodeType;
    this.#nodeName = nodeName;
    if (nodeType === NODE_TYPES.DOCUMENT || nodeType === NODE_TYPES.ELEMENT) {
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

  hasChildNodes() { return this.#childNodes.length > 0; }

  getAttribute(name) {
    if (this.nodeType !== NODE_TYPES.ELEMENT || !name) return null;
    const wanted = String(name).toLowerCase();
    for (const [attributeName, value] of ATTRIBUTE_STORAGE.get(this)) {
      if (attributeName.toLowerCase() === wanted) return value;
    }
    return null;
  }

  async getAttributeAsync(name) {
    return this.getAttribute(name);
  }

  getAttributes() {
    if (this.nodeType !== NODE_TYPES.ELEMENT) return {};
    return Object.fromEntries(ATTRIBUTE_STORAGE.get(this));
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
    if (this.nodeType !== NODE_TYPES.DOCUMENT && this.nodeType !== NODE_TYPES.ELEMENT) {
      throw new TypeError("Only documents and elements can contain children");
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
      const pending = [child];
      while (pending.length) {
        const current = pending.pop();
        current.#ownerDocument = ownerDocument;
        for (const descendant of current.#childNodes) pending.push(descendant);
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
  #data;

  constructor(nodeType, nodeName, sourceStart, sourceEnd, data) {
    super(nodeType, nodeName, sourceStart, sourceEnd);
    this.#data = String(data);
    SOURCE_ENCODED_CHARACTER_DATA.add(this);
  }

  get data() { return this.#data; }
  set data(value) {
    this.#data = value == null ? "" : String(value);
    SOURCE_ENCODED_CHARACTER_DATA.delete(this);
  }
  get length() { return this.#data.length; }
}

class HTMLAttr {
  #ownerElement;
  #ownerDocument;
  #name;
  #detachedValue;

  constructor(ownerElement, name) {
    this.#ownerElement = ownerElement;
    this.#ownerDocument = ownerElement.ownerDocument;
    this.#name = name;
  }

  get name() { return this.#name; }
  get nodeName() { return this.#name; }
  get value() {
    return this.#ownerElement
      ? ATTRIBUTE_STORAGE.get(this.#ownerElement).get(this.#name)
      : this.#detachedValue;
  }
  set value(value) {
    const stringValue = String(value);
    if (this.#ownerElement) ATTRIBUTE_STORAGE.get(this.#ownerElement).set(this.#name, stringValue);
    else this.#detachedValue = stringValue;
  }
  get nodeValue() { return this.value; }
  set nodeValue(value) { this.value = value; }
  get nodeType() { return 2; }
  get ownerElement() { return this.#ownerElement; }
  get ownerDocument() { return this.#ownerElement?.ownerDocument ?? this.#ownerDocument; }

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
    this.#sourceEncoded.delete(name);
    if (!super.has(name)) return false;
    const value = super.get(name);
    const attribute = this.#attributeObjects?.get(name);
    if (attribute) {
      attribute.detach(value);
      this.#attributeObjects.delete(name);
    }
    return super.delete(name);
  }

  clear() {
    if (this.#attributeObjects) {
      for (const [name, attribute] of this.#attributeObjects) attribute.detach(super.get(name));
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
  if (!(parent instanceof HTMLNode)) throw new TypeError("replaceChildren expects a persistent document or element");
  const nextChildren = Array.from(children);
  if (new Set(nextChildren).size !== nextChildren.length) throw new TypeError("A node cannot appear more than once in a child list");
  for (const child of nextChildren) {
    if (!(child instanceof HTMLNode)) throw new TypeError("replaceChildren expects persistent nodes");
    const previousParent = child.parentNode;
    if (previousParent && previousParent !== parent) {
      replaceChildren(previousParent, previousParent.childNodes.filter(node => node !== child));
    }
  }
  parent[REPLACE_CHILDREN](nextChildren);
  return parent.childNodes;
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
  replaceChildren(parent, nextChildren);
  return replacementNodes;
}

class HTMLDocumentType extends HTMLNode {
  constructor(name, publicId, systemId, sourceStart, sourceEnd) {
    super(NODE_TYPES.DOCUMENT_TYPE, name, sourceStart, sourceEnd);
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

  get head() {
    const root = this.documentElement;
    return root?.localName === "html" ? root.children.find(node => node.localName === "head") ?? null : null;
  }

  get body() {
    const root = this.documentElement;
    return root?.localName === "html" ? root.children.find(node => node.localName === "body") ?? null : null;
  }
}

function append(parent, child) {
  parent[ATTACH_CHILD](child);
  if (child.nodeType !== NODE_TYPES.ELEMENT) child[SEAL_NODE]();
  return child;
}

function makeText(value, start, end, comment = false) {
  return new HTMLCharacterData(comment ? NODE_TYPES.COMMENT : NODE_TYPES.TEXT,
    comment ? "#comment" : "#text", start, end, value);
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
          if (node.nodeType === NODE_TYPES.ELEMENT && node.localName.toLowerCase() === closing.name) {
            for (let closingIndex = stack.length - 1; closingIndex >= index; closingIndex--) {
              const closingNode = stack[closingIndex];
              closingNode.sourceEnd = closingIndex === index ? closing.end : cursor;
              closingNode[SEAL_NODE]();
            }
            stack.length = index;
            break;
          }
        }
        cursor = closing.end;
        continue;
      }
    }

    const parentIsForeign = parent.nodeType === NODE_TYPES.ELEMENT && parent[FOREIGN_CONTENT] === true;
    const opening = parseOpenTag(source, cursor, parentIsForeign);
    if (opening) {
      const rawName = opening.sourceName;
      const localName = rawName.toLowerCase();
      const inForeignContent = parent.nodeType === NODE_TYPES.ELEMENT && parent[FOREIGN_CONTENT] === true;
      const nodeName = inForeignContent ? rawName : localName.toUpperCase();
      const element = new HTMLNode(NODE_TYPES.ELEMENT, nodeName, cursor, opening.end);
      element.tagName = inForeignContent ? rawName : localName.toUpperCase();
      element.localName = inForeignContent ? rawName : localName;
      setInternalAttributes(element, opening.attributes);
      Object.defineProperty(element, "tagName", { writable: false, configurable: false });
      Object.defineProperty(element, "localName", { writable: false, configurable: false });
      element[FOREIGN_CONTENT] = Boolean(inForeignContent || localName === "svg" || localName === "math");
      append(parent, element);
      cursor = opening.end;
      element.isSelfClosing = Boolean(opening.selfClosing || selfClosingElements.has(localName));
      if (!element.isSelfClosing) stack.push(element);
      else element[SEAL_NODE]();
      continue;
    }

    // Invalid or incomplete markup becomes literal text. Advance at least one
    // code unit on every fallback so malformed input cannot stall the parser.
    append(parent, makeText("<", cursor, cursor + 1));
    cursor++;
  }

  for (let index = stack.length - 1; index > 0; index--) {
    stack[index].sourceEnd = source.length;
    stack[index][SEAL_NODE]();
  }
  document.consumedLength = cursor;
  document[SEAL_NODE]();
  return document;
}
