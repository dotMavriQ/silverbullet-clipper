// Extracts pages, writes notes into SilverBullet, and dresses the toolbar button in the
// space's own name and icon.
//
// Notes are written with SilverBullet's file API (PUT <space>/.fs/<page>.md) straight from
// here, with the session you're signed in with in Firefox. Works with SilverBullet 2 and
// 3, single- and multi-space. If a server refuses that, the same request is made from a
// small tab on the server's own origin instead (see viaTab).

const LIBS = ["lib/defuddle.js", "extract.js"];

class ClipError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// ── Reading the page ──────────────────────────────────────────────────────────

async function extract(tabId, selectionOnly) {
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: LIBS });
    const [res] = await browser.scripting.executeScript({
      target: { tabId },
      func: (o) => globalThis.sbClip(o),
      args: [{ selectionOnly: !!selectionOnly }],
    });
    if (!res || res.error) throw new Error(res && res.error ? res.error.message : "no result");
    return res.result;
  } catch (e) {
    throw new ClipError("page", "This page can't be clipped (Firefox keeps add-ons off it, or it isn't a web page). " + (e.message || ""));
  }
}

// ── Talking to SilverBullet ───────────────────────────────────────────────────

async function direct(url, method, headers = {}, body) {
  try {
    const r = await fetch(url, { method, headers, body, credentials: "include", cache: "no-store", redirect: "manual" });
    // A redirect (to a sign-in page or a proxy's login) means we aren't signed in.
    if (r.type === "opaqueredirect") return { status: 401, text: "" };
    return { status: r.status, text: r.ok || method === "HEAD" ? "" : (await r.text()).slice(0, 300) };
  } catch (e) {
    return { status: 0, text: String(e) };
  }
}

function waitForLoad(tabId, origin) {
  // A new tab says "complete" while it is still about:blank, so wait for the URL as well.
  const ready = (t) => t.status === "complete" && t.url && t.url.startsWith(origin + "/");
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new ClipError("network", "The server didn't answer in time.")); }, 20000);
    const onUpdated = (id, _info, t) => { if (id === tabId && ready(t)) { cleanup(); resolve(); } };
    function cleanup() {
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(onUpdated);
    }
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.tabs.get(tabId).then((t) => { if (ready(t)) { cleanup(); resolve(); } }, () => {});
  });
}

// Runs inside a page on the server's origin. Must not use anything from this file.
async function requestInPage(url, method, headers, body) {
  try {
    const r = await fetch(url, { method, headers, body, credentials: "same-origin", cache: "no-store" });
    return { status: r.status, text: r.ok || method === "HEAD" ? "" : (await r.text()).slice(0, 300) };
  } catch (e) {
    return { status: 0, text: String(e) };
  }
}

// For servers that refuse requests from an add-on: the request is made from a tiny page
// on the server's own origin, which counts as same-origin. It has to be a page outside
// the space's service worker, which would answer from its offline copy; SilverBullet 3's
// multi-space dashboard icon is one.
async function viaTab(origin, run) {
  const helper = origin + "/.dashboard/assets/favicon-96x96.png";
  if ((await direct(helper, "HEAD")).status !== 200) return null;
  const tab = await browser.tabs.create({ url: helper, active: false });
  try {
    await waitForLoad(tab.id, origin);
    return await run((url, method, headers, body) =>
      browser.scripting
        .executeScript({ target: { tabId: tab.id }, world: "MAIN", func: requestInPage, args: [url, method, headers || {}, body] })
        .then(([res]) => (res && res.result) || { status: 0, text: "no answer from the helper tab" }));
  } finally {
    browser.tabs.remove(tab.id).catch(() => {});
  }
}

const isAuth = (r) => r.status === 401 || r.status === 403;

