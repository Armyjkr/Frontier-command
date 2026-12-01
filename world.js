// =======================================================================
// WORLD: MAP, GPS, RENDER & SHARED HELPERS
// =======================================================================

var map = null, hexLayer = null, structLayer = null, squadLayer = null, vectorLayer = null, waveLayer = null, marchLayer = null, siegeLayer = null, playerMarker = null;

function initMapIfNeeded() {
  if (map || typeof L === 'undefined') return;
  map = L.map('map', { zoomControl: false, attributionControl: false }).setView([38.0049, -121.8058], 15);
  map.on('zoom zoomend', applySpriteScale);
  applySpriteScale();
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
    var coords = h3.cellToBoundary(h3Index); // cellToBoundary already returns [lat, lng] for Leaflet; the swap sent every hex off-map
    var color, fill;
    if (data.isCitadel && data.owner === syndicate) { color = '#ffaa00'; fill = 0.45; }
    else if (data.isCitadel) { color = '#d946ef'; fill = 0.45; }
    else if (data.owner === syndicate) { color = '#00ff88'; fill = 0.25; }
    else if (data.owner === 'NPC') { color = '#ff3b3b'; fill = 0.14; }
    else { color = '#d946ef'; fill = 0.2; }
    if (activeSieges && activeSieges[h3Index]) { color = '#ff3b3b'; fill = 0.5; }
    if (selectedHex && h3Index === selectedHex) fill += 0.22;
    var poly = L.polygon(coords, { color: color, weight: h3Index === selectedHex ? 3 : 1, fillColor: color, fillOpacity: fill }).addTo(hexLayer);
    poly.on('click', function(e) { L.DomEvent.stopPropagation(e); selectHex(h3Index); });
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
  applySpriteScale();
}

// v0.9.2: restores the v0.6.4 feature where building sprites keep their
// proportion to the hex grid and scale with every zoom level.
function applySpriteScale() {
  if (!map || !map.getZoom) return;
  var s = Math.pow(2, map.getZoom() - 15);
  if (s < 0.5) s = 0.5;
  if (s > 3) s = 3;
  var els = document.querySelectorAll('.struct-sprite');
  for (var i = 0; i < els.length; i++) {
    els[i].style.transform = 'scale(' + s + ')';
    els[i].style.transformOrigin = '50% 85%';
  }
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
      var rpoly = L.polygon(coords, { color: col, weight: 1, fillColor: col, fillOpacity: 0.22, dashArray: '4, 4' }).addTo(hexLayer);
      rpoly.on('click', function(e) { L.DomEvent.stopPropagation(e); selectHex(nx); });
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
  reconScan();
  if (!selectedHex || selectedHex !== hex) selectHex(hex);
}

// SIM-WALK fallback: click the map to move your marker (default spawn Antioch, CA)
var SIM_WALK_SPAWN = { lat: 38.0049, lng: -121.8058 };
function toggleSimMode() {
  simMode = !simMode;
  document.getElementById('sim-toggle').textContent = simMode ? 'GPS: SIM' : 'GPS: LIVE';
  if (simMode) {
    if (gpsWatchId !== null && navigator.geolocation) { navigator.geolocation.clearWatch(gpsWatchId); gpsWatchId = null; }
    if (!playerPos) playerPos = Object.assign({}, SIM_WALK_SPAWN);
    log('SIM-WALK: tap the map to move. Tap Center to return.');
    map.on('click', function(e) { playerPos = { lat: e.latlng.lat, lng: e.latlng.lng }; updateSelfMarker(); applyNewPosition(); });
    applyNewPosition();
  } else {
    map.off('click');
    log('Live GPS restored.');
    startGpsTracking();
  }
}

function centerOnMe() {
  if (playerPos && map) map.setView([playerPos.lat, playerPos.lng], 16);
}

function broadcastPosition() {
  if (!callsign || !playerPos || !rootRef) return;
  rootRef.child('players/' + callsign).update({ callsign: callsign, syndicate: syndicate, lat: playerPos.lat, lng: playerPos.lng, updatedAt: Date.now() });
}

// ---- shared helpers ----
function shortHex(h3Index) { return h3Index.slice(-5).toUpperCase(); }

// A structure is offline while under construction (builtAt/onlineAt set)
function isOnline(h) { return !h.onlineAt || h.onlineAt <= Date.now(); }

function onSite(h3Index) {
  if (!playerPos || typeof h3 === 'undefined') return false;
  return h3.latLngToCell(playerPos.lat, playerPos.lng, H3_RES) === h3Index;
}

function isSyndicateLeader() {
  var allies = Object.keys(livePlayers).filter(function(k) { return livePlayers[k].syndicate === syndicate; }).sort();
  return !allies[0] || allies[0] === callsign;
}

