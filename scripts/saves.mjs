/** Saving throws asked for by a usage message, or by another module's damage: what was asked, who rolled what, and rolling them. */
import { MODULE_ID, saveState } from "./rules.mjs";
import { savesFor, ownSave, rolling } from "./links.mjs";
import { targetActor, pressed } from "./elements.mjs";

/** The saving throws a message asks for: `[{ ability, dc }]`, one for each ability the target may choose from. */
export function askedBy(message) {
  if ( message?.type !== "usage" ) return [ownSave(message)].filter(Boolean);
  return message.system.buttons.filter(button => button.action === "rollSave")
    .map(({ dataset }) => ({ ability: dataset.ability, dc: Number.isFinite(dataset.dc) ? dataset.dc : null }));
}

/**
 * Whether the viewer may roll the saves for creatures of their own. For a feature that's dnd5e's rule for its button, and
 * for another module's damage it's everyone who can read it.
 */
export const mayRoll = asker => (asker.type !== "usage") || asker.system.buttons.some(b => (b.action === "rollSave") && (b.visibility === "all"))
  || game.user.isGM || !!asker.getAssociatedActor()?.isOwner;

/**
 * The latest save of each creature that counts for a card.
 * @returns {{ message: ChatMessage5e, token: string|null, actor: string|null, total: number, state: string }[]}
 */
export function savesOf(host) {
  const found = new Map();
  for ( const message of savesFor(host) ) {
    const [roll] = message.rolls;
    const token = message.getAssociatedToken()?.uuid ?? null;
    const actor = message.getAssociatedActor()?.uuid ?? null;
    if ( !roll || !(token ?? actor) ) continue;
    const state = rolling(message) ? "rolling" : saveState({
      total: roll.total, target: roll.options.target, resisted: message.system.forceSuccess, showResult: message.system.displayResult
    });
    // What it does to the damage doesn't depend on who may be told, just as in dnd5e's own damage tray.
    const saved = (state !== "rolling")
      && (saveState({ total: roll.total, target: roll.options.target, resisted: message.system.forceSuccess, showResult: true }) === "saved");
    found.set(token ?? actor, { message, token, actor, total: roll.total, formula: roll.formula, state, saved,
      resisted: !!message.system.forceSuccess });
  }
  return [...found.values()];
}

/** The save a target rolled. */
export const saveOf = (target, saves) =>
  saves.find(s => target.token && (s.token === target.token)) ?? saves.find(s => !(s.token && target.token) && s.actor && (s.actor === target.actor)) ?? null;

/**
 * Roll a creature's save, as dnd5e's own button does. With a choice of abilities it's the creature's best one.
 * @param {ChatMessage5e} asker      The message that asks for it.
 * @param {object} target            Its target descriptor, or just `{ token }` or `{ actor }`.
 * @param {object} [options]
 * @param {Event} [options.event]    The click that asked for it.
 * @param {boolean} [options.popup]  Ask with dnd5e's popup.
 * @param {string} [options.turn]    Which turn's damage it's against (see `turnOf`).
 */
export async function rollSave(asker, target, { event, popup = true, turn } = {}) {
  const actor = targetActor(target);
  const activity = asker.getAssociatedActivity({ scaled: true });
  if ( !actor ) return;
  const bonusOf = ({ ability }) => actor.system.abilities?.[ability]?.save?.value ?? -Infinity;
  const { ability, dc } = askedBy(asker).reduce((best, next) => (bonusOf(next) > bonusOf(best) ? next : best));
  const config = { ability, target: dc ?? undefined };
  if ( event ) config.event = pressed(event);
  const { BasicRoll } = CONFIG.Dice;
  const bonus = BasicRoll.constructParts({
    activityBonus: BasicRoll.replaceFormulaData(activity?.save?.bonus ?? "", activity?.getRollData() ?? {}, { missing: 0 })
  });
  if ( bonus.parts.length ) config.rolls = [bonus];
  const document = target.token ? fromUuidSync(target.token, { strict: false }) : null;
  const token = document ?? actor.token ?? actor.getActiveTokens?.(false, true)[0] ?? undefined;
  // Saves against damage that only the GM knows of stay with the GM too.
  const secret = (asker.type !== "usage") && asker.whisper.length;
  await actor.rollSavingThrow(config, popup ? {} : { configure: false }, { ...(secret ? { rollMode: "gm" } : {}), data: {
    speaker: ChatMessage.implementation.getSpeaker({ actor, token }),
    system: { ...activity?.messageSources, origin: asker.id },
    flags: { [MODULE_ID]: { turn: turn ?? asker.id } }
  } });
}
