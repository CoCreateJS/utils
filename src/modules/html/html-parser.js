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

/**
 * One persistent object per parsed node. Fields not used by a node type are
 * null, keeping the representation small and avoiding wrapper/record pairs.
 */
export class HTMLNode {
  constructor(nodeType, nodeName, sourceStart, sourceEnd) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this.tagName = null;
    this.localName = null;
    this.attributes = null;
    this.data = null;
    this.doctypeName = null;
    this.publicId = "";
    this.systemId = "";
    this.parentNode = null;
    this.childNodes = [];
    this.sourceStart = sourceStart;
    this.sourceEnd = sourceEnd;
  }
}

function append(parent, child) {
  child.parentNode = parent;
  parent.childNodes.push(child);
  return child;
}

function makeText(value, start, end, comment = false) {
  const node = new HTMLNode(comment ? NODE_TYPES.COMMENT : NODE_TYPES.TEXT,
    comment ? "#comment" : "#text", start, end);
  node.data = value;
  return node;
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

function parseOpenTag(source, start) {
  let cursor = start + 1;
  const nameStart = cursor;
  while (cursor < source.length && !HTML_SPACE.test(source[cursor]) && source[cursor] !== "/" && source[cursor] !== ">") cursor++;
  if (cursor === nameStart) return null;
  const sourceName = source.slice(nameStart, cursor);
  const attributes = new Map();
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
    const name = source.slice(attrStart, cursor).toLowerCase();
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
    if (!attributes.has(name)) attributes.set(name, value);
  }
  return null;
}

function parseDoctype(source, start, end) {
  const body = source.slice(start + 9, end).trim();
  const tokens = body.match(/"[^"]*"|'[^']*'|[^\s]+/g) || [];
  const name = tokens.shift() || "";
  const node = new HTMLNode(NODE_TYPES.DOCUMENT_TYPE, name, start, end + 1);
  node.doctypeName = name;
  if (tokens[0]?.toLowerCase() === "public") {
    node.publicId = (tokens[1] || "").replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, double, single) => double ?? single);
    node.systemId = (tokens[2] || "").replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, double, single) => double ?? single);
  } else if (tokens[0]?.toLowerCase() === "system") {
    node.systemId = (tokens[1] || "").replace(/^(?:"([\s\S]*)"|'([\s\S]*)')$/, (_, double, single) => double ?? single);
  }
  return node;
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
 * values. `document.source` retains the complete original string so later
 * commits can add decoding and serialization without losing source content.
 */
export function parseHTML(input = "") {
  const source = String(input ?? "");
  const document = new HTMLNode(NODE_TYPES.DOCUMENT, "#document", 0, source.length);
  document.source = source;
  document.sourceLength = source.length;
  document.consumedLength = 0;
  const stack = [document];
  let cursor = 0;
  let lowerSource = null;

  while (cursor < source.length) {
    const parent = stack.at(-1);
    const rawTag = parent.nodeType === NODE_TYPES.ELEMENT &&
      (RAW_TEXT_ELEMENTS.has(parent._matchName) || RCDATA_ELEMENTS.has(parent._matchName))
      ? parent._matchName : null;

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
          if (node.nodeType === NODE_TYPES.ELEMENT && node._matchName === closing.name) {
            for (let unmatched = stack.length - 1; unmatched > index; unmatched--) {
              stack[unmatched].sourceEnd = cursor;
            }
            node.sourceEnd = closing.end;
            stack.length = index;
            break;
          }
        }
        cursor = closing.end;
        continue;
      }
    }

    const opening = parseOpenTag(source, cursor);
    if (opening) {
      const rawName = opening.sourceName;
      const localName = rawName.toLowerCase();
      const inForeignContent = parent.nodeType === NODE_TYPES.ELEMENT && parent._foreignContent;
      const nodeName = inForeignContent ? rawName : localName.toUpperCase();
      const element = new HTMLNode(NODE_TYPES.ELEMENT, nodeName, cursor, opening.end);
      element.tagName = inForeignContent ? rawName : localName.toUpperCase();
      element.localName = inForeignContent ? rawName : localName;
      element._matchName = localName;
      element.attributes = opening.attributes;
      element._foreignContent = Boolean(inForeignContent || localName === "svg" || localName === "math");
      append(parent, element);
      cursor = opening.end;
      if (!opening.selfClosing && !HTML_VOID_ELEMENTS.has(localName)) stack.push(element);
      continue;
    }

    // Invalid or incomplete markup becomes literal text. Advance at least one
    // code unit on every fallback so malformed input cannot stall the parser.
    append(parent, makeText("<", cursor, cursor + 1));
    cursor++;
  }

  for (let index = 1; index < stack.length; index++) stack[index].sourceEnd = source.length;
  document.consumedLength = cursor;
  return document;
}
