// =======================================================================
// WAR: GARRISONS, MARCHES, SIEGES & ROGUE WAVES
// =======================================================================

function parseCount(input, max, label) {
  var n = parseInt(input, 10);
  if (isNaN(n) || n < 0) n = 0;
  if (n > max) n = max;
  if (n <= 0) { log('No ' + label + ' sent.'); return 0; }
  return n;
}

// Instant deploy / recall (only valid while the commander stands on the hex)
function deployGarrison(h3Index) {
  var data = getHexInfo(h3Index);
  var maxS = syndicateData.squads || 0;
  if (maxS <= 0) return log('No squads in reserve at the Citadel.');
  var n = parseCount(prompt('Deploy squads to garrison (you have ' + maxS + '):', '1'), maxS, 'squads');
  var m = 0;
  if ((syndicateData.mechs || 0) > 0) m = parseCount(prompt('Deploy mechs too? (you have ' + syndicateData.mechs + ', 0 for none):', '0'), syndicateData.mechs || 0, 'mechs');
  if (n + m <= 0) return;
  rootRef.child('syndicates/' + syndicate).update({
    squads: (syndicateData.squads || 0) - n,
    mechs: (syndicateData.mechs || 0) - m
  });
  rootRef.child('world/hexes/' + h3Index).update({
    garrison: (data.garrison || 0) + n,
    garrisonMechs: (data.garrisonMechs || 0) + m
  });
  pushFeed(callsign + ' garrisoned ' + n + ' squads' + (m ? ' & ' + m + ' mechs' : '') + ' at ' + shortHex(h3Index) + '.');
  selectHex(h3Index);
}

function recallGarrison(h3Index) {
  var data = getHexInfo(h3Index);
  var s = data.garrison || 0, m = data.garrisonMechs || 0;
  if (s + m <= 0) return log('No garrison here.');
  if (!confirm('Recall ' + s + ' squads' + (m ? ' & ' + m + ' mechs' : '') + ' to Citadel reserves?')) return;
  rootRef.child('world/hexes/' + h3Index).update({ garrison: 0, garrisonMechs: 0 });
  rootRef.child('syndicates/' + syndicate).update({
    squads: (syndicateData.squads || 0) + s,
    mechs: (syndicateData.mechs || 0) + m
  });
  pushFeed(callsign + ' recalled the garrison from ' + shortHex(h3Index) + '.');
  selectHex(h3Index);
}

// v0.7.0 supply lines: deep strikes need a friendly Radar Array within 2 sectors,
// an ally within 1, an Orbital Target Beacon, or the Citadel's own 2-sector tether
function inSupply(h3Index) {
  if (typeof h3 === 'undefined') return true;
  if (h3.gridDistance(syndicateData.citadelHex, h3Index) <= CFG.TETHER_HOME) return true;
  var now = Date.now();
  var keys = Object.keys(worldHexes);
  for (var i = 0; i < keys.length; i++) {
    var hv = worldHexes[keys[i]];
    if (hv.owner === syndicate && hv.structure === 'RADAR' && isOnline(hv) && h3.gridDistance(keys[i], h3Index) <= CFG.TETHER_RADAR) return true;
  }
  var pk = Object.keys(livePlayers);
  for (var j = 0; j < pk.length; j++) {
    var p = livePlayers[pk[j]];
    if (p.syndicate === syndicate && p.lat && now - (p.updatedAt || 0) < 600000 && h3.gridDistance(h3.latLngToCell(p.lat, p.lng, H3_RES), h3Index) <= CFG.TETHER_ALLY) return true;
  }
  var bc = liveBeacons[h3Index];
  return !!(bc && bc.syndicate === syndicate && now - bc.ts < CFG.BEACON_MS);
}

