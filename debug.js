// FC DIAGNOSTIC PROBE v3 (temporary): deep dump of first hex layer geometry + h3 sanity
(function() {
  var buf = [], writes = 0, rafFired = false;
  function put(key, data) {
    if (writes > 8) return;
    writes++;
    try { rootRef.child('errors/probe').child(key + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6)).set(JSON.parse(JSON.stringify(data))); } catch (e) { buf.push([key, data]); }
  }
  window.addEventListener('error', function(ev) {
    put('pageerror', { message: ev.message, src: ev.filename, line: ev.lineno, stack: ev.error && ev.error.stack ? String(ev.error.stack).slice(0, 900) : null, ts: Date.now(), href: location.href });
  });
  function collect(tag) {
    var out = { tag: tag, ts: Date.now(), href: location.href };
    try {
      out.worldHexes = typeof worldHexes !== 'undefined' ? Object.keys(worldHexes).length : 'undef';
      out.citadel = typeof syndicateData !== 'undefined' ? syndicateData.citadelHex : 'undef';
      out.mapOk = typeof map !== 'undefined' && !!map;
      if (out.mapOk) { out.zoom = map.getZoom(); out.center = String(map.getCenter()); out.w = map.getSize().x; out.h = map.getSize().y; }
      var r = out.mapOk ? map._renderer : null;
      if (r && r._bounds) { out.rBounds = { x1: r._bounds.min.x, y1: r._bounds.min.y, x2: r._bounds.max.x, y2: r._bounds.max.y }; }
      out.h3version = (typeof h3 !== 'undefined' && h3.version) ? String(h3.version) : (typeof h3 !== 'undefined' ? 'present-noVersion' : 'undef');
      if (typeof h3 !== 'undefined') {
        try { out.boundaryCitadel = h3.cellToBoundary('892830ca9cfffff'); } catch (e) { out.boundaryErr = String(e && e.message || e); }
        try { out.latlngToCell = h3.latLngToCell(37.9877, -121.7584, 9); } catch (e) { out.ltcErr = String(e && e.message || e); }
        try { var gd = h3.gridDisk('892830ca9cfffff', 1); out.gridDisk1 = gd ? gd.slice(0, 2) : gd; } catch (e) { out.gdErr = String(e && e.message || e); }
      }
      if (typeof hexLayer !== 'undefined' && hexLayer) {
        var ls = hexLayer.getLayers();
        out.hexLayerCount = ls.length;
        if (ls.length) {
          var L0 = ls[0];
          try {
            out.latlngs0 = L0._latlngs && L0._latlngs[0] ? L0._latlngs[0].slice(0, 3) : String(L0._latlngs);
            out.rings0 = L0._rings && L0._rings[0] ? L0._rings[0].slice(0, 3).map(function(p) { return [p.x, p.y]; }) : String(L0._rings);
            out.parts0 = L0._parts ? L0._parts.length : 'noParts';
            out.clipPts0 = L0._clipPoints ? (L0._clipPoints.length ? L0._clipPoints[0].length : 0) : 'noClip';
          } catch (e) { out.layerErr = String(e && e.message || e); }
        }
      }
      var paths = document.querySelectorAll('#map .leaflet-overlay-pane svg path');
      out.paths = paths.length;
      var real = 0, firstD = null, firstHTML = null;
      for (var i = 0; i < paths.length; i++) { var d = paths[i].getAttribute('d') || ''; if (d.length > 6) { real++; if (firstD === null) firstD = d.slice(0, 60); } }
      out.pathsWithGeom = real; out.firstD = firstD;
      if (paths.length) firstHTML = paths[0].outerHTML.slice(0, 300);
      out.firstPathHTML = firstHTML;
    } catch (e) { out.probeErr = String(e && e.message || e); }
    return out;
  }
  function startProbes() {
    put('p5', collect('p5'));
    try { requestAnimationFrame(function() { rafFired = true; }); } catch (e) {}
    setTimeout(function() { put('p65', collect('p65')); }, 1500);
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
