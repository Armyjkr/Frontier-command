// =======================================================================
// FRONTIER COMMAND v0.9.0 - CONFIG, BALANCE & SHARED STATE
// =======================================================================

var GAME_VERSION = '0.9.0';
var H3_RES = 9;

var BUILDINGS = {
  POWER:    { name: 'Power Plant',  icon: 'POWER',    cls: 'power',    cr: 250, tib: 0,   pwrGen: 12, pwrUse: 0 , img: 'bld-power.webp' },
  REFINERY: { name: 'Refinery',     icon: 'REFINERY', cls: 'refinery', cr: 400, tib: 0,   pwrGen: 0,  pwrUse: 2 , img: 'bld-refinery.webp' },
  PRISM:    { name: 'Prism Tower',  icon: 'PRISM',    cls: 'prism',    cr: 500, tib: 100, pwrGen: 0,  pwrUse: 4 , img: 'bld-prism.webp' },
  FACTORY:  { name: 'War Factory',  icon: 'FACTORY',  cls: 'factory',  cr: 600, tib: 150, pwrGen: 0,  pwrUse: 5 , img: 'bld-factory.webp' },
  RADAR:    { name: 'Radar Array',  icon: 'RADAR',    cls: 'radar',    cr: 450, tib: 100, pwrGen: 0,  pwrUse: 3 , img: 'bld-radar.webp' },
  SHIELD:   { name: 'Shield Gen',   icon: 'SHIELD',   cls: 'shield',   cr: 500, tib: 200, pwrGen: 0,  pwrUse: 5 , img: 'bld-shield.webp' }
};

var CFG = {
  MARCH_STEP_MS: 60000,      // real minutes per hex of troop travel
  SIEGE_TICK_MS: 5000,       // siege resolution cadence
  WAVE_TICK_MS: 4500,        // rogue wave step cadence
  ECON_TICK_MS: 60000,       // passive supply drop cadence
  INCOME_CR: 10,             // passive CR per owned hex per econ tick
  INCOME_TIB: 3,             // passive TIB per owned hex per econ tick
  REFINERY_CR: 10,           // passive CR per refinery tier per econ tick
  REFINERY_TIB: 4,           // passive TIB per refinery tier per econ tick
  COMMAND_LINK_MULT: 1.25,
  CITADEL_MAX_HP: 100,
  CITADEL_REGEN: 2,          // citadel HP repaired per econ tick
  WAVE_DMG_TO_CITADEL: 5,    // citadel HP lost per remaining wave HP
  ON_SITE_BONUS: 2,          // extra siege power when the commander stands on the target
  GARRISON_ALLY_BONUS: 3,    // defense added when a friendly shield covers the hex

  BUILD_TIME_MS: 120000,     // construction time for a new structure
  RAID_LOOT_PCT: 0.25,       // share of the defender's vault a successful raid steals
  RAID_LOOT_CAP: 600,        // max CR one raid can steal
  PRISM_ADJ_DEF: 2,          // defense a Prism Tower lends each adjacent friendly hex

  // v0.6.5 Vault Buffer economy: income accrues in a buffer that Harvest drains,
  // so the button can't be spam-clicked. Cap = 8 hours of accrual (480 x 60s ticks).
  VAULT_CAP_TICKS: 480,
  UPKEEP_SQUAD: 10,          // CR upkeep per Strike Squad per econ tick
  UPKEEP_MECH: 25,           // CR upkeep per Heavy Mech per econ tick
  UPKEEP_RPG: 12,            // CR upkeep per RPG Team per econ tick

  // v0.8.0 combat rules: dice rolls, attrition, rock-paper-scissors, Co-Op Crossfire
  DICE_MIN: 0.75,            // worst luck multiplier a siege tick can roll
  DICE_MAX: 1.25,            // best luck multiplier a siege tick can roll
  ATTRITION_PCT: 0.08,       // share of the assault force worn away per tick
  ATTRITION_GRACE: 5,        // siege ticks before attrition starts biting
  CROSSFIRE_MS: 60000,       // a force joining an active siege inside this window synchronizes
  CROSSFIRE_BONUS: 1.25,     // damage multiplier while forces fight in crossfire
  RPG_CR: 350,               // RPG Team recruit cost
  RPG_TIB: 50,               // RPG Team tiberium cost
  UNIT_BONUS: {              // rock-paper-scissors: attacker multiplier vs defender type
    sq:  { sq: 1.0, me: 0.75, rpg: 1.5, str: 1.0 },  // squads shred RPG teams
    me:  { sq: 1.5, me: 1.0, rpg: 0.75, str: 1.0 },  // mechs flatten squads
    rpg: { sq: 0.75, me: 1.5, rpg: 1.0, str: 1.0 }   // RPG teams crack open mechs
  },

  // v0.9.0 long-range ops: recon planes, transport drops, forward outposts
  RECON_CR: 200,             // recon plane launch cost
  RECON_TIB: 50,             // recon plane tiberium cost
  RECON_KM_PER_MIN: 50,      // jet cruise speed (real km per game minute)
  RECON_RADIUS: 3,           // sectors revealed around the target
  RECON_REVEAL_MS: 900000,   // intel window (15 min)
  RECON_CD: 900000,          // per-commander recon cooldown (15 min)
  DROP_CR: 1500,             // transport drop cost
  DROP_TIB: 200,             // transport drop tiberium cost
  DROP_KM_PER_MIN: 10,       // transport speed (~600 km/h scaled)
  OUTPOST_DEF: 10,           // a Forward Outpost holds like a small citadel

  // v0.7.0 supply lines, beacons, recon bonus & mod chips
  RECON_BONUS_CR: 50,              // one-time CR bonus for scouting a brand-new sector
  RECON_CHIP_CHANCE: 0.10,   // chance each newly scouted sector drops a mod chip
  SIEGE_CHIP_CHANCE: 0.25,   // chance a won siege or raid drops a mod chip
  CHIP_ODDS: { common: 0.40, rare: 0.30, epic: 0.20, legendary: 0.10 },
  CHIP_PWR: { common: 2, rare: 4, epic: 7, legendary: 12 }, // siege power per chip
  BEACON_MS: 1800000,        // Orbital Target Beacon strike window (30 min)
  BEACON_CD: 600000,         // per-commander beacon cooldown (10 min)
  TETHER_RADAR: 2,           // assault reach beyond the nearest friendly Radar Array
  TETHER_ALLY: 1,            // an ally this close to the target opens it too
  TETHER_HOME: 2             // base tether from the Citadel before any Radar exists
};