// Marches: troops travel hex by hex from the Citadel reserves (60s per hex)
function launchMarch(h3Index, intent, useChip) {
  if (!syndicateData.citadelHex) return log('Found your Citadel first.');
  var maxS = syndicateData.squads || 0, maxM = syndicateData.mechs || 0;
  if (maxS + maxM <= 0) return log('No troops in reserve at the Citadel.');
  var label = intent === 'SIEGE' ? 'send to siege' : (intent === 'RAID' ? 'send on a raid' : 'send as reinforcement');
  var n = parseCount(prompt('Squads to ' + label + ' (you have ' + maxS + '):', intent === 'SIEGE' ? String(maxS) : '1'), maxS, 'squads');
  var m = 0;
  if (maxM > 0) m = parseCount(prompt('Mechs to ' + label + ' (you have ' + maxM + ', 0 for none):', intent === 'SIEGE' ? String(maxM) : '0'), maxM, 'mechs');
  if (n + m <= 0) return;

  var dist = h3.gridDistance(syndicateData.citadelHex, h3Index);
  if (dist > 6) return log('Too far from the Citadel to march (max 6 sectors).');
  if (intent !== 'REINFORCE' && !inSupply(h3Index)) return log('Out of supply: needs a Radar Array within 2 sectors, an ally within 1, or a Target Beacon there.');
  var chip = null;
  if (useChip && intent === 'SIEGE') {
    chip = highestChip(syndicateData.chips);
    if (!chip) return log('No mod chips in the vault.');
  }
  var now = Date.now();
  rootRef.child('syndicates/' + syndicate).update({
    squads: maxS - n,
    mechs: maxM - m
  });
  rootRef.child('marches/' + syndicate).push({
    from: syndicateData.citadelHex, to: h3Index,
    squads: n, mechs: m, intent: intent,
    chipPwr: chip ? chip.pwr : 0,
    startedAt: now, arriveAt: now + dist * CFG.MARCH_STEP_MS
  });
  if (chip) {
    var ch = Object.assign({}, syndicateData.chips || {});
    ch[chip.rarity] = Math.max(0, (ch[chip.rarity] || 0) - 1);
    rootRef.child('syndicates/' + syndicate + '/chips').set(ch);
  }
  pushFeed(callsign + ' dispatched ' + n + ' squads' + (m ? ' & ' + m + ' mechs' : '') + (intent === 'SIEGE' ? ' to SIEGE ' : (intent === 'RAID' ? ' to RAID ' : ' to reinforce ')) + shortHex(h3Index) + ' (' + dist + ' sectors out)' + (chip ? ' with a ' + chip.rarity + ' chip (+' + chip.pwr + ' PWR)' : '') + '.');
  selectHex(h3Index);
}

// Road routing: marches draw along real streets when the open routing service answers,
// falling back to the straight hex line while it loads or if it fails.
var marchRouteCache = {};

function posAlong(pts, t) {
  if (!pts || pts.length < 2) return null;
  var segs = [], total = 0;
  for (var i = 1; i < pts.length; i++) {
    var d = Math.abs(pts[i][0] - pts[i-1][0]) + Math.abs(pts[i][1] - pts[i-1][1]);
    segs.push(d); total += d;
  }
  var target = total * Math.max(0, Math.min(1, t)), acc = 0;
  for (var k = 0; k < segs.length; k++) {
    if (acc + segs[k] >= target) {
      var f = segs[k] > 0 ? (target - acc) / segs[k] : 0;
      return [pts[k][0] + (pts[k+1][0] - pts[k][0]) * f, pts[k][1] + (pts[k+1][1] - pts[k][1]) * f];
    }
    acc += segs[k];
  }
  return pts[pts.length - 1];
}

