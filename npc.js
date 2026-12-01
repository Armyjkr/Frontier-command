// =======================================================================
// NPC WARLORDS (v0.9.5): automated NPC factions that hold territory,
// expand into free sectors and send marching columns at player turf.
// Three difficulty tiers. The war runs on the syndicate leader's device,
// so solo commanders get a living, hostile frontier.
// =======================================================================

var NPC_FACTIONS = [
  { name: 'RUST HORDE',     color: '#ff9f43', diff: 'EASY',   aggr: 0.15, growth: 0.50, base: 8  },
  { name: 'CRIMSON ORDERS', color: '#ff4d6d', diff: 'NORMAL', aggr: 0.25, growth: 0.40, base: 14 },
  { name: 'VOID SYNDICATE', color: '#b388ff', diff: 'HARD',   aggr: 0.40, growth: 0.35, base: 22 }
];
var NPC_TICK_MS = 120000;
var npcArmies = {}, npcLayer = null, npcTimer = null, npcSubscribed = false;

var npcCss = '.npc-column{position:absolute;top:0;left:0;white-space:nowrap;font-size:10px;font-weight:bold;letter-spacing:0.5px;background:rgba(5,8,14,0.85);border:1px solid;border-radius:9px;padding:2px 8px;text-shadow:0 1px 2px #000;}';
var npcStyle = document.createElement('style');
npcStyle.textContent = npcCss;
document.head.appendChild(npcStyle);

function factionByName(n) {
  for (var i = 0; i < NPC_FACTIONS.length; i++) if (NPC_FACTIONS[i].name === n) return NPC_FACTIONS[i];
  return null;
}

function npcEnsureLayer() {
  if (typeof map === 'undefined' || !map) return null;
  if (!npcLayer) npcLayer = L.layerGroup().addTo(map);
  return npcLayer;
}

function npcBoot() {
  if (npcTimer || typeof rootRef === 'undefined' || !rootRef) return;
  if (!npcSubscribed) {
    npcSubscribed = true;
    rootRef.child('npcArmies').on('value', function (s) { npcArmies = s.val() || {}; npcRender(); });
  }
  npcTimer = setInterval(npcWarTick, NPC_TICK_MS);
  setTimeout(npcWarTick, 15000);
}
setInterval(function () {
  if (typeof rootRef === 'undefined' || !rootRef || !callsign || npcTimer) return;
  npcBoot();
}, 5000);

function npcWarTick() {
  if (typeof rootRef === 'undefined' || !rootRef || !callsign) return;
  if (typeof isSyndicateLeader !== 'function' || !isSyndicateLeader()) return;
  if (!syndicateData.citadelHex || typeof h3 === 'undefined') return;
  if (Object.keys(worldHexes).length < 10) return;
  npcSeedIfNeeded(function () {
    npcStepArmies();
    npcGrowFactions();
    npcLaunchOffensives();
    npcRender();
  });
}

// Seed one anchor hold per faction on the rings around the first citadel.
// The /npcWar/seeded transaction makes sure only one device ever seeds.
function npcSeedIfNeeded(done) {
  for (var k in worldHexes) { if (worldHexes[k] && worldHexes[k].faction) { done(); return; } }
  rootRef.child('npcWar/seeded').transaction(function (cur) {
    if (cur) return; // abort: another commander already lit the fuse
    return Date.now();
  }, function (err, committed) {
    if (!err && committed) {
      var c = syndicateData.citadelHex;
      NPC_FACTIONS.forEach(function (f, i) {
        var ring = h3.gridRing(c, 6 + i) || [];
        var candidates = ring.filter(function (hx) {
          var ex = worldHexes[hx];
          return !ex || !ex.owner || ex.owner === 'NPC';
        });
        if (!candidates.length) return;
        var hex = candidates[Math.floor(Math.random() * candidates.length)];
        var g = f.diff === 'HARD' ? 10 : (f.diff === 'NORMAL' ? 6 : 4);
        rootRef.child('world/hexes/' + hex).set({ owner: 'NPC', faction: f.name, garrison: g, npcPower: g, resource: 'Warlord Hold', structure: null, tier: 1 });
      });
      pushFeed('NPC WARLORDS awaken! ' + NPC_FACTIONS.map(function (f) { return f.name + ' (' + f.diff + ')'; }).join(', ') + ' claim the frontier.');
    }
    done();
  });
}

// Annexation: factions creep into every unclaimed NPC sector that borders them.
function npcGrowFactions() {
  var byFaction = npcGroupTerritory();
  Object.keys(byFaction).forEach(function (fn) {
    var f = factionByName(fn);
    if (!f || Math.random() > f.growth) return;
    var frontier = [];
    byFaction[fn].forEach(function (hex) {
      h3.gridDisk(hex, 1).forEach(function (n) {
        if (n === hex) return;
        var nd = worldHexes[n];
        if (!nd || (nd.owner === 'NPC' && !nd.faction)) frontier.push(n);
      });
    });
    if (!frontier.length) return;
    var pick = frontier[Math.floor(Math.random() * frontier.length)];
    var res = (worldHexes[pick] && worldHexes[pick].resource) || 'Claimed Ground';
    var g = 2 + Math.floor(Math.random() * Math.max(2, Math.round(f.base / 4)));
    rootRef.child('world/hexes/' + pick).set({ owner: 'NPC', faction: fn, garrison: g, npcPower: g, resource: res, structure: null, tier: 1 });
    pushFeed('[' + fn + '] annexes ' + shortHex(pick) + '. The warlord border creeps closer.');
  });
}

