/**
 * Which of dnd5e's messages make up a card. dnd5e posts a usage, an attack and a damage message; the attack message is
 * drawn as the card and the other two are hidden behind it.
 */
import { MODULE_ID, attackOf, damagesOf, deletedWith } from "./rules.mjs";

const originId = message => message?._source.system?.origin ?? null;
const link = message => ({
  id: message.id, origin: originId(message), time: message.timestamp, attack: message.getFlag(MODULE_ID, "attack")
});

/** The messages of one type that came from the same use as this one. */
function siblings(message, type) {
  const origin = originId(message);
  return origin ? dnd5e.registry.messages.get(origin, type) : [];
}

/** Whether Dice So Nice still has this message's dice in the air (and hides the message until they land). */
export function rolling(message) {
  return !!message?._dice3danimating && !game.settings.get("dice-so-nice", "immediatelyDisplayChatMessages");
}

/** Attack messages whose card couldn't be drawn: dnd5e's own messages stand in for it. */
const failed = new Set();

/** Leave an attack to dnd5e's own messages, and bring back the ones that were hidden. */
export function giveUp(attack) {
  if ( failed.has(attack.id) ) return;
  const behind = [usageFor(attack), ...damagesFor(attack)];
  failed.add(attack.id);
  behind.forEach(refresh);
}

/** Whether this message is drawn as a card. Private rolls the viewer can't read keep dnd5e's own card. */
export function isCard(message) {
  return (message?.type === "attack") && !failed.has(message.id) && game.settings.get(MODULE_ID, "cards") && message.visible
    && message.isContentVisible && (message.rolls[0] instanceof CONFIG.Dice.D20Roll);
}

/** The attack message a damage message belongs to. */
export function attackFor(damage) {
  const own = link(damage);
  const attacks = own.attack ? [game.messages.get(own.attack)].filter(m => m?.type === "attack") : siblings(damage, "attack");
  const id = attackOf(own, attacks.map(link));
  return id ? game.messages.get(id) : null;
}

/** An attack's damage messages that the viewer can read, oldest first. */
export function damagesFor(attack) {
  const candidates = originId(attack) ? siblings(attack, "damage")
    : game.messages.filter(m => (m.type === "damage") && (m.getFlag(MODULE_ID, "attack") === attack.id));
  const attacks = originId(attack) ? siblings(attack, "attack") : [attack];
  return damagesOf(attack.id, candidates.map(link), attacks.map(link)).map(d => game.messages.get(d.id))
    .filter(m => m.visible && m.isContentVisible);
}

/** The usage message an attack came from. */
export function usageFor(attack) {
  const usage = game.messages.get(originId(attack));
  return (usage?.type === "usage") && usage.visible && usage.isContentVisible ? usage : null;
}

/** The cards that came from a usage message. */
export const cardsOf = usage => dnd5e.registry.messages.get(usage.id, "attack").filter(isCard);

/** Whether a usage or damage message is hidden, because a card on screen shows what's in it. */
export function isHidden(message) {
  if ( !message.isContentVisible ) return false;
  if ( message.type === "usage" ) return cardsOf(message).some(card => !rolling(card));
  if ( message.type === "damage" ) return isCard(attackFor(message));
  return false;
}

/** The ids of the messages to delete along with a card that has just been deleted. */
export function leftovers(attack) {
  const origin = originId(attack);
  const all = (origin ? dnd5e.registry.messages.get(origin) : damageByFlag(attack.id)).filter(m => m.id !== attack.id);
  const of = type => all.filter(m => m.type === type).map(link);
  return deletedWith(link(attack), {
    attacks: of("attack"), damages: of("damage"), others: all.filter(m => !["attack", "damage"].includes(m.type)).map(link)
  }).filter(id => game.messages.has(id));
}

const damageByFlag = id => game.messages.filter(m => (m.type === "damage") && (m.getFlag(MODULE_ID, "attack") === id));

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
