(() => {
  const INDONESIA_BOUNDS = [
    [94.5, -11.2],
    [141.5, 6.2],
  ];

  const LAYER_MIN_ZOOM = {
    provinces: 0,
    districts: 0,
    subdistricts: 8,
    villages: 10,
  };

  const LAYER_SOURCE_NAME = {
    provinces: 'indo',
    districts: 'indo',
    subdistricts: 'indo-subdistricts',
    villages: 'indo-villages',
  };

  const RELEASE_PACK_URL =
    'https://github.com/dmxsan/indonesia-admin-boundaries/releases/download/v2026.06/high-detail_04-subdistricts_05-villages.zip';

  const HF_PROCESSED_BASE =
    'https://huggingface.co/datasets/dmxsan/indonesia-admin-boundaries/resolve/v2026.06/processed-data';

  const state = {
    catalog: null,
    manifest: null,
    map: null,
    activeLayer: 'provinces',
    selected: null,
    hoveredId: null,
    hoveredLayer: null,
    searchMatches: [],
    searchIndex: -1,
    searchActive: false,
    searchPending: false,
    searchSubdistricts: null,
    searchVillages: null,
    searchLoadPromise: null,
    pendingJump: null,
  };

  const layerMetaEl = document.getElementById('layer-meta');
  const searchInput = document.getElementById('region-search');
  const searchList = document.getElementById('region-results');
  const searchStatus = document.getElementById('region-search-status');
  const resetViewBtn = document.getElementById('reset-view-btn');
  const mapCanvasEl = document.getElementById('map-canvas');
  const zoomHintEl = document.getElementById('map-zoom-hint');
  const hoverTagEl = document.getElementById('map-hover-tag');
  const mapStatusEl = document.getElementById('map-status');
  const legSwatchEl = document.getElementById('leg-active-swatch');
  const legLabelEl = document.getElementById('leg-active-label');
  const inspTitleEl = document.getElementById('insp-title');
  const inspSubEl = document.getElementById('insp-sub');
  const inspCodeEl = document.getElementById('insp-code');
  const clearSelBtn = document.getElementById('clear-selection-btn');
  const inspMetaEl = document.getElementById('insp-meta');
  const inspActionsEl = document.getElementById('insp-actions');
  const copyStatusEl = document.getElementById('copy-status');
  const layerButtons = [...document.querySelectorAll('[data-layer]')];

  if (!mapCanvasEl) return;

  function colorToRgb(raw, fallback) {
    const val = (raw || '').trim();
    if (val.charCodeAt(0) === 35) {
      const h = val.slice(1);
      if (h.length === 3) {
        const rgb = [
          parseInt(h[0] + h[0], 16),
          parseInt(h[1] + h[1], 16),
          parseInt(h[2] + h[2], 16),
        ];
        if (rgb.every(Number.isFinite)) return rgb;
      } else if (h.length >= 6) {
        const rgb = [
          parseInt(h.slice(0, 2), 16),
          parseInt(h.slice(2, 4), 16),
          parseInt(h.slice(4, 6), 16),
        ];
        if (rgb.every(Number.isFinite)) return rgb;
      }
    }
    const match = val.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
    if (match) {
      const rgb = [Number(match[1]), Number(match[2]), Number(match[3])];
      if (rgb.every(Number.isFinite)) return rgb;
    }
    return fallback;
  }

  function rgbaStr(rgb, alpha) {
    return `rgba(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}, ${alpha})`;
  }

  function rgbStr(rgb) {
    return `rgb(${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])})`;
  }

  function readThemeColors() {
    const cs = getComputedStyle(document.documentElement);
    const isDark = document.documentElement.dataset.theme === 'dark';
    const bg = colorToRgb(cs.getPropertyValue('--bg'), isDark ? [15, 20, 17] : [245, 246, 242]);
    const plate = colorToRgb(cs.getPropertyValue('--plate'), isDark ? [23, 31, 26] : [233, 236, 229]);
    const plate2 = colorToRgb(cs.getPropertyValue('--plate-2'), isDark ? [32, 43, 36] : [223, 228, 218]);
    const ink = colorToRgb(cs.getPropertyValue('--ink'), isDark ? [236, 240, 234] : [20, 24, 26]);
    const muted = colorToRgb(cs.getPropertyValue('--muted'), isDark ? [150, 163, 155] : [83, 91, 94]);
    const ndvi = colorToRgb(cs.getPropertyValue('--ndvi'), isDark ? [92, 191, 142] : [38, 92, 71]);
    const nir = colorToRgb(cs.getPropertyValue('--nir'), isDark ? [226, 114, 125] : [158, 59, 75]);

    const activeFill = rgbaStr(ndvi, isDark ? 0.14 : 0.10);
    const activeFillHover = rgbaStr(ndvi, isDark ? 0.28 : 0.22);
    const activeFillSelected = rgbaStr(nir, isDark ? 0.28 : 0.20);
    const activeLine = rgbaStr(ndvi, isDark ? 0.68 : 0.62);

    return {
      isDark,
      ocean: rgbStr(plate2),
      land: rgbStr(plate),
      inlandWater: rgbaStr(plate2, 0.9),
      intlBorder: rgbaStr(ink, isDark ? 0.24 : 0.22),
      placeText: rgbStr(muted),
      placeHalo: rgbStr(plate),
      provFill: activeFill,
      provFillHover: activeFillHover,
      provFillSelected: activeFillSelected,
      provLine: activeLine,
      distFill: activeFill,
      distFillHover: activeFillHover,
      distFillSelected: activeFillSelected,
      distLine: activeLine,
      subFill: activeFill,
      subFillHover: activeFillHover,
      subFillSelected: activeFillSelected,
      subLine: activeLine,
      vilFill: activeFill,
      vilFillHover: activeFillHover,
      vilFillSelected: activeFillSelected,
      vilLine: activeLine,
      distContextLine: rgbaStr(ink, isDark ? 0.34 : 0.28),
      selectedLine: rgbStr(nir),
      labelInk: rgbStr(ink),
      labelHalo: rgbStr(bg),
    };
  }

  function showMapStatus(msg) {
    if (!mapStatusEl) return;
    mapStatusEl.textContent = msg;
    mapStatusEl.hidden = false;
  }

  function hideMapStatus() {
    if (!mapStatusEl) return;
    mapStatusEl.hidden = true;
  }

  function setCopyStatus(msg) {
    if (!copyStatusEl) return;
    if (!msg) {
      copyStatusEl.textContent = '';
      copyStatusEl.hidden = true;
      return;
    }
    copyStatusEl.textContent = msg;
    copyStatusEl.hidden = false;
  }

  async function copyText(text, label) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      setCopyStatus(`Copied ${label} to clipboard.`);
    } catch {
      setCopyStatus('Clipboard permission blocked. Use Open GeoJSON instead.');
    }
  }

  function clearInspectorActions() {
    while (inspActionsEl.firstChild) {
      inspActionsEl.removeChild(inspActionsEl.firstChild);
    }
  }

  function addMetaItem(label, value) {
    const span = document.createElement('span');
    span.textContent = `${label}: `;
    const strong = document.createElement('strong');
    strong.textContent = value;
    span.appendChild(strong);
    inspMetaEl.appendChild(span);
  }

  function makeActionButton(label, primary, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = primary ? 'btn-primary' : 'btn-secondary';
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function formatBbox(bbox) {
    if (!Array.isArray(bbox) || bbox.length !== 4) return 'Unavailable';
    return bbox.map((n) => Number(n).toFixed(3)).join(', ');
  }

  function fileNameFromPath(relPath, suffix) {
    const base = String(relPath || '').split('/').pop() || 'boundary.geojson';
    if (!suffix) return base;
    const dot = base.lastIndexOf('.');
    return dot > 0 ? `${base.slice(0, dot)}${suffix}${base.slice(dot)}` : `${base}${suffix}`;
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(n / 1024))} KB`;
  }

  function withSize(label, bytes) {
    const sz = formatBytes(bytes);
    return sz ? `${label} (${sz})` : label;
  }

  async function downloadGeoJson(url, filename, btn) {
    if (btn) btn.disabled = true;
    setCopyStatus(`Downloading ${filename}...`);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = await res.arrayBuffer();
      const blob = new Blob([buf], { type: 'application/geo+json' });
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 60000);
      setCopyStatus(`Downloaded ${filename}.`);
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
      setCopyStatus('Opened raw GeoJSON in a new tab.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function districtRelPathFromCode(kdpkab) {
    if (!state.catalog || !kdpkab) return '';
    const match = state.catalog.districts.find((d) => d.code === kdpkab);
    if (!match || !match.path) return '';
    return String(match.path).replace(/^high-detail\/03-districts\//, '');
  }

  function provinceNameFromProps(props) {
    if (props.WADMPR) return props.WADMPR;
    if (!state.catalog) return '';
    if (props.KDPPUM) {
      const prov = state.catalog.provinces.find((p) => p.code === props.KDPPUM);
      if (prov) return prov.name;
    }
    if (props.KDPKAB) {
      const dist = state.catalog.districts.find((d) => d.code === props.KDPKAB);
      if (dist) return dist.prov;
    }
    return '';
  }

  function formatDistrictLabel(distName) {
    const name = String(distName || '').trim();
    if (!name) return 'District';
    return /^kota\b/i.test(name) ? name : `${name} District`;
  }

  function appendSubVillagePackActions(folder, relDistPath, codeLabel, codeValue, nameLabel, distName) {
    const levelNoun = folder === '04-subdistricts' ? 'Subdistricts' : 'Villages';
    const suffix = folder === '04-subdistricts' ? '_subdistricts' : '_villages';

    if (relDistPath) {
      const hfUrl = `${HF_PROCESSED_BASE}/high-detail/${folder}/${relDistPath}`;
      const snippet = `import geopandas as gpd\ngdf = gpd.read_file("${hfUrl}")`;

      inspActionsEl.appendChild(
        makeActionButton(`Download ${levelNoun} (${formatDistrictLabel(distName)})`, true, (ev) =>
          downloadGeoJson(hfUrl, fileNameFromPath(relDistPath, suffix), ev.currentTarget),
        ),
      );
      inspActionsEl.appendChild(
        makeActionButton('Copy URL', false, () =>
          copyText(hfUrl, `${nameLabel} ${levelNoun.toLowerCase()} GeoJSON URL`),
        ),
      );
      inspActionsEl.appendChild(
        makeActionButton(`Copy ${codeLabel}`, false, () =>
          copyText(codeValue, `${nameLabel} ${codeLabel}`),
        ),
      );
      inspActionsEl.appendChild(
        makeActionButton('Copy Python snippet', false, () =>
          copyText(snippet, `${nameLabel} GeoPandas snippet`),
        ),
      );
      return;
    }

    inspActionsEl.appendChild(
      makeActionButton(`Copy ${codeLabel}`, true, () =>
        copyText(codeValue, `${nameLabel} ${codeLabel}`),
      ),
    );
    inspActionsEl.appendChild(
      makeActionButton('Download All Subdistricts & Villages ZIP (634 MB)', false, () => {
        window.open(RELEASE_PACK_URL, '_blank', 'noopener,noreferrer');
      }),
    );
  }

  function renderDefaultInspector() {
    const cat = state.catalog;
    const layer = state.activeLayer;
    const ver = cat ? cat.version : 'v2026.06';

    const defaults = {
      provinces: {
        title: 'Select a province',
        sub: `Nationwide simplified provinces (${ver}, ~111 m)`,
        hint: 'Click any polygon on the map or search above to inspect its Kemendagri code, bounding box, and direct GeoJSON links.',
      },
      districts: {
        title: 'Select a district',
        sub: `Nationwide simplified districts (${ver}, ~111 m)`,
        hint: 'Click any polygon on the map or search above to inspect its Kemendagri code, bounding box, and direct GeoJSON links.',
      },
      subdistricts: {
        title: 'Select a subdistrict',
        sub: `Zoom 8+ vector tiles (${ver} · 7,432 subdistricts)`,
        hint: 'Zoom in to level 8+ or search a district above, then click any subdistrict to inspect its KDCPUM code and download its district GeoJSON.',
      },
      villages: {
        title: 'Select a village',
        sub: `Zoom 10+ vector tiles (${ver} · 83,536 coded villages)`,
        hint: 'Zoom in to level 10+ or search a district above, then click any village to inspect its KDEPUM code and download its district GeoJSON.',
      },
    };

    const meta = defaults[layer] || defaults.provinces;
    inspTitleEl.textContent = meta.title;
    inspSubEl.textContent = meta.sub;
    inspCodeEl.textContent = cat ? cat.crs : 'EPSG:4326';
    if (clearSelBtn) clearSelBtn.hidden = true;

    while (inspMetaEl.firstChild) inspMetaEl.removeChild(inspMetaEl.firstChild);
    const hint = document.createElement('span');
    hint.textContent = meta.hint;
    inspMetaEl.appendChild(hint);

    clearInspectorActions();
    setCopyStatus('');

    if (!cat) return;
    const rawBase = cat.rawBase;
    const sizes = cat.simplifiedSizes || {};

    if (layer === 'provinces') {
      const provUrl = `${rawBase}${cat.simplified.provinces}`;
      inspActionsEl.appendChild(
        makeActionButton(withSize('Download All Provinces', sizes.provinces), true, (ev) =>
          downloadGeoJson(provUrl, fileNameFromPath(cat.simplified.provinces), ev.currentTarget),
        ),
      );
      inspActionsEl.appendChild(
        makeActionButton('Copy Provinces URL', false, () =>
          copyText(provUrl, 'simplified provinces URL'),
        ),
      );
    } else if (layer === 'districts') {
      const distUrl = `${rawBase}${cat.simplified.districts}`;
      inspActionsEl.appendChild(
        makeActionButton(withSize('Download All Districts', sizes.districts), true, (ev) =>
          downloadGeoJson(distUrl, fileNameFromPath(cat.simplified.districts), ev.currentTarget),
        ),
      );
      inspActionsEl.appendChild(
        makeActionButton('Copy Districts URL', false, () =>
          copyText(distUrl, 'simplified districts URL'),
        ),
      );
    } else {
      inspActionsEl.appendChild(
        makeActionButton('Download All Subdistricts & Villages ZIP (634 MB)', true, () => {
          window.open(RELEASE_PACK_URL, '_blank', 'noopener,noreferrer');
        }),
      );
    }
  }

  function renderSelectedInspector(layer, item) {
    const cat = state.catalog;
    if (!cat || !item) {
      renderDefaultInspector();
      return;
    }

    const rawBase = cat.rawBase;
    if (clearSelBtn) clearSelBtn.hidden = false;
    setCopyStatus('');
    while (inspMetaEl.firstChild) inspMetaEl.removeChild(inspMetaEl.firstChild);
    clearInspectorActions();

    if (layer === 'provinces') {
      const provUrl = `${rawBase}${item.provPath}`;
      const withDistUrl = `${rawBase}${item.withDistPath}`;
      const snippet = `import geopandas as gpd\ngdf = gpd.read_file("${withDistUrl}")`;

      inspTitleEl.textContent = item.name;
      inspSubEl.textContent = `Province · ${cat.version} High-Detail (~2.2 m)`;
      inspCodeEl.textContent = `KDPPUM ${item.code}`;

      addMetaItem('Districts', String(item.districts));
      addMetaItem('WGS84 bbox', formatBbox(item.bbox));

      inspActionsEl.appendChild(
        makeActionButton(withSize('Download Province', item.provBytes), true, (ev) =>
          downloadGeoJson(provUrl, fileNameFromPath(item.provPath), ev.currentTarget),
        ),
      );
      inspActionsEl.appendChild(
        makeActionButton(withSize('Download With Districts', item.withDistBytes), false, (ev) =>
          downloadGeoJson(
            withDistUrl,
            fileNameFromPath(item.withDistPath, '_with_districts'),
            ev.currentTarget,
          ),
        ),
      );
      inspActionsEl.appendChild(
        makeActionButton('Copy URL', false, () =>
          copyText(provUrl, `${item.name} GeoJSON URL`),
        ),
      );
      inspActionsEl.appendChild(
        makeActionButton('Copy Python snippet', false, () =>
          copyText(snippet, 'GeoPandas snippet (with districts)'),
        ),
      );
    } else if (layer === 'districts') {
      const distUrl = `${rawBase}${item.path}`;
      const snippet = `import geopandas as gpd\ngdf = gpd.read_file("${distUrl}")`;

      inspTitleEl.textContent = item.name;
      inspSubEl.textContent = `${item.prov} · ${cat.version} High-Detail (~2.2 m)`;
      inspCodeEl.textContent = `KDPKAB ${item.code}`;

      addMetaItem('Province', `${item.prov} (${item.provCode})`);
      addMetaItem('WGS84 bbox', formatBbox(item.bbox));

      inspActionsEl.appendChild(
        makeActionButton(withSize('Download District', item.bytes), true, (ev) =>
          downloadGeoJson(distUrl, fileNameFromPath(item.path), ev.currentTarget),
        ),
      );
      inspActionsEl.appendChild(
        makeActionButton('Copy URL', false, () =>
          copyText(distUrl, `${item.name} GeoJSON URL`),
        ),
      );
      inspActionsEl.appendChild(
        makeActionButton('Copy Python snippet', false, () =>
          copyText(snippet, `${item.name} GeoPandas snippet`),
        ),
      );
    } else if (layer === 'subdistricts') {
      const props = item.props || {};
      const name = props.WADMKC || 'Unnamed Subdistrict';
      const code = props.KDCPUM || 'N/A';
      const provName = provinceNameFromProps(props);
      const provCode = props.KDPPUM || (props.KDPKAB ? props.KDPKAB.split('.')[0] : '');
      const relDistPath = districtRelPathFromCode(props.KDPKAB);

      inspTitleEl.textContent = name;
      inspSubEl.textContent = `${[props.WADMKK, provName].filter(Boolean).join(', ')} · ${cat.version} Subdistrict`;
      inspCodeEl.textContent = `KDCPUM ${code}`;

      addMetaItem('District', `${props.WADMKK || 'N/A'} (${props.KDPKAB || 'N/A'})`);
      addMetaItem('Province', `${provName || 'N/A'}${provCode ? ` (${provCode})` : ''}`);

      appendSubVillagePackActions(
        '04-subdistricts',
        relDistPath,
        'KDCPUM',
        code,
        name,
        props.WADMKK,
      );
    } else if (layer === 'villages') {
      const props = item.props || {};
      const name = props.WADMKD || 'Unnamed Village';
      const code = props.KDEPUM || 'N/A';
      const provName = provinceNameFromProps(props);
      const provCode = props.KDPPUM || (props.KDPKAB ? props.KDPKAB.split('.')[0] : '');
      const relDistPath = districtRelPathFromCode(props.KDPKAB);

      inspTitleEl.textContent = name;
      inspSubEl.textContent = `${[props.WADMKC, props.WADMKK, provName].filter(Boolean).join(', ')} · ${cat.version} Village`;
      inspCodeEl.textContent = `KDEPUM ${code}`;

      addMetaItem('Subdistrict', `${props.WADMKC || 'N/A'} (${props.KDCPUM || 'N/A'})`);
      addMetaItem('District', `${props.WADMKK || 'N/A'} (${props.KDPKAB || 'N/A'})`);
      addMetaItem('Province', `${provName || 'N/A'}${provCode ? ` (${provCode})` : ''}`);
      if (props.Status) {
        addMetaItem('Status', String(props.Status));
      }

      appendSubVillagePackActions('05-villages', relDistPath, 'KDEPUM', code, name, props.WADMKK);
    }
  }

  function findItem(layer, fid) {
    if (!state.catalog) return null;
    const list = layer === 'provinces' ? state.catalog.provinces : state.catalog.districts;
    return list[fid - 1] && list[fid - 1].fid === fid
      ? list[fid - 1]
      : list.find((entry) => entry.fid === fid) || null;
  }

  function clearHover() {
    if (state.map && state.hoveredId !== null && state.hoveredLayer) {
      state.map.setFeatureState(
        {
          source: LAYER_SOURCE_NAME[state.hoveredLayer] || 'indo',
          sourceLayer: state.hoveredLayer,
          id: state.hoveredId,
        },
        { hover: false },
      );
    }
    state.hoveredId = null;
    state.hoveredLayer = null;
    if (hoverTagEl) {
      hoverTagEl.hidden = true;
      hoverTagEl.textContent = '';
    }
    if (state.map) {
      state.map.getCanvas().style.cursor = '';
    }
  }

  function clearSelectionState() {
    if (state.map && state.selected) {
      state.map.setFeatureState(
        {
          source: LAYER_SOURCE_NAME[state.selected.layer] || 'indo',
          sourceLayer: state.selected.layer,
          id: state.selected.fid,
        },
        { selected: false },
      );
    }
    state.selected = null;
  }

  function selectFeature(layer, fid, fitToBbox, itemOverride) {
    const item = itemOverride || findItem(layer, fid);
    if (!item) return;

    const stayInDeepLayer =
      fitToBbox &&
      layer === 'districts' &&
      (state.activeLayer === 'subdistricts' || state.activeLayer === 'villages');

    if (stayInDeepLayer) {
      clearSelectionState();
      renderDefaultInspector();
      if (state.map && Array.isArray(item.bbox) && item.bbox.length === 4) {
        const minTargetZoom = (LAYER_MIN_ZOOM[state.activeLayer] || 8) + 0.5;
        state.map.once('moveend', () => {
          if (state.map && state.map.getZoom() < minTargetZoom) {
            state.map.easeTo({ zoom: minTargetZoom, duration: 250 });
          }
        });
        state.map.fitBounds(
          [
            [item.bbox[0], item.bbox[1]],
            [item.bbox[2], item.bbox[3]],
          ],
          { padding: 48, duration: 500, maxZoom: Math.max(11.5, minTargetZoom) },
        );
      }
      return;
    }

    if (state.activeLayer !== layer) {
      setActiveLayer(layer, true);
    }

    clearSelectionState();
    state.selected = { layer, fid };
    if (state.map) {
      state.map.setFeatureState(
        { source: LAYER_SOURCE_NAME[layer] || 'indo', sourceLayer: layer, id: fid },
        { selected: true },
      );
      if (fitToBbox && Array.isArray(item.bbox) && item.bbox.length === 4) {
        state.map.fitBounds(
          [
            [item.bbox[0], item.bbox[1]],
            [item.bbox[2], item.bbox[3]],
          ],
          { padding: 48, duration: 500, maxZoom: layer === 'provinces' ? 8.5 : 10.5 },
        );
      }
    }

    renderSelectedInspector(layer, item);
  }

  function updateZoomHint() {
    if (!zoomHintEl) return;
    if (!state.map) {
      zoomHintEl.hidden = true;
      return;
    }
    const minZ = LAYER_MIN_ZOOM[state.activeLayer] || 0;
    const z = state.map.getZoom();
    if (minZ > 0 && z < minZ) {
      zoomHintEl.textContent =
        state.activeLayer === 'subdistricts'
          ? 'Zoom in to level 8+ (or search a district) to load subdistricts'
          : 'Zoom in to level 10+ (or search a district) to load villages';
      zoomHintEl.hidden = false;
    } else {
      zoomHintEl.hidden = true;
    }
  }

  function updateLayerVisibility() {
    const map = state.map;
    if (!map) return;
    const groups = {
      provinces: ['provinces-fill', 'provinces-line', 'provinces-label'],
      districts: [
        'districts-fill',
        'districts-line',
        'provinces-context-line',
        'provinces-context-label',
        'districts-label',
      ],
      subdistricts: [
        'subdistricts-fill',
        'subdistricts-line',
        'districts-context-line',
        'provinces-context-line',
        'districts-label',
        'subdistricts-label',
      ],
      villages: [
        'villages-fill',
        'villages-line',
        'subdistricts-context-line',
        'districts-context-line',
        'districts-label',
        'subdistricts-label',
        'villages-label',
      ],
    };

    const visibleIds = new Set(groups[state.activeLayer] || groups.provinces);
    const allManagedIds = new Set(Object.values(groups).flat());
    allManagedIds.forEach((id) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', visibleIds.has(id) ? 'visible' : 'none');
      }
    });
  }

  function setActiveLayer(nextLayer, keepSelection) {
    state.activeLayer = nextLayer;

    layerButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.layer === nextLayer));
    });

    const layerMetaLabels = {
      provinces: '38 provinces · BIG 2026-06',
      districts: '514 districts · BIG 2026-06',
      subdistricts: '7,432 subdistricts · BIG 2026-06',
      villages: '83,536 villages · BIG 2026-06',
    };

    if (layerMetaEl) {
      layerMetaEl.textContent = layerMetaLabels[nextLayer] || layerMetaLabels.provinces;
    }
    if (legSwatchEl) {
      legSwatchEl.classList.add('leg-sw-ndvi');
      legSwatchEl.classList.remove('leg-sw-sar', 'leg-sw-amber');
    }
    if (legLabelEl) {
      legLabelEl.textContent = 'Active boundary';
    }

    clearHover();
    if (!state.selected) {
      renderDefaultInspector();
    } else if (!keepSelection && state.selected.layer !== nextLayer) {
      clearSelectionState();
      renderDefaultInspector();
    }
    updateLayerVisibility();
    updateZoomHint();
  }

  function buildLabelGeoJson(list) {
    return {
      type: 'FeatureCollection',
      features: (list || [])
        .filter((item) => Array.isArray(item.labelPt) && item.labelPt.length === 2)
        .map((item) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: item.labelPt },
          properties: {
            fid: item.fid,
            name: item.name,
            code: item.code,
            area: Number(item.area || 0),
          },
        })),
    };
  }

  function buildStyle(manifest, catalog, colors) {
    const layersCfg = manifest.layers;
    return {
      version: 8,
      glyphs: layersCfg.glyphs,
      sources: {
        basemap: {
          type: 'vector',
          url: `pmtiles://${layersCfg.basemap}`,
          maxzoom: 9,
          attribution: 'OpenStreetMap, Protomaps',
        },
        indo: {
          type: 'vector',
          url: `pmtiles://${layersCfg.boundaries}`,
          maxzoom: 11,
          attribution: 'Badan Informasi Geospasial (BIG) June 2026',
        },
        'indo-subdistricts': {
          type: 'vector',
          url: `pmtiles://${layersCfg.subdistricts}`,
          minzoom: 8,
          maxzoom: 13,
          attribution: 'Badan Informasi Geospasial (BIG) June 2026',
        },
        'indo-villages': {
          type: 'vector',
          url: `pmtiles://${layersCfg.villages}`,
          minzoom: 10,
          maxzoom: 14,
          attribution: 'Badan Informasi Geospasial (BIG) June 2026',
        },
        'indo-labels': {
          type: 'vector',
          url: `pmtiles://${layersCfg.labels}`,
          minzoom: 8,
          maxzoom: 14,
          attribution: 'Badan Informasi Geospasial (BIG) June 2026',
        },
        'provinces-labels': {
          type: 'geojson',
          data: buildLabelGeoJson(catalog ? catalog.provinces : []),
        },
        'districts-labels': {
          type: 'geojson',
          data: buildLabelGeoJson(catalog ? catalog.districts : []),
        },
      },
      layers: [
        {
          id: 'bg-ocean',
          type: 'background',
          paint: { 'background-color': colors.ocean },
        },
        {
          id: 'base-earth',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'earth',
          paint: { 'fill-color': colors.land },
        },
        {
          id: 'base-water',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'water',
          paint: { 'fill-color': colors.inlandWater },
        },
        {
          id: 'base-boundaries',
          type: 'line',
          source: 'basemap',
          'source-layer': 'boundaries',
          filter: ['<=', ['get', 'kind_detail'], 2],
          paint: {
            'line-color': colors.intlBorder,
            'line-width': 1,
            'line-dasharray': [3, 2],
          },
        },
        {
          id: 'provinces-fill',
          type: 'fill',
          source: 'indo',
          'source-layer': 'provinces',
          layout: { visibility: 'visible' },
          paint: {
            'fill-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              colors.provFillSelected,
              ['boolean', ['feature-state', 'hover'], false],
              colors.provFillHover,
              colors.provFill,
            ],
          },
        },
        {
          id: 'provinces-line',
          type: 'line',
          source: 'indo',
          'source-layer': 'provinces',
          layout: { visibility: 'visible' },
          paint: {
            'line-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              colors.selectedLine,
              colors.provLine,
            ],
            'line-width': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              2.2,
              ['boolean', ['feature-state', 'hover'], false],
              1.6,
              1.0,
            ],
          },
        },
        {
          id: 'districts-fill',
          type: 'fill',
          source: 'indo',
          'source-layer': 'districts',
          layout: { visibility: 'none' },
          paint: {
            'fill-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              colors.distFillSelected,
              ['boolean', ['feature-state', 'hover'], false],
              colors.distFillHover,
              colors.distFill,
            ],
          },
        },
        {
          id: 'districts-line',
          type: 'line',
          source: 'indo',
          'source-layer': 'districts',
          layout: { visibility: 'none' },
          paint: {
            'line-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              colors.selectedLine,
              colors.distLine,
            ],
            'line-width': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              2.0,
              ['boolean', ['feature-state', 'hover'], false],
              1.4,
              0.7,
            ],
          },
        },
        {
          id: 'provinces-context-line',
          type: 'line',
          source: 'indo',
          'source-layer': 'provinces',
          layout: { visibility: 'none' },
          paint: {
            'line-color': colors.distContextLine,
            'line-width': 1.2,
          },
        },
        {
          id: 'subdistricts-fill',
          type: 'fill',
          source: 'indo-subdistricts',
          'source-layer': 'subdistricts',
          minzoom: 8,
          layout: { visibility: 'none' },
          paint: {
            'fill-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              colors.subFillSelected,
              ['boolean', ['feature-state', 'hover'], false],
              colors.subFillHover,
              colors.subFill,
            ],
          },
        },
        {
          id: 'subdistricts-line',
          type: 'line',
          source: 'indo-subdistricts',
          'source-layer': 'subdistricts',
          minzoom: 8,
          layout: { visibility: 'none' },
          paint: {
            'line-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              colors.selectedLine,
              colors.subLine,
            ],
            'line-width': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              2.0,
              ['boolean', ['feature-state', 'hover'], false],
              1.4,
              0.7,
            ],
          },
        },
        {
          id: 'districts-context-line',
          type: 'line',
          source: 'indo',
          'source-layer': 'districts',
          layout: { visibility: 'none' },
          paint: {
            'line-color': colors.distContextLine,
            'line-width': 1.1,
          },
        },
        {
          id: 'villages-fill',
          type: 'fill',
          source: 'indo-villages',
          'source-layer': 'villages',
          minzoom: 10,
          layout: { visibility: 'none' },
          paint: {
            'fill-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              colors.vilFillSelected,
              ['boolean', ['feature-state', 'hover'], false],
              colors.vilFillHover,
              colors.vilFill,
            ],
          },
        },
        {
          id: 'villages-line',
          type: 'line',
          source: 'indo-villages',
          'source-layer': 'villages',
          minzoom: 10,
          layout: { visibility: 'none' },
          paint: {
            'line-color': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              colors.selectedLine,
              colors.vilLine,
            ],
            'line-width': [
              'case',
              ['boolean', ['feature-state', 'selected'], false],
              2.0,
              ['boolean', ['feature-state', 'hover'], false],
              1.3,
              0.6,
            ],
          },
        },
        {
          id: 'subdistricts-context-line',
          type: 'line',
          source: 'indo-subdistricts',
          'source-layer': 'subdistricts',
          minzoom: 8,
          layout: { visibility: 'none' },
          paint: {
            'line-color': colors.distContextLine,
            'line-width': 1.0,
          },
        },
        {
          id: 'base-places-country',
          type: 'symbol',
          source: 'basemap',
          'source-layer': 'places',
          minzoom: 2,
          maxzoom: 7.5,
          filter: [
            'all',
            ['==', ['get', 'kind'], 'country'],
            ['!=', ['get', 'name:en'], 'Indonesia'],
            ['!=', ['get', 'name'], 'Indonesia'],
          ],
          layout: {
            'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 2, 10, 6, 11.5],
            'text-max-width': 8,
          },
          paint: {
            'text-color': colors.placeText,
            'text-halo-color': colors.placeHalo,
            'text-halo-width': 1.2,
          },
        },
        {
          id: 'base-places-locality',
          type: 'symbol',
          source: 'basemap',
          'source-layer': 'places',
          minzoom: 8.5,
          filter: ['==', ['get', 'kind'], 'locality'],
          layout: {
            'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 8.5, 9.5, 11, 11],
            'text-max-width': 8,
          },
          paint: {
            'text-color': colors.placeText,
            'text-halo-color': colors.placeHalo,
            'text-halo-width': 1.2,
            'text-opacity': 0.65,
          },
        },
        {
          id: 'provinces-label',
          type: 'symbol',
          source: 'provinces-labels',
          minzoom: 4.5,
          layout: {
            visibility: 'visible',
            'symbol-placement': 'point',
            'symbol-sort-key': ['*', -1, ['get', 'area']],
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Medium'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 4.5, 9, 6.5, 11.5, 9, 13],
            'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
            'text-radial-offset': 0.35,
            'text-padding': 2,
            'text-allow-overlap': false,
            'text-max-width': 9,
          },
          paint: {
            'text-color': colors.labelInk,
            'text-halo-color': colors.labelHalo,
            'text-halo-width': 1.4,
          },
        },
        {
          id: 'provinces-context-label',
          type: 'symbol',
          source: 'provinces-labels',
          minzoom: 4.5,
          maxzoom: 7.0,
          layout: {
            visibility: 'none',
            'symbol-placement': 'point',
            'symbol-sort-key': ['*', -1, ['get', 'area']],
            'text-field': ['upcase', ['get', 'name']],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 4.5, 8.5, 6.8, 10.5],
            'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
            'text-radial-offset': 0.35,
            'text-padding': 2,
            'text-allow-overlap': false,
            'text-max-width': 9,
          },
          paint: {
            'text-color': colors.placeText,
            'text-halo-color': colors.placeHalo,
            'text-halo-width': 1.2,
            'text-opacity': ['interpolate', ['linear'], ['zoom'], 6.4, 0.85, 7.0, 0],
          },
        },
        {
          id: 'districts-label',
          type: 'symbol',
          source: 'districts-labels',
          minzoom: 7.0,
          layout: {
            visibility: 'none',
            'symbol-placement': 'point',
            'symbol-sort-key': ['*', -1, ['get', 'area']],
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Medium'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 7.0, 8.5, 9.5, 11, 11.5, 12.5],
            'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
            'text-radial-offset': 0.35,
            'text-padding': 2,
            'text-allow-overlap': false,
            'text-max-width': 9,
          },
          paint: {
            'text-color': colors.labelInk,
            'text-halo-color': colors.labelHalo,
            'text-halo-width': 1.3,
          },
        },
        {
          id: 'subdistricts-label',
          type: 'symbol',
          source: 'indo-labels',
          'source-layer': 'subdistricts_labels',
          minzoom: 8.5,
          layout: {
            visibility: 'none',
            'symbol-placement': 'point',
            'symbol-sort-key': ['*', -1, ['get', 'area']],
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Medium'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 8.5, 8.5, 11.5, 11.5],
            'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
            'text-radial-offset': 0.35,
            'text-padding': 2,
            'text-allow-overlap': false,
            'text-max-width': 9,
          },
          paint: {
            'text-color': colors.labelInk,
            'text-halo-color': colors.labelHalo,
            'text-halo-width': 1.3,
          },
        },
        {
          id: 'villages-label',
          type: 'symbol',
          source: 'indo-labels',
          'source-layer': 'villages_labels',
          minzoom: 10.5,
          layout: {
            visibility: 'none',
            'symbol-placement': 'point',
            'symbol-sort-key': ['*', -1, ['get', 'area']],
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 10.5, 8.5, 13.5, 11.5],
            'text-variable-anchor': ['center', 'top', 'bottom', 'left', 'right'],
            'text-radial-offset': 0.35,
            'text-padding': 2,
            'text-allow-overlap': false,
            'text-max-width': 9,
          },
          paint: {
            'text-color': colors.labelInk,
            'text-halo-color': colors.labelHalo,
            'text-halo-width': 1.2,
          },
        },
      ],
    };
  }

  function applyMapTheme() {
    const map = state.map;
    if (!map || !map.isStyleLoaded()) return;
    const c = readThemeColors();

    map.setPaintProperty('bg-ocean', 'background-color', c.ocean);
    map.setPaintProperty('base-earth', 'fill-color', c.land);
    map.setPaintProperty('base-water', 'fill-color', c.inlandWater);
    map.setPaintProperty('base-boundaries', 'line-color', c.intlBorder);
    map.setPaintProperty('base-places-country', 'text-color', c.placeText);
    map.setPaintProperty('base-places-country', 'text-halo-color', c.placeHalo);
    map.setPaintProperty('base-places-locality', 'text-color', c.placeText);
    map.setPaintProperty('base-places-locality', 'text-halo-color', c.placeHalo);

    map.setPaintProperty('provinces-fill', 'fill-color', [
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      c.provFillSelected,
      ['boolean', ['feature-state', 'hover'], false],
      c.provFillHover,
      c.provFill,
    ]);
    map.setPaintProperty('provinces-line', 'line-color', [
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      c.selectedLine,
      c.provLine,
    ]);
    map.setPaintProperty('provinces-label', 'text-color', c.labelInk);
    map.setPaintProperty('provinces-label', 'text-halo-color', c.labelHalo);
    map.setPaintProperty('provinces-context-label', 'text-color', c.placeText);
    map.setPaintProperty('provinces-context-label', 'text-halo-color', c.placeHalo);

    map.setPaintProperty('districts-fill', 'fill-color', [
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      c.distFillSelected,
      ['boolean', ['feature-state', 'hover'], false],
      c.distFillHover,
      c.distFill,
    ]);
    map.setPaintProperty('districts-line', 'line-color', [
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      c.selectedLine,
      c.distLine,
    ]);
    map.setPaintProperty('provinces-context-line', 'line-color', c.distContextLine);
    map.setPaintProperty('districts-label', 'text-color', c.labelInk);
    map.setPaintProperty('districts-label', 'text-halo-color', c.labelHalo);

    map.setPaintProperty('subdistricts-fill', 'fill-color', [
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      c.subFillSelected,
      ['boolean', ['feature-state', 'hover'], false],
      c.subFillHover,
      c.subFill,
    ]);
    map.setPaintProperty('subdistricts-line', 'line-color', [
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      c.selectedLine,
      c.subLine,
    ]);
    map.setPaintProperty('districts-context-line', 'line-color', c.distContextLine);
    map.setPaintProperty('subdistricts-label', 'text-color', c.labelInk);
    map.setPaintProperty('subdistricts-label', 'text-halo-color', c.labelHalo);

    map.setPaintProperty('villages-fill', 'fill-color', [
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      c.vilFillSelected,
      ['boolean', ['feature-state', 'hover'], false],
      c.vilFillHover,
      c.vilFill,
    ]);
    map.setPaintProperty('villages-line', 'line-color', [
      'case',
      ['boolean', ['feature-state', 'selected'], false],
      c.selectedLine,
      c.vilLine,
    ]);
    map.setPaintProperty('subdistricts-context-line', 'line-color', c.distContextLine);
    map.setPaintProperty('villages-label', 'text-color', c.labelInk);
    map.setPaintProperty('villages-label', 'text-halo-color', c.labelHalo);
  }

  function ensureDeepSearchLoaded() {
    if (state.searchLoadPromise || !state.manifest || !state.manifest.layers) {
      return state.searchLoadPromise;
    }
    const subUrl = state.manifest.layers.searchSubdistricts;
    const vilUrl = state.manifest.layers.searchVillages;
    if (!subUrl && !vilUrl) return null;

    const loadOne = (url) =>
      url ? fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null) : Promise.resolve(null);

    state.searchPending = true;
    state.searchLoadPromise = Promise.all([loadOne(subUrl), loadOne(vilUrl)]).then(([subs, vils]) => {
      if (Array.isArray(subs)) {
        subs.forEach((r) => {
          r.push(r[0].toLowerCase(), r[1].toLowerCase());
        });
        state.searchSubdistricts = subs;
      }
      if (Array.isArray(vils)) {
        vils.forEach((r) => {
          r.push(r[0].toLowerCase(), r[1].toLowerCase());
        });
        state.searchVillages = vils;
      }
      state.searchPending = false;
      if (state.searchActive) {
        renderSearchResults(searchInput.value);
      }
    });
    return state.searchLoadPromise;
  }

  function resolvePendingJump() {
    const pending = state.pendingJump;
    const map = state.map;
    if (!pending || !map || state.activeLayer !== pending.layer) return;

    const targetLayer = `${pending.layer}-fill`;
    if (!map.getLayer(targetLayer)) return;
    const feats = map.queryRenderedFeatures({ layers: [targetLayer] });
    const match = feats.find((f) => f.properties && f.properties[pending.codeKey] === pending.code);
    if (!match) return;

    const fid = match.id != null ? Number(match.id) : Number(match.properties && match.properties.fid);
    state.pendingJump = null;
    if (Number.isFinite(fid)) {
      clearSelectionState();
      state.selected = { layer: pending.layer, fid };
      map.setFeatureState(
        { source: LAYER_SOURCE_NAME[pending.layer] || 'indo', sourceLayer: pending.layer, id: fid },
        { selected: true },
      );
      renderSelectedInspector(pending.layer, { fid, props: match.properties || pending.fallbackProps });
    }
  }

  function selectSearchMatch(m) {
    if (!m) return;
    searchInput.value = m.title;
    closeSearchResults();
    if (m.layer === 'provinces' || m.layer === 'districts') {
      state.pendingJump = null;
      selectFeature(m.layer, m.fid, true);
      return;
    }

    if (state.activeLayer !== m.layer) {
      setActiveLayer(m.layer, true);
    }
    clearSelectionState();
    state.pendingJump = {
      layer: m.layer,
      codeKey: m.layer === 'subdistricts' ? 'KDCPUM' : 'KDEPUM',
      code: m.code,
      fallbackProps: m.fallbackProps,
    };
    renderSelectedInspector(m.layer, { fid: null, props: m.fallbackProps });

    const b = m.bbox;
    if (state.map && Array.isArray(b) && b.length === 4) {
      const minTargetZoom = (LAYER_MIN_ZOOM[m.layer] || 8) + 0.5;
      state.map.once('moveend', () => {
        if (state.map && state.map.getZoom() < minTargetZoom) {
          state.map.easeTo({ zoom: minTargetZoom, duration: 250 });
        }
      });
      state.map.fitBounds(
        [
          [b[0], b[1]],
          [b[2], b[3]],
        ],
        {
          padding: 48,
          duration: 450,
          maxZoom: m.layer === 'subdistricts' ? 11.5 : 13.5,
        },
      );
    }
  }

  function closeSearchResults() {
    state.searchMatches = [];
    state.searchIndex = -1;
    state.searchActive = false;
    if (searchList) {
      searchInput.setAttribute('aria-expanded', 'false');
      searchInput.removeAttribute('aria-activedescendant');
      searchList.hidden = true;
      searchList.replaceChildren();
      searchStatus.classList.add('sr-only');
      searchStatus.textContent = '';
    }
  }

  function renderSearchResults(query) {
    if (!searchList) return;
    closeSearchResults();
    const q = query.trim().toLowerCase();
    if (!q) return;
    state.searchActive = true;
    if (!state.catalog) return;

    ensureDeepSearchLoaded();

    const matches = [];
    const maxTotal = 10;
    for (const p of state.catalog.provinces) {
      if (p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q)) {
        matches.push({ layer: 'provinces', fid: p.fid, title: p.name, meta: `Prov · ${p.code}` });
      }
    }
    for (const d of state.catalog.districts) {
      if (
        d.name.toLowerCase().includes(q) ||
        d.code.toLowerCase().includes(q) ||
        d.prov.toLowerCase().includes(q)
      ) {
        matches.push({
          layer: 'districts',
          fid: d.fid,
          title: `${d.name} (${d.prov})`,
          meta: `District · ${d.code}`,
        });
      }
    }

    if (q.length >= 2 && state.searchSubdistricts && matches.length < maxTotal) {
      const prefixSubs = [];
      const otherSubs = [];
      for (const r of state.searchSubdistricts) {
        const nameLower = r[5];
        const codeLower = r[6];
        if (nameLower.startsWith(q) || codeLower.startsWith(q)) {
          prefixSubs.push(r);
        } else if (nameLower.includes(q) || codeLower.includes(q)) {
          otherSubs.push(r);
        }
        if (prefixSubs.length >= maxTotal) break;
      }
      for (const r of prefixSubs.concat(otherSubs)) {
        if (matches.length >= maxTotal) break;
        const kdpkab = r[1].split('.').slice(0, 2).join('.');
        matches.push({
          layer: 'subdistricts',
          code: r[1],
          bbox: r[4],
          title: `${r[0]} (${r[2]})`,
          meta: `Subdistrict · ${r[1]}`,
          fallbackProps: {
            WADMKC: r[0],
            KDCPUM: r[1],
            WADMKK: r[2],
            KDPPUM: r[3],
            KDPKAB: kdpkab,
          },
        });
      }
    }

    if (q.length >= 2 && state.searchVillages && matches.length < maxTotal) {
      const prefixVils = [];
      const otherVils = [];
      for (const r of state.searchVillages) {
        const nameLower = r[6];
        const codeLower = r[7];
        if (nameLower.startsWith(q) || codeLower.startsWith(q)) {
          prefixVils.push(r);
        } else if (nameLower.includes(q) || codeLower.includes(q)) {
          otherVils.push(r);
        }
        if (prefixVils.length >= maxTotal) break;
      }
      for (const r of prefixVils.concat(otherVils)) {
        if (matches.length >= maxTotal) break;
        const kdcpum = r[1].split('.').slice(0, 3).join('.');
        matches.push({
          layer: 'villages',
          code: r[1],
          bbox: r[5],
          title: `${r[0]} (${r[2]}, ${r[3]})`,
          meta: `Village · ${r[1]}`,
          fallbackProps: {
            WADMKD: r[0],
            KDEPUM: r[1],
            WADMKC: r[2],
            WADMKK: r[3],
            KDPKAB: r[4],
            KDCPUM: kdcpum,
          },
        });
      }
    }

    state.searchMatches = matches.slice(0, maxTotal);
    const count = state.searchMatches.length;
    searchStatus.classList.toggle('sr-only', count > 0);
    if (!count) {
      searchStatus.textContent = state.searchPending && q.length >= 2
        ? 'Searching administrative regions...'
        : 'No matching administrative regions.';
      return;
    }
    state.searchIndex = 0;

    state.searchMatches.forEach((m, idx) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'presentation');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.id = `region-option-${idx}`;
      btn.className = 'map-search-opt';
      btn.setAttribute('role', 'option');

      const titleSpan = document.createElement('span');
      titleSpan.textContent = m.title;
      const metaSpan = document.createElement('span');
      metaSpan.className = 'map-search-meta';
      metaSpan.textContent = m.meta;

      btn.appendChild(titleSpan);
      btn.appendChild(metaSpan);
      btn.addEventListener('click', () => selectSearchMatch(m));
      li.appendChild(btn);
      searchList.appendChild(li);
    });
    searchList.hidden = false;
    searchInput.setAttribute('aria-expanded', 'true');
    updateSearchHighlight();
    searchStatus.textContent = count === 1 ? '1 result shown.' : `${count} results shown.`;
  }

  function updateSearchHighlight() {
    if (!searchList) return;
    const opts = searchList.querySelectorAll('.map-search-opt');
    opts.forEach((opt, idx) => {
      opt.setAttribute('aria-selected', String(idx === state.searchIndex));
    });
    const active = opts[state.searchIndex];
    searchInput.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  }

  function formatHoverTag(layer, props) {
    if (layer === 'provinces') {
      return `${props.WADMPR || ''} · KDPPUM ${props.KDPPUM || ''}`;
    }
    if (layer === 'districts') {
      return `${props.WADMKK || ''}, ${props.WADMPR || ''} · ${props.KDPKAB || ''}`;
    }
    if (layer === 'subdistricts') {
      return `${props.WADMKC || ''}, ${props.WADMKK || ''} · ${props.KDCPUM || ''}`;
    }
    return `${props.WADMKD || ''}, ${props.WADMKC || ''} · ${props.KDEPUM || ''}`;
  }

  function wireMapEvents(map) {
    map.on('load', () => {
      hideMapStatus();
      updateLayerVisibility();
      updateZoomHint();
    });

    map.on('zoom', updateZoomHint);
    map.on('idle', resolvePendingJump);

    map.on('error', (ev) => {
      if (ev && ev.error && !map.loaded()) {
        showMapStatus('Vector tiles could not load. Check network access or R2 availability.');
      }
    });

    map.on('mousemove', (ev) => {
      const sourceLayer = state.activeLayer;
      const targetLayer = `${sourceLayer}-fill`;
      const sourceName = LAYER_SOURCE_NAME[sourceLayer] || 'indo';
      if (!map.getLayer(targetLayer)) return;

      const hits = map.queryRenderedFeatures(ev.point, { layers: [targetLayer] });
      if (!hits.length) {
        clearHover();
        return;
      }

      const feat = hits[0];
      const fid = feat.id != null ? Number(feat.id) : Number(feat.properties && feat.properties.fid);
      if (!Number.isFinite(fid)) {
        clearHover();
        return;
      }

      if (state.hoveredId !== fid || state.hoveredLayer !== sourceLayer) {
        clearHover();
        state.hoveredId = fid;
        state.hoveredLayer = sourceLayer;
        map.setFeatureState({ source: sourceName, sourceLayer, id: fid }, { hover: true });
      }

      map.getCanvas().style.cursor = 'pointer';
      if (hoverTagEl) {
        hoverTagEl.textContent = formatHoverTag(sourceLayer, feat.properties || {});
        hoverTagEl.hidden = false;
      }
    });

    ['provinces-fill', 'districts-fill', 'subdistricts-fill', 'villages-fill'].forEach((id) => {
      map.on('mouseleave', id, clearHover);
    });

    map.on('click', (ev) => {
      const layer = state.activeLayer;
      const targetLayer = `${layer}-fill`;
      if (!map.getLayer(targetLayer)) return;
      const hits = map.queryRenderedFeatures(ev.point, { layers: [targetLayer] });
      if (!hits.length) return;
      const feat = hits[0];
      const fid = feat.id != null ? Number(feat.id) : Number(feat.properties && feat.properties.fid);
      if (!Number.isFinite(fid)) return;
      const itemOverride =
        layer === 'subdistricts' || layer === 'villages'
          ? { fid, props: feat.properties || {} }
          : undefined;
      selectFeature(layer, fid, false, itemOverride);
    });
  }

  function wireControls() {
    layerButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextLayer = btn.dataset.layer;
        if (nextLayer && nextLayer !== state.activeLayer) {
          setActiveLayer(nextLayer, false);
        }
      });
    });

    if (resetViewBtn) {
      resetViewBtn.addEventListener('click', () => {
        if (state.map) {
          state.map.fitBounds(INDONESIA_BOUNDS, { padding: 24, duration: 450 });
        }
      });
    }

    if (clearSelBtn) {
      clearSelBtn.addEventListener('click', () => {
        clearSelectionState();
        clearHover();
        if (searchInput) searchInput.value = '';
        closeSearchResults();
        renderDefaultInspector();
      });
    }

    if (searchInput) {
      searchInput.addEventListener('focus', ensureDeepSearchLoaded);
      searchInput.addEventListener('input', () => {
        renderSearchResults(searchInput.value);
      });
      searchInput.addEventListener('blur', (ev) => {
        if (ev.relatedTarget && !searchList.contains(ev.relatedTarget)) closeSearchResults();
      });
      searchList.addEventListener('mousedown', (ev) => {
        if (ev.target.closest('.map-search-opt')) ev.preventDefault();
      });

      searchInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && state.searchActive) {
          ev.preventDefault();
          closeSearchResults();
          return;
        }
        if (!state.searchMatches.length) return;
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          state.searchIndex = (state.searchIndex + 1) % state.searchMatches.length;
          updateSearchHighlight();
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          state.searchIndex =
            (state.searchIndex - 1 + state.searchMatches.length) % state.searchMatches.length;
          updateSearchHighlight();
        } else if (ev.key === 'Enter' && state.searchIndex >= 0) {
          ev.preventDefault();
          selectSearchMatch(state.searchMatches[state.searchIndex]);
        }
      });

      document.addEventListener('click', (ev) => {
        if (ev.target !== searchInput && searchList && !searchList.contains(ev.target)) {
          closeSearchResults();
        }
      });
    }

    window.addEventListener('dmxsan:themechange', applyMapTheme);
  }

  async function init() {
    wireControls();

    try {
      const [catRes, manRes] = await Promise.all([
        fetch('./catalog.min.json'),
        fetch('./manifest.json'),
      ]);
      if (!catRes.ok || !manRes.ok) {
        throw new Error('Failed to load boundary metadata.');
      }
      state.catalog = await catRes.json();
      state.manifest = await manRes.json();
      renderDefaultInspector();
      if (state.searchActive) renderSearchResults(searchInput.value);
    } catch {
      showMapStatus('Could not load boundary metadata. Refresh to retry.');
      return;
    }

    if (typeof maplibregl === 'undefined' || typeof pmtiles === 'undefined') {
      showMapStatus('Map libraries failed to initialize.');
      return;
    }

    maplibregl.setWorkerUrl('../assets/vendor/maplibre-gl-csp-worker.js');
    const protocol = new pmtiles.Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);

    try {
      const map = new maplibregl.Map({
        container: 'map-canvas',
        style: buildStyle(state.manifest, state.catalog, readThemeColors()),
        bounds: INDONESIA_BOUNDS,
        fitBoundsOptions: { padding: 24 },
        minZoom: 2,
        maxZoom: 12,
        attributionControl: false,
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      state.map = map;
      wireMapEvents(map);
    } catch {
      showMapStatus('WebGL is unavailable in this browser. Direct links remain available below.');
    }
  }

  init();
})();
