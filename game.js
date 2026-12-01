// =======================================================================
// SCRIPT 2: GAME WORLD, BUILDINGS & WAVE ENGINE
// =======================================================================

var BUILDINGS = {
  POWER:    { name: 'Power Plant',  icon: 'POWER',    cls: 'power',    cr: 250, tib: 0,   pwrGen: 12, pwrUse: 0 },
  REFINERY: { name: 'Refinery',     icon: 'REFINERY', cls: 'refinery', cr: 400, tib: 0,   pwrGen: 0,  pwrUse: 2 },
  PRISM:    { name: 'Prism Tower',  icon: 'PRISM',    cls: 'prism',    cr: 500, tib: 100, pwrGen: 0,  pwrUse: 4 },
  FACTORY:  { name: 'War Factory',  icon: 'FACTORY',  cls: 'factory',  cr: 600, tib: 150, pwrGen: 0,  pwrUse: 5 },
  RADAR:    { name: 'Radar Array',  icon: 'RADAR',    cls: 'radar',    cr: 450, tib: 100, pwrGen: 0,  pwrUse: 3 },
  SHIELD:   { name: 'Shield Gen',   icon: 'SHIELD',   cls: 'shield',   cr: 500, tib: 200, pwrGen: 0,  pwrUse: 5 }
};

var playerPos = null, hasGpsLock = false, simMode = false, selectedHex = null;
var H3_RES = 9;
var syndicateData = { credits: 1500, tiberium: 250, squads: 3, mechs: 0, citadelHex: null };
var worldHexes = {}, livePlayers = {}, activeWaves = {};
var commandLinkActive = false, waveLoopTimer = null;
var powerStats = { used: 0, cap: 10, lowPower: false };

var map = null, hexLayer = null, structLayer = null, squadLayer = null, vectorLayer = null, waveLayer = null, playerMarker = null;

function startGameWorld() {
  initMapIfNeeded();
  if (map) setTimeout(function() { map.invalidateSize(); }, 150);
  startGpsTracking();
  startRealtimeSync();
  log('PIN verified. Uplink established for ' + callsign + ' [' + syndicate + '].');
}

function initMapIfNeeded() {
  if (map || typeof L === 'undefined') return;
  map = L.map('map', { zoomControl: false }).setView([38.0049, -121.8058], 16);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
  hexLayer = L.layerGroup().addTo(map);
  structLayer = L.layerGroup().addTo(map);
  squadLayer = L.layerGroup().addTo(map);
  vectorLayer = L.layerGroup().addTo(map);
  waveLayer = L.layerGroup().addTo(map);
  playerMarker = L.circleMarker([38.0049, -121.8058], { radius: 8, color: '#00f0ff', fillColor: '#00f0ff', fillOpacity: 0.95 }).addTo(map);
  map.on('click', function(e) {
    if (!simMode) return;
    applyNewPosition(e.latlng.lat, e.latlng.lng, false);
    if (typeof h3 !== 'undefined') selectHex(h3.latLngToCell(e.latlng.lat, e.latlng.lng, H3_RES));
  });
}

function startGpsTracking() {
  if (!('geolocation' in navigator)) { enableSimFallback(); return; }
  navigator.geolocation.getCurrentPosition(function(pos) {
    applyNewPosition(pos.coords.latitude, pos.coords.longitude, true);
    hasGpsLock = true;
    log('Live GPS locked!');
  }, function() { enableSimFallback(); }, { enableHighAccuracy: true, timeout: 10000 });
  navigator.geolocation.watchPosition(function(pos) {
    if (!simMode) {
      var firstFix = !hasGpsLock; hasGpsLock = true;
      applyNewPosition(pos.coords.latitude, pos.coords.longitude, firstFix);
    }
  }, null, { enableHighAccuracy: true });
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
  renderGrid();
}

function applyNewPosition(lat, lng, panMap) {
  playerPos = { lat: lat, lng: lng };
  if (playerMarker) playerMarker.setLatLng([lat, lng]);
  if (panMap && map) map.setView([lat, lng], 16);
  broadcastPosition();
  renderGrid();
  if (!selectedHex && typeof h3 !== 'undefined') selectHex(h3.latLngToCell(lat, lng, H3_RES));
}

