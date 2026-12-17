(() => {
  const JAMBI_BOUNDS = [
    [101.130557, -2.770058],
    [104.500829, -0.730431],
  ];
  const IMAGE_COORDS = [
    [101.130557, -0.730431],
    [104.500829, -0.730431],
    [104.500829, -2.770058],
    [101.130557, -2.770058],
  ];
  const DEFAULT_CENTER = [102.82, -1.75];
  const DEFAULT_ZOOM = 7.4;

  const COLORS = {
    unanimous: 'rgb(211, 66, 78)',
    majority: 'rgb(230, 128, 53)',
    single: 'rgb(171, 150, 96)',
    radd: 'rgb(153, 108, 203)',
    hansen: 'rgb(40, 139, 124)',
    jrc: 'rgb(66, 127, 175)',
  };

  const LAYERS = {
    consensus: {
      title: 'Consensus (4 groups)',
      file: './data/consensus.png?v=symbology',
      legend: [
        { color: COLORS.unanimous, label: 'Unanimous 3-of-3 (14,698 ha)' },
        { color: COLORS.majority, label: '2-of-3 Majority (42,382 ha)' },
        { color: COLORS.single, label: 'Single-product only (77,586 ha)' },
        { color: COLORS.jrc, label: 'JRC degradation-only (112,113 ha)' },
      ],
    },
    strata: {
      title: '2019 Land Cover Baseline',
      file: './data/strata.png',
      legend: [
        { color: 'rgb(45, 118, 76)', label: 'Lowland forest (1,062,493 ha)' },
        { color: 'rgb(32, 138, 128)', label: 'Peat swamp forest (163,856 ha)' },
      ],
    },
    radd: {
      title: 'WRI RADD (10m Sentinel-1)',
      file: './data/radd.png?v=symbology',
      legend: [
        { color: COLORS.radd, label: 'RADD alerts 2020-2024 (92,766 ha)' },
      ],
    },
    hansen: {
      title: 'Hansen GFC (30m Landsat)',
      file: './data/hansen.png?v=symbology',
      legend: [
        { color: COLORS.hansen, label: 'Hansen loss 2020-2024 (79,317 ha)' },
      ],
    },
    jrc: {
      title: 'JRC TMF Deforestation',
      file: './data/jrc.png?v=symbology',
      legend: [
        { color: COLORS.jrc, label: 'JRC deforestation 2020-2024 (34,362 ha)' },
      ],
    },
    jrc_deg: {
      title: 'JRC TMF Degradation',
      file: './data/jrc_deg.png?v=symbology',
      legend: [
        { color: COLORS.jrc, label: 'JRC degradation 2020-2024 (167,453 ha)' },
      ],
    },
  };

  const mapCanvasEl = document.getElementById('map-canvas');
  const mapStatus = document.getElementById('map-status');
  const resetViewBtn = document.getElementById('reset-view-btn');
  const layerButtons = [...document.querySelectorAll('[data-layer]')];
  const basemapButtons = [...document.querySelectorAll('[data-basemap]')];
  const opacityInput = document.getElementById('overlay-opacity');
  const opacityValEl = document.getElementById('overlay-opacity-val');
  const legendTitle = document.getElementById('legend-title');
  const legendList = document.getElementById('legend-list');

  const kpiWrap = document.getElementById('fl-kpis');
  const annualChartWrap = document.getElementById('fl-annual-chart');
  const annualReadoutEl = document.getElementById('fl-annual-readout');
  const agreementBarsWrap = document.getElementById('fl-agreement-bars');
  const strataCardsWrap = document.getElementById('fl-strata-cards');
  const mmuNoteEl = document.getElementById('fl-mmu-note');

  if (!mapCanvasEl) return;

  const VECTOR_BASE_LAYERS = ['base-earth', 'base-water', 'base-water-lines', 'base-roads'];

  const state = {
    map: null,
    activeLayer: 'consensus',
    basemap: 'vector',
    opacity: 0.92,
    opacityTouched: false,
    summary: null,
  };

  function cssVar(name, fallback) {
    const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return val || fallback;
  }

  function isDarkTheme() {
    return document.documentElement.dataset.theme === 'dark';
  }

  function fmtHa(val) {
    return `${Math.round(val).toLocaleString('en-US')} ha`;
  }

  function getBasemapPalette(dark) {
    if (dark) {
      return {
        canvas: 'rgb(10, 14, 13)',
        earth: 'rgb(15, 21, 18)',
        water: 'rgb(14, 28, 34)',
        boundary: 'rgba(180, 195, 186, 0.38)',
        roadMajor: 'rgba(62, 76, 68, 0.72)',
        placeLabel: 'rgba(198, 208, 202, 0.85)',
        halo: 'rgb(15, 21, 18)',
      };
    }
    return {
      canvas: 'rgb(225, 233, 236)',
      earth: 'rgb(242, 244, 239)',
      water: 'rgb(206, 224, 232)',
      boundary: 'rgba(40, 52, 56, 0.34)',
      roadMajor: 'rgba(130, 140, 136, 0.42)',
      placeLabel: 'rgba(46, 54, 58, 0.88)',
      halo: 'rgb(242, 244, 239)',
    };
  }

  function buildMapStyle() {
    const p = getBasemapPalette(isDarkTheme());
    const sources = {
      basemap: {
        type: 'vector',
        url: 'pmtiles://https://layers.dmxsan.dev/basemaps/jambi-v1.pmtiles',
        maxzoom: 13,
        attribution: 'OpenStreetMap, Protomaps',
      },
      satellite: {
        type: 'raster',
        tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
        tileSize: 256,
        maxzoom: 17,
        attribution: 'Esri, Maxar, Earthstar Geographics',
      },
    };
    const rasterLayers = [];
    Object.entries(LAYERS).forEach(([id, cfg]) => {
      sources[`src-${id}`] = {
        type: 'image',
        url: cfg.file,
        coordinates: IMAGE_COORDS,
      };
      rasterLayers.push({
        id: `lyr-${id}`,
        type: 'raster',
        source: `src-${id}`,
        layout: {
          visibility: id === state.activeLayer ? 'visible' : 'none',
        },
        paint: {
          'raster-resampling': 'nearest',
          'raster-opacity': state.opacity,
        },
      });
    });

    return {
      version: 8,
      glyphs: 'https://layers.dmxsan.dev/glyphs/{fontstack}/{range}.pbf',
      sources,
      layers: [
        {
          id: 'bg-canvas',
          type: 'background',
          paint: { 'background-color': p.canvas },
        },
        {
          id: 'base-satellite',
          type: 'raster',
          source: 'satellite',
          layout: { visibility: 'none' },
          paint: { 'raster-opacity': 1 },
        },
        {
          id: 'base-earth',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'earth',
          paint: { 'fill-color': p.earth },
        },
        {
          id: 'base-water',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'water',
          filter: ['==', ['geometry-type'], 'Polygon'],
          paint: { 'fill-color': p.water },
        },
        {
          id: 'base-water-lines',
          type: 'line',
          source: 'basemap',
          'source-layer': 'water',
          filter: ['==', ['geometry-type'], 'LineString'],
          paint: {
            'line-color': p.water,
            'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.8, 11, 2.2],
          },
        },
        {
          id: 'base-roads',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          filter: ['in', ['get', 'kind'], ['literal', ['highway', 'major_road']]],
          paint: {
            'line-color': p.roadMajor,
            'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.7, 12, 1.8],
          },
        },
        ...rasterLayers,
        {
          id: 'base-boundaries',
          type: 'line',
          source: 'basemap',
          'source-layer': 'boundaries',
          filter: ['in', ['get', 'kind'], ['literal', ['region', 'county']]],
          paint: {
            'line-color': p.boundary,
            'line-width': 1.1,
            'line-dasharray': [4, 3],
          },
        },
        {
          id: 'base-places',
          type: 'symbol',
          source: 'basemap',
          'source-layer': 'places',
          minzoom: 7,
          layout: {
            'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 7, 10, 11, 12],
            'text-optional': true,
          },
          paint: {
            'text-color': p.placeLabel,
            'text-halo-color': p.halo,
            'text-halo-width': 1.8,
          },
        },
      ],
    };
  }

  function applyThemeToMap() {
    const map = state.map;
    if (!map || !map.isStyleLoaded()) return;
    const p = getBasemapPalette(isDarkTheme());
    map.setPaintProperty('bg-canvas', 'background-color', p.canvas);
    map.setPaintProperty('base-earth', 'fill-color', p.earth);
    map.setPaintProperty('base-water', 'fill-color', p.water);
    map.setPaintProperty('base-water-lines', 'line-color', p.water);
    map.setPaintProperty('base-roads', 'line-color', p.roadMajor);
    if (state.basemap === 'satellite') {
      map.setPaintProperty('base-boundaries', 'line-color', 'rgba(255, 255, 255, 0.55)');
      map.setPaintProperty('base-places', 'text-color', 'rgba(245, 246, 242, 0.95)');
      map.setPaintProperty('base-places', 'text-halo-color', 'rgb(10, 14, 13)');
    } else {
      map.setPaintProperty('base-boundaries', 'line-color', p.boundary);
      map.setPaintProperty('base-places', 'text-color', p.placeLabel);
      map.setPaintProperty('base-places', 'text-halo-color', p.halo);
    }
  }

  function setOverlayOpacity(val) {
    state.opacity = val;
    if (opacityInput) opacityInput.value = String(Math.round(val * 100));
    if (opacityValEl) opacityValEl.textContent = `${Math.round(val * 100)}%`;
    const map = state.map;
    if (map && map.isStyleLoaded()) {
      Object.keys(LAYERS).forEach((id) => {
        if (map.getLayer(`lyr-${id}`)) {
          map.setPaintProperty(`lyr-${id}`, 'raster-opacity', val);
        }
      });
    }
  }

  function selectBasemap(mode) {
    if (mode !== 'vector' && mode !== 'satellite') return;
    state.basemap = mode;
    basemapButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-basemap') === mode ? 'true' : 'false');
    });
    if (!state.opacityTouched) {
      setOverlayOpacity(mode === 'satellite' ? 0.75 : 0.92);
    }
    const map = state.map;
    if (!map || !map.isStyleLoaded()) return;
    const isSat = mode === 'satellite';
    if (map.getLayer('base-satellite')) {
      map.setLayoutProperty('base-satellite', 'visibility', isSat ? 'visible' : 'none');
    }
    VECTOR_BASE_LAYERS.forEach((id) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', isSat ? 'none' : 'visible');
      }
    });
    applyThemeToMap();
  }

  function renderLegend() {
    const cfg = LAYERS[state.activeLayer];
    if (!cfg || !legendList || !legendTitle) return;
    legendTitle.textContent = cfg.title;
    const nodes = cfg.legend.map((item) => {
      const li = document.createElement('li');
      const sw = document.createElement('span');
      sw.className = 'leg-sw';
      sw.style.background = item.color;
      const txt = document.createElement('span');
      txt.textContent = item.label;
      li.appendChild(sw);
      li.appendChild(txt);
      return li;
    });
    legendList.replaceChildren(...nodes);
  }

  function selectLayer(layerId) {
    if (!LAYERS[layerId]) return;
    state.activeLayer = layerId;
    layerButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-layer') === layerId ? 'true' : 'false');
    });
    renderLegend();
    const map = state.map;
    if (map && map.isStyleLoaded()) {
      Object.keys(LAYERS).forEach((id) => {
        if (map.getLayer(`lyr-${id}`)) {
          map.setLayoutProperty(`lyr-${id}`, 'visibility', id === layerId ? 'visible' : 'none');
        }
      });
    }
  }

  function setReadout(el, color, label, valueText, fallbackText) {
    if (!el) return;
    if (!label) {
      el.textContent = fallbackText;
      return;
    }
    const swatch = document.createElement('span');
    swatch.className = 'fl-readout-swatch';
    swatch.style.background = color;
    const lbl = document.createElement('span');
    lbl.textContent = `${label}:`;
    const val = document.createElement('span');
    val.className = 'fl-readout-val';
    val.textContent = valueText;
    el.replaceChildren(swatch, lbl, val);
  }

  function renderAnnualChart(rows) {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    const width = annualChartWrap.clientWidth;
    svg.setAttribute('viewBox', `0 0 ${width} 120`);
    svg.setAttribute('class', 'fl-chart-svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Annual mapped forest loss 2020 to 2024');

    const maxVal = 30000;
    const baseY = 98;
    const chartH = 78;
    [0, 15000, 30000].forEach((tick) => {
      const y = baseY - (tick / maxVal) * chartH;
      const ln = document.createElementNS(svgNS, 'line');
      ln.setAttribute('x1', '32');
      ln.setAttribute('x2', String(width - 4));
      ln.setAttribute('y1', y.toFixed(1));
      ln.setAttribute('y2', y.toFixed(1));
      ln.setAttribute('stroke', 'var(--line)');
      ln.setAttribute('stroke-width', '1');
      svg.appendChild(ln);

      const lbl = document.createElementNS(svgNS, 'text');
      lbl.setAttribute('x', '28');
      lbl.setAttribute('y', (y + 3).toFixed(1));
      lbl.setAttribute('text-anchor', 'end');
      lbl.setAttribute('fill', 'var(--muted)');
      lbl.setAttribute('font-size', '11');
      lbl.setAttribute('font-family', 'var(--font-mono)');
      lbl.textContent = tick === 0 ? '0' : `${tick / 1000}k`;
      svg.appendChild(lbl);
    });

    const clearHover = () => {
      svg.classList.remove('is-hovering');
      svg.querySelectorAll('rect.is-active').forEach((el) => el.classList.remove('is-active'));
      setReadout(annualReadoutEl, null, null, null, 'Hover a bar to inspect');
    };

    const groupWidth = (width - 36) / rows.length;
    const step = groupWidth * 0.22;
    const barWidth = step * 0.84;
    rows.forEach((row, idx) => {
      const center = 32 + (idx + 0.5) * groupWidth;
      const bars = [
        { name: 'WRI RADD', v: row.wri_radd_ha, c: COLORS.radd, x: 0 },
        { name: 'Hansen GFC', v: row.hansen_gfc_ha, c: COLORS.hansen, x: 1 },
        { name: 'JRC TMF mapped loss', v: row.jrc_tmf_ha, c: COLORS.jrc, x: 2 },
      ];
      bars.forEach((b) => {
        const h = (b.v / maxVal) * chartH;
        const r = document.createElementNS(svgNS, 'rect');
        r.setAttribute('class', 'fl-bar');
        r.setAttribute('x', String(center + (b.x - 1) * step - barWidth / 2));
        r.setAttribute('y', (baseY - h).toFixed(1));
        r.setAttribute('width', String(barWidth));
        r.setAttribute('height', h.toFixed(1));
        r.setAttribute('rx', '1.5');
        r.setAttribute('fill', b.c);
        r.setAttribute('tabindex', '0');
        r.setAttribute('role', 'button');
        r.setAttribute('aria-label', `${row.year} ${b.name}: ${fmtHa(b.v)}`);
        const activate = () => {
          svg.classList.add('is-hovering');
          svg.querySelectorAll('rect.is-active').forEach((el) => el.classList.remove('is-active'));
          r.classList.add('is-active');
          setReadout(annualReadoutEl, b.c, `${row.year} ${b.name}`, fmtHa(b.v), 'Hover a bar to inspect');
        };
        r.addEventListener('pointerenter', activate);
        r.addEventListener('focus', activate);
        r.addEventListener('blur', clearHover);
        svg.appendChild(r);
      });
      const yr = document.createElementNS(svgNS, 'text');
      yr.setAttribute('x', String(center));
      yr.setAttribute('y', String(baseY + 16));
      yr.setAttribute('text-anchor', 'middle');
      yr.setAttribute('fill', 'var(--muted)');
      yr.setAttribute('font-size', '11');
      yr.setAttribute('font-family', 'var(--font-mono)');
      yr.textContent = String(row.year);
      svg.appendChild(yr);
    });

    svg.addEventListener('pointerleave', clearHover);
    clearHover();
    annualChartWrap.replaceChildren(svg);
  }

  function renderSidebar(summary) {
    if (!summary) return;
    const single = summary.single_product_loss || {};
    const kpis = [
      { lbl: 'WRI RADD', val: fmtHa((single.wri_radd && single.wri_radd.area_ha) || 0), color: COLORS.radd },
      { lbl: 'Hansen GFC', val: fmtHa((single.hansen_gfc && single.hansen_gfc.area_ha) || 0), color: COLORS.hansen },
      { lbl: 'JRC TMF', val: fmtHa((single.jrc_tmf && single.jrc_tmf.area_ha) || 0), color: COLORS.jrc },
    ];
    if (kpiWrap) {
      kpiWrap.replaceChildren(
        ...kpis.map((k) => {
          const box = document.createElement('div');
          box.className = 'fl-kpi';
          const lbl = document.createElement('span');
          lbl.className = 'fl-kpi-lbl';
          lbl.textContent = k.lbl;
          const val = document.createElement('strong');
          val.className = 'fl-kpi-val';
          val.style.color = k.color;
          val.textContent = k.val;
          box.appendChild(lbl);
          box.appendChild(val);
          return box;
        }),
      );
    }

    if (annualChartWrap && Array.isArray(summary.annual_loss)) {
      new ResizeObserver(() => renderAnnualChart(summary.annual_loss)).observe(annualChartWrap);
    }

    if (agreementBarsWrap && Array.isArray(summary.agreement_classes)) {
      const lossClasses = summary.agreement_classes
        .filter((c) => c.code >= 1 && c.code <= 7)
        .sort((a, b) => b.area_ha - a.area_ha);
      const maxHa = lossClasses.length ? lossClasses[0].area_ha : 1;
      agreementBarsWrap.replaceChildren(
        ...lossClasses.map((c) => {
          const row = document.createElement('div');
          row.className = 'fl-bar-row';
          const lbl = document.createElement('span');
          lbl.className = 'fl-bar-lbl';
          lbl.textContent = c.label.replace(' (Hansen + JRC + RADD)', '').replace(' (Hansen + JRC)', '');
          const track = document.createElement('div');
          track.className = 'fl-bar-track';
          const fill = document.createElement('div');
          // Codes 1, 2–4 and 5–7 represent three, two and one product respectively.
          fill.style.backgroundColor = c.code === 1 ? COLORS.unanimous : c.code <= 4 ? COLORS.majority : COLORS.single;
          fill.className = 'fl-bar-fill';
          fill.style.width = `${((c.area_ha / maxHa) * 100).toFixed(1)}%`;
          track.appendChild(fill);
          const val = document.createElement('span');
          val.className = 'fl-bar-val';
          val.textContent = fmtHa(c.area_ha);
          row.appendChild(lbl);
          row.appendChild(track);
          row.appendChild(val);
          return row;
        }),
      );
    }

    if (strataCardsWrap && Array.isArray(summary.strata)) {
      strataCardsWrap.replaceChildren(
        ...summary.strata.map((s) => {
          const card = document.createElement('div');
          card.className = 'fl-strata-card';
          const title = document.createElement('strong');
          title.textContent = s.stratum === 'lowland_forest' ? 'Lowland Forest' : 'Peat Swamp Forest';
          const dom = document.createElement('span');
          dom.textContent = `Domain: ${fmtHa(s.domain_area_ha)}`;
          const maj = document.createElement('span');
          const majPct = ((s.majority_2of3_ha / s.domain_area_ha) * 100).toFixed(1);
          maj.textContent = `Majority loss: ${majPct}%`;
          card.appendChild(title);
          card.appendChild(dom);
          card.appendChild(maj);
          return card;
        }),
      );
    }

    if (mmuNoteEl && Array.isArray(summary.mmu_sensitivity)) {
      const spreads = summary.mmu_sensitivity.map((m) => (m.spread * 100).toFixed(1));
      const minSp = Math.min(...spreads.map(Number)).toFixed(1);
      const maxSp = Math.max(...spreads.map(Number)).toFixed(1);
      mmuNoteEl.textContent = `0.5 ha MMU sensitivity spread (${minSp}% to ${maxSp}%) exceeds the 5% gate across 4/8-connectivity variants.`;
    }
  }

  async function init() {
    renderLegend();

    layerButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectLayer(btn.getAttribute('data-layer'));
      });
    });

    basemapButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectBasemap(btn.getAttribute('data-basemap'));
      });
    });

    if (opacityInput) {
      opacityInput.addEventListener('input', () => {
        state.opacityTouched = true;
        setOverlayOpacity(Number(opacityInput.value) / 100);
      });
    }

    if (resetViewBtn) {
      resetViewBtn.addEventListener('click', () => {
        if (state.map) {
          state.map.fitBounds(JAMBI_BOUNDS, { padding: 28, duration: 400 });
        }
      });
    }

    try {
      const res = await fetch('./data/summary.json');
      if (res.ok) {
        state.summary = await res.json();
        renderSidebar(state.summary);
      }
    } catch {
      // Keep page functional even if summary fails
    }

    if (typeof maplibregl === 'undefined' || typeof pmtiles === 'undefined') {
      if (mapStatus) mapStatus.textContent = 'Map libraries failed to load.';
      return;
    }

    const protocol = new pmtiles.Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
    maplibregl.setWorkerUrl('../assets/vendor/maplibre-gl-csp-worker.js');

    let map;
    try {
      map = new maplibregl.Map({
        container: mapCanvasEl,
        style: buildMapStyle(),
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        minZoom: 6,
        maxZoom: 14,
        maxBounds: [
          [99.5, -4.0],
          [106.0, 0.5],
        ],
      });
    } catch {
      if (mapStatus) mapStatus.textContent = 'WebGL is unavailable in this browser.';
      return;
    }
    state.map = map;

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    map.on('load', () => {
      if (mapStatus) mapStatus.hidden = true;
      map.fitBounds(JAMBI_BOUNDS, { padding: 28, duration: 0 });
    });

    map.on('error', (ev) => {
      if (mapStatus && !map.loaded()) {
        const msg = ev && ev.error && ev.error.message ? ev.error.message : 'Basemap or layer failed to load.';
        mapStatus.textContent = `Map error: ${msg}`;
        mapStatus.hidden = false;
      }
    });

    window.addEventListener('dmxsan:themechange', applyThemeToMap);
  }

  init();
})();
