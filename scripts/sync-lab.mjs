#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const ROOT = process.cwd();
const SOURCES_PATH = path.join(ROOT, 'lab-sources.json');
const SLUG_RE = /^[a-z0-9-]+$/;

function assertValidSlug(slug) {
  if (!SLUG_RE.test(slug)) {
    throw new Error(`Invalid experiment slug "${slug}": must match /^[a-z0-9-]+$/`);
  }
}

function compareCodepoint(a, b) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function parseArgs(argv) {
  const args = { slug: null, local: null };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--slug' && argv[i + 1]) {
      args.slug = argv[++i];
    } else if (token === '--local' && argv[i + 1]) {
      args.local = path.resolve(argv[++i]);
    }
  }
  return args;
}

function normalizeRepoUrl(repo) {
  if (/^https?:\/\//.test(repo) || repo.startsWith('git@')) return repo;
  return `https://github.com/${repo}.git`;
}

async function fetchPathsFromGit(slug, cfg, relPaths, treePrefixes = ['processed-data']) {
  assertValidSlug(slug);
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), `xlab-sync-${slug}-`));
  const repoUrl = normalizeRepoUrl(cfg.repo);
  const ref = cfg.ref || 'main';

  try {
    const gitArgs = { maxBuffer: 50 * 1024 * 1024 };
    await execFileAsync('git', ['init', tmpDir], gitArgs);
    await execFileAsync('git', ['-C', tmpDir, 'remote', 'add', 'origin', repoUrl], gitArgs);
    await execFileAsync('git', ['-C', tmpDir, 'sparse-checkout', 'init', '--no-cone'], gitArgs);
    await execFileAsync('git', ['-C', tmpDir, 'sparse-checkout', 'set', ...relPaths], gitArgs);
    await execFileAsync(
      'git',
      ['-C', tmpDir, 'fetch', '--depth', '1', '--filter=blob:none', 'origin', ref],
      gitArgs,
    );
    await execFileAsync('git', ['-C', tmpDir, 'checkout', '--detach', 'FETCH_HEAD'], gitArgs);

    const files = {};
    for (const relPath of relPaths) {
      const srcFile = path.resolve(tmpDir, relPath);
      if (!srcFile.startsWith(path.resolve(tmpDir) + path.sep)) {
        throw new Error(`Path "${relPath}" escapes temporary checkout`);
      }
      files[relPath] = await readFile(srcFile, 'utf8');
    }

    const sizes = new Map();
    const { stdout } = await execFileAsync(
      'git',
      ['-C', tmpDir, 'ls-tree', '-r', '-l', 'FETCH_HEAD', ...treePrefixes],
      gitArgs,
    );
    for (const line of stdout.split(/\r?\n/)) {
      const m = line.match(/^\d+\s+blob\s+[0-9a-f]+\s+(\d+)\t(.+)$/);
      if (m) {
        sizes.set(m[2], Number(m[1]));
      }
    }

    return { files, sizes };
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

async function resolveFilesAndSizes(slug, cfg, localOverride, relPaths, sizePathBuilder) {
  const readLocalDir = async (baseDir) => {
    const files = {};
    for (const relPath of relPaths) {
      const localFile = path.resolve(baseDir, relPath);
      const info = await stat(localFile).catch(() => null);
      if (!info?.isFile()) {
        throw new Error(`Missing source file at ${localFile}`);
      }
      files[relPath] = await readFile(localFile, 'utf8');
    }
    const sizes = new Map();
    for (const targetRel of sizePathBuilder(files)) {
      const targetFile = path.resolve(baseDir, targetRel);
      const info = await stat(targetFile).catch(() => null);
      if (!info?.isFile()) {
        throw new Error(`Missing target file for size check at ${targetFile}`);
      }
      sizes.set(targetRel, info.size);
    }
    return { files, sizes };
  };

  if (localOverride) {
    return await readLocalDir(localOverride);
  }

  const repoName = String(cfg.repo || '').split('/').pop();
  if (repoName) {
    const siblingDir = path.resolve(ROOT, '..', repoName);
    const firstFile = path.resolve(siblingDir, relPaths[0]);
    const info = await stat(firstFile).catch(() => null);
    if (info?.isFile()) {
      return await readLocalDir(siblingDir);
    }
  }

  return await fetchPathsFromGit(slug, cfg, relPaths);
}

function ringAreaAndCentroid(ring) {
  let doubleArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const x0 = ring[i][0];
    const y0 = ring[i][1];
    const x1 = ring[i + 1][0];
    const y1 = ring[i + 1][1];
    const cross = x0 * y1 - x1 * y0;
    doubleArea += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  const area = Math.abs(doubleArea) / 2;
  if (doubleArea === 0 || !Number.isFinite(area)) {
    const n = Math.max(1, ring.length - 1);
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < n; i += 1) {
      sx += ring[i][0];
      sy += ring[i][1];
    }
    return { area: 0, cx: sx / n, cy: sy / n };
  }
  return { area, cx: cx / (3 * doubleArea), cy: cy / (3 * doubleArea) };
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygon(x, y, polyCoords) {
  if (!polyCoords.length || !pointInRing(x, y, polyCoords[0])) return false;
  for (let h = 1; h < polyCoords.length; h += 1) {
    if (pointInRing(x, y, polyCoords[h])) return false;
  }
  return true;
}

function scanlineInteriorPoint(polyCoords) {
  const outer = polyCoords[0];
  let minY = Infinity;
  let maxY = -Infinity;
  for (const pt of outer) {
    if (pt[1] < minY) minY = pt[1];
    if (pt[1] > maxY) maxY = pt[1];
  }
  const ratios = [0.15, 0.27, 0.39, 0.5, 0.61, 0.73, 0.85];
  let bestSpan = -1;
  let bestPt = null;

  for (const r of ratios) {
    const y = minY + (maxY - minY) * r;
    const xs = [];
    for (const ring of polyCoords) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
        const yi = ring[i][1];
        const yj = ring[j][1];
        if ((yi <= y && yj > y) || (yj <= y && yi > y)) {
          const xi = ring[i][0];
          const xj = ring[j][0];
          xs.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
        }
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const span = xs[k + 1] - xs[k];
      const midX = (xs[k] + xs[k + 1]) / 2;
      if (span > bestSpan && pointInPolygon(midX, y, polyCoords)) {
        bestSpan = span;
        bestPt = [midX, y];
      }
    }
  }
  return bestPt;
}

