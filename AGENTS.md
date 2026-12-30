# dmxsan.github.io Portal - Agent Rules

This repository is the project directory at `https://dmxsan.github.io/`. The [XLab site](https://lab.dmxsan.dev/) hosts the experiments.

## 1. Discuss & Inspect First

- Do not edit files, create content, commit, push, or deploy unless the user explicitly instructs execution.
- When the user proposes a new page, experiment, utility or listing, inspect this repository first and present a concise plan before editing.

## 2. Publication

- A push to `main` publishes the site from the repository root. Treat tracked files, including this guide, as public. Never add secrets, private notes, or local paths.
- Keep user files and geometries on the device. Never include them in discovery requests or uploads.
- The browser replaces the fallback list in `index.html` when it finds entries in `subdomains.json` or public non-fork GitHub repositories. Check both the fallback and the discovered list before publication.

## 3. Design & Editorial

- Keep descriptions impersonal. Use the project’s published name and describe only features available at the linked destination. Distinguish viewers from tools that accept user input.
- Never use em-dashes in UI prose, code comments, or documentation.
- Reuse the Light EO and Dark Forest custom properties in `assets/portal.css`, the `dmxsan-theme` key, and the OS preference fallback in `assets/theme.js`. Do not hardcode hex colors outside the theme properties, `favicon.svg`, and the theme-color meta and boot script lines.
- Keep sharp corners (`2px` to `3px` radius). Never use pill radii.

## 4. GitHub Pages Rules

- Do not break per-repository Pages subpaths (`/<repo>/`). Use relative paths for local assets in `index.html` and root-absolute paths for local links and assets in `404.html`.
- Keep `.nojekyll` committed at the repository root.
- Run the [missing-route check](README.md#recover-from-a-missing-route) before claiming a page change is done.
