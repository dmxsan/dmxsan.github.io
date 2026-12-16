(() => {
  const limits = document.getElementById('method-limits');
  document.querySelector('.limits-link').addEventListener('click', () => {
    limits.open = true;
  });

  const legend = document.querySelector('.map-legend');
  if (legend) {
    const narrow = window.matchMedia('(max-width: 680px)');
    const syncLegend = () => {
      legend.open = !narrow.matches;
    };
    narrow.addEventListener('change', syncLegend);
    syncLegend();
  }
})();
