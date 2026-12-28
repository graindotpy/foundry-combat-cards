/** Damage that rolls by itself after an attack or with a save, and the Damage section in dnd5e's attack popup. */
import { MODULE_ID } from "./rules.mjs";
import { pressed } from "./elements.mjs";
import { isNewTurn } from "./links.mjs";

const enabled = () => game.settings.get(MODULE_ID, "autoDamage");

/** Attack rolls being made, with what was picked for their damage in the popup. */
const picked = new WeakMap();
/** The Damage section of each open popup, by the roll configuration both share. */
const sections = new WeakMap();

/** Whether an activity can roll damage, as dnd5e decides whether to offer its Damage button. */
export function rollsDamage(activity) {
  return !!activity && (!!activity.damage?.parts?.length || !!activity.item?.system.properties?.has("amm"));
}

/**
 * Roll an attack's damage.
 * @param {ChatMessage5e} attack        The attack message.
 * @param {AttackActivity} activity     Its activity, scaled if the spell was upcast.
 * @param {object} [options]
 * @param {boolean} [options.popup]     Ask with dnd5e's damage popup.
 * @param {Event} [options.event]       The click that asked for it.
 * @param {string} [options.bonus]      A bonus to add.
 * @param {Record<number, string>} [options.types]  Damage type per part, where there's a choice.
 * @param {string} [options.rollMode]
 */
export function rollDamage(attack, activity, { popup = false, event, bonus, types, rollMode } = {}) {
  const { ability, ammunitionItem: ammunition, mode: attackMode } = attack.system;
  const { origin, targets } = attack.system.toObject();
  const isCritical = !!attack.rolls[0]?.isCritical;
  // The click isn't passed on for automatic damage: keys held for the attack would make dnd5e change the damage too.
  const config = { ability, ammunition, attackMode, isCritical, [MODULE_ID]: { bonus, types } };
  if ( popup && event ) config.event = pressed(event);
  const dialog = popup ? { options: isCritical ? { defaultButton: "critical" } : {} } : { configure: false };
  const message = { data: { system: { targets }, flags: { [MODULE_ID]: { attack: attack.id } } } };
  if ( origin ) message.data.system.origin = origin;
  if ( rollMode ) message.rollMode = rollMode;
  return activity.rollDamage(config, dialog, message);
}

/* -------------------------------------------- */
/*  Hooks                                       */
/* -------------------------------------------- */

/** dnd5e.postRollAttack: the attack is posted and its ammunition used, so roll the damage. */
export async function onPostRollAttack(rolls, { subject }) {
  const attack = rolls[0]?.parent;
  if ( !enabled() || (attack?.documentName !== "ChatMessage") || (attack.type !== "attack") ) return;
  if ( !rollsDamage(subject) ) return;
  try { await rollDamage(attack, subject, picked.get(rolls[0])); }
  catch ( err ) { Hooks.onError(MODULE_ID, err, { log: "error", notify: "error" }); }
}

/**
 * dnd5e.postUseActivity: roll the damage of a feature that asks for a save. dnd5e does the same by itself for features that
 * only deal damage or heal.
 */
export function onPostUse(activity, config, { message }) {
  // Used from a button in the chat, such as Monster Prompts': dnd5e would take the message around that button for the one
  // its rolls came from, instead of this usage.
  if ( config.event?.target?.closest?.("[data-message-id]") ) config.event = pressed(config.event);
  if ( !enabled() || (config.subsequentActions === false) || (message?.documentName !== "ChatMessage") ) return;
  if ( (activity.type !== "save") || !activity.damage?.parts?.length ) return;
  rollSaveDamage(message, message.getAssociatedActivity({ scaled: true }) ?? activity)
    .catch(err => Hooks.onError(MODULE_ID, err, { log: "error", notify: "error" }));
}

/** Roll what a feature deals to those it asked for a save. dnd5e's popup only opens when there's a damage type to pick. */
async function rollSaveDamage(usage, activity) {
  const system = { origin: usage.id };
  // Whoever is targeted by now, which may be more than when it was used. If that's nobody, those it was used on.
  if ( !game.user.targets.size ) system.targets = usage.system.toObject().targets;
  const choice = activity.getDamageConfig().rolls.some(roll => roll.options?.types?.length > 1);
  await activity.rollDamage({}, choice ? {} : { configure: false }, { data: { system } });
}

/** dnd5e.postAttackRollConfiguration: remember what the popup said about the damage. */
export function onPostAttackConfiguration(rolls, config, dialog, message) {
  if ( !rolls.length ) return;
  picked.set(rolls[0], { ...read(sections.get(config)), rollMode: message.rollMode });
}

