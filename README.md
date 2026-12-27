# Clipper for SilverBullet

A Firefox add-on that saves web pages to your [SilverBullet](https://silverbullet.md) space as clean Markdown notes, much like a web clipper for a notes vault.

Point it at your space once, and it dresses up as that space: the toolbar button, popup and right-click menu show your space's own icon and name ("Clip to *My Notes*").

- **Popup** (toolbar button or <kbd>Alt+Shift+S</kbd>): edit the title, folder and tags, check the Markdown, save with <kbd>Ctrl+Enter</kbd>.
- **Quick clip** (<kbd>Alt+Shift+D</kbd>, or right-click → *Clip page* / *Clip selection*): saves straight away with the default folder and tags.
- If text is selected, only the selection is clipped. Otherwise the main content is extracted and converted with [Defuddle](https://github.com/kepano/defuddle), the extractor behind Obsidian's web clipper. Its look-ups to outside services are switched off: the page is read as it is in your tab.

Each note gets YAML frontmatter, which SilverBullet shows as page properties:

```yaml
---
title: "Why Wool Beats Cotton: A Field Test"
source: "https://example.org/wool"
site: "The Frugal Carpenter"
author: "Ana Ferreira"
published: 2026-11-03
created: 2026-12-27
description: "Six months of wearing army-surplus wool on building sites."
tags:
- clippings
---
```

Details that keep notes tidy:

- Links and images become absolute, lazy-loaded images get their real source, and `javascript:` links are dropped.
- Code blocks keep their language, tables become GFM tables, footnotes become `[^1]` footnotes, and maths becomes LaTeX.
- A `#word` or `[[word]]` in the clipped text is escaped, so it doesn't turn into a SilverBullet tag or page link.
- Page names lose characters SilverBullet reserves (`[ ] | # ^ @ $` …).
- **Nothing is ever overwritten.** If a note with that name exists, the new one is saved as ` (2)`, ` (3)`, …

## Setting up

Open the settings (⚙ in the popup, or the add-on's preferences) and paste the address you open your space at, for example `https://notes.example.org`, or `https://example.org/notes` for a space on a multi-space server. Pasting the address of any page in the space works too. Firefox asks once for access to that site.

The add-on keeps no password or token: notes are saved with the session you're signed in with in Firefox. If you're signed out, it offers a sign-in link. The space's icon shows up straight away; its name once you've signed in. *Name shown* overrides the name.

## Compatibility

Tested with SilverBullet 2.12 and 3.0 (single-space and multi-space), signed in with SilverBullet's own accounts. Notes are written with SilverBullet's file API (`PUT <space>/.fs/<page>.md`), straight from the add-on. If a server refuses requests from an add-on, a multi-space server's notes are written from a small background tab on the server's own origin instead, which closes when done.

## Install

Release builds of Firefox only install signed add-ons.

- **Try it**: `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on…* → pick `manifest.json`. It stays until Firefox restarts.
- **Keep it**: sign it as an unlisted add-on on addons.mozilla.org, then install the signed `.xpi`:

  ```sh
  WEB_EXT_API_KEY=… WEB_EXT_API_SECRET=… npx web-ext sign --channel=unlisted
  ```

`./build.sh` packs an unsigned `.xpi`.

## Credits

Bundled in `lib/`: [Defuddle](https://github.com/kepano/defuddle) 0.19.13 (MIT, its licence is next to it), which includes Turndown, mathml-to-latex and Temml.
