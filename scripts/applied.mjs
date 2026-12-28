/** Applying a card's damage through dnd5e, remembering what was applied to whom, and undoing it. */
import { MODULE_ID, entryKey, hpLost, addApplied, undoHp } from "./rules.mjs";
import { attackFor, refresh } from "./links.mjs";

/** Entries for damage messages this user may not change (a player taking a monster's damage), on this screen only. */
const local = new Map();
/** Hit points just before damage lands, by the options object dnd5e passes to both of its hooks. */
const before = new WeakMap();

const readHp = actor => {
  const { value = 0, temp = 0 } = actor.system.attributes?.hp ?? {};
  return { value: value ?? 0, temp: temp ?? 0, tempmax: actor.system._source.attributes?.hp?.tempmax ?? 0 };
};

/** Damage descriptions of a damage message, as dnd5e's own tray makes them. */
export function damagesIn(message) {
  const rolls = message.rolls.filter(r => r instanceof CONFIG.Dice.DamageRoll);
  return dnd5e.dice.aggregateDamageRolls(rolls, { respectProperties: true }).map(roll => ({
    properties: new Set(roll.options.properties ?? []), type: roll.options.type, value: Math.max(0, roll.total)
  }));
}

const optionsFor = (message, multiplier) =>
  message.system.getDamageApplicationOptions({ multiplier, originatingMessage: message });

/** What a creature would take: dnd5e's own calculation, or null if a module stops it. */
export function preview(message, actor, multiplier = 1) {
  return actor.calculateDamage(damagesIn(message), optionsFor(message, multiplier)) || null;
}

/** Apply a card's damage to a creature. */
export function apply(message, actor, multiplier = 1) {
  return actor.applyDamage(damagesIn(message), { ...optionsFor(message, multiplier), isDelta: true, origin: message });
}

/** What was applied from a damage message, by creature. */
export function appliedFrom(message) {
  const entries = { ...message.getFlag(MODULE_ID, "applied"), ...local.get(message.id) };
  return Object.fromEntries(Object.entries(entries).filter(([, entry]) => entry));
}

/**
 * The creature whose damage this user can undo. Not one a GM applied for a player who can't change the message: the GM's
 * card would go on offering it.
 */
export function undoable(message, key) {
  const entry = appliedFrom(message)[key];
  if ( !entry || !(message.canUserModify(game.user, "update") || local.get(message.id)?.[key]) ) return null;
  const actor = fromUuidSync(entry.uuid, { strict: false });
  return actor?.isOwner ? actor : null;
}

/** Give a creature back the hit points a damage message took. */
export async function undo(message, key) {
  const actor = undoable(message, key);
  if ( !actor ) return;
  const entry = appliedFrom(message)[key];
  const { hp } = actor.system.attributes;
  const back = undoHp({ ...readHp(actor), max: hp.effectiveMax ?? hp.max }, entry.lost);
  await actor.update({
    "system.attributes.hp.value": back.value, "system.attributes.hp.temp": back.temp, "system.attributes.hp.tempmax": back.tempmax
  });
  await store(message, key, null);
}

async function store(message, key, entry) {
  if ( message.canUserModify(game.user, "update") ) {
    await message.update({ [`flags.${MODULE_ID}.applied.${key}`]: entry });
    return;
  }
  local.set(message.id, { ...local.get(message.id), [key]: entry });
  refresh(attackFor(message));
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

/** dnd5e.preApplyDamage: note the hit points before. Also reached from dnd5e's own damage tray. */
export function onPreApplyDamage(actor, amount, updates, options) {
  if ( options && sourceOf(options) ) before.set(options, readHp(actor));
}

/** dnd5e.applyDamage: note what this message took from this creature. */
export function onApplyDamage(actor, amount, options) {
  const start = options ? before.get(options) : null;
  if ( !start ) return;
  before.delete(options);
  const message = sourceOf(options);
  const key = entryKey(actor.uuid);
  const name = actor.token?.name ?? actor.getActiveTokens?.()[0]?.name ?? actor.name;
  const entry = addApplied(appliedFrom(message)[key], { uuid: actor.uuid, name, amount, lost: hpLost(start, readHp(actor)) });
  store(message, key, entry).catch(err => console.error(MODULE_ID, err));
}

/** The damage message some damage came from, if a card shows it. */
function sourceOf(options) {
  const message = options.origin ?? options.originatingMessage;
  return (message?.type === "damage") && attackFor(message) ? message : null;
}