function fetchRoadRoute(fromHex, toHex, cb) {
  var key = fromHex + '|' + toHex;
  marchRouteCache[key] = { ts: Date.now(), pts: null, pending: true };
  if (typeof fetch === 'undefined') { if (cb) cb(false); return; }
  var a = h3.cellToLatLng(fromHex), b = h3.cellToLatLng(toHex);
  fetch('https://router.project-osrm.org/route/v1/driving/' + a[1] + ',' + a[0] + ';' + b[1] + ',' + b[0] + '?overview=full&geometries=geojson')
    .then(function(r) { return r.json(); })
    .then(function(j) {
      var pts = null;
      if (j && j.routes && j.routes[0] && j.routes[0].geometry && j.routes[0].geometry.coordinates && j.routes[0].geometry.coordinates.length > 1) {
        pts = j.routes[0].geometry.coordinates.map(function(p) { return [p[1], p[0]]; });
      }
      marchRouteCache[key] = { ts: Date.now(), pts: pts };
      if (cb) cb(!!pts);
    })
    .catch(function() { marchRouteCache[key] = { ts: Date.now(), pts: null }; if (cb) cb(false); });
}

function renderMarches() {
  if (!marchLayer || typeof h3 === 'undefined') return;
  marchLayer.clearLayers();
  Object.entries(activeMarches).forEach(function(e) {
    var id = e[0], m = e[1];
    if (!m || !m.to || !m.from) return;
    var a = h3.cellToLatLng(m.from), b = h3.cellToLatLng(m.to);
    var span = Math.max(1, (m.arriveAt || 0) - (m.startedAt || 0));
    var t = Math.max(0, Math.min(1, (Date.now() - (m.startedAt || 0)) / span));
    var minsLeft = Math.max(0, Math.ceil(((m.arriveAt || Date.now()) - Date.now()) / 60000));
    var color = m.intent === 'SIEGE' ? '#ff3b3b' : '#00ff88';
    var tag = m.intent === 'SIEGE' ? 'SIEGE FORCE' : (m.intent === 'RAID' ? 'RAID FORCE' : 'REINFORCEMENTS');
    var tip = tag + ' ' + m.squads + 'S' + (m.mechs ? '+' + m.mechs + 'M' : '') + ' | ETA ' + minsLeft + 'm';
    var cached = marchRouteCache[m.from + '|' + m.to];
    var pts = cached && cached.pts ? cached.pts : null;
    var pos = pts ? posAlong(pts, t) : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    var line = pts
      ? L.polyline(pts, { color: color, weight: 3, dashArray: '8, 8', opacity: 0.9, className: 'march-line' })
      : L.polyline([a, b], { color: color, weight: 2.5, dashArray: '8, 8', opacity: 0.85, className: 'march-line' });
    line.bindTooltip('ETA ' + minsLeft + 'm', { permanent: false }).addTo(marchLayer);
    if (pos) {
      var usprite = m.mechs ? 'unit-mech.webp' : 'unit-infantry.webp';
      var utag = (m.squads || 0) + 'S' + (m.mechs ? '+' + m.mechs + 'M' : '');
      L.marker(pos, { interactive: false, icon: L.divIcon({ className: '', html: '<div class="march-sprite" data-asset="' + usprite + '">' + utag + '</div>', iconSize: [44, 58], iconAnchor: [22, 34] }) })
        .bindTooltip(tip, { permanent: false, direction: 'top' }).addTo(marchLayer);
    }
    if (!cached || (!cached.pts && !cached.pending && Date.now() - cached.ts > 120000)) {
      fetchRoadRoute(m.from, m.to, function() { if (activeMarches[id]) renderMarches(); });
    }
  });
  if (typeof loadFCAssets === 'function') loadFCAssets();
}

function manageMarchTicker() {
  if (!Object.keys(activeMarches).length) { if (marchLoopTimer) { clearInterval(marchLoopTimer); marchLoopTimer = null; } return; }
  if (marchLoopTimer) return;
  marchLoopTimer = setInterval(tickMarches, 5000);
}

