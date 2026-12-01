// =======================================================================
// WAR: GARRISONS, MARCHES, SIEGES, ROGUE WAVES & LONG-RANGE OPS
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
  var m = 0, r = 0;
  if ((syndicateData.mechs || 0) > 0) m = parseCount(prompt('Deploy mechs too? (you have ' + syndicateData.mechs + ', 0 for none):', '0'), syndicateData.mechs || 0, 'mechs');
  if ((syndicateData.rpgs || 0) > 0) r = parseCount(prompt('RPG Teams too? (you have ' + syndicateData.rpgs + ', 0 for none):', '0'), syndicateData.rpgs || 0, 'RPG teams');
  if (n + m + r <= 0) return;
  rootRef.child('syndicates/' + syndicate).update({
    squads: (syndicateData.squads || 0) - n,
    mechs: (syndicateData.mechs || 0) - m,
    rpgs: (syndicateData.rpgs || 0) - r
  });
  rootRef.child('world/hexes/' + h3Index).update({
    garrison: (data.garrison || 0) + n,
    garrisonMechs: (data.garrisonMechs || 0) + m,
    garrisonRpgs: (data.garrisonRpgs || 0) + r
  });
  pushFeed(callsign + ' garrisoned ' + n + ' squads' + (m ? ' & ' + m + ' mechs' : '') + (r ? ' & ' + r + ' RPG teams' : '') + ' at ' + shortHex(h3Index) + '.');
  selectHex(h3Index);
}

function recallGarrison(h3Index) {
  var data = getHexInfo(h3Index);
  var s = data.garrison || 0, m = data.garrisonMechs || 0, r = data.garrisonRpgs || 0;
  if (s + m + r <= 0) return log('No garrison here.');
  if (!confirm('Recall ' + s + ' squads' + (m ? ' & ' + m + ' mechs' : '') + (r ? ' & ' + r + ' RPG teams' : '') + ' to Citadel reserves?')) return;
  rootRef.child('world/hexes/' + h3Index).update({ garrison: 0, garrisonMechs: 0, garrisonRpgs: 0 });
  rootRef.child('syndicates/' + syndicate).update({
    squads: (syndicateData.squads || 0) + s,
    mechs: (syndicateData.mechs || 0) + m,
    rpgs: (syndicateData.rpgs || 0) + r
  });
  pushFeed(callsign + ' recalled the garrison from ' + shortHex(h3Index) + '.');
  selectHex(h3Index);
}

