import assert from "node:assert/strict";
import test from "node:test";
import { HTMLScanner } from "../src/server.js";

test("scanner queries return stable persistent elements and match live attributes", () => {
  const scanner = new HTMLScanner('<!-- <p id="fake"> --><main><p id="one" data-x="1"></p><script><p id="raw"></p></script><p id="two"></p></main>');
  const [main, first, second] = scanner.querySelectorAll({ tags: ["main", "p"] });
  assert.equal(scanner.querySelectorAll({ tags: ["main", "p"] })[0], main);
  assert.equal(scanner.querySelectorAll({ tags: ["p"] })[0], first);
  assert.deepEqual(scanner.querySelectorAll({ tags: ["p"] }).map(node => node.getAttribute("id")), ["one", "two"]);

  first.removeAttribute("data-x");
  first.setAttribute("state-id", "old");
  first.setAttribute("state-id", "gallery");
  assert.equal(first.getAttribute("STATE-ID"), "gallery");
  assert.equal(first.hasAttribute("state-id"), true);
  assert.equal(first.getAttributes()["state-id"], "gallery");
  assert.equal([...first.attributes].filter(attribute => attribute.name === "state-id").length, 1);
  assert.equal(scanner.querySelectorAll({ attributes: ["data-x"] }).length, 0);
  assert.equal(scanner.querySelectorAll({ attributes: ["state-id"] })[0], first);
  second.setAttribute("lang", "fr-CA");
  assert.equal(second.getAttribute("lang"), "fr-CA");
  assert.match(scanner.toString(), /state-id="gallery"/);
});

test("comments and script/style text are excluded from element selection", () => {
  const scanner = new HTMLScanner('<!-- <aside id="comment"> --><style>.fake::after { content: "<div>"; }</style><script>"<p>not an element</p>"</script><main><aside id="real"></aside></main>');
  assert.deepEqual(scanner.querySelectorAll({ tags: ["aside", "div", "p"] }).map(node => node.getAttribute("id")), ["real"]);
  assert.equal(scanner.toString().includes('<div>"; }'), true);
});

test("setInnerHTML replaces structure synchronously and repairs ownership and relationships", () => {
  const scanner = new HTMLScanner("<main><p id='old'><b>old</b></p><p id='next'>next</p></main>");
  const [main, old, next] = scanner.querySelectorAll({ tags: ["main", "p"] });
  const oldBold = old.firstChild;
  const priorCollection = old.childNodes;

  old.setInnerHTML("λ<a id='new'>first</a>between<strong>last</strong>");

  assert.equal(old.getInnerHTML(), 'λ<a id="new">first</a>between<strong>last</strong>');
  assert.notEqual(old.childNodes, priorCollection);
  assert.deepEqual(priorCollection, [oldBold]);
  assert.equal(Object.isFrozen(old.childNodes), true);
  assert.equal(old.childNodes.length, 4);
  assert.deepEqual(main.children.map(node => node.getAttribute("id")), ["old", "next"]);
  assert.equal(old.childNodes[0].data, "λ");
  const [text, anchor, middle, strong] = old.childNodes;
  assert.equal(text.parentNode, old);
  assert.equal(anchor.ownerDocument, scanner.document);
  assert.equal(anchor.firstChild.ownerDocument, scanner.document);
  assert.equal(anchor.firstChild.parentNode, anchor);
  assert.equal(anchor.isConnected, true);
  assert.equal(anchor.previousSibling, text);
  assert.equal(anchor.nextSibling, middle);
  assert.equal(strong.previousElementSibling, anchor);
  assert.equal(strong.nextElementSibling, null);
  assert.equal(oldBold.parentNode, null);
  assert.equal(oldBold.ownerDocument, scanner.document);
  assert.equal(oldBold.isConnected, false);
  assert.equal(oldBold.getRootNode(), oldBold);
  assert.equal(next.previousElementSibling, old);
  assert.equal(scanner.querySelectorAll({ tags: ["b"] }).length, 0);
  assert.equal(scanner.querySelectorAll({ tags: ["a"] })[0], anchor);
});

