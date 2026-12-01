# FRONTIER COMMAND - GAME DESIGN & PLAYER GUIDE (v0.9.0)

Frontier Command is a location-based multiplayer RTS played on a real-world hex map. Each syndicate claims a Home Citadel at their real GPS position, expands by sieging neighboring sectors, and fights rival syndicates and rogue waves. All game data lives under `/frontierCommand/` in the ward-family-recipes Firebase RTDB; the Arkham Kitchen recipe app is untouched.

## 1. Architecture

- Zero-build static site on GitHub Pages (`Armyjkr/Frontier-command`): vanilla JS, Leaflet 1.9.4, h3-js 4.1.0, Firebase Compat 10.12.2. No build step.
- Two-script isolation: `auth.js` (login/session) is standalone; game logic (`config.js`, `world.js`, `war.js`, `game.js`) can never break the login modal.
- Accounts: callsign + 4-6 digit PIN, salted 64-bit hash (`CALLSIGN:PIN:FC_SALT_2026`) stored at `accounts/<CALLSIGN>`; session cached in localStorage.
- All assets are cache-busted with `?v=0.9.0` so pushes go live instantly.

## 2. The Map & Movement

- H3 resolution 9 grid: ~175m sectors around your live GPS position (SIM-WALK tap-to-move mode for couch testing).
- Unclaimed (NPC) sectors generate deterministically from the hex ID: garrison power 1-4 and one resource type (Tiberium Vein, Vespene Vent, Salvage Yard, Black Market Node).
- Radar Array raises the visible scan radius from 4 to 5 hexes (6 at Tier 2).
- Co-op syndicates share one treasury, one army, and blue borders. Players at the same GPS point are visually offset so markers stay visible.
- Fog of war (v0.9.0): rival territory only renders inside your scan radius or an active recon disk; their citadels and outposts stay visible anywhere on the map as named markers.
- Supply lines (v0.7.0): siege and raid targets must sit within 2 sectors of a friendly Radar Array, a friendly Outpost, within 1 sector of an online ally, inside the Citadel's own 2-sector base tether, or be marked by a Target Beacon. Reinforcements are exempt.
- Orbital Target Beacon (v0.7.0): free. Whoever stands on a hex can plant one (10 min per-commander cooldown) and it opens that hex to deep strikes for 30 minutes. Shows as [BEACONED] on the sector card.

## 3. Economy (v0.6.5 Vault Buffer)

- Credits (CR) and Tiberium (TIB) sit in a shared syndicate vault.
- Income accrues into a **Vault Buffer**, not the vault: every 60s tick adds +10 CR / +3 TIB per owned hex plus +10 CR / +4 TIB per Refinery tier (x1.25 with Command Link). The buffer caps at 8 hours of accrual (480 ticks at the current rate), so nothing is lost overnight but nothing is infinite.
- **Harvest Yield** drains the buffer into the vault in one tap and resets it. The button shows the current buffer, and spam-clicking pays nothing once it is empty.
- **Upkeep** comes off the accrual before it banks: 10 CR per Strike Squad, 25 CR per Heavy Mech, 12 CR per RPG Team per tick, reserves and garrisons both counted. Armies exist for a push, not to be hoarded forever.
- Capturing an NPC sector pays one-time salvage by resource type (v0.6.0): Tiberium Vein 200 CR/120 TIB, Vespene Vent 260 CR/40 TIB, Salvage Yard 320 CR, Black Market Node 240 CR/90 TIB.

## 4. Units & Movement

- Strike Squad: 300 CR (225 CR with a War Factory), 1 combat power.
- Heavy Mech: 500 CR / 100 TIB, War Factory required, 2 combat power, spent first in assaults.
- RPG Team (v0.8.0): 350 CR / 50 TIB, 1 combat power, no factory required. The mech hunter.
- Counter triangle (v0.8.0): Squads +50% vs RPG Teams, Mechs +50% vs Squads, RPG Teams +50% vs Mechs; the disadvantaged matchup fights at -25%. Everyone hits structures at full power.
- Troops are physical: reserves live at the Citadel. Garrison/recall only while standing on the hex; otherwise send marches that travel 1 hex per 60s (max 6 sectors).
- Siege marches switch to SIEGE or RAID on arrival; reinforcements garrison owned hexes.

## 5. Territory & Capture

- Only hexes bordering your turf can be attacked. Rival citadels CAN fall since v0.5 (drop their shield, beat the walls) but rebuilding is free.
- Sieges tick every 5s: each side deals half its power in damage, with a luck roll every tick (75%-125%, both sides roll). Survivors garrison a captured hex.
- Attrition (v0.8.0): after 5 grace ticks a siege wears its assault force down 8% per tick, squads first and mechs last. Long sieges bleed.
- Co-Op Crossfire (v0.8.0): a second force joining an active siege on the same hex within 60 seconds merges with it and the whole synchronized assault deals +25% damage for the rest of the fight.
- On-site bonus: standing in the target hex adds +2 siege power.
- RAID (v0.6.0): a raid that beats a rival-owned hex loots 25% of their vault (cap 600 CR) plus TIB share instead of capturing it.

## 6. Buildings & Power

Every owned non-citadel hex holds one structure, Tier 1-3, and takes 2 minutes of construction before it comes online (v0.6.0: offline builds grant no power, defense, or bonuses; the map shows a BUILD Xm badge). Salvage refunds 50% of the tier's cost. Citadel supplies 10 base power; low power halves Prism damage.

