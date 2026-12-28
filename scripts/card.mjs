/** Draws one of dnd5e's messages as a card, with what belongs to it: saves, damage, targets, effects and the description. */
import { MODULE_ID, splitAttack, tidyFormula } from "./rules.mjs";
import { damagesFor, usageFor, turnOf, isDamage, rolling, refresh } from "./links.mjs";
import { rollDamage, rollsDamage } from "./auto-damage.mjs";
import { apply, undo } from "./applied.mjs";
import { rowsOf, drawTargets, drawSave, drawEffects, nobodyHurt, addEffect, rollSaves, selectedActors } from "./rows.mjs";
import { rollSave } from "./saves.mjs";
import { t, h, icon, list, typeConfig, open, actorOf } from "./elements.mjs";

/** How long after an attack its damage is expected any moment, in ms. */
const SOON = 4000;

/* -------------------------------------------- */

/** Turn one of dnd5e's rendered messages into the card. */
export function drawCard(host, html) {
  const content = html.querySelector(".message-content");
  const native = [...content.children];
  const damages = damagesFor(host);
  const damage = damages.at(-1) ?? null;
  const usage = usageFor(host);
  const view = { host, damage, usage, asker: usage ?? host, ready: isDamage(damage) && !rolling(damage) ? damage : null };
  view.rows = rowsOf(view);
  const fumbled = (host.type === "attack") && !view.rows.length && host.system.displayResult && host.rolls[0].isFumble;
  // dnd5e says "half" by default, also for a save against something that deals no damage.
  const deals = usage?.getAssociatedActivity()?.damage;
  const onSave = damage?.system.onSave ?? (deals?.parts?.length ? deals.onSave : null);
  // The header comes last: it takes elements out of dnd5e's message, which has to stay whole if anything else fails.
  const named = nameOf(view, html);
  const body = [
    named.note ? h("p.gscc-text", {}, ...withoutName(named.note, named.name)) : null,
    host.type === "attack" ? drawAttack(host) : drawSave(view, onSave),
    drawDamage(view, damages.slice(0, -1), fumbled || nobodyHurt(view)), drawTargets(view)
  ].filter(Boolean);
  const card = h("div.gscc-card", {}, drawHeader(view, html, named), ...body);
  const effects = h("div.gscc-effects");
  const details = h("div.gscc-details");
  card.append(effects, details);
  card.classList.toggle("gscc-open", open.details.has(host.id));
  card.classList.toggle("gscc-tray-open", open.tray.has(host.id));
  card.addEventListener("click", event => onClick(event, view));
  html.classList.add("gscc-host");
  if ( host === usage ) {
    // Its own contents are the details.
    details.append(h("div.message-content", {}, ...native));
    unfold(details);
  }
  else for ( const child of native ) child.classList.add("gscc-native");
  content.prepend(card);
  if ( usage ) fillFromUsage(view, effects, details).catch(err => console.error(MODULE_ID, err));
}

/** A copy of a message's text, without the name in bold that it may start with: the header already shows that. */
function withoutName(text, name) {
  const copy = text.cloneNode(true);
  const first = [...copy.childNodes].find(node => node.textContent.trim());
  if ( (first?.nodeName === "STRONG") && (first.textContent.trim() === name) ) {
    const rest = first.nextSibling;
    first.remove();
    if ( rest?.nodeType === Node.TEXT_NODE ) rest.textContent = rest.textContent.replace(/^\s*[:.]?\s*/, "");
  }
  return copy.childNodes;
}

/** The longest text of a message that still makes a name for its card. */
const NAME = 40;

/**
 * What to call a card. Damage without an item goes by its message's text, or by the name a module gives it in a flag;
 * text that isn't a name goes under the header.
 */
function nameOf({ host, damage }, html) {
  const given = host.getFlag(MODULE_ID, "card") ?? {};
  const flavor = html.querySelector(".message-header .flavor-text");
  const text = flavor?.textContent.trim() ?? "";
  const item = host.getAssociatedItem();
  const known = given.name ?? item?.name ?? host.system.item?.name;
  const short = !known && text && (text.length <= NAME);
  return {
    item, img: given.img ?? item?.img ?? host.system.item?.img,
    name: known ?? (short ? text : t(damage?.system.isHealing ? "Damage.Healing" : "Damage.Untyped")),
    note: text && (given.name || (!known && !short)) ? flavor : null
  };
}

