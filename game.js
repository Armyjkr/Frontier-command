// =======================================================================
// GAME: SYNC, ECONOMY, ACTIONS & COMMAND UI
// =======================================================================

function startGameWorld() {
  initMapIfNeeded();
  if (map) setTimeout(function() { map.invalidateSize(); }, 150);
  startGpsTracking();
  startRealtimeSync();
  startEconomyTicker();
  startConstructionTicker();
  log('PIN verified. Uplink established for ' + callsign + ' [' + syndicate + '].');
}

function startRealtimeSync() {
  var syndRef = rootRef.child('syndicates/' + syndicate);
  syndRef.once('value', function(snap) {
    if (!snap.exists()) {
      syndRef.set({ credits: 1500, tiberium: 250, squads: 3, mechs: 0, rpgs: 0, citadelHex: null, citadelHp: CFG.CITADEL_MAX_HP, citadelMaxHp: CFG.CITADEL_MAX_HP });
    }
  });
  syndRef.on('value', function(snap) {
    if (snap.exists()) {
      var hadCitadel = !!syndicateData.citadelHex;
      syndicateData = Object.assign({
        credits: 1500, tiberium: 250, squads: 3, mechs: 0, rpgs: 0,
        citadelHex: null, citadelHp: CFG.CITADEL_MAX_HP, citadelMaxHp: CFG.CITADEL_MAX_HP
      }, snap.val());
      if (typeof syndicateData.citadelHp !== 'number') {
        rootRef.child('syndicates/' + syndicate).update({ citadelHp: CFG.CITADEL_MAX_HP, citadelMaxHp: CFG.CITADEL_MAX_HP });
      }
      if (!hadCitadel && syndicateData.citadelHex && !hasGpsLock && map && typeof h3 !== 'undefined') {
        var c = h3.cellToLatLng(syndicateData.citadelHex); map.setView([c[0], c[1]], 16);
      }
      recalcPower(); checkCommandLink(); updateHUD(); renderGrid();
      if (selectedHex) selectHex(selectedHex);
    }
  });
  rootRef.child('world/hexes').on('value', function(snap) {
    worldHexes = snap.val() || {};
    recalcPower(); updateHUD(); renderGrid(); renderSieges(); reconScan();
    if (selectedHex) selectHex(selectedHex);
  });
  rootRef.child('players').on('value', function(snap) { livePlayers = snap.val() || {}; checkCommandLink(); renderPlayers(); reconScan(); });
  rootRef.child('waves/' + syndicate).on('value', function(snap) { activeWaves = snap.val() || {}; renderWaves(); manageWaveTicker(); });
  rootRef.child('marches/' + syndicate).on('value', function(snap) { activeMarches = snap.val() || {}; renderMarches(); manageMarchTicker(); });
  rootRef.child('sieges/' + syndicate).on('value', function(snap) { activeSieges = snap.val() || {}; renderSieges(); renderGrid(); manageSiegeTicker(); });
  rootRef.child('beacons').on('value', function(snap) { liveBeacons = snap.val() || {}; renderGrid(); if (selectedHex) selectHex(selectedHex); });
  rootRef.child('recons').on('value', function(snap) { activeRecons = snap.val() || {}; renderGrid(); if (selectedHex) selectHex(selectedHex); });
  rootRef.child('flights/' + syndicate).on('value', function(snap) { activeFlights = snap.val() || {}; renderFlights(); manageFlightTicker(); });
  rootRef.child('feed').limitToLast(1).on('child_added', function(snap) { if (snap.val() && snap.val().msg) log(snap.val().msg); });
  rootRef.child('dispatches').limitToLast(6).on('child_added', function(snap) {
    var d = snap.val();
    if (!d || Date.now() - d.ts > 15000) return;
    drawLaser(d.fromLat, d.fromLng, d.toLat, d.toLng, d.color || (d.syndicate === syndicate ? '#00ff88' : '#d946ef'));
  });
}