function tickMarches() {
  if (!isSyndicateLeader()) return;
  Object.entries(activeMarches).forEach(function(e) {
    var id = e[0], m = e[1];
    if (!m || !m.to) return;
    if (Date.now() < (m.arriveAt || 0)) { renderMarches(); return; }
    var marchRef = rootRef.child('marches/' + syndicate + '/' + id);
    marchRef.remove();
    var data = getHexInfo(m.to);
    if (m.intent === 'REINFORCE') {
      if (data.owner === syndicate) {
        rootRef.child('world/hexes/' + m.to).update({
          garrison: (data.garrison || 0) + m.squads,
          garrisonMechs: (data.garrisonMechs || 0) + m.mechs
        });
        pushFeed('Reinforcements arrived at ' + shortHex(m.to) + ': +' + m.squads + ' squads' + (m.mechs ? ' +' + m.mechs + ' mechs' : '') + '.');
      } else {
        pushFeed('Reinforcement column lost! ' + shortHex(m.to) + ' is no longer ours.');
      }
    } else {
      startSiege(m.to, m.squads, m.mechs, m.intent, m.chipPwr);
    }
    renderMarches();
  });
}

// Sieges: attacking force grinds down the defender over time
function startSiege(hex, squads, mechs, intent, chipPwr) {
  var data = getHexInfo(hex);
  if (data.owner === syndicate) {
    rootRef.child('world/hexes/' + hex).update({
      garrison: (data.garrison || 0) + squads,
      garrisonMechs: (data.garrisonMechs || 0) + mechs
    });
    return;
  }
  if (isHexShielded(hex, data.owner) && data.owner !== 'NPC') {
    rootRef.child('syndicates/' + syndicate).update({
      squads: (syndicateData.squads || 0) + squads,
      mechs: (syndicateData.mechs || 0) + mechs
    });
    pushFeed('Siege aborted: enemy shield still stands over ' + shortHex(hex) + '. Troops returned.');
    return;
  }
  rootRef.child('sieges/' + syndicate + '/' + hex).set({ squads: squads, mechs: mechs, chipPwr: chipPwr || 0, intent: intent || 'SIEGE', startedAt: Date.now() });
  pushFeed((intent === 'RAID' ? 'RAID BEGUN' : 'SIEGE BEGUN') + ' at ' + shortHex(hex) + ' (' + (squads + mechs * 2 + (chipPwr || 0)) + ' PWR assault' + (chipPwr ? ' incl. chip' : '') + ').');
  flashHex(hex, '#ff3b3b');
}

function manageSiegeTicker() {
  if (!Object.keys(activeSieges).length) { if (siegeLoopTimer) { clearInterval(siegeLoopTimer); siegeLoopTimer = null; } return; }
  if (siegeLoopTimer) return;
  siegeLoopTimer = setInterval(tickSieges, CFG.SIEGE_TICK_MS);
}

