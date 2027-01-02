import { HTML_VOID_ELEMENTS, NODE_TYPES, getInternalAttributeRecords, getRawCharacterData, getTemplateContent, isLegacyScannerNode, isSourceEncodedCharacterData } from "./html-parser.js";
import { decodeHtmlReferences, getHtmlReferenceEnd } from "./entities.js";

const RAW_TEXT_ELEMENTS = new Set(["script", "style"]);
const RCDATA_ELEMENTS = new Set(["textarea", "title"]);
const ATTRIBUTE_NAME = /^[^\t\n\f\r "'<>/=]+$/;
const ELEMENT_NAME = /^[A-Za-z][A-Za-z0-9:._-]*$/;
const CLOSE_TAG_MARKER = "\u0000";

function escapeContext(value, preserveSourceReferences, allowLessThan, quote = "", legacyScanner = false) {
  let chunks = null;
  let last = 0;
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (character === "&") {
      const entityEnd = preserveSourceReferences ? getHtmlReferenceEnd(value, index) : -1;
      if (entityEnd !== -1) {
        index = entityEnd - 1;
        continue;
      }
      chunks ??= [];
      chunks.push(value.slice(last, index), "&amp;");
      last = index + 1;
    } else if (!legacyScanner && character === "\u00a0") {
      chunks ??= [];
      chunks.push(value.slice(last, index), "&nbsp;");
      last = index + 1;
    } else if (character === "<" && !allowLessThan) {
      chunks ??= [];
      chunks.push(value.slice(last, index), "&lt;");
      last = index + 1;
    } else if (!legacyScanner && character === ">") {
      chunks ??= [];
      chunks.push(value.slice(last, index), "&gt;");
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
  const roots = Array.from(nodes);
  appendNodes(stack, roots);
  const firstRoot = roots[0];
  const ownerDocument = firstRoot?.nodeType === NODE_TYPES.DOCUMENT ? firstRoot : firstRoot?.ownerDocument;
  const oneDocument = roots.every(node => (node?.nodeType === NODE_TYPES.DOCUMENT ? node : node?.ownerDocument) === ownerDocument);
  return serializeStack(stack, oneDocument && firstRoot ? isLegacyScannerNode(firstRoot) : null);
}

function serializeStack(stack, legacyScannerContext = null) {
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
      const name = node.prefix ? `${node.prefix}:${node.localName}` :
        node.localName === node.localName?.toLowerCase() ? node.localName : node.tagName;
      if (typeof name !== "string" || !ELEMENT_NAME.test(name)) throw new TypeError(`Invalid element name: ${name}`);
      output.push("<", name);
      const attributes = getInternalAttributeRecords(node);
      const legacyScanner = legacyScannerContext ?? isLegacyScannerNode(node);
      for (const record of attributes) {
        const attributeName = record.name;
        const rawValue = record.value;
        if (!ATTRIBUTE_NAME.test(attributeName)) throw new TypeError(`Invalid attribute name: ${attributeName}`);
        const sourceEncoded = record.sourceEncoded;
        const value = sourceEncoded && legacyScanner ? String(rawValue ?? "") : sourceEncoded
          ? decodeHtmlReferences(rawValue, { inAttribute: true }) : String(rawValue ?? "");
        const quote = legacyScanner ? preferredAttributeQuote(value) : '"';
        output.push(" ", attributeName, "=", quote,
          escapeContext(value, sourceEncoded && legacyScanner, legacyScanner, quote, legacyScanner), quote);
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
      const legacyScanner = legacyScannerContext ?? isLegacyScannerNode(node);
      const value = sourceEncoded && legacyScanner ? getRawCharacterData(node) : node.data;
      if (RAW_TEXT_ELEMENTS.has(parentName)) output.push(value);
      else output.push(escapeContext(value, sourceEncoded && legacyScanner,
        RCDATA_ELEMENTS.has(parentName) && sourceEncoded && legacyScanner, "", legacyScanner));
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
  return serializeStack(stack, isLegacyScannerNode(element));
}
