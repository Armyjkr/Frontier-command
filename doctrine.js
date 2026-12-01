// =======================================================================
// DOCTRINE: in-game tutorial, rules & reference (v0.9.4)
// Opened with the Doctrine button in the HUD. Purely local: reads nothing,
// writes nothing, no network calls.
// =======================================================================
(function () {
  var doctrineCss =
    '#doctrine-modal{display:none;position:fixed;inset:0;z-index:12000;background:rgba(3,5,9,0.9);overflow-y:auto;padding:18px 10px;}' +
    '#doctrine-modal.open{display:block;}' +
    '.doctrine-panel{max-width:840px;margin:0 auto;background:#0b0f16;border:1px solid rgba(0,240,255,0.3);border-radius:14px;padding:20px 22px 28px;color:#c8d6e5;font-size:14px;line-height:1.55;}' +
    '.doctrine-panel h2{color:#00f0ff;font-size:20px;margin:0 0 4px;letter-spacing:1px;}' +
    '.doctrine-panel .d-sub{color:#5a6a7d;font-size:11px;margin:0 0 14px;letter-spacing:2px;text-transform:uppercase;}' +
    '.doctrine-chips{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 18px;}' +
    '.doctrine-chips a{display:inline-block;padding:4px 10px;border:1px solid #2a3547;border-radius:999px;color:#9fd9e8;font-size:11px;text-decoration:none;background:#101622;}' +
    '.doctrine-chips a:active{border-color:#00f0ff;color:#00f0ff;}' +
    '.doctrine-panel h3{color:#ffaa00;font-size:15px;margin:22px 0 8px;letter-spacing:1px;border-bottom:1px solid #1c2532;padding-bottom:5px;}' +
    '.doctrine-panel h4{color:#e6eef7;font-size:13px;margin:12px 0 4px;}' +
    '.doctrine-panel p{margin:6px 0;}' +
    '.doctrine-panel ul,.doctrine-panel ol{margin:6px 0 6px 18px;padding:0;}' +
    '.doctrine-panel li{margin:4px 0;}' +
    '.doctrine-panel table{width:100%;border-collapse:collapse;margin:8px 0 12px;font-size:12.5px;}' +
    '.doctrine-panel th,.doctrine-panel td{border:1px solid #1c2532;padding:5px 8px;text-align:left;vertical-align:top;}' +
    '.doctrine-panel th{background:#101622;color:#00f0ff;font-size:11px;letter-spacing:1px;}' +
    '.doctrine-panel .d-note{color:#8aa0b5;font-size:12px;font-style:italic;}' +
    '.doctrine-panel .d-close{position:sticky;top:0;float:right;margin:-8px -6px 0 0;padding:6px 14px;background:#101622;color:#ff3b3b;border:1px solid #2a3547;border-radius:8px;font-size:13px;cursor:pointer;}' +
    '@media(max-width:600px){.doctrine-panel{padding:16px 14px 22px;font-size:13px;}}';

  var st = document.createElement('style');
  st.textContent = doctrineCss;
  document.head.appendChild(st);

  var BODY =
  '<h2>OPERATIONS DOCTRINE</h2>' +
  '<p class="d-sub">Frontier Command v0.9 tutorial, rules &amp; field reference</p>' +
  '<button class="d-close" onclick="closeDoctrine()">CLOSE</button>' +
  '<div class="doctrine-chips">' +
    '<a href="#d-quick">Quick Start</a><a href="#d-map">The Map</a><a href="#d-econ">Economy</a><a href="#d-bld">Buildings</a><a href="#d-army">Armies</a><a href="#d-march">Marches &amp; Supply</a><a href="#d-war">Combat</a><a href="#d-def">Defense &amp; Waves</a><a href="#d-intel">Intel &amp; Chips</a><a href="#d-npc">NPC Warlords</a><a href="#d-coop">Co-Op</a>' +
  '</div>' +

  '<h3 id="d-quick">QUICK START</h3>' +
  '<ol>' +
    '<li><strong>Sign in.</strong> Pick a callsign and a 4-6 digit PIN. New callsigns claim their PIN automatically; returning commanders must match it. Use the <strong>same Syndicate tag</strong> as your allies to play co-op and share one vault.</li>' +
    '<li><strong>Found your Citadel</strong> right where you stand (the amber button on your current sector). It is your headquarters: 100 integrity, a 99-troop home guard, and it self-repairs 2 HP every minute. You can Relocate the Citadel later from any sector card.</li>' +
    '<li><strong>Take your first sector.</strong> Tap any red (NPC) hex bordering your turf. Its card shows owner, resource and defense. Hit <strong>Siege</strong> to send troops; winning annexes the sector and pays the salvage listed below.</li>' +
    '<li><strong>Build Power first, then a Refinery.</strong> Power runs everything and refineries pay for the war. Buildings take 2 minutes to come online.</li>' +
    '<li><strong>Train troops and push outward.</strong> Every sector you own raises your income every minute.</li>' +
    '<li><strong>Defend what you take.</strong> Garrison troops on your hexes and Prism Towers behind them (see Defense).</li>' +
  '</ol>' +
  '<p class="d-note">Practicing or stuck indoors? Tap <strong>GPS: LIVE</strong> to switch to <strong>GPS: SIM</strong> and move your commander by tapping the map. Tap <strong>Center</strong> any time to jump back to yourself.</p>' +

  '<h3 id="d-map">THE MAP</h3>' +
  '<p>The world is a grid of hex sectors roughly 175 m across. Tap any sector to select it; its card at the bottom shows owner, resource and defense, and every legal action for that hex.</p>' +
  '<ul>' +
    '<li><strong>Red</strong> NPC turf (uncaptured) &nbsp;·&nbsp; <strong>Green</strong> your turf &nbsp;·&nbsp; <strong>Purple</strong> rival syndicates &nbsp;·&nbsp; <strong>Amber</strong> citadels.</li>' +
    '<li><strong>Fog of war:</strong> you see about 4 sectors around you. A Radar Array extends that to 5 (Tier 1) or 6 (Tier 2+). Distant enemy citadels and outposts still show as tagged markers so you never lose the strategic picture.</li>' +
    '<li>Recon intel shows as dashed hexes for 15 minutes after a plane flies.</li>' +
    '<li>Buildings and badges stay pinned to their hexes and scale with zoom: zoom out and everything just shrinks.</li>' +
  '</ul>' +

  '<h3 id="d-econ">ECONOMY</h3>' +
  '<p>Every 60 seconds the supply drop fires:</p>' +
  '<ul>' +
    '<li><strong>+10 CR and +3 TIB per sector you own.</strong></li>' +
    '<li><strong>Refineries pay +10 CR and +4 TIB per tier</strong> each.</li>' +
    '<li>Income accrues in a vault buffer that caps at <strong>8 hours</strong>. Log in to harvest it; it stops growing past the cap.</li>' +
    '<li><strong>Upkeep:</strong> every Strike Squad costs 10 CR, every Heavy Mech 25 CR, every RPG Team 12 CR per tick. A big standing army eats its own income.</li>' +
  '</ul>' +
  '<table><tr><th>Sector resource</th><th>Salvage on capture</th></tr>' +
  '<tr><td>Tiberium Vein</td><td>200 CR + 120 TIB</td></tr>' +
  '<tr><td>Vespene Vent</td><td>260 CR + 40 TIB</td></tr>' +
  '<tr><td>Salvage Yard</td><td>320 CR</td></tr>' +
  '<tr><td>Black Market Node</td><td>240 CR + 90 TIB</td></tr></table>' +
  '<p class="d-note">Starting funds: 1,500 CR, 250 TIB and 3 Strike Squads.</p>' +

  '<h3 id="d-bld">BUILDINGS &amp; POWER</h3>' +
  '<p>Build on your own empty sectors. Construction takes <strong>2 minutes</strong> and a building does nothing until it is online. Upgrades cost 1.5x the base price (Tier 2) and 2.2x (Tier 3).</p>' +
  '<table><tr><th>Building</th><th>Cost</th><th>Power</th><th>Effect</th></tr>' +
  '<tr><td>Power Plant</td><td>250 CR</td><td>+12</td><td>Raises your power capacity. Always build capacity ahead of demand.</td></tr>' +
  '<tr><td>Refinery</td><td>400 CR</td><td>2 used</td><td>Income engine: +10 CR / +4 TIB per tier every minute.</td></tr>' +
  '<tr><td>Prism Tower</td><td>500 CR / 100 TIB</td><td>4 used</td><td>+4 defense per tier on its hex, +2 per tier to adjacent friendly hexes, and it zaps Rogue Waves.</td></tr>' +
  '<tr><td>War Factory</td><td>600 CR / 150 TIB</td><td>5 used</td><td>Discounts squads (300 to 225 CR) and unlocks the Heavy Mech.</td></tr>' +
  '<tr><td>Radar Array</td><td>450 CR / 100 TIB</td><td>3 used</td><td>Extends your scan radius (5 sectors at T1, 6 at T2+) and anchors supply lines.</td></tr>' +
  '<tr><td>Shield Generator</td><td>500 CR / 200 TIB</td><td>5 used</td><td>+3 defense per tier on its hex and shields adjacent friendly hexes.</td></tr></table>' +
  '<p><strong>Power:</strong> if usage exceeds capacity you run at low power and Prism Towers only deal half damage to Rogue Waves. Watch the PWR readout; red means build another Power Plant.</p>' +

  '<h3 id="d-army">ARMIES</h3>' +
  '<table><tr><th>Unit</th><th>Cost</th><th>Strong vs</th><th>Weak vs</th></tr>' +
  '<tr><td>Strike Squad</td><td>300 CR (225 with Factory)</td><td>RPG Teams (x1.5)</td><td>Heavy Mechs (x0.75)</td></tr>' +
  '<tr><td>Heavy Mech</td><td>500 CR / 100 TIB (needs Factory)</td><td>Strike Squads (x1.5)</td><td>RPG Teams (x0.75)</td></tr>' +
  '<tr><td>RPG Team</td><td>350 CR / 50 TIB</td><td>Heavy Mechs (x1.5)</td><td>Strike Squads (x0.75)</td></tr></table>' +
  '<p>The classic triangle: <strong>squads shred RPG teams, RPG teams crack mechs, mechs flatten squads</strong>. Match your assault force to what the defender holds.</p>' +
  '<ul>' +
    '<li><strong>Garrison:</strong> stand on one of your own sectors and tap <em>Garrison Troops Here</em> to deploy reserves into its defense; <em>Recall Garrison</em> pulls them back. Garrisons fight invasions and Rogue Waves.</li>' +
    '<li><strong>Reinforce:</strong> away from your hex? March reserves there instead (see Supply).</li>' +
  '</ul>' +

  '<h3 id="d-march">MARCHES &amp; SUPPLY LINES</h3>' +
  '<p>Troops move <strong>one sector per minute</strong> on foot. Sieges and raids only launch inside your supply tether:</p>' +
  '<ul>' +
    '<li>Within <strong>2 sectors of your Citadel</strong>,</li>' +
    '<li>within <strong>2 sectors of a friendly online Radar Array</strong>,</li>' +
    '<li>within <strong>1 sector of an online ally</strong>,</li>' +
    '<li>within <strong>2 sectors of a Forward Outpost</strong>, or</li>' +
    '<li>the target sector is <strong>Beaconed</strong>.</li>' +
  '</ul>' +
  '<p>Reinforcements to your own hexes always march, supply or not.</p>' +
  '<ul>' +
    '<li><strong>Orbital Target Beacon:</strong> free, planted on-site from the sector card. It opens a 30-minute strike window that punches supply lines deep into enemy territory. 10-minute cooldown per commander.</li>' +
    '<li><strong>Transport Drop (1,500 CR / 200 TIB):</strong> airlifts reserves to a distant target and plants a <strong>Forward Outpost</strong>, a mini-base that holds like a 10-power garrison and extends the supply tether 2 sectors from itself.</li>' +
    '<li><strong>Recon Plane (200 CR / 50 TIB):</strong> flies at 50 km per game-minute, reveals 3 sectors around the target for 15 minutes. 15-minute cooldown per commander.</li>' +
  '</ul>' +

  '<h3 id="d-war">COMBAT: SIEGES &amp; RAIDS</h3>' +
  '<p>A siege resolves in <strong>5-second exchanges</strong>. Both sides roll luck between 0.75x and 1.25x each exchange, so fortune matters, but mass and matchup win wars.</p>' +
  '<ul>' +
    '<li><strong>Attacker power:</strong> your units with counter-matchup multipliers, plus a mod chip if you burn one, plus <strong>+2 when you stand on-site</strong>, plus <strong>+25% Command Link</strong> when two or more allies stand on your Citadel.</li>' +
    '<li><strong>Defender power:</strong> the garrison plus structure bonuses. A defending hex covered by a friendly Shield Generator gets +3, and adjacent enemy Prism Towers lend +2 per tier.</li>' +
    '<li><strong>Attrition:</strong> after 5 exchanges your assault force wears down 8% per exchange. Long sieges bleed; bring enough force to win fast.</li>' +
    '<li><strong>Crossfire:</strong> allies joining your siege within 60 seconds fight alongside you at +25% damage.</li>' +
    '<li><strong>Shield-lock:</strong> a rival hex under their Shield Generator cannot be attacked until the Shield Generator falls.</li>' +
  '</ul>' +
  '<p><strong>Outcomes:</strong> beat an NPC hex and you annex it (survivors garrison it, salvage paid). Beat a rival hex and you take the ground. Or launch a <strong>Raid</strong> instead: steal 25% of their vault, capped at 600 CR per raid, without holding the ground. Lose every attacker and the siege collapses. Take a rival Citadel and their HQ is destroyed; they must re-found.</p>' +

  '<h3 id="d-def">DEFENSE &amp; ROGUE WAVES</h3>' +
  '<ul>' +
    '<li><strong>Garrisons</strong> are your standing defense; <strong>Prism Towers</strong> add fire and <strong>Shield Generators</strong> harden the whole block.</li>' +
    '<li><strong>Rogue Waves</strong> are NPC swarms (14 HP) that occasionally spawn a few sectors out and march straight at your Citadel, one step every few seconds. Prism Towers zap them along the route; the Prism Grid alone can obliterate one for <strong>+750 CR and +200 TIB</strong> salvage, your citadel garrison can repel it for a bounty, or intercept it with a march.</li>' +
    '<li>A wave that reaches your Citadel deals <strong>5 Citadel HP per point of wave HP</strong> still standing. A Citadel at 0 is destroyed and the syndicate must re-found it. The Citadel repairs 2 HP per minute otherwise.</li>' +
  '</ul>' +

  '<h3 id="d-intel">INTEL &amp; MOD CHIPS</h3>' +
  '<ul>' +
    '<li><strong>Walking recon:</strong> the first time you personally sight a sector, the syndicate banks <strong>+50 CR</strong> and rolls a <strong>10% chip drop</strong>.</li>' +
    '<li><strong>Win drops:</strong> every won siege or raid rolls a <strong>25%</strong> chance for a mod chip.</li>' +
    '<li><strong>Rarity odds:</strong> Common 40% / Rare 30% / Epic 20% / Legendary 10%. Power bonus: +2 / +4 / +7 / +12 siege power.</li>' +
    '<li>Chips stack in the HUD (CHIPS: C/R/E/L). The <em>Siege with chip</em> button burns your best-held chip for its bonus on that one assault. Choose the moment.</li>' +
  '</ul>' +

  '<h3 id="d-npc">NPC WARLORDS</h3>' +
  '<p>The frontier is contested by three automated warlord factions: <strong>RUST HORDE</strong> (EASY), <strong>CRIMSON ORDERS</strong> (NORMAL) and <strong>VOID SYNDICATE</strong> (HARD). Their territory shows as colored dashed borders over red NPC hexes, and their armies march on the map.</p>' +
  '<ul>' +
    '<li><strong>They grow:</strong> every couple of minutes a warlord annexes a neighboring unclaimed sector, so the frontier keeps shifting under your feet.</li>' +
    '<li><strong>They attack:</strong> warlord columns march one sector per minute at the weakest border sector they can reach. Column strength scales with difficulty: Easy about 8 power, Normal about 14, Hard about 22. The feed shouts <strong>WAR ALERT</strong> when a column marches.</li>' +
    '<li><strong>Hold the line:</strong> garrisons and Prism Towers are your wall. A column that loses its assault shatters on the hex.</li>' +
    '<li><strong>Take it back:</strong> a sector the warlords overrun or annex can be re-sieged like any NPC hex, salvage included.</li>' +
    '<li>The war moves while commanders are online; the syndicate leader\'s device drives the warlords.</li>' +
  '</ul>' +
  '<h3 id="d-coop">CO-OP &amp; SYNDICATE</h3>' +
  '<ul>' +
    '<li>Everyone under the <strong>same Syndicate tag</strong> shares one vault, one reserve pool and one territory.</li>' +
    '<li>Allies standing within 1 sector of a target open it to your assaults, and forces arriving within 60 seconds of each other fight in <strong>Crossfire</strong> at +25%.</li>' +
    '<li><strong>Command Link:</strong> two or more allies standing on your Citadel grants +25% siege power to the whole syndicate while they hold it.</li>' +
    '<li>Construction resolves on the syndicate leader\'s device, so builds finish even while you are offline.</li>' +
  '</ul>' +
  '<p class="d-note">Doctrine matches live game rules as of v0.9.4. Good hunting, Commander.</p>';

  var built = false;
  function buildPanel() {
    var m = document.createElement('div');
    m.id = 'doctrine-modal';
    m.innerHTML = '<div class="doctrine-panel">' + BODY + '</div>';
    document.body.appendChild(m);
    built = true;
  }
  window.openDoctrine = function () {
    if (!built) buildPanel();
    document.getElementById('doctrine-modal').classList.add('open');
  };
  window.closeDoctrine = function () {
    var m = document.getElementById('doctrine-modal');
    if (m) m.classList.remove('open');
  };
})();
