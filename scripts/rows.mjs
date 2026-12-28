/** A card's rows: a line for each creature with what happened to it and its buttons, and a line for each effect. */
import { outcome, missedAll, saveMultiplier, takesEffect, traitsApplied, entryKey } from "./rules.mjs";
import { refresh, turnOf } from "./links.mjs";
import { askedBy, mayRoll, saveOf, savesOf, rollSave } from "./saves.mjs";
import { preview, appliedFrom, undoable } from "./applied.mjs";
import { t, h, icon, list, typeConfig, open, actorOf, targetActor } from "./elements.mjs";

const mayApply = () => game.user.isGM || dnd5e.settings.allowPlayerDamageTray;

/**
 * @typedef {object} Row
 * @property {object} target        dnd5e's descriptor: name, img, token, actor, ac.
 * @property {string|null} state    hit, miss, critical or fumble; saved, failed, rolled or rolling; null if not known.
 * @property {object|null} save     The creature's save, for a feature that asks for one.
 */

/** Who a card is about. `asker` is the message that asks for a saving throw, if one does. @returns {Row[]} */
export function rowsOf({ host, damage, usage, asker }) {
  if ( host.type === "attack" ) {
    const rows = host.system.evaluatedTargets.map(target => ({ target, state: judge(host, target), save: null }));
    return rows.sort((a, b) => (a.state && b.state ? a.target.isMiss - b.target.isMiss : 0));
  }
  const saves = askedBy(asker).length ? savesOf(host) : [];
  const targets = new Map();
  // The damage may have been rolled for other targets than the feature was used on, and on a later turn it's only them.
  const aimedAt = damage?.system.targets ?? [];
  const again = usage && (host !== usage) && aimedAt.length;
  for ( const target of [...aimedAt, ...(again ? [] : usage?.system.targets ?? [])] ) {
    const key = target.token ?? target.actor;
    if ( !targets.has(key) ) targets.set(key, target);
  }
  const rows = [...targets.values()].map(target => ({ target, save: saveOf(target, saves) }));
  for ( const save of saves ) if ( !rows.some(row => row.save === save) ) rows.push({ target: describe(save), save });
  if ( !rows.length ) {
    const self = damage?.getAssociatedActivity() ?? usage?.getAssociatedActivity();
    if ( self?.target?.affects?.type === "self" ) rows.push({ target: describe({
      token: host.getAssociatedToken()?.uuid, actor: host.getAssociatedActor()?.uuid
    }), save: null });
  }
  return rows.map(row => ({ ...row, state: row.save?.state ?? null }));
}

/** What the viewer may know about an attack against a target, by dnd5e's own setting for it. */
function judge(message, target) {
  const { isCritical, isFumble } = message.rolls[0];
  const showResult = game.user.isGM || (dnd5e.settings.attackRollVisibility !== "none");
  return outcome({ isMiss: target.isMiss, isCritical, isFumble, showResult });
}

/** Describe a creature that wasn't targeted as dnd5e describes targets. */
function describe({ token, actor, name }) {
  const document = token ? fromUuidSync(token, { strict: false }) : null;
  const creature = actorOf(token) ?? actorOf(actor);
  return { token, actor: creature?.uuid ?? actor, name: document?.name ?? name ?? creature?.name ?? "",
    img: document?.texture?.src ?? creature?.token?.texture?.src ?? creature?.prototypeToken?.texture.src ?? creature?.img };
}

/* -------------------------------------------- */
/*  Targets                                     */
/* -------------------------------------------- */

export function drawTargets(view) {
  const { host, ready, rows } = view;
  const applied = ready ? appliedFrom(ready) : {};
  const section = h("section.gscc-targets");
  const seen = new Set();
  for ( const row of rows ) {
    const actor = targetActor(row.target);
    const key = actor ? entryKey(actor.uuid) : null;
    seen.add(key);
    section.append(drawTarget(view, { ...row, actor, key, entry: applied[key] }));
  }
  // Damage given to creatures that weren't targeted.
  for ( const [key, entry] of Object.entries(applied) ) {
    if ( seen.has(key) ) continue;
    const target = describe({ actor: entry.uuid, name: entry.name });
    section.append(drawTarget(view, { target: { ...target, name: entry.name }, actor: actorOf(entry.uuid), key, state: null, save: null, entry }));
  }
  if ( ready && !rows.length && mayApply() ) section.append(h("div.gscc-target.gscc-untargeted", {},
    h("span.gscc-face", {}, icon("fa-bullseye")),
    h("div.gscc-who", {}, h("span.gscc-state", {}, t("Targets.None"))),
    h("div.gscc-actions", {}, h(`button.gscc-apply${ready.system.isHealing ? ".gscc-heal" : ""}`, { "data-gscc": "selected" }, t("Targets.ApplySelected")), moreButton(host))));
  if ( ready && mayApply() ) section.append(h("div.gscc-tray", { "data-message-id": ready.id },
    h("damage-application", { class: "dnd5e2", open: open.tray.has(host.id) })));
  return section.children.length ? section : null;
}