function centerOnMe() {
  if (!map) return;
  if (playerPos) map.setView([playerPos.lat, playerPos.lng], 16);
  else if (syndicateData.citadelHex && typeof h3 !== 'undefined') {
    var c = h3.cellToLatLng(syndicateData.citadelHex); map.setView([c[0], c[1]], 16);
  }
}

function startRealtimeSync() {
  var syndRef = rootRef.child('syndicates/' + syndicate);
  syndRef.once('value', function(snap) {
    if (!snap.exists()) syndRef.set({ credits: 1500, tiberium: 250, squads: 3, mechs: 0, citadelHex: null });
  });
  syndRef.on('value', function(snap) {
    if (snap.exists()) {
      var hadCitadel = !!syndicateData.citadelHex;
      syndicateData = Object.assign({ credits: 1500, tiberium: 250, squads: 3, mechs: 0, citadelHex: null }, snap.val());
      if (!hadCitadel && syndicateData.citadelHex && !hasGpsLock && map && typeof h3 !== 'undefined') {
        var c = h3.cellToLatLng(syndicateData.citadelHex); map.setView([c[0], c[1]], 16);
      }
      recalcPower(); checkCommandLink(); updateHUD(); renderGrid();
      if (selectedHex) selectHex(selectedHex);
    }
  });
  rootRef.child('world/hexes').on('value', function(snap) {
    worldHexes = snap.val() || {};
    recalcPower(); updateHUD(); renderGrid();
    if (selectedHex) selectHex(selectedHex);
  });
  rootRef.child('players').on('value', function(snap) { livePlayers = snap.val() || {}; checkCommandLink(); renderPlayers(); });
  rootRef.child('waves/' + syndicate).on('value', function(snap) { activeWaves = snap.val() || {}; renderWaves(); manageWaveTicker(); });
  rootRef.child('feed').limitToLast(1).on('child_added', function(snap) { if (snap.val() && snap.val().msg) log(snap.val().msg); });
  rootRef.child('dispatches').limitToLast(6).on('child_added', function(snap) {
    var d = snap.val();
    if (!d || Date.now() - d.ts > 15000) return;
    drawLaser(d.fromLat, d.fromLng, d.toLat, d.toLng, d.color || (d.syndicate === syndicate ? '#00ff88' : '#d946ef'));
  });
}

function recalcPower() {
  var cap = 10, used = 0;
  Object.values(worldHexes).forEach(function(h) {
    if (h.owner === syndicate && h.structure && BUILDINGS[h.structure]) {
      var tier = h.tier || 1;
      var b = BUILDINGS[h.structure];
      cap += b.pwrGen * tier;
      used += b.pwrUse * tier;
    }
  });
  powerStats = { used: used, cap: cap, lowPower: used > cap };
}

function hasBuilding(type) {
  return Object.values(worldHexes).some(function(h) { return h.owner === syndicate && h.structure === type; });
}

function getHighestTier(type) {
  var max = 0;
  Object.values(worldHexes).forEach(function(h) {
    if (h.owner === syndicate && h.structure === type) max = Math.max(max, h.tier || 1);
  });
  return max;
}

