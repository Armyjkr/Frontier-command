// =======================================================================
// WORLD: MAP, GPS, RENDER & SHARED HELPERS
// =======================================================================

var map = null, hexLayer = null, structLayer = null, squadLayer = null, vectorLayer = null, waveLayer = null, marchLayer = null, siegeLayer = null, flightLayer = null, playerMarker = null;

function initMapIfNeeded() {
  if (map || typeof L === 'undefined') return;
  map = L.map('map', { zoomControl: false, attributionControl: false }).setView([38.0049, -121.8058], 15);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
  hexLayer = L.layerGroup().addTo(map);
  structLayer = L.layerGroup().addTo(map);
  squadLayer = L.layerGroup().addTo(map);
  vectorLayer = L.layerGroup().addTo(map);
  waveLayer = L.layerGroup().addTo(map);
  marchLayer = L.layerGroup().addTo(map);
  siegeLayer = L.layerGroup().addTo(map);
  flightLayer = L.layerGroup().addTo(map);
  renderGrid();
}

function renderGrid() {
  if (!map || !hexLayer || typeof h3 === 'undefined') return;
  hexLayer.clearLayers(); structLayer.clearLayers(); squadLayer.clearLayers();
  var center = syndicateData.citadelHex || (playerPos ? h3.latLngToCell(playerPos.lat, playerPos.lng, H3_RES) : null);
  if (!center) return;
  var scanR = hasBuilding('RADAR') ? (getHighestTier('RADAR') >= 2 ? 6 : 5) : 4;
  var seen = h3.gridDisk(center, scanR);
  seen.forEach(function(h3Index) {
    var data = getHexInfo(h3Index);
    var coords = h3.cellToBoundary(h3Index); // cellToBoundary already returns [lat, lng] for Leaflet; the old swap sent every hex off-map
    var color = data.owner === syndicate ? '#00ff88' : (data.owner === 'NPC' ? '#3a4657' : '#d946ef');
    var fill = data.owner === syndicate ? 0.25 : (data.owner === 'NPC' ? 0.05 : 0.2);
    L.polygon(coords, { color: color, weight: 1, fillColor: color, fillOpacity: fill }).addTo(hexLayer);
    if (data.owner === syndicate && data.structure && BUILDINGS[data.structure]) {
      var bc = h3.cellToLatLng(h3Index);
      var constructing = data.onlineAt && data.onlineAt > Date.now();
      var label = constructing ? '<div class="struct-badge build">BUILD ' + Math.max(1, Math.ceil((data.onlineAt - Date.now()) / 60000)) + 'm</div>' : '<div class="struct-badge">' + BUILDINGS[data.structure].icon + ' T' + (data.tier || 1) + '</div>';
      L.marker([bc[0], bc[1]], { interactive: false, icon: L.divIcon({ className: '', html: '<div class="struct-sprite" data-asset="' + BUILDINGS[data.structure].img + '">' + label + '</div>', iconSize: [80, 74], iconAnchor: [40, 52] }) }).addTo(structLayer);
    }
    if ((data.garrison || 0) + (data.garrisonMechs || 0) + (data.garrisonRpgs || 0) > 0) {
      var gc = h3.cellToLatLng(h3Index);
      var gtag = (data.garrison || 0) + 'S' + (data.garrisonMechs ? '+' + data.garrisonMechs + 'M' : '') + (data.garrisonRpgs ? '+' + data.garrisonRpgs + 'R' : '');
      L.marker([gc[0], gc[1]], { interactive: false, icon: L.divIcon({ className: '', html: '<div class="garrison-badge">' + gtag + '</div>', iconSize: [60, 16], iconAnchor: [30, 0] }) }).addTo(squadLayer);
    }
  });
  renderIntel();
  if (typeof loadFCAssets === 'function') loadFCAssets();
}

