/** [Grainserver] Combat Cards: settings and hooks. */
import { MODULE_ID } from "./rules.mjs";
import { isCard, isHidden, attackFor, cardsOf, usageFor, leftovers, refresh, giveUp } from "./links.mjs";
import { onPostRollAttack, onPostAttackConfiguration, onPreRollDamage, onPostBuildDamage, onRenderAttackPopup } from "./auto-damage.mjs";
import { onPreApplyDamage, onApplyDamage } from "./applied.mjs";
import { drawCard } from "./card.mjs";

Hooks.once("init", () => {
  if ( game.system.id !== "dnd5e" ) return;

  game.settings.register(MODULE_ID, "autoDamage", {
    name: "GSCC.Settings.AutoDamage.Name", hint: "GSCC.Settings.AutoDamage.Hint",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register(MODULE_ID, "cards", {
    name: "GSCC.Settings.Cards.Name", hint: "GSCC.Settings.Cards.Hint",
    scope: "client", config: true, type: Boolean, default: true, onChange: redrawAll
  });

  // Rolling
  Hooks.on("dnd5e.postRollAttack", onPostRollAttack);
  Hooks.on("dnd5e.postAttackRollConfiguration", onPostAttackConfiguration);
  Hooks.on("dnd5e.preRollDamageV2", onPreRollDamage);
  Hooks.on("dnd5e.postBuildDamageRollConfig", onPostBuildDamage);
  Hooks.on("renderAttackRollConfigurationDialog", onRenderAttackPopup);

  // Applying
  Hooks.on("dnd5e.preApplyDamage", onPreApplyDamage);
  Hooks.on("dnd5e.applyDamage", onApplyDamage);

  // Drawing
  Hooks.on("dnd5e.renderChatMessage", onRender);
  Hooks.on("createChatMessage", message => redrawCardOf(message));
  Hooks.on("updateChatMessage", message => redrawCardOf(message));
  Hooks.on("deleteChatMessage", onDelete);
  Hooks.on("diceSoNiceRollComplete", id => {
    const message = game.messages.get(id);
    if ( message?.type === "attack" ) refresh(usageFor(message));
    else redrawCardOf(message);
  });
});

function onRender(message, html) {
  try {
    if ( isCard(message) ) drawCard(message, html);
    else html.classList.toggle("gscc-hidden", isHidden(message));
  } catch ( err ) {
    console.error(MODULE_ID, err);
    if ( message.type === "attack" ) giveUp(message);
  }
}

/** Draw the card a usage or damage message shows up on again. */
function redrawCardOf(message) {
  if ( message?.type === "damage" ) refresh(attackFor(message));
  else if ( message?.type === "usage" ) cardsOf(message).forEach(refresh);
}

/** A deleted card takes its hidden messages with it; a deleted damage message goes from its card. */
async function onDelete(message, options, userId) {
  if ( message.type === "damage" ) return redrawCardOf(message);
  if ( message.type !== "attack" ) return;
  const ids = leftovers(message);
  if ( (userId === game.user.id) && game.settings.get(MODULE_ID, "cards") ) {
    const own = ids.filter(id => game.messages.get(id).canUserModify(game.user, "delete"));
    if ( own.length ) await ChatMessage.implementation.deleteDocuments(own);
  }
  else for ( const id of ids ) refresh(game.messages.get(id));
}

function redrawAll() {
  for ( const message of game.messages ) if ( ["usage", "attack", "damage"].includes(message.type) ) refresh(message);
}
