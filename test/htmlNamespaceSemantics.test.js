import assert from "node:assert/strict";
import test from "node:test";
import { parseHTML } from "../src/modules/html/html-parser.js";
import { HTMLScanner } from "../src/modules/html/html-scanner.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

const HTML = "http://www.w3.org/1999/xhtml";
const SVG = "http://www.w3.org/2000/svg";
const MATHML = "http://www.w3.org/1998/Math/MathML";
const XML = "http://www.w3.org/XML/1998/namespace";
const XMLNS = "http://www.w3.org/2000/xmlns/";
const XLINK = "http://www.w3.org/1999/xlink";

test("parsed HTML, SVG, and MathML names follow their native parsing casing", () => {
  const document = parseHTML("<HTML><CuStOm-Element DATA-X='1'></CuStOm-Element><SVG><LINEARGRADIENT><CLIPPATH><FEGAUSSIANBLUR></FEGAUSSIANBLUR></CLIPPATH></LINEARGRADIENT><FOREIGNOBJECT><DIV></DIV></FOREIGNOBJECT></SVG><MATH><Mi></Mi><MN></MN><MO></MO><MROW><Mi></Mi></MROW></MATH></HTML>");
  const html = document.documentElement;
  const custom = html.firstElementChild;
  const svg = html.childNodes[1];
  const gradient = svg.firstElementChild;
  const clip = gradient.firstElementChild;
  const blur = clip.firstElementChild;
  const foreignObject = gradient.nextElementSibling;
  const div = foreignObject.firstElementChild;
  const math = svg.nextElementSibling;
  const mi = math.firstElementChild;

  assert.deepEqual([html.nodeName, html.tagName, html.localName, html.namespaceURI, html.prefix], ["HTML", "HTML", "html", HTML, null]);
  assert.deepEqual([custom.nodeName, custom.tagName, custom.localName, custom.namespaceURI, custom.prefix], ["CUSTOM-ELEMENT", "CUSTOM-ELEMENT", "custom-element", HTML, null]);
  assert.equal(custom.getAttribute("DATA-X"), "1");
  assert.deepEqual([svg.nodeName, svg.tagName, svg.localName, svg.namespaceURI, svg.prefix], ["svg", "svg", "svg", SVG, null]);
  assert.deepEqual([gradient.nodeName, gradient.tagName, gradient.localName, gradient.namespaceURI, gradient.prefix], ["linearGradient", "linearGradient", "linearGradient", SVG, null]);
  assert.deepEqual([clip.nodeName, clip.tagName, clip.localName], ["clipPath", "clipPath", "clipPath"]);
  assert.deepEqual([blur.nodeName, blur.tagName, blur.localName], ["feGaussianBlur", "feGaussianBlur", "feGaussianBlur"]);
  assert.deepEqual([foreignObject.localName, foreignObject.namespaceURI, div.localName, div.namespaceURI], ["foreignObject", SVG, "div", HTML]);
  assert.deepEqual([math.nodeName, math.tagName, math.localName, math.namespaceURI, math.prefix], ["math", "math", "math", MATHML, null]);
  assert.deepEqual([mi.localName, mi.namespaceURI, mi.nextElementSibling.localName, mi.nextElementSibling.namespaceURI], ["mi", MATHML, "mn", MATHML]);
  assert.deepEqual([mi.nextElementSibling.nextElementSibling.localName, mi.nextElementSibling.nextElementSibling.namespaceURI, mi.nextElementSibling.nextElementSibling.nextElementSibling.localName, mi.nextElementSibling.nextElementSibling.nextElementSibling.namespaceURI], ["mo", MATHML, "mrow", MATHML]);
});

test("HTML parsing normalizes ASCII only and foreign parser adjustments are not applied to explicit creation", () => {
  const document = parseHTML("<DIV><Ä-X></Ä-X><svg><LINEARGRADIENT></LINEARGRADIENT></svg></DIV>");
  const html = document.documentElement;
  const [unicode, svg] = html.children;
  assert.equal(html.localName, "div");
  assert.equal(unicode.localName, "Ä-x");
  assert.equal(svg.firstChild.localName, "linearGradient");

  const createdHTML = document.createElement("My-Custom");
  const createdSVG = document.createElementNS(SVG, "LinearGradient");
  const createdMath = document.createElementNS(MATHML, "Mi");
  const createdQualified = document.createElementNS("urn:custom", "p:Widget");
  assert.deepEqual([createdHTML.tagName, createdHTML.localName], ["MY-CUSTOM", "my-custom"]);
  assert.deepEqual([createdSVG.tagName, createdSVG.localName, createdSVG.namespaceURI], ["LinearGradient", "LinearGradient", SVG]);
  assert.deepEqual([createdMath.tagName, createdMath.localName, createdMath.namespaceURI], ["Mi", "Mi", MATHML]);
  assert.deepEqual([createdQualified.nodeName, createdQualified.prefix, createdQualified.localName, createdQualified.namespaceURI], ["p:Widget", "p", "Widget", "urn:custom"]);
});