function tickSieges() {
  if (!isSyndicateLeader()) return;
  Object.entries(activeSieges).forEach(function(e) {
    var hex = e[0], s = e[1];
    if (!s) return;
    var ref = rootRef.child('sieges/' + syndicate + '/' + hex);
    var data = getHexInfo(hex);
    if (data.owner === syndicate) { ref.remove(); return; }
    var def = getHexDefense(hex, data);
    var atk = (s.squads || 0) + (s.mechs || 0) * 2 + (s.chipPwr || 0) + (onSite(hex) ? CFG.ON_SITE_BONUS : 0);
    var zap = 0;
    if (typeof h3 !== 'undefined' && data.owner && data.owner !== 'NPC') {
      Object.entries(worldHexes).forEach(function(pEntry) {
        var pKey = pEntry[0], pVal = pEntry[1];
        if (pVal.owner === data.owner && pVal.structure === 'PRISM' && isOnline(pVal)) {
          var range = (pVal.tier || 1) >= 2 ? 2 : 1;
          if (h3.gridDistance(pKey, hex) <= range) {
            zap += (pVal.tier || 1) >= 2 ? 2 : 1;
            var pc = h3.cellToLatLng(pKey), tc = h3.cellToLatLng(hex);
            rootRef.child('dispatches').push({ callsign: 'PRISM', syndicate: data.owner, color: '#d946ef', fromLat: pc[0], fromLng: pc[1], toLat: tc[0], toLng: tc[1], ts: Date.now() });
          }
        }
      });
    }
    var defDmg = Math.ceil(atk * 0.5);
    var atkDmg = Math.ceil(def * 0.5) + zap;
    var newDef = def - defDmg;
    var lossFactor = atk > 0 ? Math.min(1, atkDmg / atk) : 1;
    var ns = Math.max(0, Math.floor((s.squads || 0) * (1 - lossFactor)));
    var nm = Math.max(0, Math.floor((s.mechs || 0) * (1 - lossFactor)));

    if (newDef <= 0) {
      ref.remove();
      var wasCitadel = !!data.isCitadel;
      var prevOwner = data.owner;
      if (s.intent === 'RAID' && prevOwner && prevOwner !== 'NPC') {
        rootRef.child('syndicates/' + prevOwner).once('value', function(dsnap) {
          if (!dsnap.exists()) {
            rootRef.child('syndicates/' + syndicate).update({ squads: (syndicateData.squads || 0) + ns, mechs: (syndicateData.mechs || 0) + nm });
            pushFeed('Raid at ' + shortHex(hex) + ': no vault found. Forces returned.');
            return;
          }
          var d = dsnap.val();
          var lootCr = Math.min(CFG.RAID_LOOT_CAP, Math.round((d.credits || 0) * CFG.RAID_LOOT_PCT));
          var lootTib = Math.round((d.tiberium || 0) * CFG.RAID_LOOT_PCT);
          rootRef.child('syndicates/' + prevOwner).update({ credits: Math.max(0, (d.credits || 0) - lootCr), tiberium: Math.max(0, (d.tiberium || 0) - lootTib) });
          rootRef.child('syndicates/' + syndicate).update({
            credits: (syndicateData.credits || 0) + lootCr,
            tiberium: (syndicateData.tiberium || 0) + lootTib,
            squads: (syndicateData.squads || 0) + ns,
            mechs: (syndicateData.mechs || 0) + nm
          });
          if (Math.random() < CFG.SIEGE_CHIP_CHANCE) {
            var raidDrop = grantChip();
            pushFeed(callsign + ' looted a ' + raidDrop + ' mod chip from [' + prevOwner + ']!');
          }
          pushFeed(callsign + ' [' + syndicate + '] RAIDED [' + prevOwner + '] at ' + shortHex(hex) + ': looted ' + lootCr + ' CR & ' + lootTib + ' TIB!');
        });
        flashHex(hex, '#ffaa00');
        return;
      }
      var pay = CAPTURE_PAYOUT[data.resource] || { cr: 150, tib: 50 };
      if (prevOwner === 'NPC') {
        rootRef.child('syndicates/' + syndicate).update({ credits: (syndicateData.credits || 0) + pay.cr, tiberium: (syndicateData.tiberium || 0) + pay.tib });
      }
      rootRef.child('world/hexes/' + hex).set({ owner: syndicate, isCitadel: false, resource: data.resource, garrison: ns, garrisonMechs: nm, structure: null, tier: 1 });
      if (Math.random() < CFG.SIEGE_CHIP_CHANCE) {
        var capDrop = grantChip();
        pushFeed(callsign + ' recovered a ' + capDrop + ' mod chip at ' + shortHex(hex) + '!');
      }
      pushFeed(callsign + ' [' + syndicate + '] CAPTURED ' + shortHex(hex) + (wasCitadel ? ' - ENEMY CITADEL DESTROYED!' : (prevOwner === 'NPC' ? ' (+' + pay.cr + ' CR, +' + pay.tib + ' TIB salvage)' : '!')));
      flashHex(hex, '#00ff88');
      if (wasCitadel && prevOwner && prevOwner !== 'NPC') {
        rootRef.child('syndicates/' + prevOwner + '/citadelHex').remove();
        rootRef.child('syndicates/' + prevOwner).update({ citadelHp: CFG.CITADEL_MAX_HP });
        pushFeed('[' + prevOwner + '] Home Citadel has fallen! They must re-found it.');
      }
    } else if (ns + nm <= 0) {
      ref.remove();
      pushFeed('Siege at ' + shortHex(hex) + ' collapsed under defensive fire.');
      flashHex(hex, '#ff3b3b');
    } else {
      ref.update({ squads: ns, mechs: nm });
      log('Siege at ' + shortHex(hex) + ': defenders at ' + Math.max(0, newDef) + ' PWR, ' + ns + 'S/' + nm + 'M still fighting.');
    }
  });
}

