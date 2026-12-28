/** Small helpers for drawing, and what's open on this screen. */

export const t = (key, data) => (data ? game.i18n.format(`GSCC.${key}`, data) : game.i18n.localize(`GSCC.${key}`));
export const list = types => new Intl.ListFormat(game.i18n.lang, { type: "conjunction" }).format(types);
export const typeConfig = type => CONFIG.DND5E.damageTypes[type] ?? CONFIG.DND5E.healingTypes[type] ?? null;

/** Cards whose details, or whose dnd5e damage tray, are open on this screen. */
export const open = { details: new Set(), tray: new Set() };

/** Make an element: `h("div.a.b", { title: "x" }, "text", child)`. Text is never read as HTML. */
export function h(spec, props = {}, ...children) {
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
export const icon = name => h(`i.fa-solid.${name}`, { inert: true });

/* -------------------------------------------- */

/** The creature behind a token's or actor's uuid. */
export const actorOf = uuid => {
  const document = uuid ? fromUuidSync(uuid, { strict: false }) : null;
  return document?.actor ?? (document?.documentName === "Actor" ? document : null);
};
export const targetActor = target => actorOf(target.token) ?? actorOf(target.actor);

/**
 * What dnd5e needs of a click: the keys held and where to put the popup. Given the element that was clicked as well, it
 * would take the message around it for the one the roll came from.
 */
export const pressed = ({ altKey, ctrlKey, metaKey, shiftKey, clientX, clientY }) =>
  ({ altKey, ctrlKey, metaKey, shiftKey, clientX, clientY });