function computeLabelPointAndArea(geometry) {
  const polys =
    geometry.type === 'Polygon'
      ? [geometry.coordinates]
      : geometry.type === 'MultiPolygon'
        ? geometry.coordinates
        : [];
  if (!polys.length) {
    throw new Error(`Unsupported geometry type: ${geometry.type}`);
  }

  let totalArea = 0;
  let bestNetArea = -1;
  let bestPoly = null;
  let bestOuterInfo = null;

  for (const polyCoords of polys) {
    if (!polyCoords.length) continue;
    const outerInfo = ringAreaAndCentroid(polyCoords[0]);
    let holeArea = 0;
    for (let h = 1; h < polyCoords.length; h += 1) {
      holeArea += ringAreaAndCentroid(polyCoords[h]).area;
    }
    const netArea = Math.max(0, outerInfo.area - holeArea);
    totalArea += netArea;
    if (netArea > bestNetArea) {
      bestNetArea = netArea;
      bestPoly = polyCoords;
      bestOuterInfo = outerInfo;
    }
  }

  let pt = [bestOuterInfo.cx, bestOuterInfo.cy];
  if (!pointInPolygon(pt[0], pt[1], bestPoly)) {
    const interior = scanlineInteriorPoint(bestPoly);
    if (interior) pt = interior;
  }

  return {
    labelPt: [Number(pt[0].toFixed(4)), Number(pt[1].toFixed(4))],
    area: Number(Math.max(0.000001, totalArea).toFixed(6)),
  };
}

function indexFeatureGeometryStats(geojson, keyFn) {
  const stats = new Map();
  for (const feat of geojson.features || []) {
    const key = keyFn(feat.properties || {});
    stats.set(key, computeLabelPointAndArea(feat.geometry));
  }
  return stats;
}