function drawHeader({ host, damage, usage }, html, { item, img, name }) {
  const activity = host.getAssociatedActivity();
  // dnd5e's own sender and controls move here, so clicking the name still selects the token and the menu still opens.
  const sender = html.querySelector(".message-sender");
  // Plain messages have dnd5e's older header, with a portrait and the whisper line in the sender.
  const line = host.whisper?.length ? sender?.querySelector(".subtitle")?.textContent.trim() : "";
  const whisper = html.querySelector(".whisper-to") ?? (line ? h("span.whisper-to", {}, line) : null);
  const metadata = html.querySelector(".message-metadata");
  const details = (host.type === "attack") || (host === usage) ? usage : null;
  const toggle = details ? h("button.gscc-toggle.unbutton", {
    "data-gscc": "details", "aria-expanded": String(open.details.has(host.id)), "aria-label": t("Details"), "data-tooltip": true
  }, icon("fa-chevron-down")) : null;
  const kind = kindOf(host, damage, activity);
  return h("header.gscc-top", {},
    img ? h("button.gscc-icon.unbutton", { "data-action": "showDocument", "data-uuid": item?.uuid ?? "", "aria-label": name, disabled: !item },
      h("img", { src: img, alt: "" })) : h("span.gscc-icon", {}, icon(damage?.system.isHealing ? "fa-heart" : "fa-burst")),
    h("strong.gscc-name", { "data-gscc": details ? "details" : null }, name), metadata, toggle,
    h("div.gscc-by", { "data-gscc": details ? "details" : null }, sender, kind ? h("span", {}, kind) : null, whisper ? " " : null, whisper));
}

/** A few words for what was rolled. */
function kindOf(host, damage, activity) {
  if ( host.type === "attack" ) {
    return activity?.getActionType ? game.i18n.localize(`DND5E.Action${activity.getActionType(host.system.mode).toUpperCase()}`) : "";
  }
  if ( damage?.rolls[0]?.isCritical ) return t("Damage.Critical");
  return host.system.activity?.name || "";
}

function drawAttack(message) {
  const roll = message.rolls[0];
  const known = message.system.displayResult;
  const state = known && roll.isCritical ? "critical" : (known && roll.isFumble ? "fumble" : null);
  const label = state ? t(`Attack.${state}`) : t("Attack.ToHit");
  const mode = roll.hasAdvantage ? t("Attack.Advantage") : (roll.hasDisadvantage ? t("Attack.Disadvantage") : null);
  const { kept, dropped, dice, bonus } = splitAttack({
    total: roll.total, d20: roll.d20.results.map(r => ({ result: r.count ?? r.result, active: !!r.active })), dice: otherDice(roll)
  });
  const sum = h("span.gscc-sum", { "data-tooltip": foundry.utils.escapeHTML(roll.formula) },
    h("dnd5e-icon", { src: "systems/dnd5e/icons/svg/dice/d20.svg", inert: true }), String(kept),
    ...dropped.flatMap(result => [" ", h("s", {}, String(result))]),
    ...dice.map(d => ` ${d.total < 0 ? "-" : "+"} ${Math.abs(d.total)} (${d.formula})`),
    bonus ? ` ${bonus < 0 ? "-" : "+"} ${Math.abs(bonus)}` : null);
  return h(`section.gscc-attack${state ? `.gscc-${state}` : ""}`, {},
    h("strong.gscc-total", {}, String(roll.total)),
    h("span.gscc-label", {}, h("span", {}, label), mode ? " " : null, mode ? h("small", {}, mode) : null), sum);
}

/** The dice of an attack roll besides its d20, signed, or null when the formula is more than a sum. */
function otherDice(roll) {
  const { DiceTerm, NumericTerm, OperatorTerm } = foundry.dice.terms;
  const dice = [];
  let sign = 1;
  for ( const term of roll.terms.slice(1) ) {
    if ( term instanceof OperatorTerm ) {
      if ( !["+", "-"].includes(term.operator) ) return null;
      sign = term.operator === "-" ? -1 : 1;
    }
    else if ( term instanceof DiceTerm ) dice.push({ total: sign * term.total, formula: tidyFormula(term.expression) });
    else if ( !(term instanceof NumericTerm) ) return null;
  }
  return dice;
}