// v0.7.0 supply lines: deep strikes need a friendly Radar Array within 2 sectors,
// an ally within 1, an Orbital Target Beacon, the Citadel's 2-sector base tether,
// or a friendly Forward Outpost within 2 sectors (v0.9.0)
function inSupply(h3Index) {
  if (typeof h3 === 'undefined') return true;
  if (h3.gridDistance(syndicateData.citadelHex, h3Index) <= CFG.TETHER_HOME) return true;
  var outOk = false;
  Object.entries(worldHexes).forEach(function(oe) {
    if (outOk) return;
    var ok = oe[0], ov = oe[1];
    if (ov.owner === syndicate && ov.isOutpost && h3.gridDistance(ok, h3Index) <= CFG.TETHER_HOME) outOk = true;
  });
  if (outOk) return true;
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
  var maxR = syndicateData.rpgs || 0;
  var label = intent === 'SIEGE' ? 'send to siege' : (intent === 'RAID' ? 'send on a raid' : 'send as reinforcement');
  var n = parseCount(prompt('Squads to ' + label + ' (you have ' + maxS + '):', intent === 'SIEGE' ? String(maxS) : '1'), maxS, 'squads');
  var m = 0, r = 0;
  if (maxM > 0) m = parseCount(prompt('Mechs to ' + label + ' (you have ' + maxM + ', 0 for none):', intent === 'SIEGE' ? String(maxM) : '0'), maxM, 'mechs');
  if (maxR > 0) r = parseCount(prompt('RPG Teams to ' + label + ' (you have ' + maxR + ', 0 for none):', '0'), maxR, 'RPG teams');
  if (n + m + r <= 0) return;

  var dist = h3.gridDistance(syndicateData.citadelHex, h3Index);
  if (dist > 6) return log('Too far from the Citadel to march (max 6 sectors).');
  if (intent !== 'REINFORCE' && !inSupply(h3Index)) return log('Out of supply: needs a Radar Array within 2 sectors, an ally within 1, a Target Beacon there, or a friendly Outpost within 2.');
  var chip = null;
  if (useChip && intent === 'SIEGE') {
    chip = highestChip(syndicateData.chips);
    if (!chip) return log('No mod chips in the vault.');
  }
  var now = Date.now();
  rootRef.child('syndicates/' + syndicate).update({
    squads: maxS - n,
    mechs: maxM - m,
    rpgs: maxR - r
  });
  rootRef.child('marches/' + syndicate).push({
    from: syndicateData.citadelHex, to: h3Index,
    squads: n, mechs: m, rpgs: r, intent: intent,
    chipPwr: chip ? chip.pwr : 0,
    startedAt: now, arriveAt: now + dist * CFG.MARCH_STEP_MS
  });
  if (chip) {
    var ch = Object.assign({}, syndicateData.chips || {});
    ch[chip.rarity] = Math.max(0, (ch[chip.rarity] || 0) - 1);
    rootRef.child('syndicates/' + syndicate + '/chips').set(ch);
  }
  pushFeed(callsign + ' dispatched ' + n + ' squads' + (m ? ' & ' + m + ' mechs' : '') + (r ? ' & ' + r + ' RPG teams' : '') + (intent === 'SIEGE' ? ' to SIEGE ' : (intent === 'RAID' ? ' to RAID ' : ' to reinforce ')) + shortHex(h3Index) + ' (' + dist + ' sectors out)' + (chip ? ' with a ' + chip.rarity + ' chip (+' + chip.pwr + ' PWR)' : '') + '.');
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
    var tip = tag + ' ' + m.squads + 'S' + (m.mechs ? '+' + m.mechs + 'M' : '') + (m.rpgs ? '+' + m.rpgs + 'R' : '') + ' | ETA ' + minsLeft + 'm';
    var cached = marchRouteCache[m.from + '|' + m.to];
    var pts = cached && cached.pts ? cached.pts : null;
    var pos = pts ? posAlong(pts, t) : [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    var line = pts
      ? L.polyline(pts, { color: color, weight: 3, dashArray: '8, 8', opacity: 0.9, className: 'march-line' })
      : L.polyline([a, b], { color: color, weight: 2.5, dashArray: '8, 8', opacity: 0.85, className: 'march-line' });
    line.bindTooltip('ETA ' + minsLeft + 'm', { permanent: false }).addTo(marchLayer);
    if (pos) {
      var usprite = m.mechs ? 'unit-mech.webp' : 'unit-infantry.webp';
      var utag = (m.squads || 0) + 'S' + (m.mechs ? '+' + m.mechs + 'M' : '') + (m.rpgs ? '+' + m.rpgs + 'R' : '');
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
          garrisonMechs: (data.garrisonMechs || 0) + m.mechs,
          garrisonRpgs: (data.garrisonRpgs || 0) + (m.rpgs || 0)
        });
        pushFeed('Reinforcements arrived at ' + shortHex(m.to) + ': +' + m.squads + ' squads' + (m.mechs ? ' +' + m.mechs + ' mechs' : '') + (m.rpgs ? ' +' + m.rpgs + ' RPG teams' : '') + '.');
      } else {
        pushFeed('Reinforcement column lost! ' + shortHex(m.to) + ' is no longer ours.');
      }
    } else {
      startSiege(m.to, m.squads, m.mechs, m.rpgs || 0, m.intent, m.chipPwr);
    }
    renderMarches();
  });
}

