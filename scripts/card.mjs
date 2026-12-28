/** Draws an attack message as a card with its damage, targets and effects, and the usage message behind an arrow. */
import { MODULE_ID, splitAttack, outcome, missedAll, tidyFormula, traitsApplied, entryKey } from "./rules.mjs";
import { damagesFor, usageFor, rolling, refresh } from "./links.mjs";
import { rollDamage, rollsDamage } from "./auto-damage.mjs";
import { preview, apply, appliedFrom, undo, undoable } from "./applied.mjs";

const t = (key, data) => (data ? game.i18n.format(`GSCC.${key}`, data) : game.i18n.localize(`GSCC.${key}`));
const list = types => new Intl.ListFormat(game.i18n.lang, { type: "conjunction" }).format(types);
const typeConfig = type => CONFIG.DND5E.damageTypes[type] ?? CONFIG.DND5E.healingTypes[type] ?? null;

/** Cards whose details, or whose dnd5e damage tray, are open on this screen. */
const open = { details: new Set(), tray: new Set() };
/** How long after an attack its damage is expected any moment, in ms. */
const SOON = 4000;

/** Make an element: `h("div.a.b", { title: "x" }, "text", child)`. Text is never read as HTML. */
function h(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split(".");
  const element = document.createElement(tag);
  if ( classes.length ) element.className = classes.join(" ");
  if ( tag === "button" ) element.type = "button";
  for ( const [key, value] of Object.entries(props) ) {
    if ( (value === null) || (value === undefined) || (value === false) ) continue;
    if ( key === "data" ) Object.assign(element.dataset, value);
    else element.setAttribute(key, value === true ? "" : value);
  }
  element.append(...children.filter(c => (c !== null) && (c !== undefined) && (c !== false)));
  return element;
}
const icon = name => h(`i.fa-solid.${name}`, { inert: true });

/* -------------------------------------------- */

/** Turn dnd5e's rendered attack message into the card. */
export function drawCard(message, html) {
  const content = html.querySelector(".message-content");
  const native = [...content.children];
  const damages = damagesFor(message);
  const damage = damages.at(-1) ?? null;
  const usage = usageFor(message);
  const outcomes = new Map(message.system.evaluatedTargets.map(target => [target, judge(message, target)]));
  const fumbled = !outcomes.size && message.system.displayResult && message.rolls[0].isFumble;
  const missed = fumbled || missedAll([...outcomes.values()]);
  // The header comes last: it takes elements out of dnd5e's message, which has to stay whole if anything else fails.
  const body = [
    drawAttack(message), drawDamage(message, damage, damages.slice(0, -1), missed), drawTargets(message, damage, outcomes)
  ].filter(Boolean);
  const card = h("div.gscc-card", {}, drawHeader(message, html, usage), ...body);
  const effects = h("div.gscc-effects");
  const details = h("div.gscc-details");
  card.append(effects, details);
  card.classList.toggle("gscc-open", open.details.has(message.id));
  card.classList.toggle("gscc-tray-open", open.tray.has(message.id));
  card.addEventListener("click", event => onClick(event, message, damage, usage));
  html.classList.add("gscc-host");
  for ( const child of native ) child.classList.add("gscc-native");
  content.prepend(card);
  if ( usage ) fillFromUsage(message, usage, effects, details, outcomes).catch(err => console.error(MODULE_ID, err));
}

/** What the viewer may know about this attack against a target, by dnd5e's own setting for it. */
function judge(message, target) {
  const { isCritical, isFumble } = message.rolls[0];
  const showResult = game.user.isGM || (dnd5e.settings.attackRollVisibility !== "none");
  return outcome({ isMiss: target.isMiss, isCritical, isFumble, showResult });
}

