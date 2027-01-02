import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { HTML_NAMED_REFERENCES } from "../src/modules/html/html-entities-data.js";
import { decodeHtmlReferences } from "../src/modules/html/entities.js";
import { parseHTML } from "../src/modules/html/html-parser.js";
import { serializeHTML } from "../src/modules/html/html-serializer.js";

const CHROME = process.env.CHROME_BIN || "/home/ubuntu/.cache/ms-playwright/chromium-1260/chrome-linux64/chrome";

test("decodes every WHATWG named reference in text and attribute contexts", () => {
  const names = Object.keys(HTML_NAMED_REFERENCES);
  const source = names.map(name => `&${name}`).join("|");
  const expected = names.map(name => HTML_NAMED_REFERENCES[name]).join("|");
  assert.equal(names.length, 2231);
  assert.equal(decodeHtmlReferences(source), expected);
  assert.equal(decodeHtmlReferences(source, { inAttribute: true }), expected);
  assert.equal(Object.isFrozen(HTML_NAMED_REFERENCES), true);
});

test("matches Chromium for the complete named reference table", { skip: !existsSync(CHROME) }, () => {
  const names = Object.keys(HTML_NAMED_REFERENCES);
  const source = names.map(name => `&${name}`).join("|");
  const expected = names.map(name => HTML_NAMED_REFERENCES[name]).join("|");
  const encoded = Buffer.from(JSON.stringify(source)).toString("base64");
  const dir = mkdtempSync(join(tmpdir(), "dom034-chrome-"));
  try {
    const page = `<!doctype html><meta charset=utf-8><div id=x></div><div id=y></div><script>const source=JSON.parse(atob('${encoded}'));const x=document.querySelector('#x');const y=document.querySelector('#y');x.innerHTML=source;y.innerHTML='<span data-x="'+source+'"></span>';document.body.textContent=JSON.stringify([x.textContent,y.firstChild.getAttribute('data-x')])</script>`;
    const path = join(dir, "probe.html");
    writeFileSync(path, page);
    const dumped = execFileSync(CHROME, ["--headless", "--no-sandbox", "--disable-gpu", "--dump-dom", `file://${path}`], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
    const browserResult = JSON.parse(parseHTML(dumped).body.textContent);
    assert.deepEqual(browserResult, [expected, expected]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("matches Chromium RCDATA serialization while keeping raw text unchanged", { skip: !existsSync(CHROME) }, () => {
  const source = "<!doctype html><title>A &amp; <b>title</b> &gt; &nbsp;</title><textarea>A &amp; <b>title</b> &gt; &nbsp;</textarea><script>if (a < b) x('&amp;');</script><p data-x='&notin|&copy=&#x80;'>&#0; &#xD800; &#x110000; &#128; &#x1f680; &#xZZ;</p>";
  const encoded = Buffer.from(JSON.stringify(source)).toString("base64");
  const dir = mkdtempSync(join(tmpdir(), "dom034-rcdata-"));
  try {
    const page = `<!doctype html><meta charset=utf-8><div id=r></div><script>const source=JSON.parse(atob('${encoded}'));const d=new DOMParser().parseFromString(source,'text/html');const t=d.querySelector('title');const a=d.querySelector('textarea');const p=d.querySelector('p');document.querySelector('#r').textContent=JSON.stringify([t.textContent,t.innerHTML,t.outerHTML,a.textContent,a.innerHTML,a.outerHTML,d.querySelector('script').textContent,p.textContent,p.getAttribute('data-x')])</script>`;
    const path = join(dir, "probe.html");
    writeFileSync(path, page);
    const dumped = execFileSync(CHROME, ["--headless", "--no-sandbox", "--disable-gpu", "--dump-dom", `file://${path}`], { encoding: "utf8", maxBuffer: 1024 * 1024 });
    const browserResult = JSON.parse(parseHTML(dumped).getElementById("r").textContent);
    const document = parseHTML(source);
    const [title, textarea, script, paragraph] = document.childNodes.filter(node => node.nodeType === 1);
    assert.deepEqual([
      title.textContent, title.innerHTML, title.outerHTML,
      textarea.textContent, textarea.innerHTML, textarea.outerHTML, script.textContent,
      paragraph.textContent, paragraph.getAttribute("data-x")
    ], browserResult);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("uses longest matches and attribute ambiguous ampersand rules", () => {
  assert.equal(decodeHtmlReferences("&notin;|&notin|&notit;|&ampersand;|&copy="), "∉|¬in|¬it;|&ersand;|©=");
  assert.equal(decodeHtmlReferences("&notin;|&notin|&notit;|&ampersand;|&copy=", { inAttribute: true }), "∉|&notin|&notit;|&ampersand;|&copy=");
  assert.equal(decodeHtmlReferences("&unknown; &amp &ampx"), "&unknown; & &x");
});

test("normalizes malformed numeric references and handles supplementary code points", () => {
  assert.equal(decodeHtmlReferences("&#65;|&#65|&#x41;|&#X1f680;|&#0;|&#xD800;|&#x110000;|&#x80;|&#xZZ;"), "A|A|A|🚀|�|�|�|€|&#xZZ;");
});

test("decodes foreign content and leaves raw text and comments untouched", () => {
  const document = parseHTML('<svg data-value="&alpha;"><text>&NotEqualTilde;</text></svg><math data-value="&#x1f680;"><mi>&copy;</mi></math><script>&amp;</script><style>&copy;</style><!-- &amp; -->');
  const [svg, math, script, style, comment] = document.childNodes;
  assert.equal(svg.getAttribute("data-value"), "α");
  assert.equal(svg.firstChild.textContent, "≂̸");
  assert.equal(math.getAttribute("data-value"), "🚀");
  assert.equal(math.firstChild.textContent, "©");
  assert.equal(script.textContent, "&amp;");
  assert.equal(style.textContent, "&copy;");
  assert.equal(comment.data, " &amp; ");
});

test("exposes decoded DOM values and treats assignments as logical text", () => {
  const document = parseHTML('<p data-value="&alpha; &copy=">&NotEqualTilde; &#x1F680;</p>');
  const element = document.documentElement;
  const attribute = element.attributes.getNamedItem("data-value");
  assert.equal(element.getAttribute("data-value"), "α &copy=");
  assert.equal(attribute.value, "α &copy=");
  assert.equal(attribute.nodeValue, "α &copy=");
  assert.equal(element.firstChild.data, "≂̸ 🚀");
  assert.equal(element.firstChild.nodeValue, "≂̸ 🚀");
  element.setAttribute("data-value", "&alpha;");
  element.textContent = "&alpha;";
  assert.equal(element.getAttribute("data-value"), "&alpha;");
  assert.equal(element.textContent, "&alpha;");
  assert.equal(serializeHTML(element), '<p data-value="&amp;alpha;">&amp;alpha;</p>');
});

test("serializes assigned, split, empty, and template RCDATA content", () => {
  const document = parseHTML("<title></title><textarea></textarea><template><title></title></template>");
  const [title, textarea, template] = document.childNodes.filter(node => node.nodeType === 1);
  title.textContent = "A & < > \u00a0 </title>";
  assert.equal(title.innerHTML, "A &amp; &lt; &gt; &nbsp; &lt;/title&gt;");
  textarea.replaceChildren(document.createTextNode("one <"), document.createTextNode(" & two >"));
  assert.equal(textarea.textContent, "one < & two >");
  assert.equal(textarea.innerHTML, "one &lt; &amp; two &gt;");
  const nestedTitle = template.content.firstChild;
  nestedTitle.textContent = "<inside> &";
  assert.equal(template.innerHTML, "<title>&lt;inside&gt; &amp;</title>");
  textarea.textContent = "";
  assert.equal(textarea.innerHTML, "");
});

test("preserves legacy HTMLScanner source spelling and Render-facing markup", async () => {
  const { HTMLScanner } = await import("../src/modules/html/html-scanner.js");
  const source = '<title>A <b>title</b> &amp;</title><p title="&copy;">&copy;</p>';
  const scanner = new HTMLScanner(source);
  assert.equal(scanner.toString(), source);
  assert.equal(scanner.document.documentElement.textContent, "A <b>title</b> &");
  assert.equal(scanner.document.documentElement.getAttribute("missing"), null);
});
