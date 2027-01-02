import { NODE_TYPES, parseHTML } from "./html-parser.js";
import { serializeHTML } from "./html-serializer.js";

export const DEFAULT_SELF_CLOSING_ELEMENTS = new Set([
  "AREA", "BASE", "BR", "COL", "EMBED", "HR", "IMG", "INPUT",
  "LINK", "META", "PARAM", "SOURCE", "TRACK", "WBR", "FRAME"
]);

function normalizeNames(values) {
  return Array.from(values || [], value => String(value).toLowerCase());
}

function hasLegacyAttribute(element, name) {
  for (const attribute of element.attributes) {
    if (String(attribute.name).toLowerCase() === name) return true;
  }
  return false;
}

/** Eager HTML scanner backed by one persistent parsed document. */
export class HTMLScanner {
  constructor(html, options = {}) {
    this.selfClosingElements = options.selfClosingElements
      ? new Set(Array.from(options.selfClosingElements, value => String(value).toLowerCase()))
      : new Set(Array.from(DEFAULT_SELF_CLOSING_ELEMENTS, value => value.toLowerCase()));
    this.document = parseHTML(String(html || ""), {
      selfClosingElements: this.selfClosingElements,
      legacyScanner: true
    });
  }

  querySelectorAll({ attributes = [], excludeTags = [], tags = [], selfClosingElements } = {}) {
    const requiredAttributes = normalizeNames(attributes);
    const excludedTags = new Set(normalizeNames(excludeTags));
    const targetTags = tags.length ? new Set(normalizeNames(tags)) : null;
    // Kept as an accepted compatibility option. Parsing is eager and the node
    // model's standard void/self-closing behavior determines the tree shape.
    void selfClosingElements;

    const result = [];
    const pending = [];
    for (let child = this.document.lastChild; child; child = child.previousSibling) pending.push(child);
    while (pending.length) {
      const node = pending.pop();
      if (node.nodeType !== NODE_TYPES.ELEMENT) continue;
      const name = String(node.localName).toLowerCase();
      if (!excludedTags.has(name) && (!targetTags || targetTags.has(name)) &&
          (!requiredAttributes.length || requiredAttributes.some(attribute => hasLegacyAttribute(node, attribute)))) {
        result.push(node);
      }
      const content = node.content;
      if (content) {
        for (let child = content.lastChild; child; child = child.previousSibling) pending.push(child);
      }
      for (let child = node.lastChild; child; child = child.previousSibling) pending.push(child);
    }
    return result;
  }

  toString() {
    return serializeHTML(this.document);
  }
}
