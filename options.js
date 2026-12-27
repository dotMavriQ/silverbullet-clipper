const $ = (id) => document.getElementById(id);
const fields = ["address", "name", "folder", "tags", "openAfterSave"];
const read = (f) => (f === "openAfterSave" ? $(f).checked : $(f).value.trim());

async function showFound() {
  const s = await getSettings();
  if (!spaceBase(s)) return;
  const b = await browser.runtime.sendMessage({ type: "refresh" });
  const { instance } = await browser.storage.local.get("instance");
  $("found").hidden = false;
  $("foundIcon").src = b.icon || "icons/icon-48.png";
  $("foundText").textContent = instance && instance.name
    ? `Connected to ${b.name}.`
    : `Found your space. Sign in to it in this Firefox and the clipper picks up its name.`;
}

(async () => {
  const s = await getSettings();
  for (const f of fields) $(f)[f === "openAfterSave" ? "checked" : "value"] = s[f];
  showFound();
})();

$("form").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = Object.fromEntries(fields.map((f) => [f, read(f)]));
  let pattern;
  try { pattern = hostPattern(v.address); } catch { $("status").textContent = "That isn't a web address."; return; }
  // Firefox only shows the permission prompt for a request made straight from the click.
  browser.permissions.request({ origins: [pattern] }).then(async (granted) => {
    if (!granted) { $("status").textContent = "The clipper needs access to that site to save notes there."; return; }
    $("status").textContent = "Looking for your space…";
    const found = await browser.runtime.sendMessage({ type: "locate", address: v.address });
    if (!found.ok) { $("status").textContent = found.message; return; }
    v.address = found.base;
    $("address").value = found.base;
    await browser.storage.local.set(v);
    $("status").textContent = "Saved.";
    showFound();
  });
});
