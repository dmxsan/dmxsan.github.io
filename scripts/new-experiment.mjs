#!/usr/bin/env node
// Scaffold a new XLab experiment page: <slug>/page.json + <slug>/content.html.
// The shared shell (head/header/footer) is assembled by scripts/build.mjs.
//
//   node scripts/new-experiment.mjs my-slug "My Experiment Title"
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SLUG_RE = /^[a-z0-9-]+$/;

const args = process.argv.slice(2);
const slug = args[0];
const title = args.slice(1).join(' ') || 'New Experiment';

if (!slug) {
  console.error('Usage: node scripts/new-experiment.mjs <slug> ["Title"]');
  process.exit(1);
}
if (!SLUG_RE.test(slug)) {
  console.error(`Invalid slug "${slug}": must match /^[a-z0-9-]+$/`);
  process.exit(1);
}

const dir = path.join(ROOT, slug);
if (fs.existsSync(dir)) {
  console.error(`Directory already exists: ${slug}/`);
  process.exit(1);
}

fs.mkdirSync(dir, { recursive: true });

const page = {
  slug,
  title: `${title} | XLab`,
  description: 'One sentence on what this explorer shows.',
  ogImageAlt: `${title} on XLab by dmxsan.dev`,
  breadcrumbName: title,
  shellClass: 'shell shell-wide',
  stylesheets: ['../assets/vendor/maplibre-gl.css', '../assets/styles.css'],
  scripts: ['../assets/vendor/maplibre-gl-csp.js', '../assets/vendor/pmtiles.js', './viewer.js'],
  jsonLd: {
    '@type': 'Dataset',
    '@id': `https://lab.dmxsan.dev/${slug}/#experiment`,
    name: title,
    description: 'One sentence on what this explorer shows.',
    url: `https://lab.dmxsan.dev/${slug}/`,
    creator: { '@id': 'https://dmxsan.dev/#person' },
    publisher: { '@id': 'https://dmxsan.dev/#person' },
    isPartOf: { '@id': 'https://lab.dmxsan.dev/#website' },
  },
};

const content = `          <div class="crumb-row">
            <a href="../" class="back-link">&larr; All experiments</a>
            <span class="status-badge is-demo"><span class="status-dot" aria-hidden="true"></span>DEMO</span>
          </div>

          <div class="head-row">
            <div>
              <h1 class="page-h1">${title}</h1>
              <p class="page-sub">
                One sentence on what this explorer shows.
              </p>
            </div>
          </div>

          <section class="lab-frame" aria-label="Interactive ${title} explorer">
            <div class="inst-head">
              <span class="inst-title">Explorer</span>
              <span class="inst-sub" id="layer-meta"></span>
            </div>
            <div class="map-stage">
              <div id="map-canvas" aria-label="Interactive map"></div>
              <div class="map-status" id="map-status">Loading...</div>
            </div>
            <a href="#method-limits" class="limits-link">See limits \u2193</a>
          </section>

          <section class="read-guide" aria-label="How to read this">
            <h2>How to read this</h2>
            <p>How to read this experiment.</p>
          </section>

          <details id="method-limits" class="disclosure">
            <summary>Method and limits</summary>
            <div class="disclosure-body">
              <p>Method, data provenance, and limits.</p>
            </div>
          </details>
`;

fs.writeFileSync(path.join(dir, 'page.json'), `${JSON.stringify(page, null, 2)}\n`, 'utf8');
fs.writeFileSync(path.join(dir, 'content.html'), content, 'utf8');
fs.writeFileSync(path.join(dir, 'viewer.js'), '// Page-specific viewer logic.\n', 'utf8');

console.log(`[new-experiment] Created ${slug}/ (page.json, content.html, viewer.js)`);
console.log('  Next: fill in page.json + content.html, then run "node scripts/build.mjs".');