test("foreign adjustment tables treat prototype-shaped names as ordinary markup names", () => {
  const document = parseHTML("<svg constructor='element' __proto__='attribute'><constructor></constructor><__proto__></__proto__></svg>");
  const svg = document.documentElement;
  assert.deepEqual([svg.firstElementChild.localName, svg.lastElementChild.localName], ["constructor", "__proto__"]);
  assert.equal(svg.getAttribute("constructor"), "element");
  assert.equal(svg.getAttribute("__proto__"), "attribute");
});

test("namespace transitions cover SVG integration points, MathML text points, and annotation-xml", () => {
  const document = parseHTML("<svg><foreignObject><section><svg><circle></circle></svg></section></foreignObject><desc><b></b></desc><title><i></i></title></svg><math><mtext><span></span><mglyph></mglyph></mtext><annotation-xml encoding='text/html'><div></div><svg><path></path></svg></annotation-xml></math>");
  const svg = document.documentElement;
  const foreignObject = svg.firstElementChild;
  const section = foreignObject.firstElementChild;
  assert.deepEqual([foreignObject.namespaceURI, section.namespaceURI, section.firstElementChild.namespaceURI], [SVG, HTML, SVG]);
  assert.deepEqual([svg.children[1].localName, svg.children[1].firstElementChild.namespaceURI], ["desc", HTML]);
  assert.deepEqual([svg.children[2].localName, svg.children[2].firstElementChild.namespaceURI], ["title", HTML]);
  const math = svg.nextElementSibling;
  const mtext = math.firstElementChild;
  assert.deepEqual([mtext.firstElementChild.namespaceURI, mtext.children[1].namespaceURI], [HTML, MATHML]);
  const annotation = mtext.nextElementSibling;
  assert.deepEqual([annotation.firstElementChild.namespaceURI, annotation.children[1].firstElementChild.namespaceURI], [HTML, SVG]);

  const svgContext = document.createElementNS(SVG, "svg");
  svgContext.innerHTML = "<lineargradient viewbox='0'></lineargradient>";
  assert.deepEqual([svgContext.firstChild.localName, svgContext.firstChild.getAttribute("viewBox")], ["linearGradient", "0"]);
  const foreignContext = document.createElementNS(SVG, "foreignObject");
  foreignContext.innerHTML = "<DIV></DIV>";
  assert.deepEqual([foreignContext.firstChild.localName, foreignContext.firstChild.namespaceURI], ["div", HTML]);
  const mathTextContext = document.createElementNS(MATHML, "mtext");
  mathTextContext.innerHTML = "<span></span><mglyph></mglyph>";
  assert.deepEqual([mathTextContext.firstElementChild.namespaceURI, mathTextContext.lastElementChild.namespaceURI], [HTML, MATHML]);
  const annotationContext = document.createElementNS(MATHML, "annotation-xml");
  annotationContext.setAttribute("encoding", "text/html");
  annotationContext.innerHTML = "<div></div><svg><path></path></svg>";
  assert.deepEqual([annotationContext.firstElementChild.namespaceURI, annotationContext.lastElementChild.namespaceURI], [HTML, SVG]);
});

test("getElementsByTagName is HTML-insensitive and foreign-case-sensitive", () => {
  const document = parseHTML("<main><DIV></DIV><svg><linearGradient><circle></circle></linearGradient></svg><math><mi></mi></math></main>");
  const main = document.documentElement;
  const gradient = main.children[1].firstElementChild;
  assert.equal(document.getElementsByTagName("MAIN")[0], main);
  assert.equal(document.getElementsByTagName("div").length, 1);
  assert.equal(document.getElementsByTagName("DIV").length, 1);
  assert.equal(document.getElementsByTagName("svg").length, 1);
  assert.equal(document.getElementsByTagName("SVG").length, 0);
  assert.equal(document.getElementsByTagName("linearGradient")[0], gradient);
  assert.equal(document.getElementsByTagName("lineargradient").length, 0);
  assert.equal(document.getElementsByTagName("mi").length, 1);
  assert.equal(document.getElementsByTagName("MI").length, 0);
  assert.equal(main.getElementsByTagName("circle").length, 1);
  assert.equal(gradient.getElementsByTagName("linearGradient").length, 0);
  assert.equal(document.getElementsByTagName("*").length, 7);

  const detached = document.createElement("section");
  detached.innerHTML = "<svg><linearGradient></linearGradient></svg>";
  assert.equal(detached.getElementsByTagName("linearGradient").length, 1);
});