// Offensives: a faction may spawn a column at its weakest reachable player sector.
function npcLaunchOffensives() {
  if (Object.keys(npcArmies).length >= 4) return;
  var byFaction = npcGroupTerritory();
  var liveTargets = {};
  Object.values(npcArmies).forEach(function (a) { if (a && a.target) liveTargets[a.target] = true; });
  Object.keys(byFaction).forEach(function (fn) {
    var f = factionByName(fn);
    if (!f || Math.random() > f.aggr) return;
    var targets = {};
    byFaction[fn].forEach(function (hex) {
      h3.gridDisk(hex, 1).forEach(function (n) {
        var nd = worldHexes[n];
        if (!nd || !nd.owner || nd.owner === 'NPC' || nd.isCitadel) return;
        if (liveTargets[n] || (activeSieges && activeSieges[n])) return;
        targets[n] = nd;
      });
    });
    var keys = Object.keys(targets);
    if (!keys.length) return;
    keys.sort(function (a, b) { return getHexDefense(a, targets[a]) - getHexDefense(b, targets[b]); });
    var target = keys[0];
    if (getHexDefense(target, targets[target]) >= f.base * 2) return; // never suicide into a fortress
    var origin = byFaction[fn][Math.floor(Math.random() * byFaction[fn].length)];
    var path = h3.gridPathCells(origin, target);
    if (!path || path.length < 2 || path.length > 10) return;
    var power = Math.max(3, Math.round(f.base * (0.75 + Math.random() * 0.5)));
    rootRef.child('npcArmies').push({ faction: fn, diff: f.diff, path: path, step: 0, currentHex: path[0], target: target, power: power, born: Date.now(), lastStep: Date.now() });
    pushFeed('WAR ALERT: a [' + fn + '] column (' + power + ' PWR, ' + f.diff + ') marches on ' + shortHex(target) + '!');
  });
}

function npcGroupTerritory() {
  var byFaction = {};
  Object.entries(worldHexes).forEach(function (e) {
    var hv = e[1];
    if (hv && hv.owner === 'NPC' && hv.faction) (byFaction[hv.faction] = byFaction[hv.faction] || []).push(e[0]);
  });
  return byFaction;
}

// Columns march one sector per minute, then resolve their assault on arrival.
function npcStepArmies() {
  var now = Date.now();
  Object.entries(npcArmies || {}).forEach(function (e) {
    var id = e[0], a = e[1];
    if (!a || !a.path || !a.path.length) { rootRef.child('npcArmies/' + id).remove(); return; }
    if (now - (a.born || 0) > 2700000) { rootRef.child('npcArmies/' + id).remove(); return; } // stale column disbands
    var steps = Math.floor((now - (a.lastStep || a.born || now)) / CFG.MARCH_STEP_MS);
    if (steps <= 0) return;
    var s = Math.min((a.step || 0) + steps, a.path.length - 1);
    if (s >= a.path.length - 1) {
      rootRef.child('npcArmies/' + id).remove();
      npcResolveAssault(a);
    } else {
      rootRef.child('npcArmies/' + id).update({ step: s, currentHex: a.path[s], lastStep: now });
    }
  });
}

function npcResolveAssault(a) {
  var hex = a.target;
  if (!hex) return;
  var data = worldHexes[hex];
  if (!data || !data.owner || data.owner === 'NPC') return; // target already fell or changed hands
  var def = getHexDefense(hex, data);
  var atkRoll = a.power * (CFG.DICE_MIN + Math.random() * (CFG.DICE_MAX - CFG.DICE_MIN));
  var defRoll = def * (CFG.DICE_MIN + Math.random() * (CFG.DICE_MAX - CFG.DICE_MIN));
  if (atkRoll > defRoll) {
    var g = Math.max(2, Math.round(a.power / 3));
    rootRef.child('world/hexes/' + hex).set({ owner: 'NPC', faction: a.faction, garrison: g, npcPower: g, resource: data.resource || 'Claimed Ground', structure: null, tier: 1 });
    pushFeed('[' + a.faction + '] OVERRUNS ' + shortHex(hex) + '! The sector falls to the warlords.');
  } else {
    pushFeed('[' + a.faction + '] column shattered at ' + shortHex(hex) + '. The garrison holds!');
  }
}

// Draw faction borders (dashed, per-faction color) and live columns.
function npcRender() {
  var layer = npcEnsureLayer();
  if (!layer || typeof h3 === 'undefined') return;
  layer.clearLayers();
  Object.entries(worldHexes).forEach(function (e) {
    var hv = e[1];
    if (!hv || hv.owner !== 'NPC' || !hv.faction) return;
    var f = factionByName(hv.faction);
    if (!f) return;
    L.polygon(h3.cellToBoundary(e[0]), { color: f.color, weight: 1.5, fillColor: f.color, fillOpacity: 0.08, dashArray: '3, 5', interactive: false }).addTo(layer);
  });
  Object.entries(npcArmies || {}).forEach(function (e) {
    var a = e[1];
    if (!a || !a.currentHex) return;
    var f = factionByName(a.faction);
    if (!f) return;
    var c = h3.cellToLatLng(a.currentHex);
    L.marker([c[0], c[1]], { interactive: false, icon: L.divIcon({ className: '', html: '<div class="npc-column" style="border-color:' + f.color + ';color:' + f.color + ';">' + a.faction.split(' ')[0] + ' ' + a.power + '</div>', iconSize: [64, 18], iconAnchor: [32, 9] }) })
      .bindTooltip('[' + a.faction + '] ' + a.diff + ' column (' + a.power + ' PWR) \u2192 ' + shortHex(a.target), { direction: 'top' }).addTo(layer);
  });
}
