// Shared by the background script, the popup and the options page.

const DEFAULTS = {
  address: "", // the space's address as it shows in the browser, e.g. https://notes.example.org
  name: "", // shown instead of the space's own name; empty = use the space's name
  folder: "Clippings",
  tags: "clippings",
  openAfterSave: false,
};

async function getSettings() {
  return Object.assign({}, DEFAULTS, await browser.storage.local.get(Object.keys(DEFAULTS)));
}

// What the add-on learned from the space itself: its name and icon (see background.js).
async function getBranding() {
  const s = await getSettings();
  const { instance } = await browser.storage.local.get("instance");
  const own = instance && instance.address === s.address ? instance : {};
  return { name: s.name.trim() || own.name || "SilverBullet", icon: own.icon || "" };
}

function spaceBase(s) {
  return s.address.trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
}

// SilverBullet page names: no link or tag syntax, no leading dot, no path tricks.
function cleanSegment(s) {
  return s
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\[\]|#^@$\\*?"<>{}]/g, "")
    .replace(/:/g, " -")
    .replace(/\//g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s-]+/, "")
    .replace(/[.\s]+$/, "")
    .slice(0, 120)
    .trim();
}

function cleanFolder(f) {
  return f.split("/").map(cleanSegment).filter(Boolean).join("/");
}

function cleanTags(t) {
  return [...new Set(t.split(/[\s,]+/).map((x) => x.replace(/^#+/, "").replace(/[^\p{L}\p{N}_/-]/gu, "")).filter(Boolean))];
}

function pagePath(folder, title) {
  const name = cleanSegment(title) || "Clipping " + new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", ".");
  const dir = cleanFolder(folder);
  return dir ? dir + "/" + name : name;
}

// Firefox host patterns carry no port: "http://host:3000" is granted as "http://host/*".
function hostPattern(url) {
  const u = new URL(url);
  return `${u.protocol}//${u.hostname}/*`;
}

const enc = (path) => path.split("/").map(encodeURIComponent).join("/");

function yamlString(v) {
  return JSON.stringify(String(v)); // a JSON string is a valid YAML double-quoted scalar
}

function localDate(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function buildNote({ title, markdown, meta, tags }) {
  const lines = ["---", `title: ${yamlString(title)}`, `source: ${yamlString(meta.source)}`];
  if (meta.site) lines.push(`site: ${yamlString(meta.site)}`);
  if (meta.author) lines.push(`author: ${yamlString(meta.author)}`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(meta.published || "")) lines.push(`published: ${meta.published}`);
  lines.push(`created: ${localDate()}`);
  if (meta.description) lines.push(`description: ${yamlString(meta.description.replace(/\s+/g, " ").trim())}`);
  const t = cleanTags(tags || "");
  if (t.length) lines.push("tags:", ...t.map((x) => `- ${x}`));
  lines.push("---", "", markdown.trim(), "");
  return lines.join("\n");
}