// Passive economy: supply drops flow every minute while the syndicate is alive
function startEconomyTicker() {
  if (econLoopTimer) return;
  econLoopTimer = setInterval(tickEconomy, CFG.ECON_TICK_MS);
}

function tickEconomy() {
  if (!isSyndicateLeader()) return;
  var owned = Object.values(worldHexes).filter(function(h) { return h.owner === syndicate; });
  if (!owned.length) return;
  var cr = owned.length * CFG.INCOME_CR, tib = owned.length * CFG.INCOME_TIB;
  owned.forEach(function(h) {
    if (h.structure === 'REFINERY') {
      cr += CFG.REFINERY_CR * (h.tier || 1);
      tib += CFG.REFINERY_TIB * (h.tier || 1);
    }
  });
  var mult = commandLinkActive ? CFG.COMMAND_LINK_MULT : 1;
  cr = Math.round(cr * mult); tib = Math.round(tib * mult);

  // v0.6.5: income accrues into the Vault Buffer instead of paying out directly.
  // Harvest drains the buffer, so it can no longer be spam-clicked.
  var upkeep = (syndicateData.squads || 0) * CFG.UPKEEP_SQUAD + (syndicateData.mechs || 0) * CFG.UPKEEP_MECH + (syndicateData.rpgs || 0) * CFG.UPKEEP_RPG;
  owned.forEach(function(h) {
    if (!h.isCitadel) { // citadel wall garrison (99) is structural, not a standing army
      upkeep += (h.garrison || 0) * CFG.UPKEEP_SQUAD + (h.garrisonMechs || 0) * CFG.UPKEEP_MECH + (h.garrisonRpgs || 0) * CFG.UPKEEP_RPG;
    }
  });
  cr = Math.max(0, cr - upkeep);
  var upd = {
    vaultCr: Math.min((syndicateData.vaultCr || 0) + cr, CFG.VAULT_CAP_TICKS * (cr + 1)),
    vaultTib: Math.min((syndicateData.vaultTib || 0) + tib, CFG.VAULT_CAP_TICKS * (tib + 1))
  };
  if (syndicateData.citadelHex) {
    var curHp = syndicateData.citadelHp == null ? CFG.CITADEL_MAX_HP : syndicateData.citadelHp;
    var hp = Math.min(CFG.CITADEL_MAX_HP, curHp + CFG.CITADEL_REGEN);
    if (hp !== curHp) upd.citadelHp = hp;
  }
  rootRef.child('syndicates/' + syndicate).update(upd);
  log('Supply drop: +' + cr + ' CR, +' + tib + ' TIB' + (commandLinkActive ? ' (Command Link bonus)' : '') + '.');
}

// v0.7.0 recon bonus: first sighting of a sector pays CR with a mod-chip chance
var reconPending = {};
function reconScan() {
  if (!playerPos || typeof h3 === 'undefined' || !syndicateData.citadelHex || !livePlayers[callsign]) return;
  var radius = hasBuilding('RADAR') ? (getHighestTier('RADAR') >= 2 ? 6 : 5) : 4;
  var mine = livePlayers[callsign].scouted || {};
  var fresh = h3.gridDisk(h3.latLngToCell(playerPos.lat, playerPos.lng, H3_RES), radius).filter(function(hx) {
    return !mine[hx] && !reconPending[hx];
  });
  if (!fresh.length) return;
  var scoutedUpd = {};
  fresh.forEach(function(hx) { reconPending[hx] = Date.now(); scoutedUpd[hx] = Date.now(); });
  rootRef.child('players/' + callsign + '/scouted').update(scoutedUpd);
  rootRef.child('syndicates/' + syndicate).update({ credits: (syndicateData.credits || 0) + fresh.length * CFG.RECON_BONUS_CR });
  log('Recon bonus: +' + (fresh.length * CFG.RECON_BONUS_CR) + ' CR for ' + fresh.length + ' new sector' + (fresh.length > 1 ? 's' : '') + '.');
  var drops = [];
  for (var i = 0; i < fresh.length; i++) {
    if (Math.random() < CFG.RECON_CHIP_CHANCE) drops.push(grantChip());
  }
  if (drops.length) pushFeed(callsign + ' recovered a ' + drops.join(' & ') + ' mod chip while scouting!');
}

