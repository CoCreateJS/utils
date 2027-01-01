export function makeDocument(profile, targetElements) {
  const elements = Math.max(1, Math.floor(targetElements));
  const blocks = [];
  if (profile === "deep") {
    const openCount = Math.max(1, elements - 1);
    return `<main>${"<section data-kind='deep'>".repeat(openCount)}leaf${"</section>".repeat(openCount)}</main>`;
  }
  const attrCount = profile === "attribute-heavy" ? 12 : 3;
  const text = profile === "text-raw" ? '<script>const markup="<fake>text</fake>";</script><style>.x::after{content:"<tag>"}</style>' + "Unicode λ 雪 🚀 &amp; text ".repeat(20) : "item &amp; value";
  const tagCycle = ["article", "section", "li", "div", "span"];
  const count = Math.max(1, Math.ceil((elements - 2) / 2));
  for (let i = 0; i < count; i++) {
    const tag = profile === "realistic" ? tagCycle[i % tagCycle.length] : "div";
    const attrs = `${profile === "realistic" ? `class="card item-${i % 7}" ` : ""}${Array.from({ length: attrCount }, (_, j) => `data-a${j}="v${i % 17}-${j}"`).join(" ")}`;
    blocks.push(`<${tag} ${attrs}><span data-item="${i}">${text}</span></${tag}>`);
  }
  return `<!doctype html><html><head><title>Generated ${profile}</title></head><body><main>${blocks.join("")}</main></body></html>`;
}

export function countDocument(html) {
  const tags = [...html.matchAll(/<\s*([a-z][\w:-]*)\b/gi)];
  const depthScan = html.replace(/<!--[\s\S]*?-->/g, "").matchAll(/<\s*(\/)?\s*([a-z][\w:-]*)\b[^>]*>/gi);
  let depth = 0, maxDepth = 0;
  for (const match of depthScan) {
    if (match[1]) depth = Math.max(0, depth - 1);
    else if (!/^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i.test(match[2])) maxDepth = Math.max(maxDepth, ++depth);
  }
  return { elements: tags.length, bytes: Buffer.byteLength(html), maxDepth, attributes: (html.match(/\s+[\w.:-]+(?=\s*=)/g) || []).length };
}