function assertLabelInBbox(labelPt, bbox, name) {
  if (!Array.isArray(labelPt) || labelPt.length !== 2 || !Array.isArray(bbox) || bbox.length !== 4) {
    throw new Error(`Invalid labelPt or bbox for ${name}`);
  }
  const [lon, lat] = labelPt;
  const tol = 0.01;
  if (lon < bbox[0] - tol || lon > bbox[2] + tol || lat < bbox[1] - tol || lat > bbox[3] + tol) {
    throw new Error(`labelPt [${lon}, ${lat}] outside bbox ${JSON.stringify(bbox)} for ${name}`);
  }
}

function requireByteSize(fileSizes, relPath) {
  const n = fileSizes.get(String(relPath || ''));
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`Missing valid byte size for "${relPath}"`);
  }
  return n;
}

function buildBoundariesCatalog(rawCatalog, cfg, provGeojson, distGeojson, fileSizes) {
  const ref = cfg.ref || rawCatalog.version || 'main';
  const rawBase = `https://raw.githubusercontent.com/${cfg.repo}/${ref}/`;

  const provStats = indexFeatureGeometryStats(provGeojson, (p) => String(p.WADMPR));
  const distStats = indexFeatureGeometryStats(
    distGeojson,
    (d) => `${String(d.WADMPR)}||${String(d.WADMKK)}`,
  );

  const simplified = rawCatalog.simplified || {};
  const simplifiedSizes = {
    country: requireByteSize(fileSizes, simplified.country),
    provinces: requireByteSize(fileSizes, simplified.provinces),
    districts: requireByteSize(fileSizes, simplified.districts),
  };

  const provinces = [...(rawCatalog.provinces || [])]
    .sort((a, b) => compareCodepoint(String(a.WADMPR), String(b.WADMPR)))
    .map((p, i) => {
      const name = String(p.WADMPR);
      const bbox = Array.isArray(p.bbox) ? p.bbox.map((v) => Number(v)) : [];
      const geomInfo = provStats.get(name);
      if (!geomInfo || !(geomInfo.area > 0)) {
        throw new Error(`Missing geometry stats for province "${name}"`);
      }
      assertLabelInBbox(geomInfo.labelPt, bbox, name);
      const provPath = String(p.province_only_path);
      const withDistPath = String(p.with_districts_path);
      return {
        fid: i + 1,
        name,
        code: String(p.KDPPUM),
        districts: Number(p.district_count),
        bbox,
        labelPt: geomInfo.labelPt,
        area: geomInfo.area,
        provPath,
        provBytes: requireByteSize(fileSizes, provPath),
        withDistPath,
        withDistBytes: requireByteSize(fileSizes, withDistPath),
      };
    });

  const districts = [...(rawCatalog.districts || [])]
    .sort(
      (a, b) =>
        compareCodepoint(String(a.WADMPR), String(b.WADMPR)) ||
        compareCodepoint(String(a.WADMKK), String(b.WADMKK)),
    )
    .map((d, i) => {
      const name = String(d.WADMKK);
      const prov = String(d.WADMPR);
      const bbox = Array.isArray(d.bbox) ? d.bbox.map((v) => Number(v)) : [];
      const geomInfo = distStats.get(`${prov}||${name}`);
      if (!geomInfo || !(geomInfo.area > 0)) {
        throw new Error(`Missing geometry stats for district "${name}" (${prov})`);
      }
      assertLabelInBbox(geomInfo.labelPt, bbox, `${name} (${prov})`);
      const highDetailPath = String(d.high_detail_path);
      return {
        fid: i + 1,
        name,
        prov,
        provCode: String(d.KDPPUM),
        code: String(d.KDPKAB),
        bbox,
        labelPt: geomInfo.labelPt,
        area: geomInfo.area,
        path: highDetailPath,
        bytes: requireByteSize(fileSizes, highDetailPath),
      };
    });

  if (provinces.length !== 38 || districts.length !== 514) {
    throw new Error(
      `Unexpected feature counts in catalog: provinces=${provinces.length}, districts=${districts.length}`,
    );
  }

  return {
    version: String(rawCatalog.version || ref),
    edition: String(rawCatalog.edition || ''),
    editionDate: String(rawCatalog.edition_date || ''),
    crs: String(rawCatalog.crs || 'EPSG:4326'),
    rawBase,
    releaseUrl: String(cfg.releaseUrl || ''),
    simplified,
    simplifiedSizes,
    provinces,
    districts,
  };
}

