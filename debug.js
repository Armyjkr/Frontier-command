// FC DIAGNOSTIC PROBE (temporary): reports rendering health + page errors to Firebase
(function() {
  var FC = { apiKey: 'AIzaSyCbrL4w46dSvcqk4bVnR4299HxW65lRS6E', authDomain: 'ward-family-recipes.firebaseapp.com', databaseURL: 'https://ward-family-recipes-default-rtdb.firebaseio.com', projectId: 'ward-family-recipes', storageBucket: 'ward-family-recipes.appspot.com', messagingSenderId: '1062030521566', appId: '1:1062030521566:web:ef1e9daf50c41cc29c3e4f' };
  var ref = null, writes = 0;
  try { var app = firebase.initializeApp(FC, 'fcProbe'); ref = app.database().ref('frontierCommand/errors/probe'); } catch (e) { try { console.log('probe init fail', e); } catch (e2) {} }
  function w(key, data) {
    if (!ref || writes > 6) return;
    writes++;
    try { ref.child(key + '_' + Date.now()).set(JSON.parse(JSON.stringify(data))); } catch (e) {}
  }
  window.addEventListener('error', function(ev) {
    w('pageerror', { message: ev.message, src: ev.filename, line: ev.lineno, col: ev.colno, stack: ev.error && ev.error.stack ? String(ev.error.stack).slice(0, 900) : null, ts: Date.now(), href: location.href });
  });
  window.addEventListener('unhandledrejection', function(ev) { w('rejection', { reason: String(ev.reason).slice(0, 500), ts: Date.now() }); });
  var rafFired = false;
  function collect(tag) {
    var out = { tag: tag, ts: Date.now(), href: location.href, visibility: document.visibilityState, ua: navigator.userAgent.slice(0, 120) };
    try {
      out.rafFired = rafFired;
      var svg = document.querySelector('#map .leaflet-overlay-pane svg');
      out.svgExists = !!svg;
      var paths = document.querySelectorAll('#map .leaflet-overlay-pane svg path');
      out.paths = paths.length;
      var real = 0, firstD = null;
      for (var i = 0; i < paths.length; i++) { var d = paths[i].getAttribute('d') || ''; if (d.length > 6) { real++; if (firstD === null) firstD = d.slice(0, 60); } }
      out.pathsWithGeom = real; out.firstD = firstD;
      if (typeof map !== 'undefined' && map) {
        out.mapOk = true; out.zoom = map.getZoom(); out.center = map.getCenter(); out.size = map.getSize();
        if (map._renderer && map._renderer._bounds) out.bounds = [map._renderer._bounds.min && map._renderer._bounds.min.toString(), map._renderer._bounds.max && map._renderer._bounds.max.toString()];
      } else { out.mapOk = false; }
      if (typeof hexLayer !== 'undefined' && hexLayer) { out.hexLayerCount = hexLayer.getLayers().length; var fl = hexLayer.getLayers()[0]; if (fl && fl._parts) { out.firstParts = Array.isArray(fl._parts) ? fl._parts.length : String(fl._parts); } }
      if (typeof worldHexes !== 'undefined') out.worldHexes = Object.keys(worldHexes).length;
      if (typeof syndicateData !== 'undefined') out.citadel = syndicateData.citadelHex;
    } catch (e) { out.probeErr = String(e && e.message || e); }
    return out;
  }
  setTimeout(function() {
    w('t5', collect('t5'));
    try { requestAnimationFrame(function() { rafFired = true; }); } catch (e) { w('raferr', { msg: String(e) }); }
    setTimeout(function() { w('t65', collect('t65')); }, 1500);
  }, 5000);
})();
