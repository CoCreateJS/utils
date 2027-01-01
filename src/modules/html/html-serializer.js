import { HTML_VOID_ELEMENTS, NODE_TYPES, getInternalAttributes, getRawCharacterData, getTemplateContent, isSourceEncodedAttribute, isSourceEncodedCharacterData } from "./html-parser.js";
import { isKnownHtmlReference } from "./entities.js";

const RAW_TEXT_ELEMENTS = new Set(["script", "style"]);
const RCDATA_ELEMENTS = new Set(["textarea", "title"]);
const ATTRIBUTE_NAME = /^[^\t\n\f\r "'<>/=]+$/;
const ELEMENT_NAME = /^[A-Za-z][A-Za-z0-9:._-]*$/;
const CLOSE_TAG_MARKER = "\u0000";

function entityReferenceEnd(value, ampersandIndex) {
  let cursor = ampersandIndex + 1;
  if (value[cursor] === "#") {
    cursor++;
    const hex = value[cursor] === "x" || value[cursor] === "X";
    if (hex) cursor++;
    const digitStart = cursor;
    while (cursor < value.length && (hex ? /[0-9a-fA-F]/ : /[0-9]/).test(value[cursor])) cursor++;
    if (cursor === digitStart) return -1;
  } else {
    if (!/[A-Za-z]/.test(value[cursor] || "")) return -1;
    cursor++;
    while (cursor < value.length && /[A-Za-z0-9]/.test(value[cursor])) cursor++;
  }
  if (value[cursor] === ";") cursor++;
  return cursor;
}

function escapeContext(value, sourceEncoded, allowLessThan, quote = "") {
  let chunks = null;
  let last = 0;
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (character === "&") {
      const entityEnd = sourceEncoded ? entityReferenceEnd(value, index) : -1;
      if (entityEnd !== -1 && isKnownHtmlReference(value.slice(index, entityEnd))) {
        index = entityEnd - 1;
        continue;
      }
      chunks ??= [];
      chunks.push(value.slice(last, index), "&amp;");
      last = index + 1;
    } else if (character === "<" && !allowLessThan) {
      chunks ??= [];
      chunks.push(value.slice(last, index), "&lt;");
      last = index + 1;
    } else if (quote && character === quote) {
      chunks ??= [];
      chunks.push(value.slice(last, index), quote === '"' ? "&quot;" : "&#39;");
      last = index + 1;
    }
  }
  if (!chunks) return value;
  chunks.push(value.slice(last));
  return chunks.join("");
}

function preferredAttributeQuote(value) {
  let singleCount = 0, doubleCount = 0;
  for (let index = 0; index < value.length; index++) {
    if (value[index] === "'") singleCount++;
    else if (value[index] === '"') doubleCount++;
  }
  return singleCount < doubleCount ? "'" : '"';
}

function quoteDoctypeIdentifier(value) {
  if (!value.includes('"')) return `"${value}"`;
  if (!value.includes("'")) return `'${value}'`;
  throw new TypeError("Cannot serialize a doctype identifier containing both quote characters");
}

function serializeDoctype(node) {
  if (!ELEMENT_NAME.test(node.name)) throw new TypeError(`Invalid doctype name: ${node.name}`);
  let output = `<!DOCTYPE ${node.name}`;
  if (node.publicId) {
    output += ` PUBLIC ${quoteDoctypeIdentifier(node.publicId)}`;
    if (node.systemId) output += ` ${quoteDoctypeIdentifier(node.systemId)}`;
  } else if (node.systemId) output += ` SYSTEM ${quoteDoctypeIdentifier(node.systemId)}`;
  return `${output}>`;
}

function appendNodes(stack, nodes) {
  for (let index = nodes.length - 1; index >= 0; index--) stack.push(nodes[index]);
}

function appendChildren(stack, parent) {
  for (let child = parent.lastChild; child; child = child.previousSibling) stack.push(child);
}

/** Serialize one persistent node without recursion or reparsing source HTML. */
export function serializeHTML(node) {
  return serializeNodes([node]);
}

/** Serialize an iterable of top-level persistent nodes in source order. */
export function serializeNodes(nodes) {
  const stack = [];
  appendNodes(stack, Array.from(nodes));
  return serializeStack(stack);
}

function serializeStack(stack) {
  const output = [];

  while (stack.length) {
    const node = stack.pop();
    if (typeof node === "string") {
      if (!node.startsWith(CLOSE_TAG_MARKER)) throw new TypeError("serializeNodes expects DOM01 node objects");
      output.push(node.slice(CLOSE_TAG_MARKER.length));
      continue;
    }
    if (!node || typeof node.nodeType !== "number") throw new TypeError("serializeNodes expects DOM01 node objects");

    if (node.nodeType === NODE_TYPES.DOCUMENT) {
      appendChildren(stack, node);
    } else if (node.nodeType === NODE_TYPES.DOCUMENT_FRAGMENT) {
      appendChildren(stack, node);
    } else if (node.nodeType === NODE_TYPES.DOCUMENT_TYPE) {
      output.push(serializeDoctype(node));
    } else if (node.nodeType === NODE_TYPES.ELEMENT) {
      const name = node.localName === node.localName?.toLowerCase() ? node.localName : node.tagName;
      if (typeof name !== "string" || !ELEMENT_NAME.test(name)) throw new TypeError(`Invalid element name: ${name}`);
      output.push("<", name);
      const attributes = getInternalAttributes(node, false);
      for (const [attributeName, rawValue] of attributes) {
        if (!ATTRIBUTE_NAME.test(attributeName)) throw new TypeError(`Invalid attribute name: ${attributeName}`);
        const value = String(rawValue ?? "");
        const quote = preferredAttributeQuote(value);
        output.push(" ", attributeName, "=", quote,
          escapeContext(value, isSourceEncodedAttribute(attributes, attributeName), true, quote), quote);
      }
      const htmlVoid = HTML_VOID_ELEMENTS.has(name.toLowerCase());
      output.push(node.isSelfClosing && !htmlVoid ? "/>" : ">");
      if (!node.isSelfClosing && !htmlVoid) {
        stack.push(`${CLOSE_TAG_MARKER}</${name}>`);
        const templateContent = getTemplateContent(node);
        appendChildren(stack, templateContent ?? node);
      }
    } else if (node.nodeType === NODE_TYPES.TEXT) {
      const parentName = node.parentNode?.localName?.toLowerCase() || "";
      const sourceEncoded = isSourceEncodedCharacterData(node);
      const value = sourceEncoded ? getRawCharacterData(node) : node.data;
      if (RAW_TEXT_ELEMENTS.has(parentName)) output.push(value);
      else output.push(escapeContext(value, sourceEncoded, RCDATA_ELEMENTS.has(parentName) && sourceEncoded));
    } else if (node.nodeType === NODE_TYPES.COMMENT) {
      output.push("<!--", node.data, "-->");
    } else {
      throw new TypeError(`Unsupported nodeType: ${node.nodeType}`);
    }
  }

  return output.join("");
}

/** Serialize only an element's existing child nodes. */
export function serializeChildren(element) {
  if (!element || element.nodeType !== NODE_TYPES.ELEMENT) throw new TypeError("serializeChildren expects an element node");
  const parent = getTemplateContent(element) ?? element;
  const stack = [];
  appendChildren(stack, parent);
  return serializeStack(stack);
}