async function writeNote(send, base, first, content) {
  for (let n = 1; n <= 50; n++) {
    const path = n === 1 ? first : `${first} (${n})`;
    const url = `${base}/.fs/${enc(path)}.md`;
    // Never overwrite: look first, then ask the server to refuse if the name got taken.
    const head = await send(url, "HEAD");
    if (head.status === 200) continue;
    if (isAuth(head)) return { auth: true };
    const put = await send(url, "PUT", { "Content-Type": "text/markdown; charset=utf-8", "If-None-Match": "*" }, content);
    if (put.status >= 200 && put.status < 300) return { path, url: `${base}/${enc(path)}` };
    if (put.status === 412) continue;
    if (isAuth(put)) return { auth: true };
    if (put.status === 0) throw new ClipError("network", "Can't reach the server: " + put.text);
    throw new ClipError("server", `The server said ${put.status}: ${put.text}`);
  }
  throw new ClipError("server", "Too many notes with this name already.");
}

async function save({ title, folder, content }) {
  const s = await getSettings();
  const base = spaceBase(s);
  if (!base) throw new ClipError("setup", "Set your SilverBullet address in the settings first.");
  if (!(await browser.permissions.contains({ origins: [hostPattern(base)] })))
    throw new ClipError("permission", "The clipper isn't allowed to reach your SilverBullet yet. Open the settings and save them to grant access.");

  const first = pagePath(folder, title);
  let r = await writeNote(direct, base, first, content);
  if (r.auth) r = (await viaTab(new URL(base).origin, (send) => writeNote(send, base, first, content))) || r;
  if (r.auth) throw new ClipError("signin", "Not signed in.");
  refreshInstance(); // signed in for sure now: pick up the space's name and icon
  return r;
}

// ── The space's name and icon ─────────────────────────────────────────────────

const blobToDataUrl = (blob) =>
  new Promise((resolve) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.readAsDataURL(blob);
  });

async function fetchIcon(url) {
  try {
    const r = await fetch(url, { credentials: "include", cache: "no-store" });
    const type = r.headers.get("content-type") || "";
    if (!r.ok || !type.startsWith("image/")) return "";
    const blob = await r.blob();
    await createImageBitmap(blob); // make sure it decodes
    return blobToDataUrl(blob);
  } catch {
    return "";
  }
}

async function refreshInstance() {
  const s = await getSettings();
  const base = spaceBase(s);
  if (!base || !(await browser.permissions.contains({ origins: [hostPattern(base)] }))) return;
  const old = (await browser.storage.local.get("instance")).instance;
  const info = old && old.address === s.address ? { ...old } : { address: s.address };
  // The web app manifest has the space's name and icons, but only for a signed-in user.
  try {
    const mUrl = `${base}/.client/manifest.json`;
    const r = await fetch(mUrl, { credentials: "include", cache: "no-store", redirect: "manual" });
    if (r.ok && (r.headers.get("content-type") || "").includes("json")) {
      const m = await r.json();
      const name = (m.short_name || m.name || "").trim();
      if (name) info.name = name;
      const icons = (m.icons || []).filter((i) => i.src && !/svg/.test(i.type || i.src));
      const size = (i) => Math.max(...String(i.sizes || "0").split(/\s+/).map((x) => parseInt(x, 10) || 0));
      icons.sort((a, b) => Math.abs(size(a) - 96) - Math.abs(size(b) - 96));
      for (const i of icons) {
        const icon = await fetchIcon(new URL(i.src, mUrl).href);
        if (icon) { info.icon = icon; break; }
      }
    }
  } catch {}
  // Space icons are public, so there's an icon even before signing in.
  if (!info.icon) info.icon = await fetchIcon(`${base}/.client/favicon-96x96.png`);
  await browser.storage.local.set({ instance: info });
  await applyBranding();
}

async function iconImageData(dataUrl) {
  const bmp = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const out = {};
  for (const size of [16, 32]) {
    const c = new OffscreenCanvas(size, size);
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(bmp, 0, 0, size, size);
    out[size] = g.getImageData(0, 0, size, size);
  }
  return out;
}