/** dnd5e.preRollDamageV2: use the damage types picked for this attack, and on a later turn whoever is targeted by now. */
export function onPreRollDamage(config, dialog, message) {
  // dnd5e's button on a card takes the targets of when the feature was used.
  const card = config.event?.target?.closest?.("[data-message-id]")?.dataset.messageId;
  if ( game.user.targets.size && isNewTurn(game.messages.get(card)) ) {
    const { targets } = dnd5e.dataModels.chatMessage.DamageMessageData.schema.fields;
    foundry.utils.setProperty(message, "data.system.targets", targets.constructor.getDescriptors());
  }
  const { types } = config[MODULE_ID] ?? {};
  for ( const [index, type] of Object.entries(types ?? {}) ) {
    const options = config.rolls?.[index]?.options;
    if ( options?.types?.includes(type) ) options.type = type;
  }
}

/** dnd5e.postBuildDamageRollConfig: add the bonus from the popup, just as dnd5e adds one typed in its damage popup. */
export function onPostBuildDamage(process, config, index) {
  const bonus = process?.[MODULE_ID]?.bonus;
  if ( !bonus || (index !== 0) ) return;
  if ( !Roll.validate(Roll.replaceFormulaData(bonus, config.data ?? {}, { missing: "0" })) ) {
    ui.notifications.warn(game.i18n.format("GSCC.Popup.BadBonus", { bonus: foundry.utils.escapeHTML(bonus) }));
    return;
  }
  config.parts.push("@situational");
  config.data.situational = bonus;
}

/* -------------------------------------------- */
/*  Popup                                       */
/* -------------------------------------------- */

/** renderAttackRollConfigurationDialog: add the Damage section. Later partial redraws leave it in place. */
export function onRenderAttackPopup(app, html) {
  if ( !enabled() || sections.get(app.config)?.isConnected ) return;
  if ( !rollsDamage(app.config.subject) ) return;
  const section = document.createElement("fieldset");
  section.className = "gscc-popup";
  section.innerHTML = `<legend>${game.i18n.localize("GSCC.Popup.Damage")}</legend>
    <div class="form-group"><label for="${app.id}-gscc-bonus">${game.i18n.localize("GSCC.Popup.Bonus")}</label>
      <div class="form-fields"><input type="text" id="${app.id}-gscc-bonus" data-gscc-bonus
        placeholder="${game.i18n.localize("GSCC.Popup.BonusExample")}"></div></div>`;
  sections.set(app.config, section);
  const form = app.form ?? html.querySelector("form") ?? html;
  drawTypes(app, form, section);
  const buttons = html.querySelector('[data-application-part="buttons"]') ?? html.querySelector(".dialog-buttons");
  if ( buttons ) buttons.before(section);
  else form.append(section);
  form.addEventListener("change", event => { if ( !section.contains(event.target) ) drawTypes(app, form, section); });
}

/** A damage type picker for each part of the damage that offers a choice, given the ammunition and mode picked so far. */
function drawTypes(app, form, section) {
  const activity = app.config.subject;
  const value = name => form.elements?.namedItem(name)?.value ?? app.config[name];
  let rolls = [];
  try {
    rolls = activity.getDamageConfig({
      ability: value("ability"), attackMode: value("attackMode"), ammunition: activity.actor?.items.get(value("ammunition"))
    }).rolls;
  } catch ( err ) { console.warn(MODULE_ID, err); }
  const before = read(section).types;
  for ( const old of section.querySelectorAll(".gscc-type") ) old.remove();
  const names = { ...CONFIG.DND5E.damageTypes, ...CONFIG.DND5E.healingTypes };
  const choices = rolls.map((roll, index) => ({ index, ...roll.options })).filter(o => o.types?.length > 1);
  for ( const [n, { index, type, types }] of choices.entries() ) {
    const row = document.createElement("div");
    row.className = "form-group gscc-type";
    const id = `${app.id}-gscc-type-${index}`;
    const label = game.i18n.localize("GSCC.Popup.Type") + (choices.length > 1 ? ` ${n + 1}` : "");
    row.innerHTML = `<label for="${id}">${label}</label><div class="form-fields"><select id="${id}" data-gscc-type="${index}"></select></div>`;
    const select = row.querySelector("select");
    for ( const key of types ) select.add(new Option(names[key]?.label ?? key, key));
    select.value = types.includes(before[index]) ? before[index] : (type ?? types[0]);
    section.append(row);
  }
}

/** What's filled in, also once the popup has closed. */
function read(section) {
  const types = {};
  for ( const select of section?.querySelectorAll("[data-gscc-type]") ?? [] ) types[select.dataset.gsccType] = select.value;
  return { bonus: section?.querySelector("[data-gscc-bonus]")?.value.trim() ?? "", types };
}
