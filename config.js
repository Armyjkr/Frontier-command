// =======================================================================
// FRONTIER COMMAND v0.6.4 - CONFIG, BALANCE & SHARED STATE
// =======================================================================

var GAME_VERSION = '0.6.5';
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
  UPKEEP_MECH: 25            // CR upkeep per Heavy Mech per econ tick
};

// One-time resource payout for annexing an NPC sector, by its resource type
var CAPTURE_PAYOUT = {
  'Tiberium Vein': { cr: 200, tib: 120 },
  'Vespene Vent': { cr: 260, tib: 40 },
  'Salvage Yard': { cr: 320, tib: 0 },
  'Black Market Node': { cr: 240, tib: 90 }
};

// ---- shared game state (auth.js owns callsign / syndicate / db / rootRef) ----
var playerPos = null, hasGpsLock = false, simMode = false, selectedHex = null;
var syndicateData = { credits: 1500, tiberium: 250, squads: 3, mechs: 0, vaultCr: 0, vaultTib: 0, citadelHex: null, citadelHp: CFG.CITADEL_MAX_HP, citadelMaxHp: CFG.CITADEL_MAX_HP };
var worldHexes = {}, livePlayers = {}, activeWaves = {}, activeMarches = {}, activeSieges = {};
var commandLinkActive = false;
var waveLoopTimer = null, siegeLoopTimer = null, marchLoopTimer = null, econLoopTimer = null;
var powerStats = { used: 0, cap: 10, lowPower: false };
var gpsWatchId = null;

var map = null, hexLayer = null, structLayer = null, squadLayer = null, vectorLayer = null, waveLayer = null, marchLayer = null, siegeLayer = null, playerMarker = null;
