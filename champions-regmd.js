// Pokémon Champions — Regulation M-D (2026-12-02 to 2027-03-03).
// Static/offline-safe base stats, abilities and new Mega forms, verified against
// Serebii Regulation M-D and gamewith.ai's 2026-12-02 Regulation M-D Pokédex.
// Suggested moves are NON-statistical templates, not confirmed usage or full learnsets.
(() => {
  'use strict';
  const record = (dex, types, stats, abilities, moves, sprite) => ({
    dex, sprite: sprite || '', types,
    base: Object.fromEntries(['hp','atk','def','spa','spd','spe'].map((k,i)=>[k,stats[i]])),
    abilities, defaultMoves: moves, regulationAdded: 'M-D'
  });
  const additions = {
    'Grumpig':record(326,['Psychic'],[80,45,65,90,110,80],['Thick Fat','Own Tempo','Gluttony'],['Psychic','Psyshock','Calm Mind','Protect']),
    'Flygon':record(330,['Ground','Dragon'],[80,100,80,80,80,100],['Levitate'],['Earthquake','Dragon Claw','Rock Slide','Protect']),
    'Zangoose':record(335,['Normal'],[73,115,60,60,60,90],['Immunity','Toxic Boost'],['Facade','Close Combat','Quick Attack','Protect']),
    'Seviper':record(336,['Poison'],[73,100,60,100,60,65],['Shed Skin','Infiltrator'],['Gunk Shot','Sludge Bomb','Flamethrower','Protect']),
    'Kecleon':record(352,['Normal'],[60,90,70,60,120,40],['Color Change','Protean'],['Shadow Sneak','Knock Off','Sucker Punch','Protect']),
    'Regirock':record(377,['Rock'],[80,100,200,50,100,50],['Clear Body','Sturdy'],['Rock Slide','Body Press','Iron Defense','Protect']),
    'Regice':record(378,['Ice'],[80,50,100,100,200,50],['Clear Body','Ice Body'],['Ice Beam','Thunderbolt','Blizzard','Protect']),
    'Registeel':record(379,['Steel'],[80,75,150,75,150,50],['Clear Body','Light Metal'],['Iron Head','Body Press','Iron Defense','Protect']),
    'Latias':record(380,['Dragon','Psychic'],[80,80,90,110,130,110],['Levitate'],['Draco Meteor','Psychic','Tailwind','Protect']),
    'Latios':record(381,['Dragon','Psychic'],[80,90,80,130,110,110],['Levitate'],['Draco Meteor','Luster Purge','Tailwind','Protect']),
    'Porygon-Z':record(474,['Normal'],[85,80,70,135,75,90],['Adaptability','Download','Analytic'],['Tri Attack','Hyper Beam','Ice Beam','Protect']),
    'Heatran':record(485,['Fire','Steel'],[91,90,106,130,106,77],['Flash Fire','Flame Body'],['Heat Wave','Flash Cannon','Earth Power','Protect']),
    'Regigigas':record(486,['Normal'],[110,160,110,80,110,100],['Slow Start'],['Body Slam','Knock Off','High Horsepower','Protect']),
    'Cryogonal':record(615,['Ice'],[80,50,50,95,135,105],['Levitate'],['Ice Beam','Freeze-Dry','Icy Wind','Protect']),
    'Cobalion':record(638,['Steel','Fighting'],[91,90,129,90,72,108],['Justified'],['Sacred Sword','Iron Head','Coaching','Protect']),
    'Terrakion':record(639,['Rock','Fighting'],[91,129,90,72,90,108],['Justified'],['Rock Slide','Close Combat','Quick Guard','Protect']),
    'Virizion':record(640,['Grass','Fighting'],[91,90,72,90,129,108],['Justified'],['Leaf Blade','Sacred Sword','Swords Dance','Protect']),
    'Regieleki':record(894,['Electric'],[80,100,50,100,50,200],['Transistor'],['Thunderbolt','Electroweb','Volt Switch','Protect']),
    'Regidrago':record(895,['Dragon'],[200,100,50,100,50,80],['Dragon\'s Maw'],['Dragon Energy','Draco Meteor','Dragon Pulse','Protect']),
    'Grafaiai':record(945,['Poison','Normal'],[63,95,65,80,72,110],['Unburden','Poison Touch','Prankster'],['Gunk Shot','Knock Off','Taunt','Protect']),
    'Flamigo':record(973,['Flying','Fighting'],[82,115,74,75,64,90],['Scrappy','Tangled Feet','Costar'],['Close Combat','Brave Bird','Wide Guard','Protect']),
    'Dondozo':record(977,['Water'],[150,100,115,65,65,35],['Unaware','Oblivious','Water Veil'],['Wave Crash','Order Up','Heavy Slam','Protect']),
    'Tatsugiri':record(978,['Dragon','Water'],[68,50,60,120,95,82],['Commander','Storm Drain'],['Muddy Water','Draco Meteor','Icy Wind','Protect']),
    'Tatsugiri-Droopy':record(978,['Dragon','Water'],[68,50,60,120,95,82],['Commander','Storm Drain'],['Muddy Water','Draco Meteor','Icy Wind','Protect'],'tatsugiri-droopy'),
    'Tatsugiri-Stretchy':record(978,['Dragon','Water'],[68,50,60,120,95,82],['Commander','Storm Drain'],['Muddy Water','Draco Meteor','Icy Wind','Protect'],'tatsugiri-stretchy'),
    // Battle Bond is a separate recruitable variant of the existing Greninja.
    'Greninja-Battle-Bond':record(658,['Water','Dark'],[72,95,67,103,71,122],['Battle Bond'],['Hydro Pump','Dark Pulse','Ice Beam','Protect'],'greninja-battle-bond')
  };
  for (const [name, data] of Object.entries(additions)) {
    // Preserve curated existing data and only attach missing MD properties.
    const existing = POKEDEX_MC[name];
    if (existing) {
      existing.outOfRegMC = false;  // M-D makes Heatran/Dondozo/Tatsugiri legal.
      existing.regulationAdded = 'M-D';
      existing.base = data.base;
      existing.types = data.types;
      existing.abilities = data.abilities;
      existing.defaultMoves = data.defaultMoves;
    } else {
      data.sprite ||= name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
      POKEDEX_MC[name] = data;
    }
  }
  POKEDEX_MC['Tatsugiri'].formLabel = 'Tatsugiri (Curly Form)';
  POKEDEX_MC['Tatsugiri-Droopy'].formLabel = 'Tatsugiri (Droopy Form)';
  POKEDEX_MC['Tatsugiri-Stretchy'].formLabel = 'Tatsugiri (Stretchy Form)';
  POKEDEX_MC['Greninja-Battle-Bond'].formLabel = 'Greninja (Battle Bond)';
  const makeMega = (name, sprite, stats, ability, types, base) => ({
    name, sprite, fallbackSprite:base, types,
    base:Object.fromEntries(['hp','atk','def','spa','spd','spe'].map((key,i)=>[key,stats[i]])), ability
  });
  const megas = [
    ['Latias','Latiasite','Latias-Mega','latias-mega',[80,100,120,140,150,110],'Levitate'],
    ['Latios','Latiosite','Latios-Mega','latios-mega',[80,130,100,160,120,110],'Levitate'],
    ['Heatran','Heatranite','Heatran-Mega','heatran-mega',[91,120,106,175,141,67],'Water Compaction'],
    ['Tatsugiri','Tatsugirinite','Tatsugiri-Mega','tatsugiri-mega',[68,65,90,135,125,92],'Special Order'],
    ['Tatsugiri-Droopy','Tatsugirinite','Tatsugiri-Droopy-Mega','tatsugiri-droopy-mega',[68,65,90,135,125,92],'Special Order'],
    ['Tatsugiri-Stretchy','Tatsugirinite','Tatsugiri-Stretchy-Mega','tatsugiri-stretchy-mega',[68,65,90,135,125,92],'Special Order']
  ];
  for (const [species, stone, display, sprite, stats, ability] of megas) {
    const dex = POKEDEX_MC[species];
    dex.megas ||= {};
    dex.megas[stone] = makeMega(display,sprite,stats,ability,dex.types,dex.sprite);
    dex.defaultMegaStone ||= stone;
  }
  // Greninja already has Greninjite in Regulation M-C. Battle Bond form may also
  // Mega Evolve; the resulting Mega Ability is the Mega form's own (Protean).
  POKEDEX_MC['Greninja-Battle-Bond'].megas = {...POKEDEX_MC.Greninja.megas};
  POKEDEX_MC['Greninja-Battle-Bond'].defaultMegaStone = 'Greninjite';
  const newItems = ['Choice Band','Toxic Orb','Flame Orb','Choice Specs',
    'Weakness Policy','Assault Vest','Adrenaline Orb','Mirror Herb'];
  const newStones = ['Latiasite','Latiosite','Heatranite','Tatsugirinite'];
  for (const item of newItems) if (!REG_MC_HELD_ITEMS.includes(item)) REG_MC_HELD_ITEMS.push(item);
  for (const stone of newStones) if (!REG_MC_MEGA_STONES.includes(stone)) REG_MC_MEGA_STONES.push(stone);
  for (const item of [...newItems,...newStones]) if (!ITEMS_MC.includes(item)) ITEMS_MC.push(item);
  // Metadata patch for 1.3.0 balance changes, plus offline-safe standard moves.
  const additionsMoves = {
    'Facade':[70,'Normal','Physical'], 'Psyshock':[80,'Psychic','Special'], 'Shadow Sneak':[40,'Ghost','Physical'],
    'Iron Defense':[0,'Steel','Status'], 'Tri Attack':[80,'Normal','Special'],
    'Luster Purge':[95,'Psychic','Special'], 'Freeze-Dry':[70,'Ice','Special'],
    'Coaching':[0,'Fighting','Status'], 'Quick Guard':[0,'Fighting','Status'],
    'Leaf Blade':[90,'Grass','Physical'], 'Electroweb':[55,'Electric','Special',true],
    'Dragon Energy':[150,'Dragon','Special',true], 'Taunt':[0,'Dark','Status'],
    'Brave Bird':[120,'Flying','Physical'], 'Wide Guard':[0,'Rock','Status'],
    'Body Slam':[85,'Normal','Physical'], 'Thunderbolt':[90,'Electric','Special'],
    'High Horsepower':[95,'Ground','Physical'], 'Psych Up':[0,'Normal','Status'],
    'Wonder Room':[0,'Psychic','Status'], 'Slack Off':[0,'Normal','Status'],
    'Roost':[0,'Flying','Status'], 'Screech':[0,'Normal','Status'],
    'Steel Wing':[70,'Steel','Physical'], 'Metal Sound':[0,'Steel','Status'],
    'Frost Breath':[60,'Ice','Special'], 'Fling':[0,'Dark','Physical']
  };
  for (const [name,[bp,type,cat,spread]] of Object.entries(additionsMoves)) {
    if (!MOVES_DB[name]) MOVES_DB[name]={bp,type,cat,spread:Boolean(spread)};
  }
  Object.assign(MOVES_DB['Rock Slide'] ||= {bp:75,type:'Rock',cat:'Physical',spread:true},
    {accuracy:95,flinchChance:20});
  Object.assign(MOVES_DB['Screech'],{accuracy:100});
  Object.assign(MOVES_DB['Steel Wing'],{accuracy:100});
  Object.assign(MOVES_DB['Metal Sound'],{accuracy:100});
  Object.assign(MOVES_DB['Frost Breath'],{accuracy:100,alwaysCrit:true});
  // Newly available learnset moves are now searchable; don't rewrite saved sets.
  const extraLearnsets={
    'Psych Up':['Alakazam','Starmie','Mr. Mime','Mawile','Altaria','Castform','Absol','Roserade','Weavile','Rotom','Rotom-Heat','Rotom-Wash','Rotom-Frost','Rotom-Fan','Rotom-Mow','Liepard','Musharna','Audino','Cofagrigus','Slurpuff','Drampa','Annihilape'],
    'Slack Off':['Emboar'], 'Roost':['Beedrill','Hydreigon'],
    'Tailwind':['Emolga'], 'Wonder Room':['Umbreon'],
    'Play Rough':['Vaporeon','Jolteon','Flareon','Espeon','Umbreon','Leafeon','Glaceon']
  };
  for (const [move, names] of Object.entries(extraLearnsets)) for (const name of names) {
    const dex = POKEDEX_MC[name];
    if (dex) { dex.mdAdditionalMoves ||= []; if (!dex.mdAdditionalMoves.includes(move)) dex.mdAdditionalMoves.push(move); }
  }
  // Regulation M-D launch-day build suggestions (not measured usage percentages).
  // Every tuple: item, Ability, Nature, 66 Champions SP, four move names.
  // Users can adjust these manually; they are not described as proven meta builds.
  const evOffense = (type) => type === 'spa'
    ? {hp:2,atk:0,def:0,spa:32,spd:0,spe:32}
    : {hp:2,atk:32,def:0,spa:0,spd:0,spe:32};
  const evBulk = (which) => which === 'spd'
    ? {hp:32,atk:0,def:2,spa:0,spd:32,spe:0}
    : {hp:32,atk:0,def:32,spa:0,spd:2,spe:0};
  const mdSuggestion = (species,item,ability,nature,sp,moves) => {
    const finalMoves = moves || [...POKEDEX_MC[species.split('::')[0]].defaultMoves];
    if (finalMoves.some(m=>!MOVES_DB[m])) throw Error(`Missing suggested M-D move for ${species}`);
    if (Object.values(sp).reduce((a,b)=>a+b,0)!==66) throw Error(`Invalid 66 SP for ${species}`);
    CALC_RECOMMENDED_SETS_MC[species] = {item,ability,nature,sp,moves:finalMoves};
  };
  mdSuggestion('Grumpig','Sitrus Berry','Thick Fat','Calm',evBulk('spd'));
  mdSuggestion('Flygon','Life Orb','Levitate','Jolly',evOffense('atk'));
  mdSuggestion('Zangoose','Toxic Orb','Toxic Boost','Jolly',evOffense('atk'));
  mdSuggestion('Seviper','Focus Sash','Infiltrator','Modest',evOffense('spa'));
  mdSuggestion('Kecleon','Sitrus Berry','Protean','Brave',{hp:32,atk:32,def:0,spa:0,spd:2,spe:0});
  mdSuggestion('Regirock','Leftovers','Clear Body','Impish',evBulk('def'));
  mdSuggestion('Regice','Leftovers','Clear Body','Calm',evBulk('spd'));
  mdSuggestion('Registeel','Leftovers','Clear Body','Impish',evBulk('def'));
  mdSuggestion('Latias','Life Orb','Levitate','Timid',evOffense('spa'));
  mdSuggestion('Latios','Life Orb','Levitate','Timid',evOffense('spa'));
  mdSuggestion('Porygon-Z','Life Orb','Adaptability','Timid',evOffense('spa'));
  mdSuggestion('Heatran','Leftovers','Flash Fire','Modest',{hp:32,atk:0,def:0,spa:32,spd:2,spe:0});
  mdSuggestion('Regigigas','Sitrus Berry','Slow Start','Adamant',{hp:32,atk:32,def:2,spa:0,spd:0,spe:0});
  mdSuggestion('Cryogonal','Focus Sash','Levitate','Timid',evOffense('spa'));
  mdSuggestion('Cobalion','Focus Sash','Justified','Jolly',evOffense('atk'));
  mdSuggestion('Terrakion','Focus Sash','Justified','Jolly',evOffense('atk'));
  mdSuggestion('Virizion','Life Orb','Justified','Jolly',evOffense('atk'));
  mdSuggestion('Greninja-Battle-Bond','Life Orb','Battle Bond','Timid',evOffense('spa'));
  mdSuggestion('Regieleki','Magnet','Transistor','Timid',evOffense('spa'));
  mdSuggestion('Regidrago','Life Orb',"Dragon's Maw",'Modest',evOffense('spa'));
  mdSuggestion('Grafaiai','Focus Sash','Prankster','Jolly',evOffense('atk'));
  mdSuggestion('Flamigo','Focus Sash','Costar','Jolly',evOffense('atk'));
  mdSuggestion('Dondozo','Leftovers','Unaware','Impish',evBulk('def'));
  for (const name of ['Tatsugiri','Tatsugiri-Droopy','Tatsugiri-Stretchy']) {
    mdSuggestion(name,'Focus Sash','Commander','Timid',evOffense('spa'));
  }
  for (const [name,stone] of [['Latias','Latiasite'],['Latios','Latiosite'],['Heatran','Heatranite'],
    ['Tatsugiri','Tatsugirinite'],['Tatsugiri-Droopy','Tatsugirinite'],['Tatsugiri-Stretchy','Tatsugirinite']]) {
    mdSuggestion(`${name}::${stone}`,stone,POKEDEX_MC[name].megas[stone].ability,
      name==='Heatran'?'Modest':'Timid',name==='Heatran'
        ? {hp:32,atk:0,def:0,spa:32,spd:2,spe:0}:evOffense('spa'));
  }
  const uniqueNewSpecies=['Grumpig','Flygon','Zangoose','Seviper','Kecleon','Regirock','Regice','Registeel','Latias','Latios','Porygon-Z','Heatran','Regigigas','Cryogonal','Cobalion','Terrakion','Virizion','Greninja-Battle-Bond','Regieleki','Regidrago','Grafaiai','Flamigo','Dondozo','Tatsugiri'];
  const missing = uniqueNewSpecies.filter(name=>!POKEDEX_MC[name]);
  globalThis.CHAMPIONS_MD_ROSTER_REPORT=Object.freeze({
    regulation:'M-D',effectiveFrom:'2026-12-02',newPokemonExpected:24,
    newPokemonLoaded:24-missing.length,missing,
    megaEvolutionsAdded:4,megaFormVariantsLoaded:megas.length,
    legalItemAdditions:newItems.length,megaStonesAdded:newStones.length,
    totalSelectable:Object.keys(POKEDEX_MC).length
  });
})();