function drawTarget({ host, ready, asker }, { target, actor, key, state, save, entry }) {
  const showAC = (host.type === "attack") && (game.user.isGM || (dnd5e.settings.attackRollVisibility === "all"));
  const facts = [];
  if ( showAC && ("ac" in target) ) facts.push(target.ac === null ? t("Targets.Cover") : t("Targets.AC", { ac: target.ac }));
  const canApply = ready && actor?.isOwner && actor.system.attributes?.hp && mayApply();
  const share = saveMultiplier(ready?.system.onSave, save?.saved);
  const result = canApply ? preview(ready, actor, share) : null;
  for ( const [trait, types] of Object.entries(traitsApplied(result)) ) {
    if ( types.length ) facts.push(t(`Targets.${trait}`, { types: list(types.map(type => (typeConfig(type)?.label ?? type).toLowerCase())) }));
  }
  const buttons = [];
  const waiting = !save && !entry && !!askedBy(asker).length && !!actor?.isOwner && mayRoll(asker);
  if ( waiting ) buttons.push(h("button.gscc-first", { "data-gscc": "save", "data-token": target.token, "data-actor": target.actor }, icon("fa-shield-heart"), t("Save.Roll")));
  const canResist = (state !== "rolling") && !!save?.message.system.canResist;
  if ( canResist ) buttons.push(h("button.gscc-first", {
    "data-gscc": "resist", "data-message": save.message.id, "aria-label": t("Save.ResistHint"), "data-tooltip": true }, icon("fa-dragon"), t("Save.Resist")));
  if ( entry ) buttons.push(
    h("span.gscc-done", {}, icon("fa-check"), appliedText(entry)),
    undoable(ready, key) ? h("button", { "data-gscc": "undo", "data-key": key }, t("Targets.Undo")) : null,
    canApply ? moreButton(host) : null);
  else if ( result && share && !result.amount && !(result.temp > 0) ) buttons.push(moreButton(host)); // Immune: nothing to apply.
  else if ( result && (state !== "rolling") ) {
    const heals = ready.system.isHealing;
    if ( share ) buttons.push(h(`button.gscc-apply${heals ? ".gscc-heal" : ""}`, { "data-gscc": "apply", "data-uuid": actor.uuid, "data-share": share }, applyText(result)));
    if ( share < 1 ) buttons.push(h("button", { "data-gscc": "apply", "data-uuid": actor.uuid, "data-share": 1, "aria-label": t("Targets.FullHint"), "data-tooltip": true }, t("Targets.Full")));
    else if ( !heals && (ready.system.onSave !== "none") ) buttons.push(h("button", { "data-gscc": "apply", "data-uuid": actor.uuid, "data-share": 0.5, "aria-label": t("Targets.Half"), "data-tooltip": true }, "½"));
    buttons.push(moreButton(host));
  }
  const missed = ["miss", "fumble"].includes(state) || (!share && (state === "saved"));
  const said = state ? h("b", save ? { "data-tooltip": foundry.utils.escapeHTML(save.formula) } : {}, t(`Outcome.${(state === "saved") && save?.resisted ? "resisted" : state}`, { total: save?.total })) : null;
  const row = h(`div.gscc-target${state ? `.gscc-${state}` : ""}${missed ? ".gscc-missed" : ""}${(waiting || canResist) && (buttons.length > 1) ? ".gscc-two-lines" : ""}`, {}, face(target.img),
    h("div.gscc-who", { "data-actor-uuid": target.actor ?? actor?.uuid, "data-token-uuid": target.token },
      h("strong", {}, target.name),
      (said || facts.length) ? h("span.gscc-state", {}, said, (said && facts.length) ? (showAC ? " " : ", ") : null, facts.join(", ")) : null),
    buttons.length ? h("div.gscc-actions", {}, ...buttons) : null);
  const who = row.querySelector(".gscc-who");
  who.addEventListener("click", host._onTargetMouseDown.bind(host));
  who.addEventListener("pointerover", host._onTargetHoverIn.bind(host));
  who.addEventListener("pointerout", host._onTargetHoverOut.bind(host));
  return row;
}

function face(src) {
  if ( !src ) return h("span.gscc-face", {}, icon("fa-user"));
  if ( foundry.helpers.media.VideoHelper.hasVideoExtension(src) ) return h("video.gscc-face", { src, muted: true, preload: "metadata" });
  return h("img.gscc-face", { src, alt: "" });
}

function applyText({ amount, temp }) {
  if ( (temp > 0) && !amount ) return t("Targets.ApplyTemp", { amount: Math.floor(temp) });
  return amount < 0 ? t("Targets.Heal", { amount: -amount }) : t("Targets.Apply", { amount });
}
function appliedText({ amount, lost }) {
  if ( !amount && (lost?.temp < 0) ) return t("Targets.GaveTemp", { amount: -lost.temp });
  return amount < 0 ? t("Targets.Healed", { amount: -amount }) : t("Targets.Applied", { amount });
}
const moreButton = host => h("button.gscc-more", {
  "data-gscc": "tray", "aria-label": t("Targets.More"), "aria-expanded": String(open.tray.has(host.id)), "data-tooltip": true
}, icon("fa-caret-down"));

