#!/usr/bin/env node
// Assemble each experiment page from a shared shell (partials/) plus per-page
// metadata (page.json) and body content (content.html). Zero dependencies;
// uses only Node built-ins. Committed index.html output keeps GitHub Pages
// serving raw static files (with .nojekyll), no server-side Jekyll build.
//
//   node scripts/build.mjs            write <slug>/index.html for every page
//   node scripts/build.mjs --check    fail if any <slug>/index.html is out of date
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SITE_ORIGIN = 'https://lab.dmxsan.dev';
const CHECK = process.argv.includes('--check');

const PERSON = {
  '@type': 'Person',
  '@id': 'https://dmxsan.dev/#person',
  name: 'Dimas Maulana Ichsan',
  alternateName: ['dmxsan'],
  url: 'https://dmxsan.dev/',
  email: 'mailto:hello@dmxsan.dev',
  image: 'https://dmxsan.dev/icon-512.png',
  jobTitle: 'Remote Sensing, GIS & GeoAI',
  address: { '@type': 'PostalAddress', addressLocality: 'Yogyakarta', addressCountry: 'ID' },
  alumniOf: {
    '@type': 'CollegeOrUniversity',
    name: 'Universitas Gadjah Mada',
    sameAs: 'https://ugm.ac.id/',
  },
  sameAs: [
    'https://dmxsan.dev/',
    'https://lab.dmxsan.dev/',
    'https://github.com/dmxsan',
    'https://www.linkedin.com/in/dimasmaulanaichsan/',
    'https://orcid.org/0009-0002-5026-4242',
    'https://www.kaggle.com/dimskeee',
    'https://huggingface.co/dmxsan',
    'https://medium.com/@dmxsan',
    'https://x.com/dmxsan_',
  ],
  knowsAbout: [
    'Remote Sensing',
    'Earth Observation',
    'Geographic Information Systems (GIS)',
    'GeoAI',
    'Deep Learning',
    'Spatial Engineering',
  ],
};

const WEBSITE = {
  '@type': 'WebSite',
  '@id': 'https://lab.dmxsan.dev/#website',
  name: 'XLab by dmxsan.dev',
  url: 'https://lab.dmxsan.dev/',
  publisher: { '@id': 'https://dmxsan.dev/#person' },
};

function readUtf8(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function indentLines(text, spaces) {
  const pad = ' '.repeat(spaces);
  return text
    .split('\n')
    .map((line) => (line.length ? pad + line : line))
    .join('\n');
}

function stylesheetTags(refs) {
  return refs.map((ref) => `    <link rel="stylesheet" href="${ref}" />`).join('\n');
}

function scriptTags(refs) {
  return refs.map((ref) => `    <script src="${ref}"></script>`).join('\n');
}

function renderPage(slug, page, content) {
  const canonical = `${SITE_ORIGIN}/${slug}/`;
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      PERSON,
      WEBSITE,
      page.jsonLd,
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'XLab', url: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: page.breadcrumbName, url: canonical },
        ],
      },
    ],
  };
  const jsonLd = indentLines(JSON.stringify(graph, null, 2), 6);

  const tokens = {
    '{{TITLE}}': page.title,
    '{{DESCRIPTION}}': page.description,
    '{{CANONICAL}}': canonical,
    '{{OG_IMAGE_ALT}}': page.ogImageAlt,
    '{{JSON_LD}}': jsonLd,
    '{{STYLESHEETS}}': stylesheetTags(page.stylesheets),
    '{{SHELL_CLASS}}': page.shellClass,
    '{{SCRIPTS}}': scriptTags(page.scripts),
  };

  let head = headTemplate;
  for (const [token, value] of Object.entries(tokens)) {
    head = head.split(token).join(value);
  }
  let header = headerTemplate;
  for (const [token, value] of Object.entries(tokens)) {
    header = header.split(token).join(value);
  }
  let footer = footerTemplate;
  for (const [token, value] of Object.entries(tokens)) {
    footer = footer.split(token).join(value);
  }

  return head + header + content + footer;
}

function discoverSlugs() {
  const slugs = [];
  for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith('.') || entry.name === 'partials' || entry.name === 'scripts') continue;
    if (fs.existsSync(path.join(ROOT, entry.name, 'page.json'))) {
      slugs.push(entry.name);
    }
  }
  return slugs.sort();
}

function validatePage(slug, page) {
  const required = ['title', 'description', 'ogImageAlt', 'breadcrumbName', 'shellClass', 'stylesheets', 'scripts', 'jsonLd'];
  for (const key of required) {
    if (page[key] === undefined) throw new Error(`${slug}/page.json missing "${key}".`);
  }
  if (!Array.isArray(page.stylesheets) || !Array.isArray(page.scripts)) {
    throw new Error(`${slug}/page.json: stylesheets and scripts must be arrays.`);
  }
  if (page.jsonLd['@type'] === undefined) {
    throw new Error(`${slug}/page.json: jsonLd must include "@type".`);
  }
}

const headTemplate = readUtf8('partials/head.html');
const headerTemplate = readUtf8('partials/header.html');
const footerTemplate = readUtf8('partials/footer.html');

const slugs = discoverSlugs();
if (slugs.length === 0) {
  console.error('[build] No experiment pages found (no */page.json under the repo root).');
  process.exit(1);
}

let dirty = 0;
for (const slug of slugs) {
  const page = JSON.parse(readUtf8(`${slug}/page.json`));
  validatePage(slug, page);
  const content = readUtf8(`${slug}/content.html`);
  const output = renderPage(slug, page, content);

  const target = path.join(ROOT, slug, 'index.html');
  if (CHECK) {
    let current = '';
    try {
      current = fs.readFileSync(target, 'utf8');
    } catch {
      current = '';
    }
    if (current !== output) {
      dirty += 1;
      console.error(`[build] OUT OF SYNC: ${slug}/index.html (run "node scripts/build.mjs")`);
    }
    continue;
  }

  fs.writeFileSync(target, output, 'utf8');
  console.log(`[build] wrote ${slug}/index.html`);
}

if (CHECK) {
  if (dirty > 0) {
    console.error(`[build] ${dirty} page(s) out of sync.`);
    process.exit(1);
  }
  console.log(`[build] ${slugs.length} page(s) in sync.`);
}
