// =======================================================================
// WORLD: MAP, GPS, GRID RENDER & SHARED HELPERS
// =======================================================================

function startGameWorld_ready() { return typeof startGameWorld === 'function'; }

// v0.6.4: buildings and units scale with the map so they keep their
// proportion to the hex grid at every zoom level.
function applySpriteScale() {
  if (!map || !map.getZoom) return;
  var s = Math.pow(2, map.getZoom() - 16);
  if (s < 0.35) s = 0.35;
  if (s > 4) s = 4;
  document.documentElement.style.setProperty('--scl', s);
}

function initMapIfNeeded() {
  if (map || typeof L === 'undefined') return;
  map = L.map('map', { zoomControl: false }).setView([38.0049, -121.8058], 16);
  map.on('zoom zoomend', applySpriteScale);
  applySpriteScale();
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
  hexLayer = L.layerGroup().addTo(map);
  structLayer = L.layerGroup().addTo(map);
  squadLayer = L.layerGroup().addTo(map);
  vectorLayer = L.layerGroup().addTo(map);
  waveLayer = L.layerGroup().addTo(map);
  marchLayer = L.layerGroup().addTo(map);
  siegeLayer = L.layerGroup().addTo(map);
  playerMarker = L.circleMarker([38.0049, -121.8058], { radius: 8, color: '#00f0ff', fillColor: '#00f0ff', fillOpacity: 0.95, className: 'player-dot' }).addTo(map);
  map.on('click', function(e) {
    if (!simMode) return;
    applyNewPosition(e.latlng.lat, e.latlng.lng, false);
    if (typeof h3 !== 'undefined') selectHex(h3.latLngToCell(e.latlng.lat, e.latlng.lng, H3_RES));
  });
}

function startGpsTracking() {
  if (!('geolocation' in navigator)) { enableSimFallback(); return; }
  if (gpsWatchId !== null) return;
  navigator.geolocation.getCurrentPosition(function(pos) {
    applyNewPosition(pos.coords.latitude, pos.coords.longitude, true);
    hasGpsLock = true;
    log('Live GPS locked!');
  }, function() { enableSimFallback(); }, { enableHighAccuracy: true, timeout: 10000 });
  gpsWatchId = navigator.geolocation.watchPosition(function(pos) {
    if (!simMode) {
      var firstFix = !hasGpsLock; hasGpsLock = true;
      applyNewPosition(pos.coords.latitude, pos.coords.longitude, firstFix);
    }
  }, null, { enableHighAccuracy: true });
}

function stopGpsTracking() {
  if (gpsWatchId !== null && navigator.geolocation) {
    navigator.geolocation.clearWatch(gpsWatchId);
    gpsWatchId = null;
  }
}

function enableSimFallback() {
  if (!playerPos) {
    playerPos = { lat: 38.0049, lng: -121.8058 };
    if (playerMarker) playerMarker.setLatLng([playerPos.lat, playerPos.lng]);
  }
  simMode = true;
  var btn = document.getElementById('sim-toggle');
  btn.textContent = 'SIM-WALK: ON';
  btn.classList.add('active');
  applyNewPosition(playerPos.lat, playerPos.lng, false);
}

function applyNewPosition(lat, lng, panMap) {
  playerPos = { lat: lat, lng: lng };
  if (playerMarker) playerMarker.setLatLng([lat, lng]);
  if (panMap && map) map.setView([lat, lng], 16);
  broadcastPosition();
  if (typeof reconScan === 'function') reconScan();
  renderGrid();
  if (typeof h3 !== 'undefined') {
    var myHex = h3.latLngToCell(lat, lng, H3_RES);
    if (!selectedHex) selectHex(myHex);
    renderSieges();
  }
}

function centerOnMe() {
  if (!map) return;
  if (playerPos) map.setView([playerPos.lat, playerPos.lng], 16);
  else if (syndicateData.citadelHex && typeof h3 !== 'undefined') {
    var c = h3.cellToLatLng(syndicateData.citadelHex); map.setView([c[0], c[1]], 16);
  }
}

function toggleSimMode() {
  simMode = !simMode;
  var btn = document.getElementById('sim-toggle');
  btn.textContent = simMode ? 'SIM-WALK: ON' : 'GPS: LIVE';
  btn.classList.toggle('active', simMode);
  log(simMode ? 'Sim-Walk ON: Tap map to move.' : 'Live GPS ON.');
  if (simMode) stopGpsTracking();
  else startGpsTracking();
}

// ---- helpers ----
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
  return { owner: 'NPC', npcPower: (Math.abs(hash) % 4) + 1, resource: resources[Math.abs(hash) % resources.length], isCitadel: false, structure: null, tier: 1, garrison: 0, garrisonMechs: 0 };
}

