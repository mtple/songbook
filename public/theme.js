// Applies the chosen colour theme (auto, light or dark) before the page is drawn, so there is no flash.
// Loaded as a plain script in <head>; app.js calls applyTheme again when the setting changes.
window.applyTheme = function (choice) {
  var root = document.documentElement;
  if (choice === 'light' || choice === 'dark') root.dataset.theme = choice;
  else delete root.dataset.theme;
  // The colour of the browser's own bars around the page.
  var colours = { light: '#faf8f4', dark: '#121417' };
  document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) {
    meta.content = colours[choice] || colours[meta.dataset.scheme];
  });
};
(function () {
  var choice = 'auto';
  try {
    choice = JSON.parse(localStorage.getItem('prefs')).theme || 'auto';
  } catch (e) {}
  window.applyTheme(choice);
})();