/* -------------------------------------------- */
/*  Saving throws                               */
/* -------------------------------------------- */

/** The rows whose save the viewer could roll now. */
const unrolled = ({ rows, asker }) => (mayRoll(asker) ? rows.filter(row => !row.save && targetActor(row.target)?.isOwner) : []);

/** What the target has to save against, and a button for everyone at once. */
export function drawSave(view, onSave) {
  const { asker, rows } = view;
  const asked = askedBy(asker);
  if ( !asked.length ) return null;
  const { abilities } = CONFIG.DND5E;
  const names = new Intl.ListFormat(game.i18n.lang, { type: "disjunction" }).format(asked.map(a => abilities[a.ability]?.label ?? a.ability));
  const { dc } = asked[0];
  const known = Number.isFinite(dc) && asker.shouldDisplayChallenge;
  const many = unrolled(view).length > 1;
  const loose = !rows.length && mayRoll(asker);
  return h("section.gscc-attack.gscc-save", {},
    h("strong.gscc-total", {}, known ? h("small", {}, t("Save.DC")) : null, known ? String(dc) : icon("fa-shield-heart")),
    h("span.gscc-label", {}, h("span", {}, t("Save.Save", { ability: names })), " ",
      ["half", "none"].includes(onSave) ? h("small", {}, t(`Save.${onSave}`)) : null),
    many || loose ? h("button", { "data-gscc": "saves" }, t(many ? "Save.RollAll" : "Save.RollSelected")) : null);
}

/**
 * Roll the saves still to be rolled, without a popup for each. Without targets it's the selected tokens', or the user's
 * own character's, as with dnd5e's button.
 */
export async function rollSaves(view, event) {
  const rows = unrolled(view);
  const turn = turnOf(view.host, view.usage);
  if ( rows.length ) {
    for ( const { target } of rows ) await rollSave(view.asker, target, { event, popup: false, turn });
    return;
  }
  const tokens = (canvas.tokens?.controlled ?? []).filter(token => token.actor?.isOwner);
  if ( tokens.length ) for ( const token of tokens ) await rollSave(view.asker, { token: token.document.uuid }, { event, turn });
  else if ( game.user.character ) await rollSave(view.asker, { actor: game.user.character.uuid }, { event, turn });
  else ui.notifications.warn(t("Targets.NoneSelected"));
}

/* -------------------------------------------- */
/*  Effects                                     */
/* -------------------------------------------- */

export const selectedActors = () => (canvas.tokens?.controlled ?? []).map(token => token.actor).filter(actor => actor?.isOwner);

/** The creatures an effect goes on, going by what's known about each target. */
function receivers({ rows, usage }, effect) {
  const { onSave } = usage.getAssociatedActivity()?.effects?.find?.(e => e._id === effect.id) ?? {};
  const takes = takesEffect(rows.map(row => row.state), onSave);
  return rows.filter((row, i) => takes[i]).map(row => targetActor(row.target)).filter(actor => actor?.isOwner);
}

/** A row per effect that can be put on the targets, for whoever dnd5e would offer its effects tray. */
export async function drawEffects(view, box) {
  const { rows, usage } = view;
  if ( !usage.system.effects?.length ) return;
  if ( !game.user.isGM && !(dnd5e.settings.allowPlayerEffectsTray && rows.some(row => targetActor(row.target)?.isOwner)) ) return;
  const effects = await usage.system.getEffects();
  box.replaceChildren(...effects.map(effect => {
    const actors = receivers(view, effect);
    const on = actors.length > 0 && actors.every(actor => hasEffect(actor, effect, usage));
    const button = h(`button${rows.length && !actors.length ? ".gscc-quiet" : ""}`, { "data-gscc": "effect", "data-uuid": effect.uuid },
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

/** Put an effect on the creatures it goes on: all targets if that's none of them, the selected tokens without targets. */
export async function addEffect(view, uuid) {
  const { host, rows, usage } = view;
  const effect = (await usage.system.getEffects()).find(e => e.uuid === uuid);
  if ( !effect ) return;
  let actors = receivers(view, effect);
  if ( !actors.length ) actors = rows.map(row => targetActor(row.target)).filter(actor => actor?.isOwner);
  if ( !actors.length ) actors = selectedActors();
  if ( !actors.length ) return void ui.notifications.warn(t("Targets.NoneSelected"));
  const tray = document.createElement("effect-application"); // dnd5e's own way of preparing the effect: never shown.
  tray.chatMessage = usage;
  for ( const actor of new Set(actors) ) await tray._applyEffectToActor(effect, actor);
  refresh(host);
}

/** Whether nobody on the card takes the damage, as far as the viewer may know. */
export const nobodyHurt = ({ rows, ready }) => missedAll(rows.map(row => row.state))
  || (!!rows.length && (ready?.system.onSave === "none") && rows.every(row => row.state === "saved"));

