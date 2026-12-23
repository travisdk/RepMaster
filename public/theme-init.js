// Applies the chosen look before the first draw, so a dark start shows no light flash. See src/ui/appearance.ts.
(function () {
  var root = document.documentElement;
  var look = {};
  try {
    look = JSON.parse(localStorage.getItem('repmaster.appearance')) || {};
  } catch {
    /* nothing kept yet: light */
  }
  var dark = look.theme === 'dark' || (look.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.accent = look.accent || 'green';
  root.dataset.board = look.boardColors || 'standard';
  if (dark) root.style.backgroundColor = '#1b1e1c';
})();