// v0.7.0 Orbital Target Beacon: free, plants while standing on the hex, opens deep strikes
function plantBeacon(h3Index) {
  var last = (livePlayers[callsign] || {}).lastBeacon || 0;
  var left = CFG.BEACON_CD - (Date.now() - last);
  if (left > 0) return log('Beacon recharging: ' + Math.ceil(left / 60000) + ' min left.');
  rootRef.child('players/' + callsign).update({ lastBeacon: Date.now() });
  rootRef.child('beacons/' + h3Index).set({ syndicate: syndicate, by: callsign, ts: Date.now() });
  pushFeed(callsign + ' dropped an Orbital Target Beacon at ' + shortHex(h3Index) + ' - deep strikes open for 30 min!');
}

function recalcPower() {
  var cap = 10, used = 0;
  Object.values(worldHexes).forEach(function(h) {
    if (h.owner === syndicate && h.structure && BUILDINGS[h.structure] && isOnline(h)) {
      var tier = h.tier || 1;
      var b = BUILDINGS[h.structure];
      cap += b.pwrGen * tier;
      used += b.pwrUse * tier;
    }
  });
  powerStats = { used: used, cap: cap, lowPower: used > cap };
}

function hasBuilding(type) {
  return Object.values(worldHexes).some(function(h) { return h.owner === syndicate && h.structure === type && isOnline(h); });
}

function getHighestTier(type) {
  var max = 0;
  Object.values(worldHexes).forEach(function(h) {
    if (h.owner === syndicate && h.structure === type && isOnline(h)) max = Math.max(max, h.tier || 1);
  });
  return max;
}

function selectHex(h3Index) {
  selectedHex = h3Index;
  var data = getHexInfo(h3Index);
  var onSiteNow = onSite(h3Index);
  var info = '<strong>SECTOR ' + shortHex(h3Index) + '</strong> | Owner: <strong>' + data.owner + '</strong>'
    + (data.owner === 'NPC' && data.faction ? ' [<span style="color:#ff7a45">' + data.faction + (factionByName(data.faction) ? ' | ' + factionByName(data.faction).diff : '') + '</span>]' : '')
    + ' | ' + data.resource;

  if (data.isCitadel && data.owner === syndicate) {
    var hp = syndicateData.citadelHp == null ? CFG.CITADEL_MAX_HP : syndicateData.citadelHp;
    info += ' | <strong>HOME CITADEL</strong> | Integrity ' + hp + '% | Reserves: ' + (syndicateData.squads || 0) + 'S/' + (syndicateData.mechs || 0) + 'M/' + (syndicateData.rpgs || 0) + 'R';
  } else if (data.isCitadel) {
    info += ' | <strong>ENEMY CITADEL</strong> | Def: ' + getHexDefense(h3Index, data) + ' PWR';
  } else if (data.owner === syndicate) {
    var constructing = data.onlineAt && data.onlineAt > Date.now();
    var bName = data.isOutpost ? 'Forward Outpost (tether +2 sectors)' : (constructing ? ('Under Construction: ' + BUILDINGS[data.structure].name + ' (' + Math.max(1, Math.ceil((data.onlineAt - Date.now()) / 60000)) + 'm left)') : (data.structure && BUILDINGS[data.structure] ? (BUILDINGS[data.structure].name + ' (Tier ' + (data.tier || 1) + ')') : 'Empty Build Slot'));
    var shielded = isHexShielded(h3Index, syndicate) ? ' | Shielded' : '';
    info += ' | <strong>' + bName + '</strong> | Def: ' + getHexDefense(h3Index, data) + ' PWR | Garrison: ' + (data.garrison || 0) + 'S/' + (data.garrisonMechs || 0) + 'M/' + (data.garrisonRpgs || 0) + 'R' + shielded;
  } else {
    var def = getHexDefense(h3Index, data);
    var shieldLock = (data.owner !== 'NPC' && data.structure !== 'SHIELD' && isHexShielded(h3Index, data.owner)) ? ' [SHIELD-LOCKED]' : '';
    var compTxt = (data.garrison || data.garrisonMechs || data.garrisonRpgs) ? ' (' + (data.garrison || 0) + 'S/' + (data.garrisonMechs || 0) + 'M/' + (data.garrisonRpgs || 0) + 'R)' : '';
    info += ' | Defense: ' + def + ' PWR' + compTxt + ' ' + (data.isOutpost ? '[FORWARD OUTPOST] ' : '') + (onSiteNow ? '[ON-SITE]' : '') + shieldLock;
  }

  var bc = liveBeacons[h3Index];
  if (bc && bc.syndicate === syndicate && Date.now() - bc.ts < CFG.BEACON_MS) info += ' | [BEACONED]';
  document.getElementById('sector-info').innerHTML = info;
  renderActionButtons(h3Index, data, onSiteNow);
  renderGrid();
}

