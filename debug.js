// FC DIAGNOSTIC PROBE (temporary): reports rendering health + page errors to Firebase via the game's own rootRef
(function() {
  var buf = [], writes = 0, rafFired = false;
  function put(key, data) {
    if (writes > 8) return;
    writes++;
    try { rootRef.child('errors/probe').child(key + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)).set(JSON.parse(JSON.stringify(data))); } catch (e) { buf.push([key, data]); }
  }
  window.addEventListener('error', function(ev) {
    put('pageerror', { message: ev.message, src: ev.filename, line: ev.lineno, col: ev.colno, stack: ev.error && ev.error.stack ? String(ev.error.stack).slice(0, 900) : null, ts: Date.now(), href: location.href });
  });
  window.addEventListener('unhandledrejection', function(ev) { put('rejection', { reason: String(ev.reason).slice(0, 500), ts: Date.now() }); });
  function collect(tag) {
    var out = { tag: tag, ts: Date.now(), href: location.href, visibility: document.visibilityState, ua: navigator.userAgent.slice(0, 120) };
    try {
      out.rafFired = rafFired;
      var svg = document.querySelector('#map .leaflet-overlay-pane svg');
      out.svgExists = !!svg;
      var paths = document.querySelectorAll('#map .leaflet-overlay-pane svg path');
      out.paths = paths.length;
      var real = 0, firstD = null;
      for (var i = 0; i < paths.length; i++) { var d = paths[i].getAttribute('d') || ''; if (d.length > 6) { real++; if (firstD === null) firstD = d.slice(0, 50); } }
      out.pathsWithGeom = real; out.firstD = firstD;
      if (typeof map !== 'undefined' && map) {
        out.mapOk = true; out.zoom = map.getZoom(); out.center = String(map.getCenter()); out.w = map.getSize().x; out.h = map.getSize().y;
        if (map._renderer && map._renderer._bounds) out.bounds = String(map._renderer._bounds);
      } else { out.mapOk = false; }
      if (typeof hexLayer !== 'undefined' && hexLayer) {
        var ls = hexLayer.getLayers(); out.hexLayerCount = ls.length;
        if (ls.length && ls[0]._parts) out.firstParts = ls[0]._parts.length;
      }
      if (typeof worldHexes !== 'undefined') out.worldHexes = Object.keys(worldHexes).length;
      if (typeof syndicateData !== 'undefined') out.citadel = syndicateData.citadelHex;
      if (typeof playerPos !== 'undefined') out.playerPos = playerPos ? (playerPos.lat.toFixed(4) + ',' + playerPos.lng.toFixed(4)) : null;
      if (typeof selectedHex !== 'undefined') out.selectedHex = selectedHex;
    } catch (e) { out.probeErr = String(e && e.message || e); }
    return out;
  }
  function startProbes() {
    put('t5', collect('t5'));
    try { requestAnimationFrame(function() { rafFired = true; }); } catch (e) { put('raferr', { msg: String(e) }); }
    setTimeout(function() { put('t65', collect('t65')); }, 1500);
    setTimeout(function() { put('t30', collect('t30')); }, 24000);
  }
  var tries = 0;
  var iv = setInterval(function() {
    if (typeof rootRef !== 'undefined' && rootRef) {
      clearInterval(iv);
      for (var i = 0; i < buf.length; i++) { try { rootRef.child('errors/probe').child(buf[i][0] + '_' + Date.now() + '_' + i).set(JSON.parse(JSON.stringify(buf[i][1]))); } catch (e) {} }
      buf = [];
      startProbes();
    } else if (++tries > 60) { clearInterval(iv); }
  }, 500);
})();