// v0.8.0 rock-paper-scissors: composition-aware power vs a defender mix
function multFor(unit, opp) {
  var t = (opp.sq || 0) + (opp.me || 0) * 2 + (opp.rpg || 0) + (opp.str || 0);
  if (t <= 0) return 1;
  var b = CFG.UNIT_BONUS[unit];
  return ((opp.sq || 0) * b.sq + (opp.me || 0) * 2 * b.me + (opp.rpg || 0) * b.rpg + (opp.str || 0) * b.str) / t;
}
function effPower(sq, me, rpg, opp) {
  var raw = sq + me * 2 + rpg;
  if (raw <= 0) return 0;
  return raw * (sq * multFor('sq', opp) + me * 2 * multFor('me', opp) + rpg * multFor('rpg', opp)) / raw;
}

// Sieges: attacking force grinds down the defender over time.
// A second force joining an active siege inside CROSSFIRE_MS merges with it
// and the whole synchronized assault fights at CROSSFIRE_BONUS (Co-Op Crossfire).
function startSiege(hex, squads, mechs, rpgs, intent, chipPwr) {
  rpgs = rpgs || 0;
  var data = getHexInfo(hex);
  if (data.owner === syndicate) {
    rootRef.child('world/hexes/' + hex).update({
      garrison: (data.garrison || 0) + squads,
      garrisonMechs: (data.garrisonMechs || 0) + mechs,
      garrisonRpgs: (data.garrisonRpgs || 0) + rpgs
    });
    return;
  }
  if (isHexShielded(hex, data.owner) && data.owner !== 'NPC') {
    rootRef.child('syndicates/' + syndicate).update({
      squads: (syndicateData.squads || 0) + squads,
      mechs: (syndicateData.mechs || 0) + mechs,
      rpgs: (syndicateData.rpgs || 0) + rpgs
    });
    pushFeed('Siege aborted: enemy shield still stands over ' + shortHex(hex) + '. Troops returned.');
    return;
  }
  rootRef.child('sieges/' + syndicate + '/' + hex).once('value', function(snap) {
    var prev = snap.val();
    var now = Date.now();
    var xf = !!(prev && now - (prev.lastJoinAt || prev.startedAt || 0) <= CFG.CROSSFIRE_MS);
    var force = {
      squads: (prev ? prev.squads || 0 : 0) + squads,
      mechs: (prev ? prev.mechs || 0 : 0) + mechs,
      rpgs: (prev ? prev.rpgs || 0 : 0) + rpgs,
      chipPwr: Math.max(prev ? prev.chipPwr || 0 : 0, chipPwr || 0),
      intent: intent || 'SIEGE',
      startedAt: prev ? prev.startedAt || now : now,
      startS: (prev ? prev.startS || prev.squads || 0 : 0) + squads,
      startM: (prev ? prev.startM || prev.mechs || 0 : 0) + mechs,
      startR: (prev ? prev.startR || prev.rpgs || 0 : 0) + rpgs,
      attrApplied: prev ? prev.attrApplied || 0 : 0,
      crossfired: (prev && prev.crossfired) || xf,
      lastJoinAt: now
    };
    rootRef.child('sieges/' + syndicate + '/' + hex).set(force);
    var pwr = Math.round(force.squads + force.mechs * 2 + force.rpgs + force.chipPwr);
    pushFeed((force.intent === 'RAID' ? 'RAID BEGUN' : 'SIEGE BEGUN') + ' at ' + shortHex(hex) + ' (' + pwr + ' PWR assault' + (force.chipPwr ? ' incl. chip' : '') + (xf ? ', CROSSFIRE!' : '') + ').');
    if (xf) pushFeed('CROSSFIRE! ' + callsign + ' joined the synchronized strike: +' + Math.round((CFG.CROSSFIRE_BONUS - 1) * 100) + '% damage for the whole assault.');
    flashHex(hex, '#ff3b3b');
  });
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
    // v0.8.0 attrition: after the grace window the assault force wears down every tick
    var ticks = Math.floor((Date.now() - (s.startedAt || Date.now())) / CFG.SIEGE_TICK_MS);
    var ns = s.squads || 0, nm = s.mechs || 0, nr = s.rpgs || 0;
    var attrLost = 0;
    if (ticks > CFG.ATTRITION_GRACE) {
      var worn = Math.floor((ticks - CFG.ATTRITION_GRACE) * CFG.ATTRITION_PCT * ((s.startS != null ? s.startS : ns) + (s.startM != null ? s.startM : nm) + (s.startR != null ? s.startR : nr))) - (s.attrApplied || 0);
      worn = Math.max(0, Math.min(worn, ns + nr + nm));
      var takeS = Math.min(ns, worn); ns -= takeS; worn -= takeS;
      var takeR = Math.min(nr, worn); nr -= takeR; worn -= takeR;
      var takeM = Math.min(nm, worn); nm -= takeM;
      attrLost = takeS + takeR + takeM;
    }
    // defender mix: garrison units + NPC militia; whatever is left of defense is structures
    var dOpp = { sq: (data.owner === 'NPC' ? (data.npcPower || 0) : 0) + (data.garrison || 0), me: data.garrisonMechs || 0, rpg: data.garrisonRpgs || 0, str: 0 };
    dOpp.str = Math.max(0, def - (dOpp.sq + dOpp.me * 2 + dOpp.rpg));
    var aOpp = { sq: s.squads || 0, me: s.mechs || 0, rpg: s.rpgs || 0, str: 0 };
    var atkBase = effPower(ns, nm, nr, dOpp) + (s.chipPwr || 0) + (onSite(hex) ? CFG.ON_SITE_BONUS : 0);
    var defBase = effPower(dOpp.sq, dOpp.me, dOpp.rpg, aOpp) + dOpp.str;
    // v0.8.0 dice: both sides roll 75-125% luck each tick; crossfire adds +25%
    var roll = CFG.DICE_MIN + Math.random() * (CFG.DICE_MAX - CFG.DICE_MIN);
    var defRoll = CFG.DICE_MIN + Math.random() * (CFG.DICE_MAX - CFG.DICE_MIN);
    var atk = atkBase * roll * (s.crossfired ? CFG.CROSSFIRE_BONUS : 1);
    var atkRaw = Math.max(1, atkBase * (s.crossfired ? CFG.CROSSFIRE_BONUS : 1));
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
    var atkDmg = Math.ceil(defBase * defRoll * 0.5) + zap;
    var newDef = def - defDmg;
    var lossFactor = atkRaw > 0 ? Math.min(1, atkDmg / atkRaw) : 1;
    ns = Math.max(0, Math.floor(ns * (1 - lossFactor)));
    nm = Math.max(0, Math.floor(nm * (1 - lossFactor)));
    nr = Math.max(0, Math.floor(nr * (1 - lossFactor)));

    if (newDef <= 0) {
      ref.remove();
      var wasCitadel = !!data.isCitadel;
      var prevOwner = data.owner;
      if (s.intent === 'RAID' && prevOwner && prevOwner !== 'NPC') {
        rootRef.child('syndicates/' + prevOwner).once('value', function(dsnap) {
          if (!dsnap.exists()) {
            rootRef.child('syndicates/' + syndicate).update({ squads: (syndicateData.squads || 0) + ns, mechs: (syndicateData.mechs || 0) + nm, rpgs: (syndicateData.rpgs || 0) + nr });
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
            mechs: (syndicateData.mechs || 0) + nm,
            rpgs: (syndicateData.rpgs || 0) + nr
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
      rootRef.child('world/hexes/' + hex).set({ owner: syndicate, isCitadel: false, resource: data.resource, garrison: ns, garrisonMechs: nm, garrisonRpgs: nr, structure: null, tier: 1 });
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
    } else if (ns + nm + nr <= 0) {
      ref.remove();
      pushFeed('Siege at ' + shortHex(hex) + ' collapsed under defensive fire.');
      flashHex(hex, '#ff3b3b');
    } else {
      ref.update({ squads: ns, mechs: nm, rpgs: nr, attrApplied: (s.attrApplied || 0) + attrLost, lastRoll: Math.round(roll * 100) });
      log('Siege at ' + shortHex(hex) + ': roll ' + Math.round(roll * 100) + '%' + (s.crossfired ? ' (crossfire)' : '') + ' | defenders at ' + Math.max(0, newDef) + ' PWR' + (attrLost ? ', attrition -' + attrLost : '') + ' | ' + ns + 'S/' + nm + 'M/' + nr + 'R fighting.');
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

// Rogue waves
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

// =======================================================================
// LONG-RANGE OPERATIONS: RECON PLANES & TRANSPORT DROPS (v0.9.0)
// =======================================================================

var flightLoopTimer = null;

function flightTimeMs(fromHex, toHex, kmPerMin) {
  if (typeof h3 === 'undefined') return 120000;
  var a = h3.cellToLatLng(fromHex), b = h3.cellToLatLng(toHex);
  var dLat = (b[0] - a[0]) * 111.32, dLng = (b[1] - a[1]) * 111.32 * Math.cos(a[0] * Math.PI / 180);
  var km = Math.sqrt(dLat * dLat + dLng * dLng);
  return Math.max(2 * 60000, Math.round(km / kmPerMin * 60000));
}

function launchRecon(h3Index) {
  if (!syndicateData.citadelHex) return log('Found your Citadel first.');
  var last = (livePlayers[callsign] || {}).lastRecon || 0;
  var left = CFG.RECON_CD - (Date.now() - last);
  if (left > 0) return log('Recon plane recharging: ' + Math.ceil(left / 60000) + ' min left.');
  if (syndicateData.credits < CFG.RECON_CR || syndicateData.tiberium < CFG.RECON_TIB) return log('Need ' + CFG.RECON_CR + ' CR & ' + CFG.RECON_TIB + ' TIB.');
  rootRef.child('syndicates/' + syndicate).update({ credits: syndicateData.credits - CFG.RECON_CR, tiberium: syndicateData.tiberium - CFG.RECON_TIB });
  rootRef.child('players/' + callsign).update({ lastRecon: Date.now() });
  var t = flightTimeMs(syndicateData.citadelHex, h3Index, CFG.RECON_KM_PER_MIN);
  rootRef.child('flights/' + syndicate).push({ kind: 'RECON', from: syndicateData.citadelHex, to: h3Index, startedAt: Date.now(), arriveAt: Date.now() + t });
  pushFeed(callsign + ' launched a Recon Plane toward ' + shortHex(h3Index) + ' (ETA ' + Math.round(t / 60000) + ' min).');
  selectHex(h3Index);
}

function launchDrop(h3Index) {
  if (!syndicateData.citadelHex) return log('Found your Citadel first.');
  var hasOutpost = Object.values(worldHexes).some(function(h) { return h.owner === syndicate && h.isOutpost; });
  if (hasOutpost) return log('One active Outpost per syndicate. It must fall first.');
  var maxS = syndicateData.squads || 0, maxM = syndicateData.mechs || 0, maxR = syndicateData.rpgs || 0;
  if (maxS + maxM + maxR <= 0) return log('No troops in reserve at the Citadel.');
  var n = parseCount(prompt('Squads aboard the transport (you have ' + maxS + '):', String(maxS)), maxS, 'squads');
  var m = 0, r = 0;
  if (maxM > 0) m = parseCount(prompt('Mechs aboard (you have ' + maxM + ', 0 for none):', '0'), maxM, 'mechs');
  if (maxR > 0) r = parseCount(prompt('RPG Teams aboard (you have ' + maxR + ', 0 for none):', '0'), maxR, 'RPG teams');
  if (n + m + r <= 0) return;
  if (syndicateData.credits < CFG.DROP_CR || syndicateData.tiberium < CFG.DROP_TIB) return log('Need ' + CFG.DROP_CR + ' CR & ' + CFG.DROP_TIB + ' TIB.');
  rootRef.child('syndicates/' + syndicate).update({
    credits: syndicateData.credits - CFG.DROP_CR,
    tiberium: syndicateData.tiberium - CFG.DROP_TIB,
    squads: maxS - n, mechs: maxM - m, rpgs: maxR - r
  });
  var t = flightTimeMs(syndicateData.citadelHex, h3Index, CFG.DROP_KM_PER_MIN);
  rootRef.child('flights/' + syndicate).push({ kind: 'DROP', from: syndicateData.citadelHex, to: h3Index, squads: n, mechs: m, rpgs: r, startedAt: Date.now(), arriveAt: Date.now() + t });
  pushFeed(callsign + ' launched a Transport Drop toward ' + shortHex(h3Index) + ' with ' + n + 'S' + (m ? '+' + m + 'M' : '') + (r ? '+' + r + 'R' : '') + ' (ETA ' + Math.round(t / 60000) + ' min).');
  selectHex(h3Index);
}

function landFlights() {
  renderFlights();
  if (!isSyndicateLeader()) return;
  Object.entries(activeFlights).forEach(function(e) {
    var id = e[0], f = e[1];
    if (!f || !f.to) return;
    if (Date.now() < (f.arriveAt || 0)) return;
    rootRef.child('flights/' + syndicate + '/' + id).remove();
    var data = getHexInfo(f.to);
    if (f.kind === 'RECON') {
      rootRef.child('recons/' + f.to).set({ syndicate: syndicate, by: callsign, ts: Date.now(), until: Date.now() + CFG.RECON_REVEAL_MS });
      pushFeed('Recon Plane over ' + shortHex(f.to) + ': the area is revealed for 15 minutes.');
      flashHex(f.to, '#00f0ff');
      return;
    }
    if (data.owner === syndicate) {
      rootRef.child('world/hexes/' + f.to).update({
        garrison: (data.garrison || 0) + f.squads,
        garrisonMechs: (data.garrisonMechs || 0) + f.mechs,
        garrisonRpgs: (data.garrisonRpgs || 0) + (f.rpgs || 0)
      });
      pushFeed('Transport landed at our ' + shortHex(f.to) + ': garrison reinforced.');
    } else if (data.owner !== 'NPC') {
      pushFeed('Transport dropped onto hostile ' + shortHex(f.to) + ' - the landing force opens fire!');
      startSiege(f.to, f.squads, f.mechs, f.rpgs || 0, 'SIEGE', 0);
    } else {
      rootRef.child('world/hexes/' + f.to).set({ owner: syndicate, isOutpost: true, resource: data.resource, garrison: f.squads, garrisonMechs: f.mechs || 0, garrisonRpgs: f.rpgs || 0, structure: null, tier: 1 });
      pushFeed(callsign + ' planted [' + syndicate + '] FORWARD OUTPOST at ' + shortHex(f.to) + '! Supply tether and remote operations open from here.');
      flashHex(f.to, '#ffaa00');
    }
  });
}

function manageFlightTicker() {
  if (!Object.keys(activeFlights).length) { if (flightLoopTimer) { clearInterval(flightLoopTimer); flightLoopTimer = null; } return; }
  if (flightLoopTimer) return;
  flightLoopTimer = setInterval(landFlights, 5000);
}

function renderFlights() {
  if (!flightLayer || typeof h3 === 'undefined') return;
  flightLayer.clearLayers();
  Object.entries(activeFlights).forEach(function(e) {
    var f = e[1];
    if (!f || !f.to || !f.from) return;
    var a = h3.cellToLatLng(f.from), b = h3.cellToLatLng(f.to);
    var span = Math.max(1, (f.arriveAt || 0) - (f.startedAt || 0));
    var t = Math.max(0, Math.min(1, (Date.now() - (f.startedAt || 0)) / span));
    var color = f.kind === 'RECON' ? '#00f0ff' : '#ffaa00';
    var pos = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    L.polyline([a, b], { color: color, weight: 2, dashArray: '2, 10', opacity: 0.7 }).bindTooltip(f.kind === 'RECON' ? 'RECON PLANE' : 'TRANSPORT', { permanent: false }).addTo(flightLayer);
    L.marker(pos, { interactive: false, icon: L.divIcon({ className: '', html: '<div class="march-sprite" style="color:' + color + ';">' + (f.kind === 'RECON' ? 'RECON' : 'DROP') + '</div>', iconSize: [60, 24], iconAnchor: [30, 12] }) }).addTo(flightLayer);
  });
}