function getHexDefense(h3Index, data) {
  var tier = data.tier || 1;
  var base = data.owner === 'NPC' ? data.npcPower : ((data.garrison || 0) + (data.garrisonMechs || 0) * 2);
  if (data.owner !== 'NPC' && base <= 0) base = 2;
  if (data.isCitadel) base = Math.max(base, 20);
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

function broadcastPosition() {
  if (!callsign || !playerPos || !rootRef) return;
  rootRef.child('players/' + callsign).update({ callsign: callsign, syndicate: syndicate, lat: playerPos.lat, lng: playerPos.lng, updatedAt: Date.now() });
}

function flashHex(h3Index, color) {
  if (!hexLayer || typeof h3 === 'undefined') return;
  var flash = L.polygon(h3.cellToBoundary(h3Index), { color: color || '#ffffff', weight: 3, fillOpacity: 0.55, className: 'capture-flash' }).addTo(hexLayer);
  setTimeout(function() { hexLayer.removeLayer(flash); }, 1200);
}

function renderGrid() {
  if (!hexLayer || !structLayer || typeof h3 === 'undefined') return;
  hexLayer.clearLayers(); structLayer.clearLayers();
  var anchor = playerPos || (syndicateData.citadelHex ? { lat: h3.cellToLatLng(syndicateData.citadelHex)[0], lng: h3.cellToLatLng(syndicateData.citadelHex)[1] } : { lat: 38.0049, lng: -121.8058 });
  var scanRadius = hasBuilding('RADAR') ? (getHighestTier('RADAR') >= 2 ? 6 : 5) : 4;
  var nearbyHexes = h3.gridDisk(h3.latLngToCell(anchor.lat, anchor.lng, H3_RES), scanRadius);

  nearbyHexes.forEach(function(h3Index) {
    var data = getHexInfo(h3Index);
    var color = '#ff3b3b', fillOpacity = 0.14;
    if (data.isCitadel && data.owner === syndicate) { color = '#ffaa00'; fillOpacity = 0.45; }
    else if (data.isCitadel) { color = '#d946ef'; fillOpacity = 0.45; }
    else if (data.owner === syndicate) {
      color = isHexShielded(h3Index, syndicate) ? '#60a5fa' : '#00f0ff';
      fillOpacity = 0.28;
    } else if (data.owner !== 'NPC') { color = '#d946ef'; fillOpacity = 0.28; }
    if (activeSieges && activeSieges[h3Index]) { fillOpacity = 0.5; color = '#ff3b3b'; }
    if (h3Index === selectedHex) fillOpacity += 0.22;

    var poly = L.polygon(h3.cellToBoundary(h3Index), { color: color, weight: h3Index === selectedHex ? 3 : 1.5, fillColor: color, fillOpacity: fillOpacity }).addTo(hexLayer);
    poly.on('click', function(e) { L.DomEvent.stopPropagation(e); selectHex(h3Index); });

    if (data.isCitadel || data.structure || ((data.garrison || 0) > 0 && data.owner !== 'NPC')) {
      var c = h3.cellToLatLng(h3Index);
      var tierTag = (data.tier && data.tier > 1) ? ' T' + data.tier : '';
      var garTag = (data.owner !== 'NPC' && (data.garrison || 0) + (data.garrisonMechs || 0) > 0) ? ' [' + ((data.garrison || 0) + (data.garrisonMechs || 0) * 2) + 'P]' : '';
      var bInfo = data.structure ? BUILDINGS[data.structure] : null;
      var constructing = data.onlineAt && data.onlineAt > Date.now();
      var badge = data.isCitadel ? 'CITADEL' : (constructing ? 'BUILD ' + Math.max(1, Math.ceil((data.onlineAt - Date.now()) / 60000)) + 'm' : ((bInfo ? bInfo.icon : data.structure) + tierTag));
      badge += garTag;
      var cls = data.isCitadel ? 'struct-icon refinery' : ('struct-icon ' + (constructing ? 'construction' : (bInfo ? bInfo.cls : '')));
      var sprite = data.isCitadel ? 'bld-citadel.webp' : (constructing ? null : (bInfo && bInfo.img ? bInfo.img : null));
      if (!sprite && data.owner !== 'NPC' && (data.garrison || 0) + (data.garrisonMechs || 0) > 0) {
        sprite = (data.garrisonMechs || 0) > 0 ? 'unit-mech.webp' : 'unit-infantry.webp';
      }
      if (sprite) {
        L.marker([c[0], c[1]], { interactive: false, icon: L.divIcon({ className: '', html: '<div class="struct-sprite" data-asset="' + sprite + '"></div>', iconSize: [56, 56], iconAnchor: [28, 46] }) }).addTo(structLayer);
      }
      L.marker([c[0], c[1]], { interactive: false, icon: L.divIcon({ className: '', html: '<div class="' + cls + '">' + badge + '</div>', iconSize: [110, 18], iconAnchor: [55, 9] }) }).addTo(structLayer);
    }
  });
  if (typeof loadFCAssets === 'function') loadFCAssets();
}

function renderPlayers() {
  if (!squadLayer) return;
  squadLayer.clearLayers();
  Object.values(livePlayers).forEach(function(p) {
    if (p.callsign === callsign) return;
    var isAlly = p.syndicate === syndicate;
    var ref = playerPos || { lat: 0, lng: 0 };
    var same = Math.abs(p.lat - ref.lat) < 0.0001 && Math.abs(p.lng - ref.lng) < 0.0001;
    L.circleMarker([same ? p.lat + 0.00018 : p.lat, same ? p.lng + 0.00018 : p.lng], {
      radius: 8, color: isAlly ? '#00ff88' : '#d946ef', fillColor: isAlly ? '#00ff88' : '#d946ef', fillOpacity: 0.95
    }).bindTooltip(p.callsign + ' [' + p.syndicate + ']', { permanent: true, direction: 'top' }).addTo(squadLayer);
  });
}

function log(msg) { var el = document.getElementById('log'); if (el) el.textContent = '> ' + msg; }

function updateHUD() {
  document.getElementById('credits').textContent = syndicateData.credits || 0;
  document.getElementById('tiberium').textContent = syndicateData.tiberium || 0;
  document.getElementById('squads').textContent = syndicateData.squads || 0;
  document.getElementById('mechs').textContent = syndicateData.mechs || 0;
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
