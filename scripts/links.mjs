/**
 * Which of dnd5e's messages make up a card. One message is drawn as the card, its host, and the others that belong to it
 * are hidden behind it:
 * - an attack hosts its usage and its damage;
 * - the usage of a save, damage or healing feature hosts its saving throws and its damage;
 * - damage with neither, such as from a link in a description, is a card by itself.
 */
import { MODULE_ID, attackOf, damagesOf, damagesOnUsage, deletedWith } from "./rules.mjs";

const originId = message => message?._source.system?.origin ?? null;
const link = message => ({
  id: message.id, origin: originId(message), time: message.timestamp, attack: message.getFlag(MODULE_ID, "attack"),
  activity: message._source.system?.activity?.uuid ?? null
});
const from = (origin, type) => (origin ? dnd5e.registry.messages.get(origin, type) : []);
const damageFrom = origin => [...from(origin, "damage"), ...from(origin, "healing")];
const byId = id => (id ? game.messages.get(id) ?? null : null);
const readable = message => message.visible && message.isContentVisible;

/** Whether this is one of dnd5e's damage or healing messages. */
export const isDamage = message => (message?.type === "damage") || (message?.type === "healing");
/** Whether this is a saving throw against something, not a death save or one to keep concentrating. */
const isSave = message => (message?.type === "save") && (message.system.type === "ability");

/** Whether Dice So Nice still has this message's dice in the air (and hides the message until they land). */
export function rolling(message) {
  return !!message?._dice3danimating && !game.settings.get("dice-so-nice", "immediatelyDisplayChatMessages");
}

/* -------------------------------------------- */
/*  Cards                                       */
/* -------------------------------------------- */

/** Messages whose card couldn't be drawn: dnd5e's own messages stand in for it. */
const failed = new Set();

/** Leave a card to dnd5e's own messages, and bring back the ones that were hidden. */
export function giveUp(host) {
  if ( failed.has(host.id) ) return;
  const hidden = behind(host);
  failed.add(host.id);
  hidden.forEach(refresh);
}

const ACTIONS = new Set(["rollSave", "rollDamage", "rollHealing"]);
/** Whether a usage message gets a card of its own: it asks for a save, or rolls damage or healing without an attack. */
const isOwnUsage = message => (message?.type === "usage") && !message.content && (message.system.activity?.type !== "attack")
  && message.system.buttons.some(button => ACTIONS.has(button.action));

/** Damage rolled outside dnd5e's features, by a macro or by Mass Roller, without any text of its own. */
const isLooseDamage = message => (message.type === "base") && !!message.rolls.length
  && message.rolls.every(roll => roll instanceof CONFIG.Dice.DamageRoll) && /^\s*(-?\d+(\.\d+)?)?\s*$/.test(message.content ?? "");

/** Whether this message is drawn as a card. Private rolls the viewer can't read keep dnd5e's own card. */
export function isCard(message) {
  if ( !message || failed.has(message.id) || !game.settings.get(MODULE_ID, "cards") || !readable(message) ) return false;
  if ( message.type === "attack" ) return message.rolls[0] instanceof CONFIG.Dice.D20Roll;
  if ( message.type === "usage" ) return isOwnUsage(message);
  if ( isDamage(message) ) return message.rolls.some(roll => roll instanceof CONFIG.Dice.DamageRoll) && !isCard(hostFor(message));
  return isLooseDamage(message);
}

/** The attack a damage message belongs to. */
function attackFor(damage) {
  const own = link(damage);
  const attacks = own.attack ? [byId(own.attack)].filter(m => m?.type === "attack") : from(own.origin, "attack");
  return byId(attackOf(own, attacks.map(link)));
}

/** The message whose card a damage message or a saving throw belongs on, if there is one. */
export function hostFor(message) {
  const usage = byId(originId(message));
  if ( isSave(message) ) return isOwnUsage(usage) ? usage : null;
  if ( !isDamage(message) ) return null;
  const attack = attackFor(message);
  if ( attack ) return attack;
  return isOwnUsage(usage) && onUsage(usage).includes(message) ? usage : null;
}

const onUsage = usage => damagesOnUsage(link(usage), damageFrom(usage.id).map(link)).map(d => byId(d.id));

/** The damage messages on a card that the viewer can read, oldest first. */
export function damagesFor(host) {
  if ( host.type === "usage" ) return onUsage(host).filter(readable);
  if ( host.type !== "attack" ) return [host];
  const origin = originId(host);
  const candidates = origin ? damageFrom(origin) : damageByFlag(host.id);
  const attacks = origin ? from(origin, "attack") : [host];
  return damagesOf(host.id, candidates.map(link), attacks.map(link)).map(d => byId(d.id)).filter(readable);
}

const damageByFlag = id => game.messages.filter(m => isDamage(m) && (m.getFlag(MODULE_ID, "attack") === id));

/** The usage message behind a card, or the card itself if it is one. */
export function usageFor(host) {
  if ( host.type === "usage" ) return host;
  const usage = byId(originId(host));
  return (usage?.type === "usage") && readable(usage) ? usage : null;
}

/** The saving throws rolled from a usage message that the viewer can read, oldest first. */
export const savesFor = usage => (isOwnUsage(usage) ? from(usage.id, "save").filter(m => isSave(m) && readable(m)) : []);

/** The attack cards that came from a usage message. */
export const cardsOf = usage => from(usage.id, "attack").filter(isCard);

/** The messages hidden behind a card. */
function behind(host) {
  if ( host.type === "attack" ) return [usageFor(host), ...damagesFor(host)].filter(Boolean);
  return host.type === "usage" ? [...damagesFor(host), ...savesFor(host)] : [];
}

/** Whether a message is hidden, because a card on screen shows what's in it. */
export function isHidden(message) {
  if ( !message.isContentVisible ) return false;
  if ( message.type === "usage" ) return cardsOf(message).some(card => !rolling(card));
  return isCard(hostFor(message));
}

/** The ids of the messages to delete along with a card that has just been deleted. */
export function leftovers(host) {
  if ( host.type === "usage" ) return isOwnUsage(host) ? [...onUsage(host), ...from(host.id, "save").filter(isSave)].map(m => m.id) : [];
  if ( host.type !== "attack" ) return [];
  const origin = originId(host);
  const all = (origin ? from(origin) : damageByFlag(host.id)).filter(m => m.id !== host.id);
  const attacks = all.filter(m => m.type === "attack"), damages = all.filter(isDamage);
  return deletedWith(link(host), {
    attacks: attacks.map(link), damages: damages.map(link),
    others: all.filter(m => !attacks.includes(m) && !damages.includes(m)).map(link)
  }).filter(id => game.messages.has(id));
}

/* -------------------------------------------- */

const queued = new Set();

/** Draw a message again wherever the chat log shows it, once however often this is asked for, and keep the log pinned. */
export function refresh(message) {
  if ( !message || queued.has(message.id) ) return;
  queued.add(message.id);
  setTimeout(async () => {
    queued.delete(message.id);
    // A message the log hasn't loaded yet (further up than it was scrolled) must not be put in: it would land out of place.
    if ( !message.logged || !game.messages.has(message.id) ) return;
    const pinned = ui.chat.isAtBottom;
    await ui.chat.updateMessage(message);
    if ( pinned ) ui.chat.scrollBottom();
  });
}