/* -------------------------------------------- */
/*  Damage                                      */
/* -------------------------------------------- */

function drawDamage({ host, damage, usage }, earlier, missed) {
  if ( !damage ) return drawNoDamage(host, usage);
  if ( rolling(damage) ) return h("section.gscc-damage", {}, h("p.gscc-wait", {}, icon("fa-dice"), t("Damage.Rolling")));
  const rolls = damage.rolls.filter(r => r instanceof CONFIG.Dice.DamageRoll);
  const tiles = dnd5e.dice.aggregateDamageRolls(rolls).map(drawTile);
  const total = roll => roll.rolls.reduce((sum, r) => sum + Math.max(0, r.total), 0);
  const section = h(`section.gscc-damage${missed ? ".gscc-missed" : ""}`, {}, h("div.gscc-tiles", {}, ...tiles));
  if ( tiles.length > 1 ) section.append(h("div.gscc-all", {}, h("span", {}, t("Damage.Total")), h("strong", {}, String(total(damage)))));
  if ( earlier.length ) section.append(h("p.gscc-note", {}, t("Damage.Rerolled", { before: list(earlier.map(total).map(String)) })));
  return section;
}

function drawTile(roll) {
  const { type, total, dice } = roll.aggregateTerms();
  const config = typeConfig(type);
  const results = dice.toReversed().map(die => {
    // Special dice show an icon, which arrives as HTML.
    const text = new DOMParser().parseFromString(String(die.result), "text/html").body.textContent.trim();
    return h(/discarded|rerolled/.test(die.classes ?? "") ? "s" : "span", {}, text);
  });
  const formula = tidyFormula(roll.formula);
  const breakdown = h("span.gscc-dice", {}, formula, results.length ? ": " : null, ...results.flatMap((r, i) => i ? [", ", r] : [r]));
  const color = config?.color?.css ?? config?.color;
  return h("div.gscc-tile", { style: color ? `--gscc-type: ${color}` : null, data: { type: type ?? "" } },
    config?.icon ? h("dnd5e-icon", { src: config.icon, inert: true }) : null,
    h("span.gscc-amount", {}, h("strong", {}, String(total)), h("span", {}, config?.label ?? t("Damage.Untyped"))), breakdown);
}

/** No damage yet: it's on its way, waits for a click, or there is none. */
function drawNoDamage(host, usage) {
  const attack = host.type === "attack";
  const activity = host.getAssociatedActivity();
  const button = attack ? null : host.system.buttons.findIndex(b => ["rollDamage", "rollHealing"].includes(b.action));
  if ( attack ? !rollsDamage(activity) : (button < 0) ) return null;
  // dnd5e itself rolls for features that only deal damage or heal.
  const automatic = game.settings.get(MODULE_ID, "autoDamage") || (!attack && (activity?.type !== "save"));
  const age = game.time.serverTime - host.timestamp;
  if ( automatic && (age < SOON) ) {
    setTimeout(() => { if ( !damagesFor(host).length ) refresh(host); }, SOON - Math.max(0, age) + 50);
    return h("section.gscc-damage", {}, h("p.gscc-wait", {}, icon("fa-dice"), t("Damage.Rolling")));
  }
  if ( !(usage ?? host).getAssociatedActor()?.isOwner ) return null;
  // On a usage message this is dnd5e's own button, which dnd5e handles.
  const heals = !attack && (host.system.buttons[button].action === "rollHealing");
  const data = attack ? { gscc: "damage" } : { action: host.system.buttons[button].action, index: button };
  return h("section.gscc-damage", {}, h("button.gscc-wide", { data }, icon(heals ? "fa-heart" : "fa-burst"), t(heals ? "Damage.RollHealing" : "Damage.Roll")));
}

/* -------------------------------------------- */
/*  The usage message behind the card           */
/* -------------------------------------------- */