async function syncIndoBoundaries(slug, cfg, localOverride) {
  const catalogRel = cfg.catalogPath || 'metadata/catalog.json';
  const provGeoRel = 'processed-data/simplified/02-provinces/indonesia_provinces.geojson';
  const distGeoRel = 'processed-data/simplified/03-districts/indonesia_districts.geojson';
  const { files, sizes } = await resolveFilesAndSizes(
    slug,
    cfg,
    localOverride,
    [catalogRel, provGeoRel, distGeoRel],
    (loaded) => {
      const cat = JSON.parse(loaded[catalogRel]);
      const targets = [
        cat.simplified?.country,
        cat.simplified?.provinces,
        cat.simplified?.districts,
      ];
      for (const p of cat.provinces || []) {
        targets.push(p.province_only_path, p.with_districts_path);
      }
      for (const d of cat.districts || []) {
        targets.push(d.high_detail_path);
      }
      return targets.filter(Boolean);
    },
  );

  const rawCatalog = JSON.parse(files[catalogRel]);
  const provGeojson = JSON.parse(files[provGeoRel]);
  const distGeojson = JSON.parse(files[distGeoRel]);
  const minCatalog = buildBoundariesCatalog(rawCatalog, cfg, provGeojson, distGeojson, sizes);

  const outDir = path.join(ROOT, slug);
  await mkdir(outDir, { recursive: true });

  const catalogOut = path.join(outDir, 'catalog.min.json');
  await writeFile(catalogOut, `${JSON.stringify(minCatalog)}\n`, 'utf8');

  const manifest = {
    schemaVersion: 1,
    slug,
    sourceRepo: `https://github.com/${cfg.repo}`,
    ref: cfg.ref,
    edition: minCatalog.edition,
    editionDate: minCatalog.editionDate,
    crs: minCatalog.crs,
    counts: {
      provinces: minCatalog.provinces.length,
      districts: minCatalog.districts.length,
      subdistricts: 7432,
      villages: 83536,
    },
    assets: {
      catalog: './catalog.min.json',
    },
    layers: cfg.layers,
    vendor: cfg.vendor,
    license: {
      scripts: 'MIT',
      data: 'Badan Informasi Geospasial (BIG) June 2026. Attribution required. Raw data resale is restricted. Boundaries marked indicative cannot serve as a legal reference.',
      maplibre: 'BSD-3-Clause (maplibre-gl@5.24.1)',
      pmtiles: 'BSD-3-Clause (pmtiles@4.5.0)',
    },
  };

  const manifestOut = path.join(outDir, 'manifest.json');
  await writeFile(manifestOut, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const catalogStat = await stat(catalogOut);
  console.log(
    `[sync-lab] ${slug}: wrote catalog.min.json (${(catalogStat.size / 1024).toFixed(1)} KB, ${minCatalog.provinces.length} provinces, ${minCatalog.districts.length} districts) and manifest.json`,
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sources = JSON.parse(await readFile(SOURCES_PATH, 'utf8'));
  const experiments = sources.experiments || {};

  const slugs = args.slug ? [args.slug] : Object.keys(experiments);
  if (slugs.length === 0) {
    console.log('[sync-lab] No experiments configured in lab-sources.json');
    return;
  }
  if (args.local && slugs.length !== 1) {
    throw new Error('--local requires --slug <experiment-slug>');
  }

  for (const slug of slugs) {
    assertValidSlug(slug);
    const cfg = experiments[slug];
    if (!cfg) {
      throw new Error(`Experiment "${slug}" not found in lab-sources.json`);
    }
    if (slug === 'indo-boundaries') {
      await syncIndoBoundaries(slug, cfg, args.local);
    } else {
      throw new Error(`No sync handler registered for "${slug}"`);
    }
  }
}

main().catch((err) => {
  console.error(`[sync-lab] ERROR: ${err.message}`);
  process.exit(1);
});