function getHexInfo(h3Index) {
  if (worldHexes[h3Index]) return worldHexes[h3Index];
  var hash = 0;
  for (var i = 0; i < h3Index.length; i++) hash = ((hash << 5) - hash) + h3Index.charCodeAt(i);
  var resources = ['Tiberium Vein', 'Vespene Vent', 'Salvage Yard', 'Black Market Node'];
  return { owner: 'NPC', npcPower: (Math.abs(hash) % 4) + 1, resource: resources[Math.abs(hash) % resources.length], isCitadel: false, structure: null, tier: 1, garrison: 0, garrisonMechs: 0, garrisonRpgs: 0 };
}

function getHexDefense(h3Index, data) {
  var tier = data.tier || 1;
  var base = data.owner === 'NPC' ? data.npcPower : ((data.garrison || 0) + (data.garrisonMechs || 0) * 2 + (data.garrisonRpgs || 0));
  if (data.owner !== 'NPC' && base <= 0) base = 2;
  if (data.isCitadel) base = Math.max(base, 20);
  if (data.isOutpost) base = Math.max(base, CFG.OUTPOST_DEF);
  if (data.structure === 'PRISM' && isOnline(data)) base += (4 * tier);
  if (data.structure === 'SHIELD' && isOnline(data)) base += (3 * tier);
  if (data.owner !== 'NPC' && typeof h3 !== 'undefined') {
    var adjPrism = 0;
    h3.gridDisk(h3Index, 1).forEach(function(n) {
      var nb = worldHexes[n];
      if (nb && nb.owner === data.owner && nb.structure === 'PRISM' && isOnline(nb)) {
        adjPrism = Math.max(adjPrism, CFG.PRISM_ADJ_DEF * (nb.tier || 1));
      }
    });
    base += adjPrism;
  }
  if (data.owner !== 'NPC' && data.structure !== 'SHIELD' && isHexShielded(h3Index, data.owner)) base += CFG.GARRISON_ALLY_BONUS;
  return base;
}

function isHexShielded(h3Index, ownerSyndicate) {
  if (typeof h3 === 'undefined') return false;
  return h3.gridDisk(h3Index, 1).some(function(n) {
    return worldHexes[n] && worldHexes[n].owner === ownerSyndicate && worldHexes[n].structure === 'SHIELD' && isOnline(worldHexes[n]);
  });
}

function checkCommandLink() {
  if (!syndicateData.citadelHex || typeof h3 === 'undefined') { commandLinkActive = false; document.getElementById('link-badge').style.display = 'none'; return; }
  var allies = Object.values(livePlayers).filter(function(p) { return p.syndicate === syndicate && h3.latLngToCell(p.lat, p.lng, H3_RES) === syndicateData.citadelHex; });
  commandLinkActive = allies.length >= 2;
  document.getElementById('link-badge').style.display = commandLinkActive ? 'inline-block' : 'none';
}

function drawLaser(lat1, lng1, lat2, lng2, color) {
  if (!vectorLayer) return;
  var line = L.polyline([[lat1, lng1], [lat2, lng2]], { color: color, weight: 3, dashArray: '6, 6', opacity: 0.95 }).addTo(vectorLayer);
  var pulse = L.circleMarker([lat2, lng2], { radius: 14, color: color, fillColor: color, fillOpacity: 0.35 }).addTo(vectorLayer);
  setTimeout(function() { vectorLayer.removeLayer(line); vectorLayer.removeLayer(pulse); }, 4500);
}

function pushFeed(msg) { if (rootRef) rootRef.child('feed').push({ msg: msg, ts: Date.now() }); }

function log(msg) { var el = document.getElementById('log'); if (el) el.textContent = '> ' + msg; }

function updateHUD() {
  document.getElementById('credits').textContent = syndicateData.credits || 0;
  document.getElementById('tiberium').textContent = syndicateData.tiberium || 0;
  document.getElementById('squads').textContent = syndicateData.squads || 0;
  document.getElementById('mechs').textContent = syndicateData.mechs || 0;
  var rEl = document.getElementById('rpgs'); if (rEl) rEl.textContent = syndicateData.rpgs || 0;
  var pEl = document.getElementById('power-val');
  var pStat = document.getElementById('power-stat');
  pEl.textContent = powerStats.used + '/' + powerStats.cap;
  pStat.className = powerStats.lowPower ? 'stat red' : 'stat';
  var bar = document.getElementById('citadel-hp-fill');
  if (bar) {
    var hp = syndicateData.citadelHp == null ? CFG.CITADEL_MAX_HP : syndicateData.citadelHp;
    var pct = Math.max(0, Math.min(100, Math.round((hp / CFG.CITADEL_MAX_HP) * 100)));
    bar.style.width = pct + '%';
    bar.style.background = pct > 60 ? '#00ff88' : (pct > 30 ? '#ffaa00' : '#ff3b3b');
  }
  var stat = document.getElementById('citadel-hp-stat');
  if (stat) stat.style.display = syndicateData.citadelHex ? 'inline-block' : 'none';
}