function drawHeader(message, html, usage) {
  const { system } = message;
  const item = message.getAssociatedItem();
  const activity = message.getAssociatedActivity();
  const name = item?.name ?? system.item?.name ?? message.flavor;
  const img = item?.img ?? system.item?.img;
  const kind = activity?.getActionType ? game.i18n.localize(`DND5E.Action${activity.getActionType(system.mode).toUpperCase()}`) : "";
  // dnd5e's own sender and controls move here, so clicking the name still selects the token and the menu still opens.
  const sender = html.querySelector(".message-sender");
  const whisper = html.querySelector(".whisper-to");
  const metadata = html.querySelector(".message-metadata");
  const toggle = usage ? h("button.gscc-toggle.unbutton", {
    "data-gscc": "details", "aria-expanded": String(open.details.has(message.id)), "aria-label": t("Details"), "data-tooltip": true
  }, icon("fa-chevron-down")) : null;
  return h("header.gscc-top", {},
    img ? h("button.gscc-icon.unbutton", { "data-action": "showDocument", "data-uuid": item?.uuid ?? "", "aria-label": name, disabled: !item },
      h("img", { src: img, alt: "" })) : null,
    h("strong.gscc-name", { "data-gscc": usage ? "details" : null }, name), metadata, toggle,
    h("div.gscc-by", { "data-gscc": usage ? "details" : null }, sender, kind ? h("span", {}, kind) : null, whisper ? " " : null, whisper));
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

function drawDamage(message, damage, earlier, missed) {
  if ( damage && rolling(damage) ) return h("section.gscc-damage", {}, h("p.gscc-wait", {}, icon("fa-dice"), t("Damage.Rolling")));
  if ( !damage ) return drawNoDamage(message);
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
function drawNoDamage(message) {
  const usage = usageFor(message) ?? message;
  if ( !rollsDamage(message.getAssociatedActivity()) ) return null;
  const age = game.time.serverTime - message.timestamp;
  if ( game.settings.get(MODULE_ID, "autoDamage") && (age < SOON) ) {
    setTimeout(() => { if ( !damagesFor(message).length ) refresh(message); }, SOON - Math.max(0, age) + 50);
    return h("section.gscc-damage", {}, h("p.gscc-wait", {}, icon("fa-dice"), t("Damage.Rolling")));
  }
  if ( !usage.getAssociatedActor()?.isOwner ) return null;
  return h("section.gscc-damage", {}, h("button.gscc-wide", { "data-gscc": "damage" }, icon("fa-burst"), t("Damage.Roll")));
}

/* -------------------------------------------- */
/*  Targets                                     */
/* -------------------------------------------- */

const actorOf = uuid => {
  const document = uuid ? fromUuidSync(uuid, { strict: false }) : null;
  return document?.actor ?? (document?.documentName === "Actor" ? document : null);
};
const targetActor = target => actorOf(target.token) ?? actorOf(target.actor);
const mayApply = () => game.user.isGM || dnd5e.settings.allowPlayerDamageTray;

function drawTargets(message, damage, outcomes) {
  const ready = damage && !rolling(damage) ? damage : null;
  const applied = ready ? appliedFrom(ready) : {};
  const section = h("section.gscc-targets");
  const seen = new Set();
  const order = [...outcomes.keys()].sort((a, b) => (outcomes.get(a) && outcomes.get(b)) ? a.isMiss - b.isMiss : 0);
  for ( const target of order ) {
    const actor = targetActor(target);
    const key = actor ? entryKey(actor.uuid) : null;
    seen.add(key);
    section.append(drawTarget({ message, damage: ready, target, actor, key, state: outcomes.get(target), entry: applied[key] }));
  }
  // Damage given to creatures that weren't targeted.
  for ( const [key, entry] of Object.entries(applied) ) {
    if ( seen.has(key) ) continue;
    const actor = actorOf(entry.uuid);
    const target = { name: entry.name, img: actor?.token?.texture?.src ?? actor?.prototypeToken?.texture.src ?? actor?.img };
    section.append(drawTarget({ message, damage: ready, target, actor, key, state: null, entry }));
  }
  if ( ready && !order.length && mayApply() ) section.append(h("div.gscc-target.gscc-untargeted", {},
    h("span.gscc-face", {}, icon("fa-bullseye")),
    h("div.gscc-who", {}, h("span.gscc-state", {}, t("Targets.None"))),
    h("div.gscc-actions", {}, h("button.gscc-apply", { "data-gscc": "selected" }, t("Targets.ApplySelected")), moreButton(message))));
  if ( ready && mayApply() ) section.append(h("div.gscc-tray", { "data-message-id": ready.id },
    h("damage-application", { class: "dnd5e2", open: open.tray.has(message.id) })));
  return section.children.length ? section : null;
}

function drawTarget({ message, damage, target, actor, key, state, entry }) {
  const showAC = game.user.isGM || (dnd5e.settings.attackRollVisibility === "all");
  const facts = [];
  if ( showAC && ("ac" in target) ) facts.push(target.ac === null ? t("Targets.Cover") : t("Targets.AC", { ac: target.ac }));
  const canApply = damage && actor?.isOwner && mayApply();
  const result = canApply ? preview(damage, actor) : null;
  for ( const [trait, types] of Object.entries(traitsApplied(result)) ) {
    if ( types.length ) facts.push(t(`Targets.${trait}`, { types: list(types.map(type => (typeConfig(type)?.label ?? type).toLowerCase())) }));
  }
  let actions = null;
  if ( entry ) actions = h("div.gscc-actions", {},
    h("span.gscc-done", {}, icon("fa-check"), appliedText(entry.amount)),
    undoable(damage, key) ? h("button", { "data-gscc": "undo", "data-key": key }, t("Targets.Undo")) : null,
    canApply ? moreButton(message) : null);
  else if ( result ) actions = h("div.gscc-actions", {},
    h("button.gscc-apply", { "data-gscc": "apply", "data-uuid": actor.uuid }, applyText(result)),
    h("button", { "data-gscc": "half", "data-uuid": actor.uuid, "aria-label": t("Targets.Half"), "data-tooltip": true }, "½"),
    moreButton(message));
  const missed = (state === "miss") || (state === "fumble");
  const row = h(`div.gscc-target${state ? `.gscc-${state}` : ""}${missed ? ".gscc-missed" : ""}`, {}, face(target.img),
    h("div.gscc-who", { "data-actor-uuid": target.actor ?? actor?.uuid, "data-token-uuid": target.token },
      h("strong", {}, target.name),
      (state || facts.length) ? h("span.gscc-state", {}, state ? h("b", {}, t(`Outcome.${state}`)) : null,
        (state && facts.length) ? " " : null, facts.join(", ")) : null),
    actions);
  const who = row.querySelector(".gscc-who");
  who.addEventListener("click", message._onTargetMouseDown.bind(message));
  who.addEventListener("pointerover", message._onTargetHoverIn.bind(message));
  who.addEventListener("pointerout", message._onTargetHoverOut.bind(message));
  return row;
}

function face(src) {
  if ( !src ) return h("span.gscc-face", {}, icon("fa-user"));
  if ( foundry.helpers.media.VideoHelper.hasVideoExtension(src) ) return h("video.gscc-face", { src, muted: true, preload: "metadata" });
  return h("img.gscc-face", { src, alt: "" });
}

const applyText = ({ amount, temp }) => {
  if ( temp > 0 && !amount ) return t("Targets.ApplyTemp", { amount: Math.floor(temp) });
  return amount < 0 ? t("Targets.Heal", { amount: -amount }) : t("Targets.Apply", { amount });
};
const appliedText = amount => (amount < 0 ? t("Targets.Healed", { amount: -amount }) : t("Targets.Applied", { amount }));
const moreButton = message => h("button.gscc-more", {
  "data-gscc": "tray", "aria-label": t("Targets.More"), "aria-expanded": String(open.tray.has(message.id)), "data-tooltip": true
}, icon("fa-caret-down"));

/* -------------------------------------------- */
/*  The usage message behind the card           */
/* -------------------------------------------- */

async function fillFromUsage(message, usage, effectsBox, details, outcomes) {
  const inner = await usage.renderHTML({ canDelete: false });
  // The whole message goes in, so its buttons, trays and whatever other modules add to it work as they do in the log. It
  // isn't a message of the log, though: Foundry looks those up by this class.
  inner.classList.remove("message", "gscc-hidden", "dsn-hide");
  for ( const collapsed of inner.querySelectorAll(".card-header.collapsed, .card-description.collapsed") ) collapsed.classList.remove("collapsed");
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
    askDamage(message, usage, event);
  }, { capture: true });
  const pinned = ui.chat?.isAtBottom;
  details.replaceChildren(inner);
  // dnd5e's log tells trays they're on screen when a message appears, which was before these were in it.
  for ( const tray of details.querySelectorAll("effect-application, damage-application, recorded-targets") ) tray.visible = true;
  await drawEffects(message, usage, effectsBox, outcomes);
  if ( pinned && details.isConnected && !open.details.has(message.id) ) ui.chat.scrollBottom();
}