| Building | Cost | Power | Effect per tier |
|---|---|---|---|
| Power Plant | 250 CR | +12 gen | +12 power capacity |
| Refinery | 400 CR | -2 | +10 CR / +4 TIB per tick |
| Prism Tower | 500 CR / 100 TIB | -4 | 4 defense, shoots waves 1 hex (T2+: 2 hexes, +1 dmg), zaps enemy sieges in range, lends +2 defense to adjacent hexes (v0.6.0) |
| War Factory | 600 CR / 150 TIB | -5 | Cheaper squads (225), unlocks Heavy Mechs |
| Radar Array | 450 CR / 100 TIB | -3 | +1 scan radius (T2: +2), waves spawn 4 sectors out instead of 3 |
| Shield Gen | 500 CR / 200 TIB | -5 | Adjacent hexes +3 defense; shield-locked hexes can't be attacked until the generator falls |

Upgrades: T2 costs 1.5x, T3 costs 2.2x the base cost.

## 7. Defense

- Garrison squads, mechs, and RPG teams on a hex add their combat power to its defense (RPG teams count 1 each; 2 base if ungarrisoned).
- Prism web: each adjacent friendly Prism lends +2 x tier defense to a hex under attack.
- Shields: a neighboring friendly Shield Gen adds +3 defense unless the hex itself holds the generator.
- Citadel: 100 HP, regenerates +2 per minute.
- Forward Outpost (v0.9.0): 10 base defense, grants the 2-sector supply tether, holdable like a small citadel.

## 8. Rogue Waves

Trigger Wave spawns a wave 3 sectors out (4 with Radar) that marches on your citadel. Online Prism towers blast it per step (2 + tier damage, halved in low power, +1 with Command Link). Destroying it pays 750 CR / 200 TIB. Reaching the citadel it kills reserve squads (1 per 5 HP) or, if reserves are empty, batters citadel HP at 5 per remaining point. A destroyed citadel must be re-founded.

## 9. Attacking Other Players

1. March a siege or raid force from the Citadel (60s per hex).
2. On arrival the siege ticks: your power vs their defense (garrison + prisms + shields + adjacency).
3. Their Prism towers shoot back at sieges in range (v0.6.0).
4. Win a SIEGE: you capture the hex (empty slot, your garrison moves in). Win against a citadel: it falls and they re-found.
5. Win a RAID: you steal 25% of their vault (cap 600 CR) and leave the hex theirs.
6. Supply lines (v0.7.0): sieges and raids must pass the supply check at launch (see section 2); reinforcements are exempt.
7. Spend a mod chip when launching a siege for flat bonus power on that assault (v0.7.0).
8. Combine forces: a teammate joining your siege within 60s triggers Co-Op Crossfire, +25% damage for both (v0.8.0).

## 10. Recon Bonus & Mod Chips (v0.7.0)

- First sighting of a sector pays a one-time recon bonus: +50 CR into the vault, with a 10% chance per sector of also dropping a mod chip.
- Won sieges and raids drop a chip 25% of the time.
- Rarities and odds: Common 40% (+2 PWR), Rare 30% (+4), Epic 20% (+7), Legendary 10% (+12). The HUD shows C/R/E/L counts; a chip-launched siege adds the chip's power and burns the rarest chip held.

## 11. Combat Rules (v0.8.0)

- **Dice:** every siege tick both sides roll 75%-125% luck on their damage, so no fight is a foregone conclusion. The siege log shows each roll.
- **Attrition:** after 5 grace ticks the assault force wears down 8% of its starting size per tick (squads first, RPG teams next, mechs last). Strike fast or bring reserves.
- **Rock-paper-scissors:** Squads shred RPG Teams (+50%), Mechs flatten Squads (+50%), RPG Teams crack open Mechs (+50%); the losing matchup fights at -25%. Structures (Prisms, Shields, citadel walls) take full power from everyone.
- **Co-Op Crossfire:** a second force from your syndicate joining an active siege on the same hex within 60 seconds merges with it and the entire synchronized assault deals +25% damage for the rest of the fight. Bring a friend.
- **RPG Team:** 350 CR / 50 TIB, 1 power, 12 CR/tick upkeep, trainable without a War Factory. Garrisoned RPG teams add 1 defense each, so they also harden your own hexes against rival mechs.

## 12. Long-Range Operations (v0.9.0)

- **Fog of war:** rival territory only renders inside your scan radius or an active recon disk. Their citadels and outposts stay visible anywhere on the map as named markers, so you know where bases are, not what they hold.
- **Recon Plane:** 200 CR / 50 TIB, one per commander every 15 min. Flies from your Citadel to any hex on Earth at 50 km per game minute, then reveals a 3-sector disk around the target for 15 minutes: garrison mix, defenses, structures. An intel tool, not radar.
- **Transport Drop:** 1,500 CR / 200 TIB plus troops from your reserves, one active Outpost per syndicate. Flies at 10 km per game minute (hours for cross-country). Lands on an NPC hex and plants a **Forward Outpost**: a mini-citadel with 10 base defense that grants the local 2-sector supply tether, can garrison, and can be destroyed. Lands on a rival hex and the force disembarks straight into a siege. Lands on your own hex and it just reinforces the garrison.
- **Remote ops loop:** recon a far region, drop an outpost near it, then run normal local marches, sieges and raids out of the outpost's supply tether.

## 13. Roadmap

- Android APK build (Capacitor, GitHub Actions)
- Drug Wars: sector black-market prices and smuggling
- Field Scout mode (parked)
