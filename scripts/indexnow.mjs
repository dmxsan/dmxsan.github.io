import fs from 'node:fs/promises';
import path from 'node:path';

const HOST = 'lab.dmxsan.dev';
const INDEXNOW_KEY = 'e7c4b9a13f52480d91a6c3e8b04d72f1';
const KEY_LOCATION = `https://${HOST}/${INDEXNOW_KEY}.txt`;
const ENDPOINTS = [
  'https://api.indexnow.org/indexnow',
  'https://www.bing.com/indexnow',
];
const SITEMAP_PATH = path.join(process.cwd(), 'sitemap.xml');
const DRY_RUN = process.argv.includes('--dry-run');

async function collectSitemapUrls() {
  const xml = await fs.readFile(SITEMAP_PATH, 'utf8');
  const urls = new Set();
  for (const match of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    const candidate = match[1].trim();
    if (candidate.startsWith(`https://${HOST}/`)) {
      urls.add(candidate);
    }
  }
  return Array.from(urls).sort();
}

async function verifyLiveKeyFile() {
  const response = await fetch(KEY_LOCATION, {
    headers: { 'cache-control': 'no-cache' },
  });
  if (!response.ok) {
    throw new Error(`Key verification URL ${KEY_LOCATION} returned HTTP ${response.status}.`);
  }
  const body = (await response.text()).trim();
  if (body !== INDEXNOW_KEY) {
    throw new Error(`Unexpected IndexNow key content at ${KEY_LOCATION}: got ${JSON.stringify(body)}.`);
  }
}

async function submitEndpoint(endpoint, payload) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
  });
  const text = (await response.text()).trim();
  const ok = response.status === 200 || response.status === 202;
  console.log(`[indexnow] POST ${endpoint} -> HTTP ${response.status}${text ? ` (${text})` : ''}`);
  return ok;
}

async function main() {
  const urlList = await collectSitemapUrls();
  if (urlList.length === 0) {
    throw new Error(`No https://${HOST}/ URLs extracted from ${SITEMAP_PATH}.`);
  }

  const payload = {
    host: HOST,
    key: INDEXNOW_KEY,
    keyLocation: KEY_LOCATION,
    urlList,
  };

  if (DRY_RUN) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  await verifyLiveKeyFile();

  let allOk = true;
  for (const endpoint of ENDPOINTS) {
    const ok = await submitEndpoint(endpoint, payload);
    if (!ok) allOk = false;
  }

  if (!allOk) {
    process.exit(1);
  }
  console.log(`[indexnow] Submitted ${urlList.length} URL(s) cleanly.`);
}

main().catch((err) => {
  console.error('[indexnow] ERROR:', err.message || err);
  process.exit(1);
});