function renderActionButtons(h3Index, data, onSiteNow) {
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
      var label = data.owner === 'NPC' ? 'Annex' : 'Push ' + data.owner;
      var defTxt = getHexDefense(h3Index, data) + ' PWR' + (onSiteNow ? ' (+2 ON-SITE)' : '');
      html += '<button type="button" class="red" onclick="launchMarch(\'' + h3Index + '\', \'SIEGE\')">Siege: ' + label + ' (' + defTxt + ')</button>';
      var chipNext = highestChip(syndicateData.chips);
      if (chipNext) html += '<button type="button" class="amber" onclick="launchMarch(\'' + h3Index + '\', \'SIEGE\', true)">Siege with ' + chipNext.rarity + ' chip (+' + chipNext.pwr + ' PWR)</button>';
      if (data.owner !== 'NPC') html += '<button type="button" class="green" onclick="launchMarch(\'' + h3Index + '\', \'RAID\')">Raid [' + data.owner + '] Vault (25%)</button>';
    } else {
      html += '<button type="button" disabled style="opacity:0.4">Must Border Turf</button>';
    }
  }

  if (data.owner === syndicate && !data.isCitadel) {
    if (onSiteNow) {
      html += '<button type="button" class="amber" onclick="deployGarrison(\'' + h3Index + '\')">Garrison Troops Here</button>';
      if ((data.garrison || 0) + (data.garrisonMechs || 0) + (data.garrisonRpgs || 0) > 0) {
        html += '<button type="button" class="blue" onclick="recallGarrison(\'' + h3Index + '\')">Recall Garrison</button>';
      }
    } else {
      html += '<button type="button" class="blue" onclick="launchMarch(\'' + h3Index + '\', \'REINFORCE\')">Reinforce from Citadel (March)</button>';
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
    var constructingHere = data.onlineAt && data.onlineAt > Date.now();
    if (constructingHere) {
      html += '<button type="button" disabled style="opacity:0.6">Building... ' + Math.max(1, Math.ceil((data.onlineAt - Date.now()) / 60000)) + 'm left</button>';
    } else if (curTier < 3) {
      var upCr = Math.round(b.cr * (curTier === 1 ? 1.5 : 2.2));
      var upTib = Math.round(b.tib * (curTier === 1 ? 1.5 : 2.2));
      var costTxt = upTib > 0 ? (upCr + ' CR/' + upTib + ' TIB') : (upCr + ' CR');
      html += '<button type="button" class="amber" onclick="upgradeStructure(\'' + h3Index + '\')">Upgrade T' + (curTier + 1) + ' (' + costTxt + ')</button>';
    } else {
      html += '<button type="button" disabled style="opacity:0.6">MAX TIER 3</button>';
    }
    html += '<button type="button" class="red" onclick="salvageStructure(\'' + h3Index + '\')">Salvage (+50%)</button>';
  }

  if (syndicateData.citadelHex && data.owner !== syndicate && !data.isCitadel) {
    var rLeft = CFG.RECON_CD - (Date.now() - ((livePlayers[callsign] || {}).lastRecon || 0));
    html += '<button type="button" class="blue" onclick="launchRecon(\'' + h3Index + '\')">' + (rLeft > 0 ? 'Recon Plane Ready in ' + Math.ceil(rLeft / 60000) + 'm' : 'Recon Plane (' + CFG.RECON_CR + ' CR/' + CFG.RECON_TIB + ' TIB)') + '</button>';
    var hasOutpost = Object.values(worldHexes).some(function(h) { return h.owner === syndicate && h.isOutpost; });
    if (!hasOutpost) {
      html += '<button type="button" class="amber" onclick="launchDrop(\'' + h3Index + '\')">Transport Drop (' + CFG.DROP_CR + ' CR/' + CFG.DROP_TIB + ' TIB)</button>';
    } else {
      html += '<button type="button" disabled style="opacity:0.45">Outpost Standing (one max)</button>';
    }
  }

  var sqdCost = hasBuilding('FACTORY') ? 225 : 300;
  html += '<button type="button" onclick="trainSquad(' + sqdCost + ')">+1 Squad (' + sqdCost + ' CR)</button>';
  html += '<button type="button" onclick="trainRPG()">+1 RPG Team (' + CFG.RPG_CR + ' CR/' + CFG.RPG_TIB + ' TIB)</button>';
  if (hasBuilding('FACTORY')) {
    html += '<button type="button" class="green" onclick="trainMech()">+1 Heavy Mech (500 CR/100 TIB)</button>';
  }
  if (onSiteNow && syndicateData.citadelHex) {
    var bLeft = CFG.BEACON_CD - (Date.now() - ((livePlayers[callsign] || {}).lastBeacon || 0));
    html += '<button type="button" class="blue" onclick="plantBeacon(\'' + h3Index + '\')">' + (bLeft > 0 ? 'Beacon Ready in ' + Math.ceil(bLeft / 60000) + 'm' : 'Plant Target Beacon') + '</button>';
  }
  html += '<button type="button" id="harvest-btn" class="green" onclick="collectIncome()">Harvest Yield (+' + Math.round(syndicateData.vaultCr || 0) + ' CR / +' + Math.round(syndicateData.vaultTib || 0) + ' TIB)</button>';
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
  rootRef.child('syndicates/' + syndicate).update({ citadelHp: CFG.CITADEL_MAX_HP, citadelMaxHp: CFG.CITADEL_MAX_HP });
  rootRef.child('world/hexes/' + hex).set({ owner: syndicate, isCitadel: true, resource: 'Command Citadel Core', garrison: 99, structure: null, tier: 1 });
  pushFeed(callsign + ' established [' + syndicate + '] Home Citadel!');
  flashHex(hex, '#ffaa00');
}

