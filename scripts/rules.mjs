/** The module's decisions, free of Foundry globals so `npm test` covers them. */
export const MODULE_ID = "grainserver-combat-cards";

/* -------------------------------------------- */
/*  Which messages belong together              */
/* -------------------------------------------- */

/**
 * @typedef {object} Link
 * @property {string} id
 * @property {string|null} origin   The usage message it came from.
 * @property {number} time
 * @property {string} [attack]      Damage only: the attack this module rolled it for.
 * @property {string|null} [activity]  The activity it was rolled for. Damage from a link in a description has none.
 */

const sameActivity = (a, b) => (a.activity ?? null) === (b.activity ?? null);

/**
 * The attack a damage message belongs to: the one it was rolled for, or else (rolled with dnd5e's own button) the
 * latest attack of the same use before it, as dnd5e itself reckons.
 * @param {Link} damage
 * @param {Link[]} attacks
 * @returns {string|null}
 */
export function attackOf(damage, attacks) {
  if ( damage.attack ) return attacks.some(a => a.id === damage.attack) ? damage.attack : null;
  if ( !damage.origin ) return null;
  let found = null;
  for ( const attack of attacks ) {
    if ( (attack.origin !== damage.origin) || (attack.time > damage.time) || !sameActivity(attack, damage) ) continue;
    if ( !found || (attack.time >= found.time) ) found = attack;
  }
  return found?.id ?? null;
}

/** Damage rolled again this long after the last roll (in ms) is a new use, such as an aura on a later turn. */
export const AGAIN = 2 * 60 * 1000;

/**
 * The damage of one use, by the turn it was rolled on, oldest first: the first roll with those soon after it, and so on.
 * There's always a first turn, though nothing may have been rolled on it yet.
 * @param {Link} usage
 * @param {Link[]} damages
 * @returns {Link[][]}
 */
export function turnsOf(usage, damages) {
  const turns = [[]];
  for ( const damage of damages.filter(d => (d.origin === usage.id) && sameActivity(d, usage)).sort((a, b) => a.time - b.time) ) {
    const last = turns.at(-1).at(-1);
    if ( last && (damage.time - last.time > AGAIN) ) turns.push([]);
    turns.at(-1).push(damage);
  }
  return turns;
}

/**
 * The damage messages shown on a usage's own card, oldest first: those of its first turn. Later ones get a card of their
 * own, because nobody would see them on one far up the chat.
 */
export const damagesOnUsage = (usage, damages) => turnsOf(usage, damages)[0];

/**
 * The saving throws of one use, by the turn they count for. A save rolled from one of our cards says which that is. For
 * others it's the latest damage before it, but a second save by the same creature just before the next damage was for that.
 * @param {Link[][]} turns
 * @param {{ id: string, time: number, who: string, turn?: string }[]} saves  `turn` is the usage, or the first damage of
 *                                                                           a later turn.
 * @returns {string[][]}  Ids by turn, oldest first. Saves for damage that was deleted are left out.
 */
export function savesByTurn(usageId, turns, saves) {
  const found = turns.map(() => []);
  for ( const save of [...saves].sort((a, b) => a.time - b.time) ) {
    let turn = 0;
    if ( save.turn ) turn = save.turn === usageId ? 0 : turns.findIndex((damages, i) => i && damages.some(d => d.id === save.turn));
    else {
      while ( turns[turn + 1]?.[0].time <= save.time ) turn++;
      const next = turns[turn + 1]?.[0];
      if ( next && (next.time - save.time <= AGAIN) && found[turn].some(s => s.who === save.who) ) turn++;
    }
    found[turn]?.push(save);
  }
  return found.map(list => list.map(s => s.id));
}

/** The damage messages of one attack, oldest first. */
export function damagesOf(attackId, damages, attacks) {
  return damages.filter(d => attackOf(d, attacks) === attackId).sort((a, b) => a.time - b.time);
}

/**
 * The messages that go when an attack's card is deleted: its damage, and the usage if nothing else was rolled from it.
 * @param {Link} attack
 * @param {{ attacks: Link[], damages: Link[], others: Link[] }} linked  Everything from the same use, this attack left
 *                                                                       out of `attacks`.
 */
export function deletedWith(attack, { attacks, damages, others }) {
  const own = damagesOf(attack.id, damages, [...attacks, attack]).map(d => d.id);
  const rest = attacks.length || others.length || (damages.length > own.length);
  return rest || !attack.origin ? own : [...own, attack.origin];
}

/* -------------------------------------------- */
/*  What the card says                          */
/* -------------------------------------------- */

/**
 * Split an attack total into the d20 that counted, the ones that didn't, other dice and the flat bonus.
 * @param {object} roll
 * @param {number} roll.total
 * @param {{ result: number, active: boolean }[]} roll.d20   Results of the d20.
 * @param {{ total: number, formula: string }[]|null} roll.dice  Other dice, signed. Null when it can't be split.
 * @returns {{ kept: number, dropped: number[], dice: { total: number, formula: string }[], bonus: number }}
 */
export function splitAttack({ total, d20, dice }) {
  const kept = d20.filter(r => r.active).reduce((sum, r) => sum + r.result, 0);
  const extra = dice ?? [];
  return {
    kept, dropped: d20.filter(r => !r.active).map(r => r.result), dice: extra,
    bonus: total - kept - extra.reduce((sum, d) => sum + d.total, 0)
  };
}