test("replacement inserts mixed nodes in place and preserves unaffected identities", () => {
  const scanner = new HTMLScanner('<main><i id="left"></i><p id="replace">gone</p><i id="right"></i></main>');
  const [main, old] = scanner.querySelectorAll({ tags: ["main", "p"] });
  const [left, , right] = main.children;
  old.replaceWith('<i id="before"></i>middle<strong id="after"></strong>');

  assert.equal(old.parentNode, null);
  assert.equal(old.ownerDocument, scanner.document);
  assert.equal(left, main.children[0]);
  assert.equal(right, main.children[3]);
  const [before, text, after] = main.childNodes.slice(1, 4);
  assert.equal(before.localName, "i");
  assert.equal(text.data, "middle");
  assert.equal(after.localName, "strong");
  assert.equal(before.parentNode, main);
  assert.equal(before.ownerDocument, scanner.document);
  assert.equal(text.previousSibling, before);
  assert.equal(after.previousElementSibling, before);
  assert.equal(right.previousElementSibling, after);
  assert.equal(scanner.toString(), '<main><i id="left"></i><i id="before"></i>middle<strong id="after"></strong><i id="right"></i></main>');
  assert.equal(scanner.querySelectorAll({ tags: ["p"] }).length, 0);
  assert.equal(scanner.querySelectorAll({ tags: ["i"] })[0], left);
});

test("empty replacement detaches nodes while repeated serialization is stable", () => {
  const scanner = new HTMLScanner("<main><p>remove</p><hr><p>keep</p></main>");
  const [main, remove, keep] = scanner.querySelectorAll({ tags: ["main", "p"] });
  remove.replaceWith("");
  assert.equal(remove.parentNode, null);
  assert.equal(main.childNodes.length, 2);
  assert.equal(keep.previousSibling.localName, "hr");
  const first = scanner.toString();
  assert.equal(first, "<main><hr><p>keep</p></main>");
  assert.equal(scanner.toString(), first);
  assert.equal(scanner.querySelectorAll({ tags: ["p"] })[0], keep);
});

test("self-closing scanner elements retain the legacy no-child behavior", () => {
  const scanner = new HTMLScanner("<main><custom/><br></main>");
  const [custom] = scanner.querySelectorAll({ tags: ["custom"] });
  custom.setInnerHTML("<b>ignored</b>");
  assert.equal(custom.childNodes.length, 0);
  assert.equal(scanner.toString(), "<main><custom/><br></main>");
});

test("Render-style operations observe each mutation and retain declarative markup", () => {
  const scanner = new HTMLScanner('<html lang="en"><head><title>Old</title></head><body><div state-id="gallery" i18n="title"></div><link rel="stylesheet" href="old.css"><script type="application/ld+json">{"old":true}</script></body></html>');
  const [title] = scanner.querySelectorAll({ tags: ["title"] });
  title.setInnerHTML("雪と café");
  const [target] = scanner.querySelectorAll({ attributes: ["i18n"] });
  target.setAttribute("data-ready", "true");
  target.setInnerHTML("<span>Localized 🚀</span>");
  const [link] = scanner.querySelectorAll({ tags: ["link"] });
  assert.equal(link.getAttribute("href"), "old.css");
  link.replaceWith("");
  const [script] = scanner.querySelectorAll({ tags: ["script"] });
  script.setInnerHTML('{"translated":true}');

  assert.equal(scanner.querySelectorAll({ attributes: ["i18n"] })[0], target);
  assert.equal(scanner.querySelectorAll({ tags: ["link"] }).length, 0);
  assert.match(scanner.toString(), /<title>雪と café<\/title>/);
  assert.match(scanner.toString(), /state-id="gallery" i18n="title" data-ready="true"><span>Localized 🚀<\/span>/);
  assert.match(scanner.toString(), /<script type="application\/ld\+json">\{"translated":true\}<\/script>/);
});

test("SVG foreign attribute spelling survives parser, mutation, and serialization", () => {
  const scanner = new HTMLScanner('<svg viewBox="0 0 10 10" preserveAspectRatio="xMidYMid meet"><linearGradient id="g"></linearGradient></svg>');
  const [svg, gradient] = scanner.querySelectorAll({ tags: ["svg", "linearGradient"] });
  assert.equal(svg.getAttribute("viewBox"), "0 0 10 10");
  assert.equal(svg.getAttribute("viewbox"), null);
  assert.equal(scanner.querySelectorAll({ tags: ["svg"], attributes: ["viewbox"] })[0], svg);
  svg.setAttribute("viewBox", "0 0 20 20");
  gradient.setAttribute("gradientUnits", "userSpaceOnUse");
  assert.match(scanner.toString(), /<svg viewBox="0 0 20 20" preserveAspectRatio="xMidYMid meet"><linearGradient id="g" gradientUnits="userSpaceOnUse"><\/linearGradient><\/svg>/);
});