function relocateCitadel() {
  if (!playerPos || !confirm('Move Home Citadel to your current location?')) return;
  var oldHex = syndicateData.citadelHex, newHex = h3.latLngToCell(playerPos.lat, playerPos.lng, H3_RES);
  if (oldHex) rootRef.child('world/hexes/' + oldHex).remove();
  rootRef.child('syndicates/' + syndicate).update({ citadelHp: CFG.CITADEL_MAX_HP, citadelMaxHp: CFG.CITADEL_MAX_HP });
  rootRef.child('syndicates/' + syndicate + '/citadelHex').set(newHex);
  rootRef.child('world/hexes/' + newHex).set({ owner: syndicate, isCitadel: true, resource: 'Command Citadel Core', garrison: 99, structure: null, tier: 1 });
  pushFeed(callsign + ' relocated [' + syndicate + '] Citadel!');
  flashHex(newHex, '#ffaa00');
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
  var now = Date.now();
  rootRef.child('world/hexes/' + h3Index).update({ structure: type, tier: 1, builtAt: now, onlineAt: now + CFG.BUILD_TIME_MS });
  var pwrWarn = (powerStats.used + b.pwrUse > powerStats.cap) ? ' LOW POWER - Build a Power Plant!' : '';
  pushFeed(callsign + ' started construction of ' + b.name + ' at ' + shortHex(h3Index) + ' (online in ' + Math.round(CFG.BUILD_TIME_MS / 60000) + ' min).' + pwrWarn);
  flashHex(h3Index, '#ffaa00');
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
  rootRef.child('world/hexes/' + h3Index).update({ structure: null, tier: 1, builtAt: null, onlineAt: null });
  pushFeed(callsign + ' salvaged ' + b.name + ' at ' + shortHex(h3Index) + '.');
}

