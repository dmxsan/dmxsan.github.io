(() => {
  const updates = document.querySelector('.updates-panel');
  const stacked = window.matchMedia('(max-width: 820px)');
  const syncUpdates = () => {
    updates.open = !stacked.matches;
  };
  stacked.addEventListener('change', syncUpdates);
  syncUpdates();

  const items = [...document.querySelectorAll('.proj-item')];
  if (items.length <= 1) return;
  document.getElementById('proj-list').classList.add('is-multi');
  if (items.length <= 3) return;

  const filterBox = document.getElementById('lab-filters');
  const searchInput = document.getElementById('lab-search');
  const catWrap = document.getElementById('lab-categories');
  const countEl = document.getElementById('exp-count');
  const emptyEl = document.getElementById('empty-msg');

  const LABELS = { all: 'All', geoai: 'GeoAI', webgis: 'WebGIS', tools: 'Tools' };
  const cats = ['all', ...new Set(items.map((el) => el.dataset.category).filter(Boolean))];
  let activeCat = 'all';

  cats.forEach((cat) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn-chip';
    btn.dataset.cat = cat;
    btn.textContent = LABELS[cat] || cat.charAt(0).toUpperCase() + cat.slice(1);
    btn.setAttribute('aria-pressed', String(cat === 'all'));
    btn.addEventListener('click', () => {
      activeCat = cat;
      catWrap.querySelectorAll('button').forEach((b) => {
        b.setAttribute('aria-pressed', String(b === btn));
      });
      apply();
    });
    catWrap.appendChild(btn);
  });

  function apply() {
    const q = searchInput.value.trim().toLowerCase();
    let shown = 0;
    items.forEach((el) => {
      const catOk = activeCat === 'all' || el.dataset.category === activeCat;
      const qOk = !q || (el.dataset.search || '').toLowerCase().includes(q);
      const vis = catOk && qOk;
      el.hidden = !vis;
      if (vis) shown++;
    });
    countEl.textContent = `${shown} ${shown === 1 ? 'entry' : 'entries'}`;
    emptyEl.hidden = shown > 0;
  }

  searchInput.addEventListener('input', apply);
  filterBox.hidden = false;
  apply();
})();