/** Open the description: the card's own arrow folds it. */
function unfold(details) {
  for ( const collapsed of details.querySelectorAll(".card-header.collapsed, .card-description.collapsed") ) collapsed.classList.remove("collapsed");
}

async function fillFromUsage(view, effects, details) {
  const { host, usage } = view;
  const pinned = ui.chat?.isAtBottom;
  if ( host.type === "attack" ) {
    const inner = await usage.renderHTML({ canDelete: false });
    // The whole message goes in, so its buttons, trays and whatever other modules add to it work as they do in the log. It
    // isn't a message of the log, though: Foundry looks those up by this class.
    inner.classList.remove("message", "gscc-hidden", "dsn-hide");
    unfold(inner);
    // Its own buttons are handled inside it. Left to climb further, dnd5e would act on the click a second time.
    const contain = event => { if ( event.target.closest("[data-action]") ) event.stopPropagation(); };
    details.addEventListener("click", contain);
    details.addEventListener("contextmenu", contain);
    // dnd5e's Damage button rolls for the latest attack of this use. Here it means the attack on this card.
    details.addEventListener("click", event => {
      const button = event.target.closest('button[data-action="rollDamage"]');
      if ( !button ) return;
      event.stopPropagation();
      event.preventDefault();
      askDamage(host, usage, event);
    }, { capture: true });
    details.replaceChildren(inner);
    // dnd5e's log tells trays they're on screen when a message appears, which was before these were in it.
    for ( const tray of details.querySelectorAll("effect-application, damage-application, recorded-targets") ) tray.visible = true;
  }
  await drawEffects(view, effects);
  if ( pinned && details.isConnected && !open.details.has(host.id) ) ui.chat.scrollBottom();
}

/* -------------------------------------------- */
/*  Clicks                                      */
/* -------------------------------------------- */

function askDamage(attack, usage, event) {
  const activity = (usage ?? attack).getAssociatedActivity({ scaled: true });
  return activity ? rollDamage(attack, activity, { popup: true, event }) : null;
}

async function onClick(event, view) {
  const { host, damage, usage, asker } = view;
  const target = event.target.closest("[data-gscc]");
  // The arrow and the name open the details, but the attacker's name selects its token.
  if ( !target || event.target.closest(".message-sender, .message-metadata") ) return;
  const { gscc: action, uuid, key } = target.dataset;
  if ( (action === "details") || (action === "tray") ) return toggle(event.currentTarget, host, action);
  target.disabled = true;
  try {
    switch ( action ) {
      case "damage": await askDamage(host, usage, event); break;
      case "apply": await apply(damage, actorOf(uuid), Number(target.dataset.share)); break;
      case "selected": {
        const actors = selectedActors();
        if ( !actors.length ) ui.notifications.warn(t("Targets.NoneSelected"));
        for ( const actor of new Set(actors) ) await apply(damage, actor);
        break;
      }
      case "undo": await undo(damage, key); break;
      case "save": await rollSave(asker, target.dataset, { event, turn: turnOf(host, usage) }); break;
      case "saves": await rollSaves(view, event); break;
      case "resist": {
        const save = game.messages.get(target.dataset.message);
        await save.getAssociatedActor().system.resistSave(save);
        break;
      }
      case "effect": await addEffect(view, uuid); break;
    }
  } catch ( err ) {
    Hooks.onError(MODULE_ID, err, { log: "error", notify: "error" });
  } finally {
    target.disabled = false;
  }
}

function toggle(card, host, part) {
  const opened = !open[part].delete(host.id);
  if ( opened ) open[part].add(host.id);
  card.classList.toggle(part === "details" ? "gscc-open" : "gscc-tray-open", opened);
  for ( const button of card.querySelectorAll(`button[data-gscc="${part}"]`) ) button.setAttribute("aria-expanded", String(opened));
  const tray = part === "tray" ? card.querySelector(".gscc-tray damage-application") : null;
  if ( tray ) {
    tray.querySelector("recorded-targets")?.toggleAttribute("visible", true);
    tray.toggleAttribute("open", opened);
  }
  const popout = card.closest(".chat-popout");
  if ( popout ) popout.style.height = "";
}