async function applyBranding() {
  const b = await getBranding();
  await browser.action.setTitle({ title: `Clip to ${b.name}` });
  try {
    if (b.icon) await browser.action.setIcon({ imageData: await iconImageData(b.icon) });
    else await browser.action.setIcon({ path: { 16: "icons/icon-16.png", 32: "icons/icon-32.png" } });
  } catch {
    await browser.action.setIcon({ path: { 16: "icons/icon-16.png", 32: "icons/icon-32.png" } });
  }
  await browser.contextMenus.removeAll();
  browser.contextMenus.create({ id: "clip-page", title: `Clip page to ${b.name}`, contexts: ["page", "link", "image"] });
  browser.contextMenus.create({ id: "clip-selection", title: `Clip selection to ${b.name}`, contexts: ["selection"] });
}

// Finds the space behind an address the user typed, even if it's a page inside the space.
async function locateSpace(address) {
  let u;
  try { u = new URL(address.trim()); } catch { return { ok: false, message: "That isn't a web address." }; }
  const parts = u.pathname.split("/").filter(Boolean);
  for (let i = parts.length; i >= 0; i--) {
    const base = (u.origin + "/" + parts.slice(0, i).join("/")).replace(/\/+$/, "");
    const r = await fetch(`${base}/.client/favicon.svg`, { cache: "no-store" }).catch(() => null);
    if (r && r.ok && (r.headers.get("content-type") || "").includes("svg")) return { ok: true, base };
  }
  return { ok: false, message: `No SilverBullet space found at ${u.origin}${u.pathname}.` };
}

// ── Quick clip (context menu, keyboard) ───────────────────────────────────────

async function quickClip(tab, selectionOnly) {
  const s = await getSettings();
  const b = await getBranding();
  try {
    const clip = await extract(tab.id, selectionOnly);
    const content = buildNote({ title: clip.title, markdown: clip.markdown, meta: clip.meta, tags: s.tags });
    const saved = await save({ title: clip.title, folder: s.folder, content });
    flash(tab.id, "✓", "#79740e", `Saved to ${b.name}: ${saved.path}`);
    if (s.openAfterSave) browser.tabs.create({ url: saved.url, index: tab.index + 1 });
  } catch (e) {
    const msg = e.code === "signin" ? `Sign in to ${b.name} in this Firefox first.` : e.message;
    flash(tab.id, "!", "#9d0006", msg);
    browser.notifications.create({ type: "basic", iconUrl: "icons/icon-96.png", title: "Clipper for SilverBullet", message: msg });
    if (e.code === "signin") browser.tabs.create({ url: spaceBase(s) + "/" });
    if (e.code === "setup" || e.code === "permission") browser.runtime.openOptionsPage();
  }
}

function flash(tabId, text, color, title) {
  browser.action.setBadgeBackgroundColor({ color, tabId });
  browser.action.setBadgeText({ text, tabId });
  browser.action.setTitle({ title, tabId });
  setTimeout(() => {
    browser.action.setBadgeText({ text: "", tabId }).catch(() => {});
    browser.action.setTitle({ title: null, tabId }).catch(() => {});
  }, 4000);
}

// ── Events ────────────────────────────────────────────────────────────────────

browser.runtime.onInstalled.addListener(async (d) => {
  await applyBranding();
  if (d.reason === "install" && !spaceBase(await getSettings())) browser.runtime.openOptionsPage();
});
browser.runtime.onStartup.addListener(() => applyBranding().then(refreshInstance));
browser.storage.onChanged.addListener((ch) => {
  if (ch.address) refreshInstance();
  else if (ch.name) applyBranding();
});

browser.contextMenus.onClicked.addListener((info, tab) => quickClip(tab, info.menuItemId === "clip-selection"));

browser.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd !== "quick-clip") return;
  tab = tab || (await browser.tabs.query({ active: true, currentWindow: true }))[0];
  quickClip(tab, true); // the selection if there is one, else the page
});

browser.runtime.onMessage.addListener((msg) => {
  const wrap = (p) => p.then((v) => ({ ok: true, value: v }), (e) => ({ ok: false, code: e.code || "error", message: e.message }));
  if (msg.type === "extract") return wrap(extract(msg.tabId, msg.selectionOnly));
  if (msg.type === "save") return wrap(save(msg));
  if (msg.type === "locate") return locateSpace(msg.address);
  if (msg.type === "refresh") return refreshInstance().then(getBranding);
  return false;
});