// v0.9.0 fog of war: rival citadels & outposts stay visible anywhere on the map,
// but their territory only renders inside your scan radius or an active recon disk.
function renderIntel() {
  if (!map || !hexLayer || typeof h3 === 'undefined') return;
  var center = syndicateData.citadelHex || (playerPos ? h3.latLngToCell(playerPos.lat, playerPos.lng, H3_RES) : null);
  var scanR = hasBuilding('RADAR') ? (getHighestTier('RADAR') >= 2 ? 6 : 5) : 4;
  Object.entries(worldHexes).forEach(function(e) {
    var hk = e[0], hv = e[1];
    if (!hv || !hv.owner || (!hv.isCitadel && !hv.isOutpost)) return;
    if (center && h3.gridDistance(center, hk) <= scanR) return;
    var c = h3.cellToLatLng(hk);
    var col = hv.owner === syndicate ? '#00ff88' : '#d946ef';
    var tag = hv.isOutpost ? 'OUTPOST' : 'CITADEL';
    L.marker([c[0], c[1]], { interactive: false, icon: L.divIcon({ className: '', html: '<div class="remote-base" style="color:' + col + ';">' + tag + ' [' + hv.owner + ']</div>', iconSize: [130, 18], iconAnchor: [65, 9] }) }).addTo(hexLayer);
  });
  Object.entries(activeRecons).forEach(function(e) {
    var hk = e[0], rv = e[1];
    if (!rv || Date.now() > (rv.until || 0)) return;
    var col = rv.syndicate === syndicate ? '#00f0ff' : '#ffaa00';
    h3.gridDisk(hk, CFG.RECON_RADIUS).forEach(function(nx) {
      var nd = getHexInfo(nx);
      var coords = h3.cellToBoundary(nx);
      L.polygon(coords, { color: col, weight: 1, fillColor: col, fillOpacity: 0.22, dashArray: '4, 4' }).addTo(hexLayer);
      if ((nd.garrison || 0) + (nd.garrisonMechs || 0) + (nd.garrisonRpgs || 0) > 0) {
        var gc = h3.cellToLatLng(nx);
        var gtag = (nd.garrison || 0) + 'S' + (nd.garrisonMechs ? '+' + nd.garrisonMechs + 'M' : '') + (nd.garrisonRpgs ? '+' + nd.garrisonRpgs + 'R' : '');
        L.marker([gc[0], gc[1]], { interactive: false, icon: L.divIcon({ className: '', html: '<div class="garrison-badge">' + gtag + '</div>', iconSize: [60, 16], iconAnchor: [30, 0] }) }).addTo(hexLayer);
      }
    });
  });
}

function renderPlayers() {
  if (!map || !squadLayer || typeof h3 === 'undefined') return;
  Object.entries(livePlayers).forEach(function(e) {
    var cs = e[0], p = e[1];
    if (!p.lat || Date.now() - (p.updatedAt || 0) > 600000) return;
    var hex = h3.latLngToCell(p.lat, p.lng, H3_RES);
    var c = h3.cellToLatLng(hex);
    var isMe = cs === callsign;
    var color = p.syndicate === syndicate ? '#00ff88' : '#d946ef';
    var offset = 0;
    Object.entries(livePlayers).forEach(function(o) {
      var oc = o[1];
      if (o[0] !== cs && oc.lat === p.lat && oc.lng === p.lng) offset += 0.0002;
    });
    L.circleMarker([c[0] + offset, c[1]], { radius: 7, color: color, fillColor: color, fillOpacity: 0.9 })
      .bindTooltip(cs + (p.syndicate ? ' [' + p.syndicate + ']' : ''), { permanent: false, direction: 'top' }).addTo(squadLayer);
    if (isMe && !playerMarker) { /* self marker drawn by world loop */ }
  });
}

function updateSelfMarker() {
  if (!map || !playerPos) return;
  if (!playerMarker) playerMarker = L.circleMarker([playerPos.lat, playerPos.lng], { radius: 8, color: '#00f0ff', fillColor: '#00f0ff', fillOpacity: 1 }).addTo(map);
  playerMarker.setLatLng([playerPos.lat, playerPos.lng]);
}

// ---- GPS tracking (stack-safe: one watch at a time) ----
var gpsWatchId = null;
function startGpsTracking() {
  if (gpsWatchId !== null && navigator.geolocation) { navigator.geolocation.clearWatch(gpsWatchId); gpsWatchId = null; }
  if (!navigator.geolocation) { log('No GPS on this device. Use SIM-WALK mode.'); hasGpsLock = false; return; }
  gpsWatchId = navigator.geolocation.watchPosition(function(pos) {
    hasGpsLock = true;
    playerPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    updateSelfMarker();
    applyNewPosition();
  }, function(err) {
    hasGpsLock = false;
    log('GPS unavailable (' + err.message + '). Tap GPS button for SIM-WALK.');
    applyNewPosition();
  }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 });
}

function applyNewPosition() {
  updateSelfMarker();
  if (!playerPos) { document.getElementById('sector-info').textContent = 'Acquiring live GPS fix...'; return; }
  var hex = h3.latLngToCell(playerPos.lat, playerPos.lng, H3_RES);
  broadcastPosition();
  if (typeof reconScan === 'function') reconScan();
  renderGrid();
  if (!selectedHex) selectHex(hex);
  if (typeof updateSectorInfo === 'function') updateSectorInfo(hex, getHexInfo(hex));
}

function broadcastPosition() {
  if (!playerPos || !rootRef) return;
  rootRef.child('players/' + callsign).update({ lat: playerPos.lat, lng: playerPos.lng, syndicate: syndicate, updatedAt: Date.now() });
}

// (remaining helpers unchanged from v0.9.0)