/**
 * How an attack did against one target.
 * @returns {"critical"|"fumble"|"hit"|"miss"|null}  Null when the viewer may not know.
 */
export function outcome({ isMiss, isCritical, isFumble, showResult }) {
  if ( !showResult ) return null;
  if ( isMiss ) return isFumble ? "fumble" : "miss";
  return isCritical ? "critical" : "hit";
}

/** Whether the damage is drawn faded: it missed everyone it was aimed at, and the viewer may know that. */
export function missedAll(outcomes) {
  return !!outcomes.length && outcomes.every(o => (o === "miss") || (o === "fumble"));
}

/**
 * How a saving throw went.
 * @returns {"saved"|"failed"|"rolled"|null}  "rolled" when the viewer may not know whether it was enough.
 */
export function saveState({ total, target, resisted, showResult }) {
  if ( !Number.isFinite(total) ) return null;
  if ( !showResult || (!Number.isFinite(target) && !resisted) ) return "rolled";
  return resisted || (total >= target) ? "saved" : "failed";
}

/**
 * The saving throw that another module's damage message asks for, from the flag it names its card with.
 * @param {{ save?: { ability: string, dc?: number } }} [card]
 * @param {string[]} abilities  The abilities there are.
 * @returns {{ ability: string, dc: number|null }|null}
 */
export function saveFromFlag(card, abilities) {
  const { ability, dc } = card?.save ?? {};
  if ( !abilities.includes(ability) ) return null;
  const number = Number.parseInt(dc);
  return { ability, dc: Number.isFinite(number) ? number : null };
}

/** The part of the damage a creature takes: all of it, unless it saved. */
export function saveMultiplier(onSave, saved) {
  if ( !saved ) return 1;
  return { half: 0.5, none: 0 }[onSave] ?? 1;
}

/**
 * Who an effect goes on: those it hit or who failed their save, everyone who saved too if it says so, and everyone if
 * nothing is known about anyone yet.
 * @param {(string|null)[]} states  Per target.
 * @param {boolean} [onSave]        The effect also lands on a successful save.
 * @returns {boolean[]}
 */
export function takesEffect(states, onSave = false) {
  const known = states.some(s => ["saved", "failed"].includes(s));
  return states.map(s => {
    if ( (s === "miss") || (s === "fumble") ) return false;
    if ( s === "saved" ) return onSave;
    return onSave || !known || (s === "failed");
  });
}

/** A formula for people: no flavours or leading plus, and one flat number at the end. */
export function tidyFormula(formula) {
  const plain = String(formula ?? "").replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
  if ( !/^[+-]?\s*[^+\-*/%(){}\s]+(\s*[+-]\s*[^+\-*/%(){}\s]+)*$/.test(plain) ) return plain.replace(/^\+\s*/, "");
  let flat = 0;
  let text = "";
  for ( const [, sign, term] of plain.matchAll(/([+-]?)\s*([^+\-\s]+)/g) ) {
    if ( /^\d+(\.\d+)?$/.test(term) ) flat += (sign === "-" ? -1 : 1) * Number(term);
    else text += text ? ` ${sign || "+"} ${term}` : `${sign === "-" ? "-" : ""}${term}`;
  }
  if ( !text ) return String(flat);
  if ( flat ) text += ` ${flat < 0 ? "-" : "+"} ${Math.abs(flat)}`;
  return text;
}

/**
 * Damage types a target takes less or more of, from the result of dnd5e's `calculateDamage`.
 * @param {{ type: string, active?: object }[]} damages
 * @returns {{ immunity: string[], resistance: string[], vulnerability: string[] }}
 */
export function traitsApplied(damages) {
  const found = { immunity: [], resistance: [], vulnerability: [] };
  for ( const { type, active = {} } of damages ?? [] ) {
    const sources = [active.type, active.all, ...Object.values(active.special ?? {})];
    for ( const [trait, types] of Object.entries(found) ) {
      if ( type && sources.some(s => s?.[trait]) && !types.includes(type) ) types.push(type);
    }
  }
  return found;
}

/* -------------------------------------------- */
/*  Applied damage                              */
/* -------------------------------------------- */

/** An actor's uuid as the key of its entry in a flag: dots would make a path of it. */
export const entryKey = uuid => String(uuid).replaceAll(".", "-");

/** Hit points lost (negative when gained) between two readings. */
export function hpLost(before, after) {
  return { value: before.value - after.value, temp: before.temp - after.temp, tempmax: before.tempmax - after.tempmax };
}

/** Add what was just applied to what was applied to the same creature before. */
export function addApplied(previous, { uuid, name, amount, lost }) {
  const sum = key => (previous?.lost?.[key] ?? 0) + lost[key];
  return {
    uuid, name, amount: (previous?.amount ?? 0) + amount,
    lost: { value: sum("value"), temp: sum("temp"), tempmax: sum("tempmax") }
  };
}

/** The hit points a creature gets back when its damage is undone. */
export function undoHp(hp, lost) {
  const tempmax = hp.tempmax + lost.tempmax;
  const max = hp.max + lost.tempmax;
  return {
    value: Math.max(0, Math.min(max, hp.value + lost.value)), temp: Math.max(0, hp.temp + lost.temp), tempmax
  };
}