/** A row per effect the attack can put on its targets, for whoever dnd5e would offer its effects tray. */
async function drawEffects(message, usage, box, outcomes) {
  if ( !usage.system.effects?.length ) return;
  const actors = [...outcomes.keys()].map(targetActor).filter(a => a?.isOwner);
  if ( !game.user.isGM && !(dnd5e.settings.allowPlayerEffectsTray && actors.length) ) return;
  const hit = [...outcomes].filter(([, state]) => !missedAll([state])).map(([target]) => targetActor(target)).filter(a => a?.isOwner);
  const missed = !!outcomes.size && !hit.length;
  const effects = await usage.system.getEffects();
  box.replaceChildren(...effects.map(effect => {
    const on = hit.length > 0 && hit.every(actor => hasEffect(actor, effect, usage));
    const button = h(`button${missed ? ".gscc-quiet" : ""}`, { "data-gscc": "effect", "data-uuid": effect.uuid },
      on ? icon("fa-check") : null, on ? t("Effects.Added") : t("Effects.Add"));
    const name = h("span.gscc-effect-name", {
      "data-tooltip-html": `<section class="loading" data-uuid="${effect.uuid}"><i class="fas fa-spinner fa-spin-pulse" inert></i></section>`,
      "data-tooltip-class": "dnd5e2 dnd5e-tooltip effect-tooltip document-tooltip", "data-tooltip-direction": "LEFT"
    }, h("img", { src: effect.img, alt: "" }), h("span", {}, effect.name));
    return h("div.gscc-effect", {}, name, button);
  }));
}