test("foreign attributes adjust parser names and retain namespace metadata", () => {
  const document = parseHTML("<svg viewbox='0 0 1 1' preserveaspectratio='xMidYMid' gradientunits='userSpaceOnUse' markerwidth='4' xlink:href='#g' xml:lang='en' xmlns='http://www.w3.org/2000/svg' xmlns:xlink='http://www.w3.org/1999/xlink' CUSTOMATTR></svg><math definitionurl='urn:test'></math>");
  const svg = document.documentElement;
  const names = [...svg.attributes].map(attribute => attribute.name);
  assert.deepEqual(names, ["viewBox", "preserveAspectRatio", "gradientUnits", "markerWidth", "xlink:href", "xml:lang", "xmlns", "xmlns:xlink", "customattr"]);
  assert.equal(svg.getAttribute("viewBox"), "0 0 1 1");
  assert.equal(svg.getAttribute("viewbox"), null);
  assert.equal(svg.getAttribute("PRESERVEASPECTRATIO"), null);
  assert.equal(svg.attributes.getNamedItem("viewbox"), null);
  assert.equal(svg.attributes.getNamedItem("viewBox").name, "viewBox");
  assert.equal(svg.hasAttribute("gradientUnits"), true);
  assert.equal(svg.hasAttribute("gradientunits"), false);
  const link = svg.attributes.getNamedItem("xlink:href");
  assert.deepEqual([link.name, link.nodeName, link.localName, link.prefix, link.namespaceURI], ["xlink:href", "xlink:href", "href", "xlink", XLINK]);
  const language = svg.attributes.getNamedItem("xml:lang");
  assert.deepEqual([language.localName, language.prefix, language.namespaceURI], ["lang", "xml", XML]);
  const xmlns = svg.attributes.getNamedItem("xmlns");
  const xmlnsXlink = svg.attributes.getNamedItem("xmlns:xlink");
  assert.deepEqual([xmlns.localName, xmlns.prefix, xmlns.namespaceURI], ["xmlns", null, XMLNS]);
  assert.deepEqual([xmlnsXlink.localName, xmlnsXlink.prefix, xmlnsXlink.namespaceURI], ["xlink", "xmlns", XMLNS]);
  const math = svg.nextElementSibling;
  assert.equal(math.getAttribute("definitionURL"), "urn:test");
  assert.equal(math.firstChild, null);

  const duplicate = parseHTML("<svg viewBox='first' viewbox='second'></svg>").documentElement;
  assert.deepEqual([...duplicate.attributes].map(attribute => attribute.name), ["viewBox"]);
  assert.equal(duplicate.getAttribute("viewBox"), "first");

  svg.setAttribute("viewBox", "1 1 2 2");
  svg.setAttribute("viewbox", "other");
  assert.equal(svg.attributes.length, 10);
  assert.equal(svg.getAttribute("viewBox"), "1 1 2 2");
  assert.equal(svg.getAttribute("viewbox"), "other");
  svg.removeAttribute("VIEWBOX");
  assert.equal(svg.getAttribute("viewBox"), "1 1 2 2");
  svg.removeAttribute("viewbox");
  assert.equal(svg.getAttribute("viewbox"), null);
});

test("HTML attributes remain ASCII-insensitive and scanner filtering remains legacy-insensitive", () => {
  const document = parseHTML("<div DATA-X='1'></div><svg viewBox='0'></svg>");
  const div = document.documentElement;
  const svg = div.nextElementSibling;
  assert.equal(div.getAttribute("data-x"), "1");
  assert.equal(div.hasAttribute("DATA-X"), true);
  div.setAttribute("DaTa-X", "2");
  assert.deepEqual([...div.attributes].map(attribute => attribute.name), ["data-x"]);
  assert.equal(div.getAttribute("DATA-X"), "2");
  div.removeAttribute("data-X");
  assert.equal(div.hasAttribute("data-x"), false);
  assert.equal(svg.hasAttribute("VIEWBOX"), false);

  const scanner = new HTMLScanner("<svg viewBox='0'><linearGradient customAttr='x'></linearGradient></svg>");
  assert.equal(scanner.querySelectorAll({ tags: ["LINEARGRADIENT"], attributes: ["customattr"] }).length, 1);
  assert.equal(scanner.querySelectorAll({ tags: ["svg"], attributes: ["viewbox"] }).length, 1);
});

test("foreign names, namespaces, serialization, and clone metadata survive round trips", () => {
  const source = "<svg viewbox='0 0 1 1' xlink:href='#x' xml:lang='en'><lineargradient gradienttransform='rotate(5)'><foreignobject><DIV ID='inside'></DIV></foreignobject></lineargradient></svg><math definitionurl='urn:x'><Mi>x</Mi></math>";
  const document = parseHTML(source);
  const serialized = serializeHTML(document);
  assert.equal(serialized, "<svg viewBox=\"0 0 1 1\" xlink:href=\"#x\" xml:lang=\"en\"><linearGradient gradientTransform=\"rotate(5)\"><foreignObject><div id=\"inside\"></div></foreignObject></linearGradient></svg><math definitionURL=\"urn:x\"><mi>x</mi></math>");
  const reparsed = parseHTML(serialized);
  assert.equal(reparsed.isEqualNode(document), true);
  const link = document.documentElement.attributes.getNamedItem("xlink:href");
  const imported = parseHTML("").importNode(document.documentElement, true);
  const clonedLink = imported.attributes.getNamedItem("xlink:href");
  assert.deepEqual([clonedLink.namespaceURI, clonedLink.localName, clonedLink.prefix], [link.namespaceURI, link.localName, link.prefix]);
  assert.equal(imported.firstChild.firstChild.firstChild.namespaceURI, HTML);
});