// One-time resource payout for annexing an NPC sector, by its resource type
var CAPTURE_PAYOUT = {
  'Tiberium Vein': { cr: 200, tib: 120 },
  'Vespene Vent': { cr: 260, tib: 40 },
  'Salvage Yard': { cr: 320, tib: 0 },
  'Black Market Node': { cr: 240, tib: 90 }
};

// v0.7.0 mod chips: rarity roll when a drop fires + highest-held chip picker
function rollChipRarity() {
  var r = Math.random(), acc = 0;
  for (var k in CFG.CHIP_ODDS) { acc += CFG.CHIP_ODDS[k]; if (r < acc) return k; }
  return 'common';
}
function highestChip(chips) {
  var order = ['legendary', 'epic', 'rare', 'common'];
  for (var i = 0; i < order.length; i++) {
    if (chips && chips[order[i]] > 0) return { rarity: order[i], pwr: CFG.CHIP_PWR[order[i]] };
  }
  return null;
}
function grantChip() { // +1 chip of a fresh rarity roll, race-safe via transaction
  var rar = rollChipRarity();
  rootRef.child('syndicates/' + syndicate + '/chips/' + rar).transaction(function(cur) { return (cur || 0) + 1; });
  return rar;
}

// ---- shared game state (auth.js owns callsign / syndicate / db / rootRef) ----
var playerPos = null, hasGpsLock = false, simMode = false, selectedHex = null;
var syndicateData = { credits: 1500, tiberium: 250, squads: 3, mechs: 0, rpgs: 0, vaultCr: 0, vaultTib: 0, citadelHex: null, citadelHp: CFG.CITADEL_MAX_HP, citadelMaxHp: CFG.CITADEL_MAX_HP };
var worldHexes = {}, livePlayers = {}, liveBeacons = {}, activeWaves = {}, activeMarches = {}, activeSieges = {};
var activeRecons = {}, activeFlights = {};
var commandLinkActive = false;
var waveLoopTimer = null, siegeLoopTimer = null, marchLoopTimer = null, econLoopTimer = null;
var powerStats = { used: 0, cap: 10, lowPower: false };
var gpsWatchId = null;

var map = null, hexLayer = null, structLayer = null, squadLayer = null, vectorLayer = null, waveLayer = null, marchLayer = null, siegeLayer = null, flightLayer = null, playerMarker = null;