const hasEffect = (actor, effect, usage) => actor.effects.some(e => !e.disabled && (e.system.origin?.message === usage.uuid)
  && [e._stats.duplicateSource, e._stats.compendiumSource].includes(effect.uuid));

/** Put an effect on the creatures that were hit: all targets if none were, the selected tokens if there are no targets. */
async function addEffect(message, usage, uuid) {
  const effect = (await usage.system.getEffects()).find(e => e.uuid === uuid);
  if ( !effect ) return;
  const targets = message.system.evaluatedTargets;
  const hit = targets.filter(target => !target.isMiss);
  let actors = (hit.length ? hit : targets).map(targetActor).filter(actor => actor?.isOwner);
  if ( !actors.length ) actors = selectedActors();
  if ( !actors.length ) return void ui.notifications.warn(t("Targets.NoneSelected"));
  const tray = document.createElement("effect-application"); // dnd5e's own way of preparing the effect: never shown.
  tray.chatMessage = usage;
  for ( const actor of new Set(actors) ) await tray._applyEffectToActor(effect, actor);
  refresh(message);
}

/* -------------------------------------------- */
/*  Clicks                                      */
/* -------------------------------------------- */

const selectedActors = () => (canvas.tokens?.controlled ?? []).map(token => token.actor).filter(actor => actor?.isOwner);

function askDamage(message, usage, event) {
  const activity = (usage ?? message).getAssociatedActivity({ scaled: true });
  return activity ? rollDamage(message, activity, { popup: true, event }) : null;
}

async function onClick(event, message, damage, usage) {
  const target = event.target.closest("[data-gscc]");
  // The arrow and the name open the details, but the attacker's name selects its token.
  if ( !target || event.target.closest(".message-sender, .message-metadata") ) return;
  const { gscc: action, uuid, key } = target.dataset;
  if ( (action === "details") || (action === "tray") ) return toggle(event.currentTarget, message, action);
  target.disabled = true;
  try {
    switch ( action ) {
      case "damage": await askDamage(message, usage, event); break;
      case "apply": case "half": await apply(damage, actorOf(uuid), action === "half" ? 0.5 : 1); break;
      case "selected": {
        const actors = selectedActors();
        if ( !actors.length ) ui.notifications.warn(t("Targets.NoneSelected"));
        for ( const actor of new Set(actors) ) await apply(damage, actor);
        break;
      }
      case "undo": await undo(damage, key); break;
      case "effect": await addEffect(message, usage, uuid); break;
    }
  } catch ( err ) {
    Hooks.onError(MODULE_ID, err, { log: "error", notify: "error" });
  } finally {
    target.disabled = false;
  }
}

function toggle(card, message, part) {
  const opened = !open[part].delete(message.id);
  if ( opened ) open[part].add(message.id);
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