function renderSieges() {
  if (!siegeLayer || typeof h3 === 'undefined') return;
  siegeLayer.clearLayers();
  Object.entries(activeSieges).forEach(function(e) {
    var hex = e[0];
    var c = h3.cellToLatLng(hex);
    L.circleMarker([c[0], c[1]], { radius: 16, color: '#ff3b3b', fillColor: '#ff3b3b', fillOpacity: 0.25, className: 'siege-ring' })
      .bindTooltip(s.intent === 'RAID' ? 'RAID IN PROGRESS' : 'SIEGE IN PROGRESS', { permanent: false, direction: 'top' }).addTo(siegeLayer);
  });
}

// Rogue waves (unchanged pathing, new citadel-damage consequences)
function spawnWave() {
  if (!syndicateData.citadelHex || typeof h3 === 'undefined') return;
  if (Object.keys(activeWaves).length > 0) return log('Wave already inbound!');
  var ringDist = hasBuilding('RADAR') ? 4 : 3;
  var ring = h3.gridRingUnsafe(syndicateData.citadelHex, ringDist);
  rootRef.child('waves/' + syndicate).push({ currentHex: ring[Math.floor(Math.random() * ring.length)], hp: CFG.WAVE_HP || 14, maxHp: CFG.WAVE_HP || 14, lastStep: Date.now() });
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
  waveLoopTimer = setInterval(tickWaves, CFG.WAVE_TICK_MS);
}

function tickWaves() {
  if (!isSyndicateLeader()) return;
  Object.entries(activeWaves).forEach(function(entry) {
    var id = entry[0], w = entry[1], waveRef = rootRef.child('waves/' + syndicate + '/' + id);
    var path = h3.gridPathCells(w.currentHex, syndicateData.citadelHex), prismDmg = 0;

    Object.entries(worldHexes).forEach(function(hEntry) {
      var hKey = hEntry[0], hVal = hEntry[1];
      if (hVal.owner === syndicate && hVal.structure === 'PRISM' && isOnline(hVal)) {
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
      var reserveS = syndicateData.squads || 0;
      if (reserveS > 0) {
        var lost = Math.min(reserveS, Math.max(1, Math.ceil(newHp / 5)));
        rootRef.child('syndicates/' + syndicate).update({ squads: reserveS - lost, credits: syndicateData.credits + 250 });
        pushFeed('Citadel garrison repelled wave (-' + lost + ' squads, +250 CR).');
      } else {
        var curHp = syndicateData.citadelHp == null ? CFG.CITADEL_MAX_HP : syndicateData.citadelHp;
        var hit = newHp * CFG.WAVE_DMG_TO_CITADEL;
        var newCitHp = curHp - hit;
        if (newCitHp <= 0) {
          rootRef.child('world/hexes/' + syndicateData.citadelHex).remove();
          rootRef.child('syndicates/' + syndicate).update({ citadelHex: null, citadelHp: CFG.CITADEL_MAX_HP });
          pushFeed('CITADEL DESTROYED! [' + syndicate + '] must re-found a Home Citadel.');
        } else {
          rootRef.child('syndicates/' + syndicate).update({ citadelHp: newCitHp });
          pushFeed('Citadel dome breached! Structural integrity ' + newCitHp + '%.');
        }
      }
    } else waveRef.update({ currentHex: path[1], hp: newHp, lastStep: Date.now() });
  });
}
