(() => {
  const DEFAULT_CENTER = [110.367088, -7.782928];
  const DEFAULT_ZOOM = 12.2;
  const STOP_CORRIDOR_RADIUS_M = 110;

  const CORRIDOR_COLORS = {
    'Trans Jogja 1B': 'rgb(224, 91, 102)',
    'Trans Jogja 2B': 'rgb(59, 155, 217)',
    'Trans Jogja 3A': 'rgb(227, 107, 0)',
    'Trans Jogja 3B': 'rgb(245, 158, 11)',
    'Trans Jogja 4A': 'rgb(79, 148, 6)',
    'Trans Jogja 4B': 'rgb(132, 204, 22)',
    'Trans Jogja 5A': 'rgb(101, 163, 13)',
    'Trans Jogja 5B': 'rgb(147, 51, 234)',
    'Trans Jogja 6A': 'rgb(107, 66, 38)',
    'Trans Jogja 6B': 'rgb(139, 115, 85)',
    'Trans Jogja 7': 'rgb(185, 28, 28)',
    'Trans Jogja 8': 'rgb(0, 94, 165)',
    'Trans Jogja 9': 'rgb(13, 148, 136)',
    'Trans Jogja 10': 'rgb(217, 119, 6)',
    'Trans Jogja 11': 'rgb(158, 168, 20)',
    'Trans Jogja 13': 'rgb(180, 138, 30)',
    'Trans Jogja 14': 'rgb(63, 98, 18)',
    'Trans Jogja 15': 'rgb(153, 27, 27)',
    'Teman Bus K1J': 'rgb(220, 38, 38)',
    'Teman Bus K2J': 'rgb(2, 132, 199)',
    'Teman Bus K3J': 'rgb(146, 64, 14)',
  };

  const TIPOLOGI_META = {
    'Tipologi 1': { color: 'rgb(255, 21, 0)', label: 'Permanent large shelter' },
    'Tipologi 2': { color: 'rgb(255, 165, 0)', label: 'Non-permanent shelter' },
    'Tipologi 3': { color: 'rgb(234, 179, 8)', label: 'Canopied TPB' },
    'Tipologi 4': { color: 'rgb(22, 163, 74)', label: 'Portable TPB' },
    'Tipologi 5': { color: 'rgb(37, 99, 235)', label: 'Unmarked stop' },
  };

  const layerMetaEl = document.getElementById('layer-meta');
  const operatorButtons = [...document.querySelectorAll('[data-operator]')];
  const corridorChipsEl = document.getElementById('corridor-chips');
  const corridorDisclosure = document.getElementById('corridor-disclosure');
  const corridorSummary = document.getElementById('corridor-summary');
  const resetViewBtn = document.getElementById('reset-view-btn');
  const searchInput = document.getElementById('transit-search');
  const searchList = document.getElementById('transit-results');
  const searchStatus = document.getElementById('transit-search-status');
  const clearSelBtn = document.getElementById('clear-selection-btn');
  const mapCanvasEl = document.getElementById('map-canvas');
  const mapZoomHint = document.getElementById('map-zoom-hint');
  const mapHoverTag = document.getElementById('map-hover-tag');
  const mapStatus = document.getElementById('map-status');
  const typologyButtons = [...document.querySelectorAll('[data-typology]')];

  const inspTitle = document.getElementById('insp-title');
  const inspSub = document.getElementById('insp-sub');
  const inspCode = document.getElementById('insp-code');
  const inspMeta = document.getElementById('insp-meta');
  const inspFacilities = document.getElementById('insp-facilities');
  const inspCorridors = document.getElementById('insp-corridors');
  const inspActions = document.getElementById('insp-actions');
  const inspPhotoWrap = document.getElementById('insp-photo-wrap');

  if (!mapCanvasEl) return;

  const state = {
    map: null,
    routesData: null,
    stopsData: null,
    operatorFilter: 'all',
    corridorFilter: '',
    typologyFilter: 'all',
    selectedType: null,
    selectedStopId: null,
    selectedCorridorName: null,
    activeStopIds: null,
    activeRouteNames: null,
    searchMatches: [],
    searchIndex: -1,
    photoObjectUrl: null,
  };

  function cssVar(name, fallback) {
    const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return val || fallback;
  }

  function isDarkTheme() {
    return document.documentElement.dataset.theme === 'dark';
  }

  function getOperatorGroup(routeName) {
    return String(routeName || '').startsWith('Teman Bus') ? 'Teman Bus' : 'Trans Jogja';
  }

  function corridorColor(name) {
    return CORRIDOR_COLORS[name] || cssVar('--muted', 'rgb(83, 91, 94)');
  }

  function setSwatchColors() {
    document.querySelectorAll('[data-tipologi-sw]').forEach((el) => {
      const key = el.getAttribute('data-tipologi-sw');
      if (TIPOLOGI_META[key]) {
        el.style.background = TIPOLOGI_META[key].color;
      }
    });
  }

  function lonLatToMeters(lon, lat) {
    const rad = Math.PI / 180;
    const x = lon * 111320 * Math.cos(lat * rad);
    const y = lat * 110574;
    return [x, y];
  }

  function pointToSegmentMeters(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function pointToRouteMeters(stopLonLat, routeGeom) {
    if (!routeGeom || !Array.isArray(routeGeom.coordinates)) return Infinity;
    const [px, py] = lonLatToMeters(stopLonLat[0], stopLonLat[1]);
    const lines = routeGeom.type === 'MultiLineString' ? routeGeom.coordinates : [routeGeom.coordinates];
    let best = Infinity;
    for (const line of lines) {
      for (let i = 0; i < line.length - 1; i += 1) {
        const [ax, ay] = lonLatToMeters(line[i][0], line[i][1]);
        const [bx, by] = lonLatToMeters(line[i + 1][0], line[i + 1][1]);
        const d = pointToSegmentMeters(px, py, ax, ay, bx, by);
        if (d < best) best = d;
      }
    }
    return best;
  }

  function fitFeaturesBounds(features, maxZoom) {
    if (!state.map || !Array.isArray(features) || features.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const visit = (pt) => {
      if (!Array.isArray(pt) || pt.length < 2) return;
      const x = Number(pt[0]);
      const y = Number(pt[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    };
    for (const f of features) {
      const g = f && f.geometry;
      if (!g) continue;
      if (g.type === 'Point') {
        visit(g.coordinates);
      } else if (g.type === 'LineString') {
        g.coordinates.forEach(visit);
      } else if (g.type === 'MultiLineString') {
        g.coordinates.forEach((line) => line.forEach(visit));
      }
    }
    if (!Number.isFinite(minX)) return;
    if (minX === maxX && minY === maxY) {
      state.map.flyTo({ center: [minX, minY], zoom: maxZoom || 16 });
      return;
    }
    state.map.fitBounds(
      [
        [minX, minY],
        [maxX, maxY],
      ],
      { padding: 40, maxZoom: maxZoom || 15, duration: 450 },
    );
  }

  function routeBounds(feature) {
    const coords = [];
    const geom = feature && feature.geometry;
    if (!geom) return null;
    const lines = geom.type === 'MultiLineString' ? geom.coordinates : [geom.coordinates];
    for (const line of lines) {
      for (const pt of line) coords.push(pt);
    }
    if (!coords.length) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of coords) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return [
      [minX, minY],
      [maxX, maxY],
    ];
  }

  function buildRouteColorExpr() {
    const expr = ['match', ['get', 'name']];
    Object.entries(CORRIDOR_COLORS).forEach(([name, color]) => {
      expr.push(name, color);
    });
    expr.push('rgb(83, 91, 94)');
    return expr;
  }

  function buildStopColorExpr() {
    const expr = ['match', ['get', 'tipologi']];
    Object.entries(TIPOLOGI_META).forEach(([tip, info]) => {
      expr.push(tip, info.color);
    });
    expr.push('rgb(83, 91, 94)');
    return expr;
  }

  function getBasemapPalette(dark) {
    if (dark) {
      return {
        canvas: 'rgb(10, 14, 13)',
        earth: 'rgb(15, 21, 18)',
        parks: 'rgb(20, 31, 24)',
        water: 'rgb(15, 29, 34)',
        buildings: 'rgba(232, 237, 232, 0.055)',
        boundary: 'rgba(160, 174, 165, 0.22)',
        roadMinor: 'rgb(27, 35, 31)',
        roadMinorCasing: 'rgb(13, 18, 16)',
        roadMajor: 'rgb(40, 52, 46)',
        roadMajorCasing: 'rgb(10, 14, 12)',
        roadHighway: 'rgb(56, 69, 61)',
        roadHighwayCasing: 'rgb(10, 14, 12)',
        rail: 'rgba(160, 174, 165, 0.45)',
        railDash: 'rgb(15, 21, 18)',
        roadLabel: 'rgba(176, 188, 180, 0.72)',
        placeLabel: 'rgba(198, 208, 202, 0.84)',
        halo: 'rgb(15, 21, 18)',
      };
    }
    return {
      canvas: 'rgb(225, 233, 236)',
      earth: 'rgb(242, 244, 239)',
      parks: 'rgb(226, 235, 222)',
      water: 'rgb(206, 224, 232)',
      buildings: 'rgba(20, 24, 26, 0.055)',
      boundary: 'rgba(83, 91, 94, 0.26)',
      roadMinor: 'rgb(255, 255, 255)',
      roadMinorCasing: 'rgba(20, 24, 26, 0.11)',
      roadMajor: 'rgb(255, 255, 255)',
      roadMajorCasing: 'rgba(20, 24, 26, 0.22)',
      roadHighway: 'rgb(249, 243, 228)',
      roadHighwayCasing: 'rgba(20, 24, 26, 0.28)',
      rail: 'rgba(83, 91, 94, 0.55)',
      railDash: 'rgb(242, 244, 239)',
      roadLabel: 'rgba(62, 70, 74, 0.8)',
      placeLabel: 'rgba(46, 54, 58, 0.86)',
      halo: 'rgb(242, 244, 239)',
    };
  }

  function buildMapStyle(routesGeoJson, stopsGeoJson) {
    const dark = isDarkTheme();
    const p = getBasemapPalette(dark);
    const bgColor = cssVar('--bg', 'rgb(245, 246, 242)');
    const inkColor = cssVar('--ink', 'rgb(20, 24, 26)');
    const nirColor = cssVar('--nir', 'rgb(158, 59, 75)');

    return {
      version: 8,
      glyphs: 'https://layers.dmxsan.dev/glyphs/{fontstack}/{range}.pbf',
      sources: {
        basemap: {
          type: 'vector',
          url: 'pmtiles://https://layers.dmxsan.dev/basemaps/diy-v1.pmtiles',
          maxzoom: 15,
          attribution: 'OpenStreetMap, Protomaps',
        },
        routes: {
          type: 'geojson',
          data: routesGeoJson,
        },
        stops: {
          type: 'geojson',
          data: stopsGeoJson,
        },
      },
      layers: [
        {
          id: 'bg-canvas',
          type: 'background',
          paint: { 'background-color': p.canvas },
        },
        {
          id: 'base-earth',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'earth',
          paint: { 'fill-color': p.earth },
        },
        {
          id: 'base-parks',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'landuse',
          filter: [
            'in',
            ['get', 'kind'],
            ['literal', ['park', 'forest', 'nature_reserve', 'garden', 'recreation_ground', 'golf_course', 'cemetery', 'wood']],
          ],
          paint: { 'fill-color': p.parks },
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
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': p.water,
            'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 2.4, 16, 4.5],
          },
        },
        {
          id: 'base-buildings',
          type: 'fill',
          source: 'basemap',
          'source-layer': 'buildings',
          minzoom: 14,
          paint: {
            'fill-color': p.buildings,
            'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 14.8, 1],
          },
        },
        {
          id: 'base-boundaries',
          type: 'line',
          source: 'basemap',
          'source-layer': 'boundaries',
          filter: ['in', ['get', 'kind'], ['literal', ['region', 'county']]],
          paint: {
            'line-color': p.boundary,
            'line-width': 1,
            'line-dasharray': [4, 3],
          },
        },
        {
          id: 'base-roads-minor-casing',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          minzoom: 12.8,
          filter: ['==', ['get', 'kind'], 'minor_road'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': p.roadMinorCasing,
            'line-width': ['interpolate', ['linear'], ['zoom'], 12.8, 1.1, 15, 3.6, 17, 7],
          },
        },
        {
          id: 'base-roads-minor',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          minzoom: 12.8,
          filter: ['==', ['get', 'kind'], 'minor_road'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': p.roadMinor,
            'line-width': ['interpolate', ['linear'], ['zoom'], 12.8, 0.6, 15, 2.4, 17, 5.4],
          },
        },
        {
          id: 'base-roads-major-casing',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          filter: ['==', ['get', 'kind'], 'major_road'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': p.roadMajorCasing,
            'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.4, 13, 3.4, 15, 6.8, 17, 11],
          },
        },
        {
          id: 'base-roads-major',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          filter: ['==', ['get', 'kind'], 'major_road'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': p.roadMajor,
            'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 13, 2.2, 15, 5.2, 17, 9],
          },
        },
        {
          id: 'base-roads-highway-casing',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          filter: ['==', ['get', 'kind'], 'highway'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': p.roadHighwayCasing,
            'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 13, 4.6, 15, 8.6, 17, 13],
          },
        },
        {
          id: 'base-roads-highway',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          filter: ['==', ['get', 'kind'], 'highway'],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': p.roadHighway,
            'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1.2, 13, 3.2, 15, 6.8, 17, 11],
          },
        },
        {
          id: 'base-rail',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          filter: ['==', ['get', 'kind'], 'rail'],
          paint: {
            'line-color': p.rail,
            'line-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 14, 2],
          },
        },
        {
          id: 'base-rail-dash',
          type: 'line',
          source: 'basemap',
          'source-layer': 'roads',
          filter: ['==', ['get', 'kind'], 'rail'],
          paint: {
            'line-color': p.railDash,
            'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 14, 1.2],
            'line-dasharray': [3, 3],
          },
        },
        {
          id: 'base-road-labels',
          type: 'symbol',
          source: 'basemap',
          'source-layer': 'roads',
          minzoom: 14,
          filter: ['all', ['in', ['get', 'kind'], ['literal', ['highway', 'major_road']]], ['has', 'name']],
          layout: {
            'symbol-placement': 'line',
            'symbol-spacing': 360,
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 14, 9.5, 16, 11],
            'text-max-angle': 30,
          },
          paint: {
            'text-color': p.roadLabel,
            'text-halo-color': p.halo,
            'text-halo-width': 1.5,
          },
        },
        {
          id: 'base-places',
          type: 'symbol',
          source: 'basemap',
          'source-layer': 'places',
          minzoom: 10,
          layout: {
            'text-field': ['coalesce', ['get', 'name:id'], ['get', 'name']],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 14, 12],
            'text-optional': true,
          },
          paint: {
            'text-color': p.placeLabel,
            'text-halo-color': p.halo,
            'text-halo-width': 1.8,
          },
        },
        {
          id: 'routes-dimmed',
          type: 'line',
          source: 'routes',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': 'rgba(110, 120, 115, 0.28)',
            'line-width': 2,
          },
          filter: ['==', ['get', 'name'], '__none__'],
        },
        {
          id: 'routes-active',
          type: 'line',
          source: 'routes',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': buildRouteColorExpr(),
            'line-width': ['interpolate', ['linear'], ['zoom'], 11, 2.2, 15, 4.5],
            'line-opacity': 0.9,
          },
        },
        {
          id: 'routes-label',
          type: 'symbol',
          source: 'routes',
          minzoom: 12.6,
          layout: {
            'symbol-placement': 'line',
            'symbol-spacing': 320,
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 10.5,
            'text-max-angle': 30,
          },
          paint: {
            'text-color': inkColor,
            'text-halo-color': bgColor,
            'text-halo-width': 2,
          },
        },
        {
          id: 'stops-circle',
          type: 'circle',
          source: 'stops',
          paint: {
            'circle-color': buildStopColorExpr(),
            'circle-radius': [
              'interpolate',
              ['linear'],
              ['zoom'],
              11, ['case', ['==', ['get', 'id'], -1], 8, 3.2],
              14.5, ['case', ['==', ['get', 'id'], -1], 8, 5.2],
              17, ['case', ['==', ['get', 'id'], -1], 8, 6.8],
            ],
            'circle-stroke-color': ['case', ['==', ['get', 'id'], -1], nirColor, bgColor],
            'circle-stroke-width': ['case', ['==', ['get', 'id'], -1], 2.5, 1.4],
          },
        },
        {
          id: 'stops-label',
          type: 'symbol',
          source: 'stops',
          minzoom: 14.8,
          layout: {
            'text-field': ['get', 'nama'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 11,
            'text-offset': [0, -1.1],
            'text-anchor': 'bottom',
            'text-optional': true,
          },
          paint: {
            'text-color': inkColor,
            'text-halo-color': bgColor,
            'text-halo-width': 2,
          },
        },
      ],
    };
  }

  function applyThemeToMap() {
    const map = state.map;
    if (!map || !map.isStyleLoaded()) return;
    const dark = isDarkTheme();
    const p = getBasemapPalette(dark);
    const bgColor = cssVar('--bg', 'rgb(245, 246, 242)');
    const inkColor = cssVar('--ink', 'rgb(20, 24, 26)');
    map.setPaintProperty('bg-canvas', 'background-color', p.canvas);
    map.setPaintProperty('base-earth', 'fill-color', p.earth);
    map.setPaintProperty('base-parks', 'fill-color', p.parks);
    map.setPaintProperty('base-water', 'fill-color', p.water);
    map.setPaintProperty('base-water-lines', 'line-color', p.water);
    map.setPaintProperty('base-buildings', 'fill-color', p.buildings);
    map.setPaintProperty('base-boundaries', 'line-color', p.boundary);
    map.setPaintProperty('base-roads-minor-casing', 'line-color', p.roadMinorCasing);
    map.setPaintProperty('base-roads-minor', 'line-color', p.roadMinor);
    map.setPaintProperty('base-roads-major-casing', 'line-color', p.roadMajorCasing);
    map.setPaintProperty('base-roads-major', 'line-color', p.roadMajor);
    map.setPaintProperty('base-roads-highway-casing', 'line-color', p.roadHighwayCasing);
    map.setPaintProperty('base-roads-highway', 'line-color', p.roadHighway);
    map.setPaintProperty('base-rail', 'line-color', p.rail);
    map.setPaintProperty('base-rail-dash', 'line-color', p.railDash);
    map.setPaintProperty('base-road-labels', 'text-color', p.roadLabel);
    map.setPaintProperty('base-road-labels', 'text-halo-color', p.halo);
    map.setPaintProperty('base-places', 'text-color', p.placeLabel);
    map.setPaintProperty('base-places', 'text-halo-color', p.halo);
    map.setPaintProperty('routes-label', 'text-color', inkColor);
    map.setPaintProperty('routes-label', 'text-halo-color', bgColor);
    map.setPaintProperty('stops-label', 'text-color', inkColor);
    map.setPaintProperty('stops-label', 'text-halo-color', bgColor);
  }

  function applyMapFilters() {
    const map = state.map;
    if (!map || !map.isStyleLoaded()) return;

    const opRoutes =
      state.operatorFilter === 'all'
        ? null
        : state.operatorFilter === 'Teman Bus'
          ? ['==', ['get', 'operator'], 'Teman Bus']
          : ['!=', ['get', 'operator'], 'Teman Bus'];

    const activeCorridor = state.corridorFilter || state.selectedCorridorName;
    if (activeCorridor) {
      const corridorOnly = ['==', ['get', 'name'], activeCorridor];
      map.setFilter('routes-active', corridorOnly);
      map.setFilter('routes-label', corridorOnly);
      map.setPaintProperty('routes-active', 'line-width', 5);
      map.setFilter(
        'routes-dimmed',
        opRoutes ? ['all', opRoutes, ['!=', ['get', 'name'], activeCorridor]] : ['!=', ['get', 'name'], activeCorridor],
      );
    } else if (state.selectedType === 'stop' && Array.isArray(state.activeRouteNames)) {
      if (state.activeRouteNames.length > 0) {
        const matchRoutes = ['in', ['get', 'name'], ['literal', state.activeRouteNames]];
        const activeFilter = opRoutes ? ['all', opRoutes, matchRoutes] : matchRoutes;
        const dimmedFilter = opRoutes ? ['all', opRoutes, ['!', matchRoutes]] : ['!', matchRoutes];
        map.setFilter('routes-active', activeFilter);
        map.setFilter('routes-label', activeFilter);
        map.setPaintProperty('routes-active', 'line-width', ['interpolate', ['linear'], ['zoom'], 11, 3.2, 15, 5.2]);
        map.setFilter('routes-dimmed', dimmedFilter);
      } else {
        map.setFilter('routes-active', ['==', ['get', 'name'], '__none__']);
        map.setFilter('routes-label', ['==', ['get', 'name'], '__none__']);
        map.setFilter('routes-dimmed', opRoutes);
      }
    } else {
      map.setFilter('routes-active', opRoutes);
      map.setFilter('routes-label', opRoutes);
      map.setPaintProperty('routes-active', 'line-width', ['interpolate', ['linear'], ['zoom'], 11, 2.2, 15, 4.5]);
      map.setFilter('routes-dimmed', ['==', ['get', 'name'], '__none__']);
    }

    const stopFilter = state.typologyFilter === 'all' ? null : ['==', ['get', 'tipologi'], state.typologyFilter];
    map.setFilter('stops-circle', stopFilter);

    const selId = state.selectedType === 'stop' && state.selectedStopId !== null ? state.selectedStopId : -1;
    const bgColor = cssVar('--bg', 'rgb(245, 246, 242)');
    const nirColor = cssVar('--nir', 'rgb(158, 59, 75)');

    if (Array.isArray(state.activeStopIds) && (activeCorridor || state.selectedType === 'stop')) {
      const onCorridor = ['in', ['get', 'id'], ['literal', state.activeStopIds]];
      map.setFilter('stops-label', stopFilter ? ['all', stopFilter, onCorridor] : onCorridor);
      map.setPaintProperty('stops-circle', 'circle-radius', [
        'interpolate',
        ['linear'],
        ['zoom'],
        11, ['case', ['==', ['get', 'id'], selId], 8, onCorridor, 3.8, 1.8],
        14.5, ['case', ['==', ['get', 'id'], selId], 8, onCorridor, 5.8, 2.2],
        17, ['case', ['==', ['get', 'id'], selId], 8, onCorridor, 7.2, 2.5],
      ]);
      map.setPaintProperty('stops-circle', 'circle-opacity', [
        'case',
        ['==', ['get', 'id'], selId],
        1,
        onCorridor,
        1,
        0.18,
      ]);
      map.setPaintProperty('stops-circle', 'circle-stroke-opacity', [
        'case',
        ['==', ['get', 'id'], selId],
        1,
        onCorridor,
        1,
        0.18,
      ]);
    } else {
      map.setFilter('stops-label', stopFilter);
      map.setPaintProperty('stops-circle', 'circle-radius', [
        'interpolate',
        ['linear'],
        ['zoom'],
        11, 3.2,
        14.5, 5.2,
        17, 6.8,
      ]);
      map.setPaintProperty('stops-circle', 'circle-opacity', 1);
      map.setPaintProperty('stops-circle', 'circle-stroke-opacity', 1);
    }

    map.setPaintProperty('stops-circle', 'circle-stroke-color', [
      'case',
      ['==', ['get', 'id'], selId],
      nirColor,
      bgColor,
    ]);
    map.setPaintProperty('stops-circle', 'circle-stroke-width', [
      'case',
      ['==', ['get', 'id'], selId],
      2.6,
      1.4,
    ]);
  }

  function updateZoomHint() {
    if (!state.map) return;
    mapZoomHint.hidden = state.map.getZoom() >= 13;
  }

  function updateMetaHeader() {
    const routes = state.routesData ? state.routesData.features : [];
    const stops = state.stopsData ? state.stopsData.features : [];
    const visibleRoutes = routes.filter(
      (f) => state.operatorFilter === 'all' || getOperatorGroup(f.properties.name) === state.operatorFilter,
    ).length;
    const visibleStops = stops.filter(
      (f) => state.typologyFilter === 'all' || f.properties.tipologi === state.typologyFilter,
    ).length;
    const parts = [
      state.corridorFilter || `${visibleRoutes} corridor${visibleRoutes === 1 ? '' : 's'}`,
      `${visibleStops} stop${visibleStops === 1 ? '' : 's'}`,
      '2023 survey',
    ];
    layerMetaEl.textContent = parts.join(' \u00b7 ');
  }

  function syncClearButton() {
    const dirty =
      Boolean(state.selectedType) ||
      Boolean(state.corridorFilter) ||
      state.typologyFilter !== 'all' ||
      state.operatorFilter !== 'all';
    clearSelBtn.hidden = !dirty;
  }

  function shortCorridorLabel(name) {
    return String(name || '')
      .replace(/^Trans Jogja\s+/i, '')
      .replace(/^Teman Bus\s+/i, '');
  }

  function syncCorridorChips() {
    if (!corridorChipsEl) return;
    const active = state.corridorFilter || state.selectedCorridorName || '';
    corridorSummary.textContent = active ? `Corridor · ${active}` : 'All corridors';
    corridorChipsEl.querySelectorAll('[data-corridor]').forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.corridor === active));
    });
  }

  function populateCorridorChips() {
    if (!corridorChipsEl) return;
    const routes = state.routesData ? state.routesData.features : [];
    const filtered = routes
      .filter((f) => state.operatorFilter === 'all' || getOperatorGroup(f.properties.name) === state.operatorFilter)
      .sort((a, b) => String(a.properties.name).localeCompare(String(b.properties.name), undefined, { numeric: true }));

    corridorChipsEl.replaceChildren();
    const visibleNames = new Set(filtered.map((f) => f.properties.name));
    if (state.corridorFilter && !visibleNames.has(state.corridorFilter)) {
      state.corridorFilter = '';
    }

    filtered.forEach((f) => {
      const name = String(f.properties.name || '');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-chip';
      btn.dataset.corridor = name;
      btn.title = `${name} (${f.properties.operator || getOperatorGroup(name)})`;

      const sw = document.createElement('span');
      sw.className = 'corridor-line-sw';
      sw.style.background = corridorColor(name);
      btn.appendChild(sw);
      btn.appendChild(document.createTextNode(shortCorridorLabel(name)));

      btn.addEventListener('click', () => {
        if (state.corridorFilter === name) {
          state.corridorFilter = '';
          state.selectedType = null;
          state.selectedStopId = null;
          state.selectedCorridorName = null;
          state.activeStopIds = null;
          state.activeRouteNames = null;
          renderDefaultInspector();
          updateMetaHeader();
          applyMapFilters();
          syncCorridorChips();
          syncClearButton();
          return;
        }
        state.corridorFilter = name;
        selectCorridor(f, true);
      });

      corridorChipsEl.appendChild(btn);
    });
    syncCorridorChips();
  }

  function clearInspectorDetails() {
    inspMeta.replaceChildren();
    inspFacilities.replaceChildren();
    inspFacilities.hidden = true;
    inspCorridors.replaceChildren();
    inspCorridors.hidden = true;
    inspActions.replaceChildren();
    inspPhotoWrap.replaceChildren();
    inspPhotoWrap.hidden = true;
  }

  function renderDefaultInspector() {
    clearInspectorDetails();
    inspTitle.replaceChildren('Select a stop or corridor');
    inspSub.textContent = 'Trans Jogja & Teman Bus \u00b7 Special Region of Yogyakarta';
    inspCode.textContent = 'EPSG:4326';
    const hint = document.createElement('span');
    hint.textContent = 'Click any stop or corridor on the map, filter by corridor above, or search a stop name.';
    inspMeta.appendChild(hint);
  }

  function addMetaItem(label, value) {
    const span = document.createElement('span');
    span.textContent = `${label}: `;
    const strong = document.createElement('strong');
    strong.textContent = value;
    span.appendChild(strong);
    inspMeta.appendChild(span);
  }

  function addFacilityPill(label, rawVal) {
    const isYes = String(rawVal || '').toLowerCase() === 'ya';
    const pill = document.createElement('span');
    pill.className = isYes ? 'fac-pill is-yes' : 'fac-pill';
    pill.textContent = `${label}: ${isYes ? 'Yes' : 'No'}`;
    inspFacilities.appendChild(pill);
  }

  function makeCorridorPill(name, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'corridor-pill';
    const sw = document.createElement('span');
    sw.className = 'leg-sw-round';
    sw.style.background = corridorColor(name);
    btn.appendChild(sw);
    btn.appendChild(document.createTextNode(name));
    btn.addEventListener('click', onClick);
    return btn;
  }

  function selectStop(feature, zoomTo) {
    const props = feature.properties || {};
    const coords = feature.geometry.coordinates;
    const lon = Number(coords[0]);
    const lat = Number(coords[1]);
    const tipologi = String(props.tipologi || 'Unknown');
    const tipMeta = TIPOLOGI_META[tipologi] || { color: 'rgb(83, 91, 94)', label: 'Bus stop' };

    state.selectedType = 'stop';
    state.selectedStopId = props.id ?? null;
    state.selectedCorridorName = null;
    state.corridorFilter = '';
    state.activeStopIds = null;

    clearInspectorDetails();
    inspTitle.replaceChildren();
    const sw = document.createElement('span');
    sw.className = 'inspector-swatch';
    sw.style.background = tipMeta.color;
    inspTitle.appendChild(sw);
    inspTitle.appendChild(document.createTextNode(String(props.nama || 'Bus Stop')));

    inspSub.textContent = `${tipologi} \u00b7 ${tipMeta.label}`;
    inspCode.textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;

    addMetaItem('Stop ID', String(props.id ?? '-'));
    addMetaItem('Coordinates', `${lat.toFixed(5)}\u00b0, ${lon.toFixed(5)}\u00b0`);

    inspFacilities.hidden = false;
    addFacilityPill('Ramp', props.rampa);
    addFacilityPill('Canopy', props.kanopi);
    addFacilityPill('Attendant', props.petugas);
    addFacilityPill('Parking', props.parkir);

    const routes = state.routesData ? state.routesData.features : [];
    const nearbyRouteFeatures = routes.filter(
      (rf) => pointToRouteMeters([lon, lat], rf.geometry) <= STOP_CORRIDOR_RADIUS_M,
    );
    const nearby = nearbyRouteFeatures
      .map((rf) => String(rf.properties.name))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    state.activeRouteNames = nearby;

    const allStops = state.stopsData ? state.stopsData.features : [];
    const activeIds = new Set();
    if (props.id !== undefined && props.id !== null) activeIds.add(props.id);
    if (nearbyRouteFeatures.length > 0) {
      allStops.forEach((sf) => {
        const sc = sf.geometry.coordinates;
        if (nearbyRouteFeatures.some((rf) => pointToRouteMeters(sc, rf.geometry) <= STOP_CORRIDOR_RADIUS_M)) {
          activeIds.add(sf.properties.id);
        }
      });
    }
    state.activeStopIds = [...activeIds];
    syncCorridorChips();

    if (nearby.length > 0) {
      inspCorridors.hidden = false;
      const lbl = document.createElement('span');
      lbl.className = 'map-search-meta';
      lbl.style.alignSelf = 'center';
      lbl.textContent = 'Nearby corridors:';
      inspCorridors.appendChild(lbl);
      nearby.forEach((cName) => {
        inspCorridors.appendChild(
          makeCorridorPill(cName, () => {
            const rf = routes.find((f) => f.properties.name === cName);
            if (rf) selectCorridor(rf, true);
          }),
        );
      });
    }

    if (Array.isArray(props.photos) && props.photos.length > 0 && props.photos[0] && props.photos[0].file) {
      const p = props.photos[0];
      const card = document.createElement('a');
      card.className = 'inspector-photo-card';
      card.href = p.file;
      card.target = '_blank';
      card.rel = 'noopener noreferrer';

      const img = document.createElement('img');
      img.alt = p.dir || String(props.nama || 'Bus stop photo');
      img.loading = 'lazy';
      card.appendChild(img);

      const cap = document.createElement('span');
      cap.className = 'inspector-photo-caption';
      cap.textContent = 'Field photo (open full size \u2197)';
      card.appendChild(cap);

      inspPhotoWrap.appendChild(card);
      inspPhotoWrap.hidden = false;

      fetch(p.file)
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => {
          if (!blob) return;
          if (state.photoObjectUrl) URL.revokeObjectURL(state.photoObjectUrl);
          state.photoObjectUrl = URL.createObjectURL(blob);
          img.src = state.photoObjectUrl;
        })
        .catch(() => {
          cap.textContent = 'Open field photo on GitHub \u2197';
        });
    }

    const zoomBtn = document.createElement('button');
    zoomBtn.type = 'button';
    zoomBtn.className = 'btn-primary';
    zoomBtn.textContent = 'Zoom to stop';
    zoomBtn.addEventListener('click', () => {
      if (state.map) state.map.flyTo({ center: [lon, lat], zoom: Math.max(state.map.getZoom(), 15.5) });
    });
    inspActions.appendChild(zoomBtn);

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn-secondary';
    copyBtn.textContent = 'Copy coordinates';
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(`${lat.toFixed(6)}, ${lon.toFixed(6)}`);
        copyBtn.textContent = 'Copied!';
        setTimeout(() => {
          copyBtn.textContent = 'Copy coordinates';
        }, 1500);
      } catch {}
    });
    inspActions.appendChild(copyBtn);

    if (zoomTo && state.map) {
      state.map.flyTo({ center: [lon, lat], zoom: Math.max(state.map.getZoom(), 14.5) });
    }

    applyMapFilters();
    syncClearButton();
  }

  function selectCorridor(feature, fitView) {
    const props = feature.properties || {};
    const name = String(props.name || 'Corridor');
    const operator = String(props.operator || getOperatorGroup(name));
    const osmid = props.osmid;

    state.selectedType = 'corridor';
    state.selectedStopId = null;
    state.selectedCorridorName = name;
    state.corridorFilter = name;
    syncCorridorChips();

    clearInspectorDetails();
    inspTitle.replaceChildren();
    const sw = document.createElement('span');
    sw.className = 'inspector-swatch';
    sw.style.background = corridorColor(name);
    inspTitle.appendChild(sw);
    inspTitle.appendChild(document.createTextNode(name));

    inspSub.textContent = operator;
    inspCode.textContent = osmid ? `OSM #${osmid}` : 'Route';

    const stops = state.stopsData ? state.stopsData.features : [];
    const stopsAlong = stops
      .filter((sf) => pointToRouteMeters(sf.geometry.coordinates, feature.geometry) <= STOP_CORRIDOR_RADIUS_M)
      .sort((a, b) => String(a.properties.nama).localeCompare(String(b.properties.nama)));
    state.activeStopIds = stopsAlong.map((sf) => sf.properties.id);
    state.activeRouteNames = null;

    addMetaItem('Corridor', name);
    addMetaItem('Stops within 110 m', String(stopsAlong.length));

    if (stopsAlong.length > 0) {
      inspCorridors.hidden = false;
      stopsAlong.slice(0, 14).forEach((sf) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'corridor-pill';
        btn.textContent = String(sf.properties.nama || 'Stop');
        btn.addEventListener('click', () => selectStop(sf, true));
        inspCorridors.appendChild(btn);
      });
      if (stopsAlong.length > 14) {
        const more = document.createElement('span');
        more.className = 'map-search-meta';
        more.style.alignSelf = 'center';
        more.textContent = `+${stopsAlong.length - 14} more on map`;
        inspCorridors.appendChild(more);
      }
    }

    const fitBtn = document.createElement('button');
    fitBtn.type = 'button';
    fitBtn.className = 'btn-primary';
    fitBtn.textContent = 'Fit corridor to view';
    fitBtn.addEventListener('click', () => {
      const b = routeBounds(feature);
      if (b && state.map) state.map.fitBounds(b, { padding: 36, maxZoom: 15 });
    });
    inspActions.appendChild(fitBtn);

    if (fitView && state.map) {
      const b = routeBounds(feature);
      if (b) state.map.fitBounds(b, { padding: 36, maxZoom: 15 });
    }

    updateMetaHeader();
    applyMapFilters();
    syncClearButton();
  }

  function resetAll() {
    state.operatorFilter = 'all';
    state.corridorFilter = '';
    state.typologyFilter = 'all';
    state.selectedType = null;
    state.selectedStopId = null;
    state.selectedCorridorName = null;
    state.activeStopIds = null;
    state.activeRouteNames = null;

    operatorButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.operator === 'all')));
    typologyButtons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.typology === 'all')));
    populateCorridorChips();
    searchInput.value = '';
    closeSearchResults();

    renderDefaultInspector();
    updateMetaHeader();
    applyMapFilters();
    syncClearButton();
    if (state.map) state.map.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM });
  }

  function closeSearchResults() {
    searchInput.setAttribute('aria-expanded', 'false');
    searchInput.removeAttribute('aria-activedescendant');
    searchList.hidden = true;
    searchList.replaceChildren();
    state.searchMatches = [];
    state.searchIndex = -1;
    searchStatus.classList.add('sr-only');
    searchStatus.textContent = '';
  }

  function renderSearchResults(query) {
    closeSearchResults();
    const q = query.trim().toLowerCase();
    if (!q || !state.routesData || !state.stopsData) return;

    const routes = state.routesData.features;
    const stops = state.stopsData.features;

    const routeHits = routes
      .filter((f) => String(f.properties.name || '').toLowerCase().includes(q))
      .slice(0, 5)
      .map((f) => ({ kind: 'corridor', label: String(f.properties.name), meta: String(f.properties.operator || 'Corridor'), feature: f }));

    const stopHits = stops
      .filter((f) => String(f.properties.nama || '').toLowerCase().includes(q))
      .slice(0, 12)
      .map((f) => ({ kind: 'stop', label: String(f.properties.nama), meta: String(f.properties.tipologi || 'Stop'), feature: f }));

    const hits = [...routeHits, ...stopHits].slice(0, 12);
    state.searchMatches = hits;

    if (hits.length === 0) {
      searchStatus.classList.remove('sr-only');
      searchStatus.textContent = 'No matching bus stops or corridors.';
      return;
    }

    hits.forEach((item, idx) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'presentation');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.tabIndex = -1;
      btn.id = `transit-option-${idx}`;
      btn.className = 'map-search-opt';
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', 'false');

      const titleSpan = document.createElement('span');
      titleSpan.textContent = item.label;
      const metaSpan = document.createElement('span');
      metaSpan.className = 'map-search-meta';
      metaSpan.textContent = item.meta;

      btn.appendChild(titleSpan);
      btn.appendChild(metaSpan);
      btn.addEventListener('click', () => chooseSearchItem(idx));
      li.appendChild(btn);
      searchList.appendChild(li);
    });
    searchList.hidden = false;
    searchInput.setAttribute('aria-expanded', 'true');
    searchStatus.textContent = hits.length === 1 ? '1 result shown.' : `${hits.length} results shown.`;
  }

  function chooseSearchItem(idx) {
    const item = state.searchMatches[idx];
    if (!item) return;
    searchInput.value = item.label;
    closeSearchResults();
    if (item.kind === 'corridor') {
      selectCorridor(item.feature, true);
    } else {
      selectStop(item.feature, true);
    }
  }

  async function init() {
    setSwatchColors();

    try {
      const [routesRes, stopsRes] = await Promise.all([
        fetch('./data/rute_all.geojson'),
        fetch('./data/halte_web_gis.geojson'),
      ]);
      if (!routesRes.ok || !stopsRes.ok) {
        throw new Error('Failed to load transit GeoJSON');
      }
      state.routesData = await routesRes.json();
      state.stopsData = await stopsRes.json();
    } catch {
      mapStatus.textContent = 'Could not load transit data. Refresh the page to retry.';
      return;
    }

    populateCorridorChips();
    updateMetaHeader();

    if (!window.maplibregl || !window.pmtiles) {
      mapStatus.textContent = 'Map libraries failed to load.';
      return;
    }

    maplibregl.setWorkerUrl('../assets/vendor/maplibre-gl-csp-worker.js');
    const protocol = new pmtiles.Protocol();
    maplibregl.addProtocol('pmtiles', protocol.tile);
    let map;
    try {
      map = new maplibregl.Map({
        container: 'map-canvas',
        style: buildMapStyle(state.routesData, state.stopsData),
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        minZoom: 10,
        maxZoom: 18.5,
        attributionControl: false,
      });
    } catch {
      mapStatus.textContent = 'WebGL is unavailable in this browser.';
      return;
    }
    state.map = map;

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    const markReady = () => {
      mapStatus.hidden = true;
      updateZoomHint();
      applyMapFilters();
    };

    map.on('style.load', markReady);
    map.on('load', markReady);
    map.on('error', (ev) => {
      if (ev && ev.error && !map.isStyleLoaded()) {
        mapStatus.textContent = 'Could not render map style. Check browser console or WebGL support.';
      }
    });

    map.on('zoomend', updateZoomHint);

    map.on('mousemove', (ev) => {
      const stopHits = map.queryRenderedFeatures(ev.point, { layers: ['stops-circle'] });
      if (stopHits.length > 0) {
        const p = stopHits[0].properties || {};
        map.getCanvas().style.cursor = 'pointer';
        mapHoverTag.textContent = `${p.nama || 'Stop'} (${p.tipologi || ''})`;
        mapHoverTag.hidden = false;
        return;
      }
      const routeHits = map.queryRenderedFeatures(ev.point, { layers: ['routes-active'] });
      if (routeHits.length > 0) {
        const p = routeHits[0].properties || {};
        map.getCanvas().style.cursor = 'pointer';
        mapHoverTag.textContent = String(p.name || 'Corridor');
        mapHoverTag.hidden = false;
        return;
      }
      map.getCanvas().style.cursor = '';
      mapHoverTag.hidden = true;
    });

    const clearMapSelection = () => {
      state.corridorFilter = '';
      state.selectedType = null;
      state.selectedStopId = null;
      state.selectedCorridorName = null;
      state.activeStopIds = null;
      state.activeRouteNames = null;
      renderDefaultInspector();
      updateMetaHeader();
      applyMapFilters();
      syncCorridorChips();
      syncClearButton();
    };

    map.on('click', (ev) => {
      const stopHits = map.queryRenderedFeatures(ev.point, { layers: ['stops-circle'] });
      if (stopHits.length > 0) {
        const sid = stopHits[0].properties && stopHits[0].properties.id;
        if (state.selectedType === 'stop' && state.selectedStopId === sid) {
          clearMapSelection();
          return;
        }
        const full = state.stopsData.features.find((f) => f.properties.id === sid) || stopHits[0];
        selectStop(full, true);
        return;
      }
      const routeHits = map.queryRenderedFeatures(ev.point, { layers: ['routes-active'] });
      if (routeHits.length > 0) {
        const rName = routeHits[0].properties && routeHits[0].properties.name;
        if (state.selectedType === 'corridor' && state.selectedCorridorName === rName) {
          clearMapSelection();
          return;
        }
        const full = state.routesData.features.find((f) => f.properties.name === rName) || routeHits[0];
        selectCorridor(full, true);
        return;
      }
      if (state.selectedType || state.corridorFilter) {
        clearMapSelection();
      }
    });

    window.addEventListener('dmxsan:themechange', applyThemeToMap);
  }

  operatorButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.operatorFilter = btn.dataset.operator || 'all';
      operatorButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      state.corridorFilter = '';
      state.selectedType = null;
      state.selectedStopId = null;
      state.selectedCorridorName = null;
      state.activeStopIds = null;
      state.activeRouteNames = null;
      populateCorridorChips();
      renderDefaultInspector();
      updateMetaHeader();
      applyMapFilters();
      syncClearButton();
      const routes = state.routesData ? state.routesData.features : [];
      const visibleRoutes = routes.filter(
        (f) => state.operatorFilter === 'all' || getOperatorGroup(f.properties.name) === state.operatorFilter,
      );
      fitFeaturesBounds(visibleRoutes, 14.5);
    });
  });

  typologyButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.typologyFilter = btn.dataset.typology || 'all';
      typologyButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      updateMetaHeader();
      applyMapFilters();
      syncClearButton();
      const stops = state.stopsData ? state.stopsData.features : [];
      const activeIdSet = Array.isArray(state.activeStopIds) ? new Set(state.activeStopIds) : null;
      const visibleStops = stops.filter(
        (f) =>
          (state.typologyFilter === 'all' || f.properties.tipologi === state.typologyFilter) &&
          (!activeIdSet || activeIdSet.has(f.properties.id)),
      );
      fitFeaturesBounds(visibleStops, 15.5);
    });
  });

  resetViewBtn.addEventListener('click', resetAll);
  clearSelBtn.addEventListener('click', resetAll);

  const compactCorridors = window.matchMedia('(max-width: 680px)');
  function syncCorridorDisclosure() {
    corridorDisclosure.open = !compactCorridors.matches;
  }
  syncCorridorDisclosure();
  compactCorridors.addEventListener('change', syncCorridorDisclosure);

  searchInput.addEventListener('input', () => renderSearchResults(searchInput.value));
  searchInput.addEventListener('blur', (ev) => {
    if (ev.relatedTarget && !searchList.contains(ev.relatedTarget)) closeSearchResults();
  });
  searchList.addEventListener('mousedown', (ev) => {
    if (ev.target.closest('.map-search-opt')) ev.preventDefault();
  });
  searchInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && (!searchList.hidden || searchStatus.textContent)) {
      ev.preventDefault();
      closeSearchResults();
      return;
    }
    const count = state.searchMatches.length;
    if (count === 0) return;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      state.searchIndex = (state.searchIndex + 1) % count;
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      state.searchIndex = state.searchIndex <= 0 ? count - 1 : state.searchIndex - 1;
    } else if (ev.key === 'Enter' && state.searchIndex >= 0) {
      ev.preventDefault();
      chooseSearchItem(state.searchIndex);
      return;
    } else {
      return;
    }
    const opts = searchList.querySelectorAll('.map-search-opt');
    opts.forEach((el, i) => el.setAttribute('aria-selected', String(i === state.searchIndex)));
    const active = opts[state.searchIndex];
    searchInput.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  });

  document.addEventListener('click', (ev) => {
    if (!ev.target.closest('.map-search-wrap')) {
      closeSearchResults();
    }
  });

  init();
})();
