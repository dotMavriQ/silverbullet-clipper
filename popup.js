const $ = (id) => document.getElementById(id);
let tab, clip, settings, brand;

const send = (msg) => browser.runtime.sendMessage(msg);

function status(text, kind = "") {
  $("status").textContent = text;
  $("status").title = text;
  $("status").className = kind;
}

function showPath() {
  $("path").textContent = "→ " + pagePath($("folder").value, $("title").value || "…");
  $("path").title = $("path").textContent;
}

async function load(selectionOnly) {
  status("Reading the page…");
  $("save").disabled = true;
  const r = await send({ type: "extract", tabId: tab.id, selectionOnly });
  if (!r.ok) {
    status(r.message, "error");
    return;
  }
  clip = r.value;
  if (!$("title").dataset.edited) $("title").value = clip.title;
  $("body").value = clip.markdown;
  $("selWrap").hidden = !clip.hasSelection;
  $("selOnly").checked = clip.usedSelection;
  const bits = [clip.meta.site, clip.meta.author, clip.meta.published].filter(Boolean);
  $("body").title = bits.join(" · ");
  showPath();
  status(clip.usedSelection ? "Selection" : bits.join(" · "));
  $("save").disabled = false;
  $("title").focus();
}

async function save(e) {
  e.preventDefault();
  if ($("save").disabled) return;
  $("save").disabled = true;
  status("Saving…");
  const folder = $("folder").value;
  const content = buildNote({ title: $("title").value, markdown: $("body").value, meta: clip.meta, tags: $("tags").value });
  const r = await send({ type: "save", title: $("title").value, folder, content });
  if (!r.ok) {
    $("save").disabled = false;
    if (r.code === "signin") {
      status("", "error");
      $("status").append(`Not signed in to ${brand.name}. `);
      const a = document.createElement("a");
      a.href = "#";
      a.textContent = "Sign in";
      a.onclick = (ev) => { ev.preventDefault(); browser.tabs.create({ url: spaceBase(settings) + "/" }); window.close(); };
      $("status").append(a);
    } else {
      status(r.message, "error");
    }
    return;
  }
  const recent = [cleanFolder(folder), ...((await browser.storage.local.get("recentFolders")).recentFolders || [])];
  await browser.storage.local.set({
    recentFolders: [...new Set(recent)].slice(0, 12),
    lastFolder: cleanFolder(folder),
    openAfterSave: $("openAfter").checked,
  });
  status("", "ok");
  const a = document.createElement("a");
  a.href = r.value.url;
  a.textContent = "Saved: " + r.value.path;
  a.onclick = (ev) => { ev.preventDefault(); browser.tabs.create({ url: r.value.url, index: tab.index + 1 }); window.close(); };
  $("status").append(a);
  if ($("openAfter").checked) {
    browser.tabs.create({ url: r.value.url, index: tab.index + 1 });
    window.close();
  }
}

(async () => {
  settings = await getSettings();
  brand = await getBranding();
  $("heading").textContent = `Clip to ${brand.name}`;
  $("openAfterLabel").textContent = `Open in ${brand.name} after saving`;
  if (brand.icon) $("logo").src = brand.icon;
  const openSettings = (e) => { e.preventDefault(); browser.runtime.openOptionsPage(); window.close(); };
  $("settings").addEventListener("click", openSettings);
  if (!spaceBase(settings)) {
    $("form").hidden = true;
    $("setup").hidden = false;
    $("setupBtn").addEventListener("click", openSettings);
    return;
  }
  const stored = await browser.storage.local.get(["recentFolders", "lastFolder"]);
  $("folder").value = stored.lastFolder ?? settings.folder;
  $("tags").value = settings.tags;
  $("openAfter").checked = settings.openAfterSave;
  for (const f of new Set([settings.folder, ...(stored.recentFolders || [])])) {
    const o = document.createElement("option");
    o.value = f;
    $("folders").append(o);
  }
  const forced = Number(new URLSearchParams(location.search).get("tab")); // popup.html?tab=N, for testing
  [tab] = forced ? [await browser.tabs.get(forced)] : await browser.tabs.query({ active: true, currentWindow: true });
  $("title").addEventListener("input", () => { $("title").dataset.edited = "1"; showPath(); });
  $("folder").addEventListener("input", showPath);
  $("selOnly").addEventListener("change", () => load($("selOnly").checked));
  $("form").addEventListener("submit", save);
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save(e); });
  await load(true);
})();
