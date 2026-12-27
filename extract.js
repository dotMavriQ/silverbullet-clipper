// Runs in the page (isolated world) after lib/defuddle.js, the content extractor that
// also powers Obsidian's web clipper. sbClip({selectionOnly}) returns
// {title, markdown, meta, hasSelection, usedSelection}.

globalThis.sbClip = function sbClip(opts) {
  const lib = globalThis.Defuddle;
  const Defuddle = lib.default || lib;
  const toMarkdown = lib.createMarkdownContent;
  const url = location.href;

  const absolute = (u) => {
    try { return new URL(u, document.baseURI).href; } catch { return u; }
  };

  // Metadata and the whole article. External look-ups (useAsync) stay off: the page is
  // read as it is, nothing is sent anywhere.
  const page = new Defuddle(document, { url, markdown: true, useAsync: false }).parse();

  const sel = document.getSelection();
  const hasSelection = !!(sel && sel.rangeCount && !sel.isCollapsed && sel.toString().trim());
  let markdown = page.content || "";
  let usedSelection = false;

  if (hasSelection && opts.selectionOnly) {
    const box = document.createElement("div");
    for (let i = 0; i < sel.rangeCount; i++) box.appendChild(sel.getRangeAt(i).cloneContents());
    box.querySelectorAll("script, style, noscript, template").forEach((n) => n.remove());
    box.querySelectorAll("[src]").forEach((n) => n.setAttribute("src", absolute(n.getAttribute("src"))));
    box.querySelectorAll("a[href]").forEach((a) => {
      if (/^\s*javascript:/i.test(a.getAttribute("href"))) a.removeAttribute("href");
      else a.setAttribute("href", absolute(a.getAttribute("href")));
    });
    markdown = toMarkdown(box.innerHTML, url);
    usedSelection = true;
  }

  // SilverBullet reads "#word" as a tag and "[[x]]" as a page link; clipped text should
  // stay text. Code (fenced or inline) is left alone.
  markdown = markdown
    .split(/(```[\s\S]*?```|~~~[\s\S]*?~~~|`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : part
      .replace(/(^|\s)#(?=[\p{L}\p{N}_])/gu, "$1\\#")
      .replace(/\[\[([^[\]\n]+)\]\](?!\()/g, "\\[\\[$1\\]\\]")
      .replace(/\]\(javascript:[^)]*\)/gi, "]()")))
    .map((part, i, all) => (i % 2 === 0 && /^(```|~~~)/.test(all[i + 1] || "") && /[^\n]\n$/.test(part) ? part + "\n" : part))
    .join("")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const published = (page.published || "").match(/\d{4}-\d{2}-\d{2}/);
  const meta = {
    source: url,
    site: page.site || location.hostname.replace(/^www\./, ""),
    author: /^https?:/.test(page.author || "") ? "" : page.author || "",
    published: published ? published[0] : "",
    description: page.description || "",
  };
  const title = (page.title || document.title || location.hostname).trim();

  return { title, markdown, meta, hasSelection, usedSelection };
};

// The value of the last statement is sent back to the add-on; keep it plain.
void 0;