function isHexShielded(h3Index, ownerSyndicate) {
  if (typeof h3 === 'undefined') return false;
  return h3.gridDisk(h3Index, 1).some(function(n) {
    return worldHexes[n] && worldHexes[n].owner === ownerSyndicate && worldHexes[n].structure === 'SHIELD';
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

function pushFeed(msg) { rootRef.child('feed').push({ msg: msg, ts: Date.now() }); }

function broadcastPosition() {
  if (!callsign || !playerPos || !rootRef) return;
  rootRef.child('players/' + callsign).set({ callsign: callsign, syndicate: syndicate, lat: playerPos.lat, lng: playerPos.lng, updatedAt: Date.now() });
}

function getHexInfo(h3Index) {
  if (worldHexes[h3Index]) return worldHexes[h3Index];
  var hash = 0;
  for (var i = 0; i < h3Index.length; i++) hash = ((hash << 5) - hash) + h3Index.charCodeAt(i);
  var resources = ['Tiberium Vein', 'Vespene Vent', 'Salvage Yard', 'Black Market Node'];
  return { owner: 'NPC', npcPower: (Math.abs(hash) % 4) + 1, resource: resources[Math.abs(hash) % resources.length], isCitadel: false, structure: null, tier: 1, garrison: 0 };
}

function getHexDefense(h3Index, data) {
  var tier = data.tier || 1;
  var base = data.owner === 'NPC' ? data.npcPower : (data.garrison || 2);
  if (data.structure === 'PRISM') base += (4 * tier);
  if (data.structure === 'SHIELD') base += (3 * tier);
  if (data.owner !== 'NPC' && data.structure !== 'SHIELD' && isHexShielded(h3Index, data.owner)) base += 3;
  return base;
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
    if (h3Index === selectedHex) fillOpacity += 0.22;

    var poly = L.polygon(h3.cellToBoundary(h3Index), { color: color, weight: h3Index === selectedHex ? 3 : 1.5, fillColor: color, fillOpacity: fillOpacity }).addTo(hexLayer);
    poly.on('click', function(e) { L.DomEvent.stopPropagation(e); selectHex(h3Index); });

    if (data.isCitadel || data.structure) {
      var c = h3.cellToLatLng(h3Index);
      var tierTag = (data.tier && data.tier > 1) ? ' T' + data.tier : '';
      var bInfo = data.structure ? BUILDINGS[data.structure] : null;
      var badge = data.isCitadel ? 'CITADEL' : ((bInfo ? bInfo.icon : data.structure) + tierTag);
      var cls = data.isCitadel ? 'struct-icon refinery' : ('struct-icon ' + (bInfo ? bInfo.cls : ''));
      L.marker([c[0], c[1]], { interactive: false, icon: L.divIcon({ className: '', html: '<div class="' + cls + '">' + badge + '</div>', iconSize: [86, 18], iconAnchor: [43, 9] }) }).addTo(structLayer);
    }
  });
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

function selectHex(h3Index) {
  selectedHex = h3Index;
  var data = getHexInfo(h3Index);
  var playerHex = playerPos && typeof h3 !== 'undefined' ? h3.latLngToCell(playerPos.lat, playerPos.lng, H3_RES) : null;
  var onSite = (playerHex === h3Index);
  var info = '<strong>SECTOR ' + h3Index.slice(-5).toUpperCase() + '</strong> | Owner: <strong>' + data.owner + '</strong> | ' + data.resource;

  if (data.isCitadel) {
    info += ' | <strong>SANCTUARY CITADEL</strong>';
  } else if (data.owner === syndicate) {
    var bName = data.structure && BUILDINGS[data.structure] ? (BUILDINGS[data.structure].name + ' (Tier ' + (data.tier || 1) + ')') : 'Empty Build Slot';
    var shielded = isHexShielded(h3Index, syndicate) ? ' | Shielded' : '';
    info += ' | <strong>' + bName + '</strong> | Def: ' + getHexDefense(h3Index, data) + shielded;
  } else {
    var def = getHexDefense(h3Index, data);
    var shieldLock = (data.owner !== 'NPC' && data.structure !== 'SHIELD' && isHexShielded(h3Index, data.owner)) ? ' [SHIELD-LOCKED]' : '';
    info += ' | Defense: ' + def + ' PWR ' + (onSite ? '[ON-SITE]' : '') + shieldLock;
  }

  document.getElementById('sector-info').innerHTML = info;
  renderActionButtons(h3Index, data, onSite);
  renderGrid();
}

function renderActionButtons(h3Index, data, onSite) {
  var container = document.getElementById('action-buttons');
  var html = '';

  if (!syndicateData.citadelHex) {
    html += '<button type="button" class="amber" onclick="foundCitadel()">Found Citadel (Here)</button>';
  } else if (playerPos && typeof h3 !== 'undefined' && h3.latLngToCell(playerPos.lat, playerPos.lng, H3_RES) !== syndicateData.citadelHex) {
    html += '<button type="button" class="amber" onclick="relocateCitadel()">Relocate Citadel Here</button>';
  }

  if (data.owner !== syndicate && !data.isCitadel && syndicateData.citadelHex && typeof h3 !== 'undefined') {
    var borders = h3.gridDisk(h3Index, 1).some(function(n) { return worldHexes[n] && worldHexes[n].owner === syndicate; });
    var shieldBlocked = (data.owner !== 'NPC' && data.structure !== 'SHIELD' && isHexShielded(h3Index, data.owner));
    if (shieldBlocked) {
      html += '<button type="button" disabled style="opacity:0.45">Destroy Enemy Shield Gen First</button>';
    } else if (borders) {
      var baseDef = getHexDefense(h3Index, data);
      var reqPower = onSite ? Math.max(1, baseDef - 1) : baseDef;
      var label = data.owner === 'NPC' ? 'Annex' : 'Push ' + data.owner;
      html += '<button type="button" class="red" onclick="assaultHex(\'' + h3Index + '\', ' + reqPower + ', ' + onSite + ')">' + (onSite ? 'Drop:' : 'Attack:') + ' ' + label + ' (' + reqPower + ' PWR)</button>';
    } else {
      html += '<button type="button" disabled style="opacity:0.4">Must Border Turf</button>';
    }
  }

  if (data.owner === syndicate && !data.isCitadel && !data.structure) {
    html += '<button type="button" class="amber" onclick="buildStructure(\'' + h3Index + '\', \'POWER\')">Power (250 CR)</button>';
    html += '<button type="button" class="amber" onclick="buildStructure(\'' + h3Index + '\', \'REFINERY\')">Refinery (400 CR)</button>';
    html += '<button type="button" onclick="buildStructure(\'' + h3Index + '\', \'PRISM\')">Prism (500 CR/100 TIB)</button>';
    html += '<button type="button" class="green" onclick="buildStructure(\'' + h3Index + '\', \'FACTORY\')">Factory (600 CR/150 TIB)</button>';
    html += '<button type="button" class="blue" onclick="buildStructure(\'' + h3Index + '\', \'RADAR\')">Radar (450 CR/100 TIB)</button>';
    html += '<button type="button" class="blue" onclick="buildStructure(\'' + h3Index + '\', \'SHIELD\')">Shield (500 CR/200 TIB)</button>';
  }

  if (data.owner === syndicate && !data.isCitadel && data.structure && BUILDINGS[data.structure]) {
    var curTier = data.tier || 1;
    var b = BUILDINGS[data.structure];
    if (curTier < 3) {
      var upCr = Math.round(b.cr * (curTier === 1 ? 1.5 : 2.2));
      var upTib = Math.round(b.tib * (curTier === 1 ? 1.5 : 2.2));
      var costTxt = upTib > 0 ? (upCr + ' CR/' + upTib + ' TIB') : (upCr + ' CR');
      html += '<button type="button" class="amber" onclick="upgradeStructure(\'' + h3Index + '\')">Upgrade T' + (curTier + 1) + ' (' + costTxt + ')</button>';
    } else {
      html += '<button type="button" disabled style="opacity:0.6">MAX TIER 3</button>';
    }
    html += '<button type="button" class="red" onclick="salvageStructure(\'' + h3Index + '\')">Salvage (+50%)</button>';
  }

  var sqdCost = hasBuilding('FACTORY') ? 225 : 300;
  html += '<button type="button" onclick="trainSquad(' + sqdCost + ')">+1 Squad (' + sqdCost + ' CR)</button>';
  if (hasBuilding('FACTORY')) {
    html += '<button type="button" class="green" onclick="trainMech()">+1 Heavy Mech (500 CR/100 TIB)</button>';
  }
  html += '<button type="button" class="green" onclick="collectIncome()">Harvest Yield</button>';
  if (syndicateData.citadelHex) {
    html += '<button type="button" class="red" onclick="spawnWave()">Trigger Wave</button>';
  }

  container.innerHTML = html;
}

function foundCitadel() {
  if (!playerPos) return log('Wait for GPS fix.');
  if (syndicateData.citadelHex) return log('Citadel already exists.');
  var hex = h3.latLngToCell(playerPos.lat, playerPos.lng, H3_RES);
  rootRef.child('syndicates/' + syndicate + '/citadelHex').set(hex);
  rootRef.child('world/hexes/' + hex).set({ owner: syndicate, isCitadel: true, resource: 'Command Citadel Core', garrison: 99, structure: null, tier: 1 });
  pushFeed(callsign + ' established [' + syndicate + '] Home Citadel!');
}

function relocateCitadel() {
  if (!playerPos || !confirm('Move Home Citadel to your current location?')) return;
  var oldHex = syndicateData.citadelHex, newHex = h3.latLngToCell(playerPos.lat, playerPos.lng, H3_RES);
  if (oldHex) rootRef.child('world/hexes/' + oldHex).remove();
  rootRef.child('syndicates/' + syndicate + '/citadelHex').set(newHex);
  rootRef.child('world/hexes/' + newHex).set({ owner: syndicate, isCitadel: true, resource: 'Command Citadel Core', garrison: 99, structure: null, tier: 1 });
  pushFeed(callsign + ' relocated [' + syndicate + '] Citadel!');
  selectHex(newHex);
}

function buildStructure(h3Index, type) {
  var b = BUILDINGS[type];
  if (!b) return;
  if (syndicateData.credits < b.cr || syndicateData.tiberium < b.tib) {
    return log('Need ' + b.cr + ' CR' + (b.tib > 0 ? ' & ' + b.tib + ' TIB' : '') + ' for ' + b.name + '.');
  }
  rootRef.child('syndicates/' + syndicate).update({
    credits: syndicateData.credits - b.cr,
    tiberium: syndicateData.tiberium - b.tib
  });
  rootRef.child('world/hexes/' + h3Index).update({ structure: type, tier: 1 });
  var pwrWarn = (powerStats.used + b.pwrUse > powerStats.cap) ? ' LOW POWER - Build a Power Plant!' : '';
  pushFeed(callsign + ' built ' + b.name + ' at ' + h3Index.slice(-5).toUpperCase() + '!' + pwrWarn);
}

function upgradeStructure(h3Index) {
  var data = getHexInfo(h3Index);
  var b = BUILDINGS[data.structure];
  var curTier = data.tier || 1;
  if (!b || curTier >= 3) return;
  var upCr = Math.round(b.cr * (curTier === 1 ? 1.5 : 2.2));
  var upTib = Math.round(b.tib * (curTier === 1 ? 1.5 : 2.2));
  if (syndicateData.credits < upCr || syndicateData.tiberium < upTib) {
    return log('Need ' + upCr + ' CR' + (upTib > 0 ? ' & ' + upTib + ' TIB' : '') + ' to upgrade.');
  }
  rootRef.child('syndicates/' + syndicate).update({
    credits: syndicateData.credits - upCr,
    tiberium: syndicateData.tiberium - upTib
  });
  rootRef.child('world/hexes/' + h3Index).update({ tier: curTier + 1 });
  pushFeed(callsign + ' upgraded ' + b.name + ' to Tier ' + (curTier + 1) + '!');
}

function salvageStructure(h3Index) {
  var data = getHexInfo(h3Index);
  var b = BUILDINGS[data.structure];
  if (!b || !confirm('Salvage ' + b.name + ' for 50% refund?')) return;
  var tier = data.tier || 1;
  rootRef.child('syndicates/' + syndicate).update({
    credits: syndicateData.credits + Math.round(b.cr * tier * 0.5),
    tiberium: syndicateData.tiberium + Math.round(b.tib * tier * 0.5)
  });
  rootRef.child('world/hexes/' + h3Index).update({ structure: null, tier: 1 });
  pushFeed(callsign + ' salvaged ' + b.name + ' at ' + h3Index.slice(-5).toUpperCase() + '.');
}

function assaultHex(h3Index, reqPower, onSite) {
  var totalForce = (syndicateData.squads || 0) + ((syndicateData.mechs || 0) * 2);
  if (totalForce < reqPower) return log('Need ' + reqPower + ' combat power (Squad = 1, Mech = 2).');

  var rem = reqPower;
  var mechsUsed = Math.min(syndicateData.mechs || 0, Math.floor(rem / 2));
  rem -= mechsUsed * 2;
  var squadsUsed = rem;

  var prev = getHexInfo(h3Index).owner, t = h3.cellToLatLng(h3Index), o = playerPos || { lat: t[0], lng: t[1] };
  rootRef.child('dispatches').push({ callsign: callsign, syndicate: syndicate, fromLat: o.lat, fromLng: o.lng, toLat: t[0], toLng: t[1], ts: Date.now() });
  rootRef.child('syndicates/' + syndicate).update({
    squads: (syndicateData.squads || 0) - squadsUsed,
    mechs: (syndicateData.mechs || 0) - mechsUsed,
    credits: syndicateData.credits + (onSite ? 400 : 250)
  });
  rootRef.child('world/hexes/' + h3Index).set({ owner: syndicate, isCitadel: false, resource: getHexInfo(h3Index).resource, garrison: 2, structure: null, tier: 1 });
  pushFeed(callsign + ' [' + syndicate + '] ' + (prev === 'NPC' ? 'annexed' : 'pushed ' + prev + ' at') + ' ' + h3Index.slice(-5).toUpperCase() + '!');
}

function trainSquad(cost) {
  if (syndicateData.credits < cost) return log('Need ' + cost + ' Credits.');
  rootRef.child('syndicates/' + syndicate).update({ credits: syndicateData.credits - cost, squads: (syndicateData.squads || 0) + 1 });
  pushFeed(callsign + ' trained +1 Strike Squad.');
}

function trainMech() {
  if (!hasBuilding('FACTORY')) return log('Build a War Factory first.');
  if (syndicateData.credits < 500 || syndicateData.tiberium < 100) return log('Need 500 CR & 100 TIB.');
  rootRef.child('syndicates/' + syndicate).update({
    credits: syndicateData.credits - 500,
    tiberium: syndicateData.tiberium - 100,
    mechs: (syndicateData.mechs || 0) + 1
  });
  pushFeed(callsign + ' rolled out +1 Heavy Mech (2x Combat Power)!');
}

function collectIncome() {
  var owned = Object.values(worldHexes).filter(function(h) { return h.owner === syndicate; });
  if (!owned.length) return log('Found your Citadel first.');
  var cr = owned.length * 150, tib = owned.length * 40;
  owned.forEach(function(h) {
    if (h.structure === 'REFINERY') {
      var tier = h.tier || 1;
      cr += 200 * tier;
      tib += 80 * tier;
    }
  });
  if (commandLinkActive) { cr = Math.round(cr * 1.25); tib = Math.round(tib * 1.25); }
  rootRef.child('syndicates/' + syndicate).update({ credits: syndicateData.credits + cr, tiberium: syndicateData.tiberium + tib });
  pushFeed(callsign + ' harvested +' + cr + ' CR & +' + tib + ' TIB!');
}

function spawnWave() {
  if (!syndicateData.citadelHex || typeof h3 === 'undefined') return;
  if (Object.keys(activeWaves).length > 0) return log('Wave already inbound!');
  var ringDist = hasBuilding('RADAR') ? 4 : 3;
  var ring = h3.gridRingUnsafe(syndicateData.citadelHex, ringDist);
  rootRef.child('waves/' + syndicate).push({ currentHex: ring[Math.floor(Math.random() * ring.length)], hp: 14, maxHp: 14, lastStep: Date.now() });
  pushFeed('ALERT: Rogue Wave inbound ' + ringDist + ' sectors from [' + syndicate + '] Citadel!');
}

function renderWaves() {
  if (!waveLayer || typeof h3 === 'undefined') return;
  waveLayer.clearLayers();
  Object.values(activeWaves).forEach(function(w) {
    var c = h3.cellToLatLng(w.currentHex);
    L.marker([c[0], c[1]], { icon: L.divIcon({ className: 'wave-icon', html: '' + w.hp, iconSize: [26, 26], iconAnchor: [13, 13] }) })
      .bindTooltip('ROGUE WAVE (' + w.hp + '/' + w.maxHp + ')', { permanent: true, direction: 'bottom' }).addTo(waveLayer);
  });
}

function manageWaveTicker() {
  if (!Object.keys(activeWaves).length) { if (waveLoopTimer) { clearInterval(waveLoopTimer); waveLoopTimer = null; } return; }
  if (waveLoopTimer) return;
  waveLoopTimer = setInterval(function() {
    var allies = Object.keys(livePlayers).filter(function(k) { return livePlayers[k].syndicate === syndicate; }).sort();
    if (allies[0] && allies[0] !== callsign) return;
    Object.entries(activeWaves).forEach(function(entry) {
      var id = entry[0], w = entry[1], waveRef = rootRef.child('waves/' + syndicate + '/' + id);
      var path = h3.gridPathCells(w.currentHex, syndicateData.citadelHex), prismDmg = 0;

      Object.entries(worldHexes).forEach(function(hEntry) {
        var hKey = hEntry[0], hVal = hEntry[1];
        if (hVal.owner === syndicate && hVal.structure === 'PRISM') {
          var tier = hVal.tier || 1;
          var maxRange = tier >= 2 ? 2 : 1;
          var dist = h3.gridDistance(hKey, w.currentHex);
          if (dist <= maxRange) {
            var baseZap = 2 + tier;
            if (powerStats.lowPower) baseZap = Math.max(1, Math.floor(baseZap / 2));
            if (commandLinkActive) baseZap += 1;
            prismDmg += baseZap;
            var p = h3.cellToLatLng(hKey), wc = h3.cellToLatLng(w.currentHex);
            rootRef.child('dispatches').push({ callsign: 'PRISM', syndicate: syndicate, color: '#00f0ff', fromLat: p[0], fromLng: p[1], toLat: wc[0], toLng: wc[1], ts: Date.now() });
          }
        }
      });

      var newHp = w.hp - prismDmg;
      if (newHp <= 0) {
        waveRef.remove();
        rootRef.child('syndicates/' + syndicate).update({ credits: syndicateData.credits + 750, tiberium: syndicateData.tiberium + 200 });
        pushFeed('Prism Grid obliterated Rogue Wave! +750 CR & +200 TIB salvage.');
        return;
      }
      if (path.length <= 2) {
        waveRef.remove();
        if ((syndicateData.squads || 0) > 0) {
          rootRef.child('syndicates/' + syndicate).update({ squads: Math.max(0, syndicateData.squads - 1), credits: syndicateData.credits + 250 });
          pushFeed('Garrison repelled wave (-1 Squad, +250 CR).');
        } else pushFeed('Rogue Wave hit Citadel Dome! No squads lost.');
      } else waveRef.update({ currentHex: path[1], hp: newHp, lastStep: Date.now() });
    });
  }, 4500);
}

function toggleSimMode() {
  simMode = !simMode;
  var btn = document.getElementById('sim-toggle');
  btn.textContent = simMode ? 'SIM-WALK: ON' : 'GPS: LIVE';
  btn.classList.toggle('active', simMode);
  log(simMode ? 'Sim-Walk ON: Tap map to move.' : 'Live GPS ON.');
  if (!simMode) startGpsTracking();
}

function log(msg) { document.getElementById('log').textContent = '> ' + msg; }
function updateHUD() {
  document.getElementById('credits').textContent = syndicateData.credits || 0;
  document.getElementById('tiberium').textContent = syndicateData.tiberium || 0;
  document.getElementById('squads').textContent = syndicateData.squads || 0;
  document.getElementById('mechs').textContent = syndicateData.mechs || 0;
  var pEl = document.getElementById('power-val');
  var pStat = document.getElementById('power-stat');
  pEl.textContent = powerStats.used + '/' + powerStats.cap;
  pStat.className = powerStats.lowPower ? 'stat red' : 'stat';
}