function trainSquad(cost) {
  if (syndicateData.credits < cost) return log('Need ' + cost + ' Credits.');
  rootRef.child('syndicates/' + syndicate).update({ credits: syndicateData.credits - cost, squads: (syndicateData.squads || 0) + 1 });
  pushFeed(callsign + ' trained +1 Strike Squad (reserves).');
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

// v0.8.0: RPG Teams, the rock-paper-scissors mech hunter
function trainRPG() {
  if (syndicateData.credits < CFG.RPG_CR || syndicateData.tiberium < CFG.RPG_TIB) return log('Need ' + CFG.RPG_CR + ' CR & ' + CFG.RPG_TIB + ' TIB.');
  rootRef.child('syndicates/' + syndicate).update({
    credits: syndicateData.credits - CFG.RPG_CR,
    tiberium: syndicateData.tiberium - CFG.RPG_TIB,
    rpgs: (syndicateData.rpgs || 0) + 1
  });
  pushFeed(callsign + ' trained +1 RPG Team (mech hunter, +50% vs Mechs).');
}

function collectIncome() {
  // v0.6.5: Harvest drains the Vault Buffer the economy has accrued over time.
  var bufCr = Math.round(syndicateData.vaultCr || 0), bufTib = Math.round(syndicateData.vaultTib || 0);
  if (!bufCr && !bufTib) return log('Vault buffer empty. It refills while we hold territory.');
  rootRef.child('syndicates/' + syndicate).update({
    credits: (syndicateData.credits || 0) + bufCr,
    tiberium: (syndicateData.tiberium || 0) + bufTib,
    vaultCr: 0, vaultTib: 0
  });
  pushFeed(callsign + ' harvested +' + bufCr + ' CR & +' + bufTib + ' TIB from the vault buffer!');
}

// v0.6.5: keep the Harvest button label live with the vault buffer.
(function() {
  if (typeof updateHUD !== 'function') return;
  var _updateHUD = updateHUD;
  window.updateHUD = function() {
    _updateHUD();
    var hb = document.getElementById('harvest-btn');
    if (hb) hb.textContent = 'Harvest Yield (+' + Math.round(syndicateData.vaultCr || 0) + ' CR / +' + Math.round(syndicateData.vaultTib || 0) + ' TIB)';
    var cv = document.getElementById('chip-val');
    if (cv) {
      var ch = syndicateData.chips || {};
      cv.textContent = (ch.common || 0) + '/' + (ch.rare || 0) + '/' + (ch.epic || 0) + '/' + (ch.legendary || 0);
    }
  };
})();

// ---- construction ticker: flips finished builds online (leader-elected) ----
var constructLoopTimer = null;
function startConstructionTicker() {
  if (constructLoopTimer) return;
  constructLoopTimer = setInterval(tickConstructions, 5000);
}
function tickConstructions() {
  if (!isSyndicateLeader()) return;
  Object.entries(worldHexes).forEach(function(e) {
    var hKey = e[0], hVal = e[1];
    if (hVal.owner === syndicate && hVal.onlineAt && hVal.onlineAt <= Date.now()) {
      rootRef.child('world/hexes/' + hKey).update({ builtAt: null, onlineAt: null });
      var b = BUILDINGS[hVal.structure];
      pushFeed((b ? b.name : 'Structure') + ' online at ' + shortHex(hKey) + '!');
      flashHex(hKey, '#00ff88');
    }
  });
}
