import { HTMLNode, NODE_TYPES, parseHTML, replaceChildren, replaceNode } from "./html-parser.js";
import { serializeChildren, serializeHTML } from "./html-serializer.js";

export const DEFAULT_SELF_CLOSING_ELEMENTS = new Set([
  "AREA", "BASE", "BR", "COL", "EMBED", "HR", "IMG", "INPUT",
  "LINK", "META", "PARAM", "SOURCE", "TRACK", "WBR", "FRAME"
]);

function normalizeNames(values) {
  return Array.from(values || [], value => String(value).toLowerCase());
}

function installScannerMethods() {
  if (HTMLNode.prototype.getInnerHTML) return;
  Object.defineProperties(HTMLNode.prototype, {
    getInnerHTML: {
      value() {
        if (this.nodeType !== NODE_TYPES.ELEMENT) return "";
        return serializeChildren(this);
      }
    },
    setInnerHTML: {
      value(html) {
        if (this.nodeType !== NODE_TYPES.ELEMENT || this.isSelfClosing) return;
        const fragment = parseHTML(String(html));
        replaceChildren(this, fragment.childNodes);
      }
    },
    getOuterHTML: {
      value() {
        return this.nodeType === NODE_TYPES.ELEMENT ? serializeHTML(this) : "";
      }
    },
    replaceWith: {
      value(html) {
        if (this.nodeType !== NODE_TYPES.ELEMENT) return;
        const fragment = parseHTML(String(html));
        replaceNode(this, fragment.childNodes);
      }
    }
  });
}

installScannerMethods();

/** Eager HTML scanner backed by one persistent parsed document. */
export class HTMLScanner {
  constructor(html, options = {}) {
    this.selfClosingElements = options.selfClosingElements
      ? new Set(Array.from(options.selfClosingElements, value => String(value).toLowerCase()))
      : new Set(Array.from(DEFAULT_SELF_CLOSING_ELEMENTS, value => value.toLowerCase()));
    this.document = parseHTML(String(html || ""), {
      selfClosingElements: this.selfClosingElements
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
    const pending = [...this.document.childNodes].reverse();
    while (pending.length) {
      const node = pending.pop();
      if (node.nodeType !== NODE_TYPES.ELEMENT) continue;
      const name = String(node.localName).toLowerCase();
      if (!excludedTags.has(name) && (!targetTags || targetTags.has(name)) &&
          (!requiredAttributes.length || requiredAttributes.some(attribute => node.hasAttribute(attribute)))) {
        result.push(node);
      }
      for (let index = node.childNodes.length - 1; index >= 0; index--) pending.push(node.childNodes[index]);
    }
    return result;
  }

  toString() {
    return serializeHTML(this.document);
  }
}
