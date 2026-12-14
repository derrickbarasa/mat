// Plain (non-module) script: explains what to do when the modules can't load.
(function () {
  if (location.protocol === 'file:') {
    document.getElementById('filewarn').hidden = false;
    document.getElementById('loading').hidden = true;
    return;
  }
  setTimeout(function () {
    if (!window.__simReady) { document.getElementById('netwarn').hidden = false; document.getElementById('loading').hidden = true; }
  }, 20000);
})();
