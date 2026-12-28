/**
 * Live test of [Grainserver] Combat Cards on a private Foundry v14 instance managed by FoundryKeeper's fk-live tool
 * (Adam-PC: ~/Documents/FoundryKeeper/live-test-v14). Needs no LegendKeeper access.
 *
 *   node tests/live/run-live.mjs [instance=cc1]
 *
 * Creates the instance on first use (a copy of the test world, with the FoundryKeeper module removed so nothing talks
 * to LegendKeeper), links this checkout and the modules it has to get along with, holds the instance's test lock, runs
 * the checks in a headless Chrome as GM user claude2 and as a player it makes, then stops the server again.
 *
 * Env: FK_LIVE_HOME (default live-test-v14), FOUNDRY_USER (default claude2), HEADED=1,
 *      KEEP_UP=1 (leave the server running), SHOTS (screenshot folder, default <FK_LIVE_HOME>/combat-cards-shots),
 *      OTHERS (folder with unzipped third-party modules by id, default <FK_LIVE_HOME>/combat-cards-modules). Checks
 *      alongside a module are skipped, and say so, when it isn't there.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, lstatSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODULE_DIR = resolve(HERE, "../..");
const HOME = resolve(process.env.FK_LIVE_HOME ?? join(homedir(), "Documents/FoundryKeeper/live-test-v14"));
const FK = join(HOME, "repo/tools/live/fk-live.mjs");
const NAME = process.argv[2] ?? "cc1";
const INST = join(HOME, "instances", NAME);
const SHOTS = resolve(process.env.SHOTS ?? join(HOME, "combat-cards-shots"));
const USER = process.env.FOUNDRY_USER ?? "claude2";
const OTHERS = resolve(process.env.OTHERS ?? join(HOME, "combat-cards-modules"));
const MOD = "grainserver-combat-cards";
const onWindows = process.platform === "win32";

/** Modules to run alongside, and where they are. */
const alongside = {
  "grainserver-minions": join(HOME, "minions-git"), "grainserver-monster-prompts": join(HOME, "monster-prompts-git"),
  "chat-trigger": join(HOME, "triggered-git"), "mass-roller": join(HOME, "mass-roller-git"), "icc-automation": join(HOME, "icc-automation-git"),
  ...Object.fromEntries(["enhancedcombathud", "enhancedcombathud-dnd5e", "dice-so-nice", "autoanimations", "sequencer", "socketlib"]
    .map(id => [id, join(OTHERS, id)]))
};
const present = Object.keys(alongside).filter(id => existsSync(join(alongside[id], "module.json")));

const fk = (...args) => {
  const r = spawnSync(process.execPath, [FK, ...args], { stdio: "inherit", env: { ...process.env, FK_LIVE_HOME: HOME } });
  if (r.status !== 0) throw new Error(`fk-live ${args.join(" ")} failed (${r.status})`);
};
function link(target, at) {
  try { if (lstatSync(at)) rmSync(at, { recursive: false, force: true }); } catch {}
  symlinkSync(resolve(target), at, onWindows ? "junction" : "dir");
}

// 1. Instance: create once.
if ( !existsSync(join(INST, "instance.json")) ) fk("init", NAME);
const meta = JSON.parse(readFileSync(join(INST, "instance.json"), "utf8"));
const URL_ = `http://127.0.0.1:${meta.port}`;

// 2. Lock (same format as fk-live, so `fk-live down` and the idle timer respect it).
const lockFile = join(INST, "test.lock");
const lockText = () => `combat cards live test pid ${process.pid} ${new Date().toISOString()}\n`;
try { writeFileSync(lockFile, lockText(), { flag: "wx" }); }
catch (e) {
  if (e.code !== "EEXIST") throw e;
  const pid = Number(/pid (\d+)/.exec(readFileSync(lockFile, "utf8"))?.[1]);
  let alive = false; try { process.kill(pid, 0); alive = true; } catch {}
  if (alive) { console.error(`instance ${NAME} is in use: ${readFileSync(lockFile, "utf8")}`); process.exit(1); }
  writeFileSync(lockFile, lockText());
}
let cleaned = false;
const cleanUp = () => {
  if ( cleaned ) return; cleaned = true;
  rmSync(lockFile, { force: true });
  if ( process.env.KEEP_UP ) { console.log(`KEEP_UP set: server left running (stop with fk-live stop ${NAME})`); return; }
  try { fk("stop", NAME); } catch (e) { console.error(e.message); }
};
process.on("exit", cleanUp);
process.on("SIGINT", () => process.exit(130));

// 3. Swap FoundryKeeper out for this module and the ones to test alongside.
const fkLink = join(INST, "Data/modules/foundrykeeper");
try { if (lstatSync(fkLink)) rmSync(fkLink, { recursive: false, force: true }); } catch {}
link(MODULE_DIR, join(INST, "Data/modules", MOD));
for ( const id of present ) link(alongside[id], join(INST, "Data/modules", id));

// 4. Run.
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`);
};
const skip = (id, what) => { if ( present.includes(id) ) return false; console.log(`SKIP  ${what}: ${id} isn't on this computer`); return true; };

let browser;
try {
  fk("start", NAME);
  mkdirSync(SHOTS, { recursive: true });
  const { chromium } = await import(pathToFileURL(join(HOME, "node_modules/playwright-core/index.mjs")).href);
  browser = await chromium.launch({ channel: "chrome", headless: !process.env.HEADED,
    args: ["--enable-gpu", "--ignore-gpu-blocklist"] });
  const newPage = async () => (await browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2 })).newPage();
  const errors = [];
  const others = new Set();
  let phase = "login";
  const listen = (on, who) => {
    on.on("pageerror", e => /combat-cards/.test(e.stack ?? "") ? errors.push(`[${who}, ${phase}] ${e.stack}`) : others.add(`[${phase}] ${e}`));
    on.on("console", m => { if ( ["error", "warning"].includes(m.type()) && /combat-cards/i.test(`${m.text()} ${m.location().url}`) ) errors.push(`[${who}, ${phase}] ${m.text()}`); });
  };
  const page = await newPage();
  listen(page, "GM");

  const login = async (on = page, label = USER) => {
    await on.goto(`${URL_}/join`);
    await on.selectOption('select[name="userid"], select[name="userId"]', { label });
    await on.click('button[name="join"]');
    await on.waitForFunction(() => window.game?.ready === true, null, { timeout: 120000 });
    await on.waitForFunction(() => !canvas.loading, null, { timeout: 60000 });
    await on.waitForTimeout(1000);
    await addHelpers(on);
  };
  const settle = (ms = 700, on = page) => on.waitForTimeout(ms);
  const useModules = async ids => {
    await page.evaluate(async ({ MOD, ids }) => {
      const conf = Object.fromEntries(Object.keys(game.settings.get("core", "moduleConfiguration")).map(id => [id, false]));
      for ( const id of [MOD, ...ids] ) conf[id] = true;
      await game.settings.set("core", "moduleConfiguration", conf);
    }, { MOD, ids });
    await settle(1000);
    await login();
  };

  /** Things the checks use inside Foundry. */
  const addHelpers = on => on.evaluate(MOD => {
    const real = CONFIG.Dice.randomUniform;
    const tok = name => canvas.tokens.placeables.find(t => t.document.name === name);
    window.cc = {
      tok, real,
      /** Fix the dice: 0 rolls the highest face, 0.5 the middle one, 0.9999 a 1. Several: one for each die in turn. */
      luck: (...values) => { let i = 0; CONFIG.Dice.randomUniform = values.length ? () => values[Math.min(i++, values.length - 1)] : real; },
      target: (...names) => { canvas.tokens.setTargets?.(names.map(n => tok(n).id)); if ( !canvas.tokens.setTargets ) for ( const t of canvas.tokens.placeables ) t.setTarget(names.includes(t.document.name), { releaseOthers: false }); },
      select: (...names) => { canvas.tokens.releaseAll(); for ( const n of names ) tok(n).control({ releaseOthers: false }); },
      hp: name => { const { value, temp } = tok(name).actor.system.attributes.hp; return value + (temp ?? 0); },
      heal: async () => { for ( const t of canvas.tokens.placeables ) await t.actor.update({ "system.attributes.hp.value": 200, "system.attributes.hp.temp": 0 }); },
      activity: (item, actor = "CC Cleric") => tok(actor).actor.items.getName(item).system.activities.contents[0],
      ids: () => new Set(game.messages.map(m => m.id)),
      /** The messages that are new since `ids`, by type. */
      since: ids => { const found = {}; for ( const m of game.messages ) if ( !ids.includes(m.id) ) (found[m.type] ??= []).push(m.id); return found; },
      li: (id, root = "#chat") => document.querySelector(`${root} .chat-message[data-message-id="${id}"]:not(.gscc-details *)`),
      /** What a card shows. */
      card: (id, root) => {
        const li = cc.li(id, root), card = li?.querySelector(".gscc-card");
        if ( !card ) return null;
        const text = e => e?.innerText.replace(/\s+/g, " ").trim() ?? null;
        const seen = e => !!e && (e.offsetWidth > 0) && (e.offsetHeight > 0);
        return {
          name: text(card.querySelector(".gscc-name")), by: text(card.querySelector(".gscc-by")),
          total: text(card.querySelector(".gscc-total")), label: text(card.querySelector(".gscc-label")), sum: text(card.querySelector(".gscc-sum")),
          tiles: [...card.querySelectorAll(".gscc-tile")].map(text), all: text(card.querySelector(".gscc-all")), note: text(card.querySelector(".gscc-note")),
          faded: !!card.querySelector(".gscc-damage.gscc-missed"), waiting: !!card.querySelector(".gscc-wait"), roll: seen(card.querySelector('[data-gscc="damage"]')),
          targets: [...card.querySelectorAll(".gscc-target")].map(row => ({ text: text(row.querySelector(".gscc-who")), actions: text(row.querySelector(".gscc-actions")) })),
          effects: [...card.querySelectorAll(".gscc-effect")].map(text), open: seen(card.querySelector(".gscc-details")),
          native: [...li.querySelectorAll(".gscc-native")].some(seen), wide: li.scrollWidth > li.clientWidth + 1,
          portrait: [...card.querySelectorAll(".gscc-top .message-sender img, .gscc-top .message-sender video")].some(seen),
          tray: seen(card.querySelector(".gscc-tray damage-application"))
        };
      },
      /** Whether a message takes up room in the log. */
      shown: id => (cc.li(id)?.offsetHeight ?? 0) > 0
    };
    ui.sidebar.expand?.();
    ui.sidebar.changeTab?.("chat", "primary");
  }, MOD);

  const removeFixtures = () => page.evaluate(async () => {
    for ( const a of [...foundry.applications.instances.values()] ) if ( a.document?.name?.startsWith("CC ") || a.element?.matches("dialog, .roll-configuration") ) await a.close();
    if ( game.messages.size ) await ChatMessage.deleteDocuments([], { deleteAll: true });
    for ( const docs of [game.scenes, game.actors, game.users] ) for ( const d of docs.filter(d => d.name.startsWith("CC ")) ) await d.delete();
  });

  const POPUP = ".application.roll-configuration";
  /** Start an attack as a sheet or Argon does, and leave dnd5e's popup open. */
  const start = async (item, { actor, usage = {}, on = page } = {}) => {
    const before = await on.evaluate(async ({ item, actor, usage }) => {
      const ids = [...cc.ids()];
      await cc.activity(item, actor).use(usage, { configure: false }, {});
      return ids;
    }, { item, actor, usage });
    await on.waitForSelector(POPUP, { timeout: 10000 });
    await settle(250, on);
    return before;
  };
  /** Press a button in the popup, wait for the damage and return the new messages' ids. */
  const finish = async (before, { button = "normal", damage = true, on = page } = {}) => {
    await on.click(`${POPUP} button[data-action="${button}"]`);
    await on.waitForFunction(({ before, damage }) => { const s = cc.since(before); return s.attack && (!damage || s.damage); }, { before, damage }, { timeout: 15000 });
    await settle(900, on);
    const s = await on.evaluate(before => cc.since(before), before);
    return { usage: s.usage?.[0], attack: s.attack?.at(-1), damage: s.damage?.at(-1), counts: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.length])) };
  };
  const attack = async (item, options = {}) => finish(await start(item, options), options);
  /** Wait until 3D dice have landed and a card has its damage. */
  const landed = async id => {
    const t0 = Date.now();
    await page.waitForFunction(id => cc.shown(id) && cc.card(id)?.tiles.length, id, { timeout: 25000 }).catch(() => {});
    await settle();
    return Date.now() - t0;
  };
  const luck = (...values) => page.evaluate(values => cc.luck(...values), values);
  const target = (...names) => page.evaluate(names => cc.target(...names), names);
  /** A message's card, or an empty one marked `none`, so one missing card fails its check and not the rest of the run. */
  const card = async (id, on = page, root) => (await on.evaluate(({ id, root }) => cc.card(id, root), { id, root }))
    ?? { none: true, total: "", label: "", tiles: [], targets: [], effects: [] };
  const at = (id, selector = "") => `#chat .chat-message[data-message-id="${id}"] .gscc-card ${selector}`;
  /** Click something on a card. If it isn't there, that's a failed check and the run goes on. */
  const click = async (id, selector, on = page) => {
    try { await on.locator(at(id, selector)).first().click({ timeout: 6000 }); return true; }
    catch { check(`${phase}: ${selector} can be clicked`, false, await card(id, on)); return false; }
  };
  const press = async (id, selector, on = page) => { await click(id, selector, on); await settle(900, on); };
  /** Confirm dnd5e's popup. */
  const confirm = async (on = page, button = "normal") => {
    try {
      await on.waitForSelector(POPUP, { timeout: 8000 }); await settle(300, on);
      await on.click(`${POPUP} button[data-action="${button}"]`, { timeout: 4000 });
    } catch { check(`${phase}: dnd5e's popup opens`, false); }
  };
  const hp = name => page.evaluate(name => cc.hp(name), name);
  const shotCard = (id, name, on = page) => on.locator(`#chat .chat-message[data-message-id="${id}"]`).first().screenshot({ path: join(SHOTS, `${name}.png`), timeout: 6000 }).catch(e => console.log(`(no screenshot ${name}: ${e.message.split("\n")[0]})`));
  const shot = (name, on = page) => on.screenshot({ path: join(SHOTS, `${name}.png`) });

  await login();
  phase = "modules";
  await useModules([]);
  const info = await page.evaluate(MOD => {
    const gl = document.createElement("canvas").getContext("webgl2");
    const ext = gl?.getExtension("WEBGL_debug_renderer_info");
    const m = game.modules.get(MOD);
    return { foundry: game.version, dnd5e: game.system.version, active: m?.active, title: m?.title, version: m?.version,
      settings: [game.settings.get(MOD, "autoDamage"), game.settings.get(MOD, "cards")],
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "unknown" };
  }, MOD);
  console.log("versions", JSON.stringify(info), "alongside:", present.join(", "));
  check("the module is active, with both settings on", info.active === true && info.settings.every(Boolean), info.settings);
  check("title has the [Grainserver] prefix", info.title === "[Grainserver] Combat Cards", info.title);
  check("Chrome draws on the graphics card", !/swiftshader|llvmpipe|basic render|unknown/i.test(info.renderer), info.renderer);

  phase = "fixtures";
  await removeFixtures();
  await page.evaluate(async () => {
    const player = await User.implementation.create({ name: "CC Player", role: CONST.USER_ROLES.PLAYER });
    let n = 0;
    const part = (formula, ...types) => ({ custom: { enabled: true, formula }, types });
    const attack = ({ value = "melee", classification = "weapon", parts = [], bonus = "8", includeBase = false, extra = {} }) => {
      const id = `ccattack${String(n++).padStart(8, "0")}`;
      return { [id]: { _id: id, type: "attack", activation: { type: "action" },
        attack: { flat: true, bonus, ability: "none", type: { value, classification } }, damage: { includeBase, parts }, ...extra } };
    };
    const spell = extra => ({ level: 1, school: "evo", method: "spell", prepared: 1, range: { value: 120, units: "ft" }, properties: ["vocal", "somatic"], ...extra });
    /** Anything but an attack: a save, damage or healing. */
    const does = (type, extra) => {
      const id = `ccother${String(n++).padStart(9, "0")}`;
      return { [id]: { _id: id, type, activation: { type: "action" }, ...extra } };
    };
    const save = (ability, dc, onSave, parts, extra = {}) => does("save", { save: { ability: [ability].flat(), dc: { calculation: "", formula: String(dc) } }, damage: { onSave, parts }, ...extra });
    const heal = (formula, type, extra = {}) => does("heal", { healing: part(formula, type), ...extra });
    const dice = (number, denomination, ...types) => ({ number, denomination, types, scaling: { mode: "whole", number: 1 } });
    const lit = "cceffectlit00000";
    const items = [
      { name: "CC Bolt", type: "spell", img: "icons/magic/light/beam-rays-magenta.webp",
        effects: [{ _id: lit, name: "CC Lit Up", img: "icons/svg/sun.svg", transfer: false }],
        system: spell({ description: { value: "<p>A flash of light streaks toward a creature of your choice.</p>" },
          activities: attack({ value: "ranged", classification: "spell", parts: [dice(4, 6, "radiant")], extra: { effects: [{ _id: lit }] } }) }) },
      { name: "CC Orb", type: "spell", img: "icons/svg/ice-aura.svg",
        system: spell({ activities: attack({ value: "ranged", classification: "spell", parts: [dice(3, 8, "acid", "cold", "fire")] }) }) },
      { name: "CC Cleaver", type: "weapon", img: "icons/svg/sword.svg",
        system: { equipped: true, activities: attack({ parts: [part("4d6 + 5", "slashing"), part("2d8", "necrotic"), part("1d6", "fire")] }) } },
      { name: "CC Bow", type: "weapon", img: "icons/svg/target.svg",
        system: { equipped: true, type: { value: "simpleR" }, properties: ["amm"], ammunition: { type: "arrow" }, range: { value: 80, long: 320, units: "ft" },
          damage: { base: { number: 1, denomination: 8, types: ["piercing"] } }, activities: attack({ value: "ranged", includeBase: true }) } },
      { name: "CC Arrows", type: "consumable", img: "icons/svg/target.svg", system: { type: { value: "ammo", subtype: "arrow" }, quantity: 20 } },
      { name: "CC Fireball", type: "spell", img: "icons/svg/fire.svg", effects: [{ _id: "cceffectburn0000", name: "CC Burning", img: "icons/svg/fire.svg", transfer: false }],
        system: spell({ description: { value: "<p>A bright streak flashes to a point you choose.</p>" }, activities: save("dex", 15, "half", [dice(8, 6, "fire")], { effects: [{ _id: "cceffectburn0000" }] }) }) },
      { name: "CC Hold", type: "spell", img: "icons/svg/net.svg", effects: [{ _id: "cceffecthold0000", name: "CC Held", img: "icons/svg/net.svg", transfer: false }],
        system: spell({ activities: save("wis", 15, "half", [], { effects: [{ _id: "cceffecthold0000" }] }) }) },
      { name: "CC Breath", type: "feat", img: "icons/svg/acid.svg", system: { activities: save(["dex", "con"], 15, "half", [part("2d6", "acid", "cold")]) } },
      { name: "CC Mend", type: "spell", img: "icons/svg/heal.svg", system: spell({ activities: heal("2d4 + 5", "healing") }) },
      { name: "CC Vigor", type: "feat", img: "icons/svg/shield.svg", system: { activities: heal("5", "temphp", { target: { override: true, affects: { type: "self" } } }) } },
      { name: "CC Burst", type: "feat", img: "icons/svg/explosion.svg", system: { description: { value: "<p>It also deals [[/damage 1d6 cold]].</p>" }, activities: does("damage", { damage: { parts: [part("2d6", "thunder")] } }) } },
      { name: "CC Stench", type: "feat", img: "icons/svg/poison.svg", system: { activities: save("con", 16, "none", [part("1d8", "poison")]) } },
      { name: "CC Touch", type: "weapon", img: "icons/svg/paralysis.svg", system: { equipped: true, activities: attack({}) } }
    ];
    const hpOf = value => ({ value, max: value });
    const npc = (name, ac, traits = {}, more = {}) => ({ name, type: "npc", img: "icons/svg/mystery-man.svg",
      system: { attributes: { ac: { override: ac }, hp: hpOf(200) }, traits, ...more.system }, items: more.items ?? [], ownership: more.ownership ?? {} });
    await Actor.implementation.createDocuments([
      { name: "CC Cleric", type: "character", img: "icons/svg/angel.svg", items, ownership: { [player.id]: 3 },
        system: { attributes: { hp: hpOf(200), ac: { override: 15 } }, spells: { spell1: { override: 9, value: 9 }, spell3: { override: 9, value: 9 } } } },
      npc("CC Abomination", 14, { dr: { value: ["fire"] } }, { items: [items[2], items.find(i => i.name === "CC Stench")], system: { resources: { legres: { max: 3, spent: 0 } } } }),
      npc("CC Ghoul with a rather long name", 12, { di: { value: ["necrotic"] }, dv: { value: ["fire"] } }),
      npc("CC Knight", 30),
      npc("CC Hyena", 12, {}, { system: { details: { type: { value: "fiend", subtype: "Minion" } } }, items: [
        { name: "CC Bite (Group Attack)", type: "weapon", system: { identifier: "cc-bite-group-attack", equipped: true, activities: attack({ bonus: "4", parts: [part("1", "piercing")] }) } },
        { name: "Minion", type: "feat", system: { identifier: "minion" } }] })
    ]);
    const scene = await Scene.implementation.create({ name: "CC Scene", width: 2400, height: 1600, grid: { size: 100 }, tokenVision: false, environment: { globalLight: { enabled: true } } });
    const tokens = [];
    for ( const [actor, x, y, name = actor] of [["CC Cleric", 600, 600], ["CC Abomination", 900, 600], ["CC Ghoul with a rather long name", 900, 800, "CC Ghoul"], ["CC Knight", 900, 1000],
      ["CC Hyena", 1200, 600, "CC H1"], ["CC Hyena", 1300, 600, "CC H2"], ["CC Hyena", 1400, 600, "CC H3"]] ) {
      const base = game.actors.getName(actor);
      tokens.push((await base.getTokenDocument({ x, y, name, actorLink: base.type === "character" })).toObject());
    }
    await scene.createEmbeddedDocuments("Token", tokens);
    await scene.activate(); await scene.view();
  });
  await page.waitForFunction(() => canvas.scene?.name === "CC Scene" && canvas.ready && canvas.tokens.placeables.length === 7, null, { timeout: 60000 });
  await settle(1500);

  phase = "from the sheet";
  await luck(0.5);
  await target("CC Abomination");
  const sheetIds = await page.evaluate(async () => {
    const actor = cc.tok("CC Cleric").actor;
    await actor.sheet.render({ force: true });
    await new Promise(r => setTimeout(r, 800));
    actor.sheet.changeTab("inventory", "primary");
    await new Promise(r => setTimeout(r, 400));
    return { ids: [...cc.ids()], item: actor.items.getName("CC Cleaver").id };
  });
  await page.locator(`.application.sheet.actor [data-item-id="${sheetIds.item}"] [data-action="use"]`).first().click();
  await page.waitForSelector(POPUP, { timeout: 10000 }); await settle(400);
  await page.locator(POPUP).screenshot({ path: join(SHOTS, "1-popup.png") });
  const first = await finish(sheetIds.ids);
  const firstCard = await card(first.attack);
  check("one click on the sheet and one in the popup roll the attack and its damage", first.counts.usage === 1 && first.counts.attack === 1 && first.counts.damage === 1, first.counts);
  check("they show as one card, dnd5e's own two are hidden", firstCard && !firstCard.native && await page.evaluate(f => cc.shown(f.attack) && !cc.shown(f.usage) && !cc.shown(f.damage), first), firstCard);
  check("the attack: total, wording and how it was made up", firstCard?.total === "18" && firstCard.label === "to hit" && /10 \+ 8/.test(firstCard.sum));
  check("each damage type has its own tile, and there's a total", firstCard?.tiles.length === 3 && /^\D*17\b.*Slashing/.test(firstCard.tiles[0]) && /8.*Necrotic/.test(firstCard.tiles[1]) && /3.*Fire/.test(firstCard.tiles[2]) && /28/.test(firstCard.all), firstCard?.tiles);
  check("the target says hit, its AC, what it resists and what it would take", /Hit AC 14, resists fire/.test(firstCard?.targets[0]?.text) && /^Apply 26/.test(firstCard.targets[0].actions), firstCard?.targets);
  check("nothing is wider than the chat", !firstCard?.wide);
  await page.evaluate(() => cc.tok("CC Cleric").actor.sheet.close());
  await shotCard(first.attack, "2-three-types");

  phase = "applying";
  await press(first.attack, '[data-gscc="apply"]');
  const applied = await card(first.attack);
  check("Apply takes what the button said and says so", await hp("CC Abomination") === 174 && /Applied 26.*Undo/.test(applied.targets[0].actions), applied.targets);
  await shotCard(first.attack, "3-applied");
  await press(first.attack, '[data-gscc="undo"]');
  check("Undo gives it back", await hp("CC Abomination") === 200 && /^Apply 26/.test((await card(first.attack)).targets[0].actions));
  await press(first.attack, '[data-gscc="apply"][data-share="0.5"]');
  const half = 200 - await hp("CC Abomination");
  check("½ takes half", half >= 12 && half <= 13 && new RegExp(`Applied ${half}`).test((await card(first.attack)).targets[0].actions), String(half));
  await page.evaluate(() => cc.heal());

  phase = "dnd5e's tray";
  await press(first.attack, '[data-gscc="tray"]');
  await settle(600);
  check("the small arrow opens dnd5e's own ways to apply", (await card(first.attack)).tray);
  await shotCard(first.attack, "4-tray");
  await page.evaluate(() => cc.select("CC Knight"));
  const viaTray = await page.evaluate(async id => {
    const tray = cc.li(id).querySelector(".gscc-tray damage-application");
    (tray.querySelector("recorded-targets") ?? tray).targetingMode = "selected";
    await new Promise(r => setTimeout(r, 400));
    tray.querySelector('[data-action="applyDamage"]').click();
    await new Promise(r => setTimeout(r, 1200));
    return { hp: cc.hp("CC Knight"), targets: cc.card(id).targets };
  }, first.attack);
  check("damage applied there to someone else gets its own line, once", viaTray.hp === 172 && viaTray.targets.filter(t => /CC Knight/.test(t.text) && /Applied 28/.test(t.actions)).length === 1, viaTray);
  await page.evaluate(() => { canvas.tokens.releaseAll(); return cc.heal(); });

  phase = "crit, miss, fumble";
  await luck(0, 0.5);
  await target("CC Abomination");
  const crit = await attack("CC Cleaver");
  const critCard = await card(crit.attack);
  const critDice = await page.evaluate(id => game.messages.get(id).rolls[0].formula, crit.damage);
  check("a critical hit says so and rolls critical damage", critCard.label === "Critical hit" && /Critical hit/.test(critCard.targets[0].text) && /8d6/.test(critDice), { critDice, tiles: critCard.tiles });
  await shotCard(crit.attack, "5-critical");
  await luck(0.5);
  await target("CC Knight");
  const miss = await attack("CC Cleaver");
  const missCard = await card(miss.attack);
  check("a miss still rolls damage, faded, and can be applied", missCard.faded && /Miss AC 30/.test(missCard.targets[0].text) && /^Apply 28/.test(missCard.targets[0].actions), missCard.targets);
  await shotCard(miss.attack, "6-miss");
  await luck(0.9999, 0.5);
  await target();
  const fumble = await attack("CC Cleaver");
  const fumbleCard = await card(fumble.attack);
  check("a natural 1 is a critical miss, also without a target", fumbleCard.label === "Critical miss" && fumbleCard.faded && /No target/.test(fumbleCard.targets[0].text), fumbleCard);
  await luck(0.5);

  phase = "several targets";
  await target("CC Knight", "CC Abomination", "CC Ghoul");
  const many = await attack("CC Cleaver", { button: "advantage" });
  const manyCard = await card(many.attack);
  check("everyone targeted has a line, misses last", manyCard.targets.length === 3 && /Knight/.test(manyCard.targets[2].text) && !manyCard.faded, manyCard.targets.map(t => t.text));
  check("immunity and vulnerability are shown and counted", manyCard.targets.some(t => /Ghoul.*immune to necrotic.*vulnerable to fire/.test(t.text) && /^Apply 23/.test(t.actions)), manyCard.targets);
  check("advantage shows both dice", manyCard.label === "to hit with advantage" && /10 10 \+ 8/.test(manyCard.sum), manyCard.sum);
  await shotCard(many.attack, "7-three-targets");

  phase = "no target";
  await target();
  const none = await attack("CC Cleaver");
  await press(none.attack, '[data-gscc="selected"]');
  const warned = await page.evaluate(() => [...document.querySelectorAll("#notifications .notification")].some(n => /Select a token/.test(n.textContent)));
  check("Apply to selected with nothing selected says what to do", warned);
  await page.evaluate(() => cc.select("CC Abomination", "CC Knight"));
  await press(none.attack, '[data-gscc="selected"]');
  const selected = { a: await hp("CC Abomination"), k: await hp("CC Knight"), targets: (await card(none.attack)).targets };
  check("with tokens selected it applies to each, by their own resistances", selected.a === 174 && selected.k === 172 && selected.targets.filter(t => /Applied/.test(t.actions)).length === 2, selected);
  await page.evaluate(() => { canvas.tokens.releaseAll(); return cc.heal(); });

  phase = "popup";
  await target("CC Knight");
  let ids = await start("CC Orb");
  const picker = await page.locator(`${POPUP} [data-gscc-type]`).evaluateAll(all => all.map(s => [...s.options].map(o => o.text)));
  check("a spell with a choice of damage asks for it in the attack's popup", picker.length === 1 && picker[0].join() === "Acid,Cold,Fire", picker);
  await page.selectOption(`${POPUP} [data-gscc-type]`, "cold");
  await page.fill(`${POPUP} [data-gscc-bonus]`, "1d6 + 2");
  await page.locator(`${POPUP} [name="roll.0.situational"]`).fill("1d4").catch(() => {});
  await settle(400);
  await page.locator(POPUP).screenshot({ path: join(SHOTS, "8-popup-choices.png") });
  const kept = await page.evaluate(sel => ({ type: document.querySelector(`${sel} [data-gscc-type]`)?.value, bonus: document.querySelector(`${sel} [data-gscc-bonus]`)?.value, sections: document.querySelectorAll(`${sel} .gscc-popup`).length }), POPUP);
  check("what's filled in stays while the popup redraws", kept.type === "cold" && kept.bonus === "1d6 + 2" && kept.sections === 1, kept);
  const orb = await finish(ids);
  const orbCard = await card(orb.attack);
  // 3d8 at 4 each, 1d6 at 3, and 2.
  check("the type and the bonus end up in the damage", orbCard.tiles.length === 1 && /17 Cold/.test(orbCard.tiles[0]), orbCard.tiles);
  check("a bonus to the attack is split out in its sum", orbCard.total === "20" && /1d4/.test(orbCard.sum), `${orbCard.total}: ${orbCard.sum}`);
  ids = await start("CC Cleaver");
  await page.fill(`${POPUP} [data-gscc-bonus]`, "2d6[cold");
  const bad = await finish(ids);
  check("a bonus that can't be rolled is left out, and the damage still rolls", /28/.test((await card(bad.attack)).all) && await page.evaluate(() => [...document.querySelectorAll("#notifications .notification")].some(n => /isn't a bonus/.test(n.textContent))));

  phase = "spell";
  await target("CC Abomination");
  const bolt = await attack("CC Bolt", { usage: { spell: { slot: "spell3" } } });
  const boltCard = await card(bolt.attack);
  check("a spell cast with a higher slot rolls the extra dice", /18 Radiant 6d6/.test(boltCard.tiles[0]), boltCard.tiles);
  check("its effect has a button", boltCard.effects.length === 1 && /CC Lit Up Add effect/.test(boltCard.effects[0]), boltCard.effects);
  await press(bolt.attack, '[data-gscc="effect"]');
  const lit = await page.evaluate(() => cc.tok("CC Abomination").actor.effects.filter(e => e.name === "CC Lit Up" && !e.disabled).length);
  check("which puts it on the creature that was hit, once", lit === 1 && /Added/.test((await card(bolt.attack)).effects[0]), String(lit));

  phase = "details";
  await press(bolt.attack, ".gscc-toggle");
  const details = await page.evaluate(id => cc.li(id).querySelector(".gscc-details").innerText, bolt.attack);
  check("the arrow opens the description and dnd5e's buttons", (await card(bolt.attack)).open && /flash of light/.test(details) && /Attack/i.test(details) && /Damage/i.test(details));
  await shotCard(bolt.attack, "9-details");
  let before = await page.evaluate(() => [...cc.ids()]);
  await page.locator(at(bolt.attack, '.gscc-details button[data-action="rollDamage"]')).first().click();
  await page.waitForSelector(POPUP, { timeout: 10000 }); await settle(500);
  const popups = await page.locator(POPUP).count();
  await page.click(`${POPUP} button[data-action="normal"]`); await settle(1200);
  const again = await page.evaluate(before => cc.since(before), before);
  const againCard = await card(bolt.attack);
  check("its Damage button rolls again once, on the same card, and says what it was before", popups === 1 && again.damage?.length === 1 && Object.keys(again).length === 1 && againCard.note === "Rolled again. Before: 18." && againCard.open, { popups, again, note: againCard.note });
  before = await page.evaluate(() => [...cc.ids()]);
  await page.locator(at(bolt.attack, '.gscc-details button[data-action="rollAttack"]')).first().click();
  await page.waitForSelector(POPUP, { timeout: 10000 }); await settle(500);
  const popups2 = await page.locator(POPUP).count();
  const second = await finish(before);
  const pair = { first: await card(bolt.attack), second: await card(second.attack) };
  check("its Attack button rolls a second attack with its own card and damage", popups2 === 1 && second.counts.attack === 1 && second.counts.damage === 1 && !second.counts.usage && pair.second?.tiles.length === 1 && pair.first.note === "Rolled again. Before: 18.", { popups2, counts: second.counts, second: pair.second?.tiles });
  await press(bolt.attack, ".gscc-toggle");
  check("the arrow closes it again", !(await card(bolt.attack)).open);

  phase = "ammunition";
  const arrows = () => page.evaluate(() => cc.tok("CC Cleric").actor.items.getName("CC Arrows").system.quantity);
  const bow = await attack("CC Bow");
  check("a bow uses one arrow and rolls its damage", await arrows() === 19 && /Piercing/.test((await card(bow.attack)).tiles[0]), `${await arrows()} left`);

  phase = "no damage";
  ids = await start("CC Touch");
  const noSection = await page.locator(`${POPUP} .gscc-popup`).count();
  const touch = await finish(ids, { damage: false });
  await settle(1000);
  const touchCard = await card(touch.attack);
  check("an attack without damage rolls none and asks nothing about it", !noSection && !touch.counts.damage && !touchCard.tiles.length && !touchCard.waiting && !touchCard.roll, touchCard);

  phase = "saves";
  /** Use something that isn't an attack and wait for its damage, if it has any. */
  const use = async (item, { actor, damage = true, popup = false, button = "normal", on = page } = {}) => {
    const before = await on.evaluate(async ({ item, actor }) => {
      const ids = [...cc.ids()];
      await cc.activity(item, actor).use({}, { configure: false }, {});
      return ids;
    }, { item, actor });
    if ( popup ) await confirm(on, button);
    await on.waitForFunction(({ before, damage }) => { const s = cc.since(before); return s.usage && (!damage || s.damage || s.healing); }, { before, damage }, { timeout: 12000 })
      .catch(() => check(`${phase}: ${item} posts its messages`, false));
    await settle(900, on);
    const popups = await on.locator(POPUP).count();
    const s = await on.evaluate(before => cc.since(before), before);
    return { usage: s.usage?.[0], damage: (s.damage ?? s.healing)?.at(-1), popups, counts: Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.length])) };
  };
  const row = (c, name) => c?.targets.find(t => t.text.includes(name)) ?? { text: "", actions: "" };
  /** Click something that opens dnd5e's popup, and confirm it. */
  const pressAndRoll = async (id, selector, on = page) => {
    if ( await click(id, selector, on) ) await confirm(on);
    await settle(1300, on);
  };
  await luck(0.5);
  await target("CC Abomination", "CC Knight");
  const ball = await use("CC Fireball");
  const ballCard = await card(ball.usage);
  check("a save spell rolls its damage by itself, without a popup", !ball.popups && ball.counts.usage === 1 && ball.counts.damage === 1, ball.counts);
  check("it's one card: DC, damage and dnd5e's own boxes gone", ballCard && !ballCard.native && !ballCard.wide && ballCard.total === "DC15" && ballCard.label === "Dexterity save half damage on a success"
    && /^24 Fire 8d6/.test(ballCard.tiles[0]) && await page.evaluate(b => cc.shown(b.usage) && !cc.shown(b.damage), ball), ballCard);
  check("each target has a Save button and what it would take", /^Save Apply 12 ½/.test(row(ballCard, "Abomination").actions) && /^Save Apply 24 ½/.test(row(ballCard, "Knight").actions), ballCard?.targets);
  await shotCard(ball.usage, "17-save");
  await luck(0);
  await pressAndRoll(ball.usage, '.gscc-target:has-text("CC Knight") [data-gscc="save"]');
  let now = await card(ball.usage);
  check("a success says so, and Apply takes half", /Saved 20/.test(row(now, "Knight").text) && /^Apply 12 Full/.test(row(now, "Knight").actions), now?.targets);
  const saveIds = await page.evaluate(id => dnd5e.registry.messages.get(id, "save").map(m => [m.id, cc.shown(m.id)]), ball.usage);
  check("the save has no box of its own", saveIds.length === 1 && !saveIds[0][1], saveIds);
  await luck(0.5);
  await pressAndRoll(ball.usage, '.gscc-target:has-text("CC Abomination") [data-gscc="save"]');
  now = await card(ball.usage);
  check("a failure takes it all, and a legendary creature can resist", /Failed 10/.test(row(now, "Abomination").text) && /^Resist Apply 12 ½/.test(row(now, "Abomination").actions), now?.targets);
  await shotCard(ball.usage, "18-saved-and-failed");
  await press(ball.usage, '[data-gscc="effect"]');
  const burning = await page.evaluate(() => ["CC Abomination", "CC Knight"].map(n => cc.tok(n).actor.effects.filter(e => e.name === "CC Burning").length));
  check("the effect goes only on the one that failed", burning.join() === "1,0", burning);
  await press(ball.usage, '.gscc-target:has-text("CC Abomination") [data-gscc="resist"]');
  await settle(600);
  now = await card(ball.usage);
  const spent = await page.evaluate(() => cc.tok("CC Abomination").actor.system.resources.legres.spent);
  check("Resist spends a legendary resistance and counts as a success", spent === 1 && /Resisted 10/.test(row(now, "Abomination").text) && /^Apply 6 Full/.test(row(now, "Abomination").actions), { spent, targets: now?.targets });
  await press(ball.usage, '.gscc-target:has-text("CC Knight") [data-gscc="apply"]');
  now = await card(ball.usage);
  check("Apply after a save takes the half", await hp("CC Knight") === 188 && /Applied 12 Undo/.test(row(now, "Knight").actions), now?.targets);
  await press(ball.usage, '[data-gscc="undo"]');
  check("and can be undone", await hp("CC Knight") === 200);
  await press(ball.usage, ".gscc-toggle");
  const inside = await page.evaluate(id => cc.li(id).querySelector(".gscc-details").innerText, ball.usage);
  check("the arrow opens the description, dnd5e's buttons and the saves", (await card(ball.usage)).open && /bright streak/.test(inside) && /Damage/i.test(inside) && /CC Knight/.test(inside), inside.replace(/\s+/g, " "));
  await shotCard(ball.usage, "19-save-details");
  await press(ball.usage, ".gscc-toggle");

  await target("CC Abomination", "CC Knight", "CC Ghoul");
  const ball2 = await use("CC Fireball");
  await press(ball2.usage, '[data-gscc="saves"]');
  await page.waitForFunction(id => cc.card(id)?.targets.every(t => /Failed|Saved/.test(t.text)), ball2.usage, { timeout: 15000 }).catch(() => {});
  now = await card(ball2.usage);
  check("Roll all rolls every save at once, without popups", now.targets.length === 3 && now.targets.every(t => /Failed 10/.test(t.text)) && !(await page.locator(POPUP).count()) && /^Apply 48/.test(row(now, "Ghoul").actions), now.targets);
  await shotCard(ball2.usage, "20-roll-all");
  await page.evaluate(id => game.messages.get(id).delete(), ball2.usage); await settle(900);
  check("deleting the card deletes its saves and damage", await page.evaluate(b => !game.messages.has(b.damage) && !game.messages.some(m => m._source.system?.origin === b.usage), ball2));

  await luck(0, 0.5);
  await target("CC Knight");
  const stench = await use("CC Stench", { actor: "CC Abomination" });
  await luck(0);
  await pressAndRoll(stench.usage, '[data-gscc="save"]');
  now = await card(stench.usage);
  check("with nothing on a success, a save fades the damage and leaves only Full", now.faded && /Saved 20/.test(now.targets[0].text) && /^Full/.test(now.targets[0].actions), now);
  await shotCard(stench.usage, "21-saved-no-damage");
  await luck(0.5);
  await target();
  const loose = await use("CC Stench", { actor: "CC Abomination" });
  check("no ½ when a success means no damage", !/½/.test(now.targets[0].actions), now.targets);
  await page.evaluate(() => cc.select("CC Ghoul"));
  await pressAndRoll(loose.usage, '[data-gscc="saves"]');
  now = await card(loose.usage);
  check("without targets it rolls for the selected token, which gets a line", now.targets.length === 1 && /CC Ghoul Failed 10/.test(now.targets[0].text) && /^Apply/.test(now.targets[0].actions), now.targets);
  await page.evaluate(() => canvas.tokens.releaseAll());

  await target("CC Knight");
  const breath = await use("CC Breath", { popup: true });
  now = await card(breath.usage);
  check("a save with a type of damage to choose asks for it", now.tiles.length === 1 && /Dexterity or Constitution save/.test(now.label), { tiles: now.tiles, label: now.label });
  const hold = await use("CC Hold", { damage: false });
  now = await card(hold.usage);
  check("a save without damage has the same card", now?.total === "DC15" && !now.tiles.length && !now.waiting && !now.roll && now.label === "Wisdom save" && now.targets[0].actions === "Save" && /CC Held Add effect/.test(now.effects[0]), now);
  await shotCard(hold.usage, "22-no-damage");

  phase = "healing";
  await page.evaluate(() => cc.tok("CC Knight").actor.update({ "system.attributes.hp.value": 100 }));
  const mend = await use("CC Mend", { popup: true });
  now = await card(mend.usage);
  check("healing has the card, once, with Heal for the target", mend.counts.healing === 1 && /^\d+ Hit Points 2d4/.test(now?.tiles[0]) && /^Heal \d+/.test(now.targets[0].actions) && !/½/.test(now.targets[0].actions), now);
  await shotCard(mend.usage, "23-healing");
  const healed = Number(/\d+/.exec(now?.targets[0].actions)?.[0]);
  await press(mend.usage, '[data-gscc="apply"]');
  now = await card(mend.usage);
  check("Heal gives the hit points", await hp("CC Knight") === 100 + healed && new RegExp(`Healed ${healed} Undo`).test(now.targets[0].actions), now.targets);
  await press(mend.usage, '[data-gscc="undo"]');
  check("and Undo takes them back", await hp("CC Knight") === 100);
  await target();
  const vigor = await use("CC Vigor", { popup: true });
  await press(vigor.usage, '[data-gscc="apply"]');
  now = await card(vigor.usage);
  check("healing for yourself has you on the card, also for temporary hit points", now.targets.length === 1 && /CC Cleric/.test(now.targets[0].text) && /Gave 5 temp HP Undo/.test(now.targets[0].actions) && await hp("CC Cleric") === 205, now.targets);
  await page.evaluate(() => cc.heal());

  phase = "damage by itself";
  await target("CC Knight");
  const burst = await use("CC Burst", { popup: true });
  now = await card(burst.usage);
  check("a feature that only deals damage has the card", burst.counts.damage === 1 && /^6 Thunder/.test(now?.tiles[0]) && /^Apply 6 ½/.test(now.targets[0].actions), now);
  await press(burst.usage, ".gscc-toggle");
  before = await page.evaluate(() => [...cc.ids()]);
  await pressAndRoll(burst.usage, ".gscc-details .roll-link");
  const linked = await page.evaluate(b => cc.since(b), before);
  const linkCard = await card(linked.damage?.[0]);
  check("damage from a link in the description is a card of its own", /^3 Cold/.test(linkCard?.tiles[0]) && !linkCard.native && /^Apply 3/.test(linkCard.targets[0]?.actions) && /^6 Thunder/.test((await card(burst.usage)).tiles[0]), linkCard);
  await shotCard(linked.damage?.[0], "24-damage-by-itself");
  await press(burst.usage, ".gscc-toggle");
  // Damage again on a later turn: as if the first was rolled three minutes ago.
  await page.evaluate(id => game.messages.get(id).update({ timestamp: Date.now() - 180000 }), ball.damage); await settle(600);
  before = await page.evaluate(() => [...cc.ids()]);
  await press(ball.usage, ".gscc-toggle");
  await pressAndRoll(ball.usage, '.gscc-details button[data-action="rollDamage"]');
  await press(ball.usage, ".gscc-toggle");
  const later = await page.evaluate(b => cc.since(b), before);
  const laterCard = await card(later.damage?.[0]);
  check("damage rolled again much later gets its own card, for who is targeted now", laterCard.tiles.length === 1 && laterCard.targets.length === 1 && !(await card(ball.usage)).note, laterCard);
  check("which asks for a new save", laterCard.total === "DC15" && /^Save Apply 24/.test(row(laterCard, "Knight").actions), laterCard);
  await pressAndRoll(later.damage?.[0], '[data-gscc="save"]');
  const turns = { later: await card(later.damage?.[0]), first: await card(ball.usage) };
  check("and that save counts there, not on the first card", /Failed 10/.test(row(turns.later, "Knight").text) && /^Apply 24/.test(row(turns.later, "Knight").actions) && /Saved 20/.test(row(turns.first, "Knight").text), turns);
  await shotCard(later.damage?.[0], "24b-later-turn");
  await page.evaluate(id => game.messages.get(id).delete(), later.damage?.[0]); await settle(900);
  const saves = await page.evaluate(id => dnd5e.registry.messages.get(id, "save").length, ball.usage);
  check("deleting the later card deletes its save and keeps the others", saves === 2 && /Saved 20/.test(row(await card(ball.usage), "Knight").text), String(saves));
  const macro = await page.evaluate(async () => {
    const roll = await new CONFIG.Dice.DamageRoll("3d6 + 2", {}, { type: "fire" }).evaluate();
    const plain = await roll.toMessage({ flavor: "Falling rocks" });
    const named = await ChatMessage.implementation.create({ type: "damage", rolls: [roll], flavor: "<strong>Forge heat</strong>: Everyone within 10 feet of the forge takes the damage, <strong>without</strong> a save.",
      system: { targets: [] }, flags: { "grainserver-combat-cards": { card: { name: "Forge heat", img: "icons/svg/fire.svg" } } } });
    return { plain: plain.id, named: named.id };
  });
  await settle(900);
  const macroCards = { plain: await card(macro.plain), named: await card(macro.named), text: await page.evaluate(id => cc.li(id).querySelector(".gscc-text")?.innerHTML, macro.named) };
  check("damage a macro rolls has the card too", macroCards.plain?.name === "Falling rocks" && /^11 Fire/.test(macroCards.plain.tiles[0]), macroCards.plain);
  check("and a module can give it a name and a text", macroCards.named?.name === "Forge heat" && /^Everyone within .*<strong>without<\/strong>/.test(macroCards.text), macroCards);
  await shotCard(macro.named, "25-named");

  phase = "deleting";
  await page.evaluate(id => game.messages.get(id).delete(), miss.attack); await settle(900);
  const gone = await page.evaluate(m => [m.usage, m.attack, m.damage].filter(id => game.messages.has(id)), miss);
  check("deleting a card deletes what's behind it", !gone.length, gone);
  await page.evaluate(id => game.messages.get(id).delete(), second.attack); await settle(900);
  const left = await page.evaluate(({ bolt, second }) => ({ usage: game.messages.has(bolt.usage), first: game.messages.has(bolt.attack), damage: game.messages.has(second.damage) }), { bolt, second });
  check("but not what another card still uses", left.usage && left.first && !left.damage, left);

  phase = "log";
  const bottom = await page.evaluate(() => ui.chat.isAtBottom);
  check("the log stays scrolled to the newest card", bottom);
  await page.evaluate(() => ui.sidebar.collapse()); await settle();
  const quiet = await attack("CC Cleaver");
  const pop = await page.evaluate(id => {
    const all = [...document.querySelectorAll(`#chat-notifications .chat-message, .chat-notifications .chat-message`)].filter(l => l.offsetHeight && !l.closest(".gscc-details"));
    return { shown: all.length, card: !!all.find(l => l.dataset.messageId === id)?.querySelector(".gscc-tile") };
  }, quiet.attack);
  check("with the sidebar closed, the card that pops up is whole and the only one", pop.shown === 1 && pop.card, pop);
  await shot("10-sidebar-closed");
  await page.evaluate(() => { ui.sidebar.expand(); ui.sidebar.changeTab("chat", "primary"); }); await settle();

  phase = "themes";
  const scheme = await page.evaluate(() => game.settings.get("core", "uiConfig"));
  await page.evaluate(async s => game.settings.set("core", "uiConfig", foundry.utils.mergeObject(s, { colorScheme: { applications: "light", interface: "light" } }, { inplace: false })), scheme);
  await settle(1200);
  await shotCard(first.attack, "11-light-theme");
  await page.evaluate(s => game.settings.set("core", "uiConfig", s), scheme); await settle(1000);
  await shot("12-log");

  phase = "player";
  const playerPage = await newPage();
  listen(playerPage, "player");
  await login(playerPage, "CC Player");
  await playerPage.evaluate(() => cc.luck(0.5));
  await playerPage.evaluate(() => cc.target("CC Knight"));
  const theirs = await attack("CC Bolt", { on: playerPage });
  await settle(800);
  const theirCard = await card(theirs.attack, playerPage), sameForGM = await card(theirs.attack);
  check("a player's attack rolls its damage once, not once per screen", theirs.counts.attack === 1 && theirs.counts.damage === 1, theirs.counts);
  check("the player isn't told hit, miss or AC, as dnd5e is set", theirCard && !theirCard.faded && !/hit|miss|AC/i.test(theirCard.targets.map(t => t.text).join()), theirCard?.targets);
  check("the GM sees the same card with the result", /Miss AC 30/.test(sameForGM?.targets[0]?.text) && sameForGM.faded, sameForGM?.targets);
  await playerPage.locator(`#chat .chat-message[data-message-id="${theirs.attack}"]`).first().screenshot({ path: join(SHOTS, "13-player.png") }).catch(() => {});
  await page.evaluate(() => cc.target("CC Cleric"));
  const onPlayer = await attack("CC Cleaver", { actor: "CC Abomination" });
  await settle(800);
  const asTarget = await card(onPlayer.attack, playerPage);
  const trayAllowed = await playerPage.evaluate(() => dnd5e.settings.allowPlayerDamageTray);
  check("a player hit by a monster sees its damage, and Apply only if dnd5e's setting allows it", asTarget?.tiles.length === 3 && (/Apply/.test(asTarget.targets[0]?.actions ?? "") === !!trayAllowed), { trayAllowed, targets: asTarget?.targets });
  const atPlayer = await use("CC Stench", { actor: "CC Abomination" });
  await settle(600);
  const asked = await card(atPlayer.usage, playerPage);
  check("a player asked for a save gets a Save button, without the DC", asked && !/16/.test(`${asked.total} ${asked.label}`) && asked.targets[0]?.actions === "Save", asked);
  await playerPage.locator(`#chat .chat-message[data-message-id="${atPlayer.usage}"]`).first().screenshot({ path: join(SHOTS, "26-player-save.png") }).catch(() => {});
  await pressAndRoll(atPlayer.usage, '[data-gscc="save"]', playerPage);
  await settle(600);
  const theirSave = { player: (await card(atPlayer.usage, playerPage)).targets[0], gm: (await card(atPlayer.usage)).targets[0] };
  check("they see what they rolled, the GM sees whether it was enough", /Rolled 10/.test(theirSave.player.text) && /Failed 10/.test(theirSave.gm.text) && /^Apply/.test(theirSave.gm.actions), theirSave);
  const trap = await page.evaluate(async () => {
    const roll = await new CONFIG.Dice.DamageRoll("2d6", {}, { type: "fire" }).evaluate();
    const { id, uuid, name } = cc.tok("CC Cleric").document, actor = cc.tok("CC Cleric").actor;
    return (await ChatMessage.implementation.create({ type: "damage", rolls: [roll], flavor: "The floor bursts into flame.",
      system: { onSave: "half", targets: [{ actor: actor.uuid, token: uuid, name, img: actor.img, ac: 15 }] },
      flags: { "grainserver-combat-cards": { card: { name: "Fire trap", save: { ability: "dex", dc: 14 } } } } })).id;
  });
  await settle(900);
  const trapCard = await card(trap, playerPage);
  check("a save that a macro's damage asks for has a button for the player, without the DC", trapCard.name === "Fire trap" && /Dexterity save/.test(trapCard.label)
    && !/14/.test(trapCard.total) && trapCard.targets[0]?.actions === "Save", trapCard);
  await pressAndRoll(trap, '[data-gscc="save"]', playerPage);
  await settle(600);
  const trapSave = { player: (await card(trap, playerPage)).targets[0], gm: (await card(trap)).targets[0] };
  check("and both see it on the card", /Rolled/.test(trapSave.player?.text) && /Saved|Failed/.test(trapSave.gm?.text), trapSave);
  await page.evaluate(() => game.settings.set("dnd5e", "allowPlayerDamageTray", true));
  await playerPage.waitForTimeout(500);
  await playerPage.evaluate(id => ui.chat.updateMessage(game.messages.get(id)), onPlayer.attack); await settle(600);
  await press(onPlayer.attack, '[data-gscc="apply"]', playerPage);
  const taken = await card(onPlayer.attack, playerPage);
  check("a player allowed to can take a monster's damage and undo it", await hp("CC Cleric") === 172 && /Applied 28 Undo/.test(taken.targets[0].actions), taken.targets);
  await press(onPlayer.attack, '[data-gscc="undo"]', playerPage);
  check("undone, their hit points are back", await hp("CC Cleric") === 200);
  await page.evaluate(() => game.settings.set("dnd5e", "allowPlayerDamageTray", false));

  phase = "private rolls";
  ids = await start("CC Cleaver", { actor: "CC Abomination" });
  await page.selectOption(`${POPUP} select[name="rollMode"]`, "gm");
  const secret = await finish(ids);
  const seenByPlayer = await playerPage.evaluate(s => ({ attack: game.messages.get(s.attack)?.isContentVisible ?? false, damage: game.messages.get(s.damage)?.isContentVisible ?? false, tiles: cc.li(s.attack)?.querySelectorAll(".gscc-tile").length ?? 0 }), secret);
  check("an attack rolled privately rolls its damage privately", (await card(secret.attack))?.tiles.length === 3 && !seenByPlayer.attack && !seenByPlayer.damage && !seenByPlayer.tiles, seenByPlayer);
  ids = await start("CC Cleaver", { on: playerPage });
  await playerPage.selectOption(`${POPUP} select[name="rollMode"]`, "blind");
  const blind = await finish(ids, { on: playerPage });
  const blindView = await playerPage.evaluate(b => ({ card: !!cc.card(b.attack), text: (cc.li(b.attack)?.innerText ?? "") + (cc.li(b.damage)?.innerText ?? "") }), blind);
  check("a player's blind roll gives nothing away to them", !blindView.card && !/Slashing|\b18\b|\b28\b/.test(blindView.text), blindView);
  check("while the GM sees its card", (await card(blind.attack))?.tiles.length === 3);
  await playerPage.evaluate(() => game.logOut?.()).catch(() => {});
  await playerPage.close();

  phase = "settings";
  const setting = (key, value) => page.evaluate(({ MOD, key, value }) => game.settings.set(MOD, key, value), { MOD, key, value });
  await setting("autoDamage", false);
  await target("CC Abomination");
  ids = await start("CC Cleaver");
  const offSection = await page.locator(`${POPUP} .gscc-popup`).count();
  const manual = await finish(ids, { damage: false });
  await settle(600);
  const manualCard = await card(manual.attack);
  check("with automatic damage off, none is rolled and the card has a Roll damage button", !offSection && !manual.counts.damage && manualCard.roll && !manualCard.tiles.length, manualCard);
  before = await page.evaluate(() => [...cc.ids()]);
  await press(manual.attack, '[data-gscc="damage"]');
  await page.waitForSelector(POPUP, { timeout: 10000 });
  await page.click(`${POPUP} button[data-action="normal"]`); await settle(1200);
  const byHand = await page.evaluate(({ before, manual }) => { const s = cc.since(before); return { counts: Object.keys(s).join(), origin: game.messages.get(s.damage?.[0])?._source.system.origin === manual.usage }; }, { before, manual });
  check("which rolls it onto the card, once, from the same use", (await card(manual.attack)).tiles.length === 3 && byHand.counts === "damage" && byHand.origin, byHand);
  const manualSave = await use("CC Fireball", { damage: false });
  await settle(600);
  check("nor with a save", !manualSave.counts.damage && (await card(manualSave.usage)).roll === false && await page.locator(at(manualSave.usage, ".gscc-wide")).isVisible(), manualSave.counts);
  await pressAndRoll(manualSave.usage, ".gscc-wide");
  check("until its Roll damage button is clicked", /^24 Fire/.test((await card(manualSave.usage)).tiles[0]), (await card(manualSave.usage)).tiles);
  await setting("autoDamage", true);
  await setting("cards", false);
  // Every message is drawn again, which takes a moment with this many. Say which ones are left if it never finishes.
  const redrawn = await page.evaluate(async () => {
    const t0 = performance.now(), hidden = () => [...document.querySelectorAll("#chat .gscc-hidden")];
    while ( hidden().length && (performance.now() - t0 < 15000) ) await new Promise(r => setTimeout(r, 100));
    return { ms: Math.round(performance.now() - t0), messages: game.messages.size, left: hidden().map(l => `${game.messages.get(l.dataset.messageId)?.type} ${l.dataset.messageId}`) };
  });
  await settle();
  const plain = await page.evaluate(f => ({ card: !!cc.card(f.attack), usage: cc.shown(f.usage), attack: cc.shown(f.attack), damage: cc.shown(f.damage), hidden: document.querySelectorAll("#chat .gscc-hidden").length }), first);
  check("and a save's own boxes too", await page.evaluate(b => !cc.card(b.usage) && cc.shown(b.usage) && cc.shown(b.damage), ball));
  check("with cards off, dnd5e's own three messages are back", !plain.card && plain.usage && plain.attack && plain.damage && !plain.hidden, { ...plain, ...redrawn });
  const own = await attack("CC Cleaver");
  check("and the damage still rolls by itself", own.counts.damage === 1 && await page.evaluate(id => cc.shown(id), own.damage), own.counts);
  await setting("cards", true); await settle(1500);
  check("switching back redraws them all", !(await card(first.attack)).none && !(await card(own.attack)).none);

  phase = "when drawing fails";
  await target("CC Abomination");
  // Break something only the card uses, as a change in dnd5e could.
  await page.evaluate(() => { cc.dice = dnd5e.dice; dnd5e.dice = { ...dnd5e.dice, aggregateDamageRolls: () => { throw new Error("CC broken on purpose"); } }; });
  const broken = await attack("CC Cleaver");
  const fallback = await page.evaluate(b => ({ card: !!cc.card(b.attack), usage: cc.shown(b.usage), attack: cc.shown(b.attack), damage: cc.shown(b.damage),
    header: (cc.li(b.attack).querySelector(".message-header")?.offsetHeight ?? 0) > 0 }), broken);
  check("a card that can't be drawn leaves dnd5e's own messages, whole", !fallback.card && Object.entries(fallback).every(([k, v]) => k === "card" || v), fallback);
  const brokenSave = await use("CC Fireball");
  check("nor does a save's", await page.evaluate(b => !cc.card(b.usage) && cc.shown(b.usage) && cc.shown(b.damage), brokenSave));
  await page.evaluate(() => { dnd5e.dice = cc.dice; });
  for ( const [i, e] of [...errors].entries() ) if ( /broken on purpose/.test(e) ) errors[i] = null;
  errors.splice(0, errors.length, ...errors.filter(Boolean));

  phase = "alongside our modules";
  const ours = ["grainserver-minions", "chat-trigger", "grainserver-monster-prompts", "mass-roller", "icc-automation"].filter(id => present.includes(id));
  await useModules(ours);
  await luck(0.5);
  if ( !skip("grainserver-minions", "group attacks") ) {
    await page.evaluate(() => { cc.target("CC Abomination"); cc.select("CC H1", "CC H2", "CC H3"); });
    const bite = await attack("CC Bite (Group Attack)", { actor: "CC H1" });
    const biteCard = await page.evaluate(id => { const c = cc.card(id); const box = cc.li(id).querySelector(".minions-group"); return { ...c, group: box?.offsetHeight ? box.innerText.replace(/\s+/g, " ").trim() : null }; }, bite.attack);
    check("Minions: a group attack of three adds 3 to hit and rolls three times the damage", biteCard.total === "17" && /^3 Piercing/.test(biteCard.tiles[0]), { total: biteCard.total, tiles: biteCard.tiles });
    check("Minions: the group box shows on the card", /3/.test(biteCard.group ?? ""), biteCard.group);
    await shotCard(bite.attack, "14-minions");
    await page.evaluate(async () => { await cc.tok("CC Abomination").actor.update({ "system.attributes.hp.value": 200 }); canvas.tokens.releaseAll(); });
  }
  if ( !skip("grainserver-minions", "minions and saves") ) {
    await target("CC H1", "CC H2");
    const reek = await use("CC Stench", { actor: "CC Abomination" });
    await luck(0);
    await pressAndRoll(reek.usage, '.gscc-target:has-text("CC H1") [data-gscc="save"]');
    await luck(0.5);
    await pressAndRoll(reek.usage, '.gscc-target:has-text("CC H2") [data-gscc="save"]');
    await press(reek.usage, '.gscc-target:has-text("CC H1") button:has-text("Full")');
    await press(reek.usage, '.gscc-target:has-text("CC H2") [data-gscc="apply"]');
    const minions = { saved: await hp("CC H1"), failed: await hp("CC H2") };
    check("Minions: a failed save drops a minion, a successful one spares it", minions.saved === 200 && minions.failed === 0, minions);
    await page.evaluate(() => cc.heal());
  }
  if ( !skip("grainserver-monster-prompts", "its Use button") ) {
    await target("CC Knight");
    /** A card as Monster Prompts whispers it, with its own Use button. */
    const prompt = item => page.evaluate(async item => (await ChatMessage.implementation.create({ whisper: [game.user.id], flags: { "grainserver-monster-prompts": { card: "event" } },
      content: `<div class="gsma-card"><button type="button" data-gsma="use" data-uuid="${cc.tok(item === "CC Stench" ? "CC Abomination" : "CC Cleric").actor.items.getName(item).uuid}">Use</button></div>` })).id, item);
    const clickUse = async (item, popup) => {
      const id = await prompt(item); await settle(600);
      const before = await page.evaluate(() => [...cc.ids()]);
      await page.locator(`#chat .chat-message[data-message-id="${id}"] [data-gsma="use"]`).click();
      if ( popup ) await confirm();
      await settle(2000);
      const s = await page.evaluate(b => cc.since(b), before);
      return { ...s, own: await page.evaluate(({ s }) => ["attack", "damage", "healing"].flatMap(t => s[t] ?? []).every(id => game.messages.get(id)._source.system.origin === s.usage?.[0]), { s }) };
    };
    const viaPrompt = await clickUse("CC Stench");
    const promptCard = await card(viaPrompt.usage?.[0]);
    check("Monster Prompts: Use on a save gives one card with its damage", viaPrompt.usage?.length === 1 && viaPrompt.damage?.length === 1 && viaPrompt.own && promptCard?.tiles.length === 1 && /^Save Apply/.test(promptCard.targets[0].actions), { ...viaPrompt, promptCard });
    await shot("27-monster-prompts");
    const mendPrompt = await clickUse("CC Vigor", true);
    check("and so does Use on healing", mendPrompt.own && (await card(mendPrompt.usage?.[0]))?.tiles.length === 1 && !(await page.evaluate(id => cc.shown(id), mendPrompt.healing?.[0])), mendPrompt);
  }
  if ( !skip("mass-roller", "its damage") ) {
    const mass = await page.evaluate(async () => {
      const api = game.modules.get("mass-roller").api, ids = [...cc.ids()];
      cc.select("CC Knight", "CC Ghoul");
      const { message } = await api.roll({ type: "save", ability: "dex", dc: 15 });
      await api.applyDamage(message, { formula: "4d6", type: "cold", onSave: "half" });
      await new Promise(r => setTimeout(r, 1200));
      const s = cc.since(ids), id = s.base?.find(id => game.messages.get(id).rolls[0] instanceof CONFIG.Dice.DamageRoll);
      canvas.tokens.releaseAll();
      return { id, card: cc.card(id), hp: cc.hp("CC Knight") };
    }).catch(e => ({ error: e.message }));
    check("Mass Roller: its damage has the card, without a second Apply", /^12 Cold/.test(mass.card?.tiles[0]) && !mass.card.targets.length && mass.hp === 188 && !mass.card.portrait, mass);
    if ( mass.id ) await shotCard(mass.id, "28-mass-roller");
    await page.evaluate(() => cc.heal());
  }
  if ( !skip("icc-automation", "its turn damage") ) {
    const aura = await page.evaluate(async () => {
      const boss = cc.tok("CC Abomination"), ids = [...cc.ids()];
      await boss.actor.items.getName("CC Stench").update({ "flags.icc-automation.auto": { type: "aura", when: "turnEnd", radius: 500, formula: "2d8", damageType: "necrotic",
        save: { ability: "con", dc: 17, onSave: "half" } } });
      const combat = await Combat.create({ scene: canvas.scene.id, active: true });
      await combat.createEmbeddedDocuments("Combatant", ["CC Abomination", "CC Knight"].map((n, i) => ({ tokenId: cc.tok(n).id, sceneId: canvas.scene.id, actorId: cc.tok(n).actorId, initiative: 20 - i })));
      await combat.startCombat();
      await combat.nextTurn();
      await new Promise(r => setTimeout(r, 2500));
      const id = cc.since(ids).damage?.[0];
      await combat.delete();
      await boss.actor.items.getName("CC Stench").unsetFlag("icc-automation", "auto");
      return { id, text: cc.li(id)?.querySelector(".gscc-text")?.innerText, card: cc.card(id) };
    });
    check("ICC Automation: an aura's damage is the same card, with everyone in range and Apply", aura.card?.name === "CC Stench" && /^\d+ Necrotic 2d8/.test(aura.card.tiles[0])
      && /^Each creature within 500 ft makes a DC 17/.test(aura.text) && /Apply \d+ ½/.test(row(aura.card, "CC Knight").actions), aura);
    if ( aura.id ) {
      check("ICC Automation: an aura that needs a save asks for it on the card", aura.card.total === "DC17" && /^Constitution save/.test(aura.card.label)
        && /^Save Apply/.test(row(aura.card, "CC Knight").actions), aura.card);
      await shotCard(aura.id, "29-icc-automation");
      const saveOf = name => pressAndRoll(aura.id, `.gscc-target:has-text("${name}") [data-gscc="save"]`);
      const before = await page.evaluate(() => [...cc.ids()]);
      await luck(0.5); await saveOf("CC Knight");
      await luck(0); await saveOf("CC Cleric");
      await luck(0.5);
      const saved = await card(aura.id), full = Number(/^\d+/.exec(saved.tiles[0])?.[0]);
      check("a failed save takes everything, a successful one half", /Failed/.test(row(saved, "CC Knight").text) && row(saved, "CC Knight").actions.startsWith(`Apply ${full} `)
        && /Saved/.test(row(saved, "CC Cleric").text) && row(saved, "CC Cleric").actions.startsWith(`Apply ${Math.floor(full / 2)} Full`), saved.targets);
      await shotCard(aura.id, "29b-icc-automation-saves");
      const rolls = await page.evaluate(ids => (cc.since(ids).save ?? []).map(id => ({ id, gmOnly: game.messages.get(id).whisper.length > 0
        && game.messages.get(id).whisper.every(u => game.users.get(u).isGM), shown: cc.shown(id), origin: game.messages.get(id)._source.system.origin })), before);
      check("the saves are on the card, and only the GM gets them", rolls.length === 2 && rolls.every(r => r.gmOnly && !r.shown && r.origin === aura.id), rolls);
      await press(aura.id, '.gscc-target:has-text("CC Cleric") [data-gscc="apply"]');
      check("Apply takes half off whoever saved", await hp("CC Cleric") === 200 - Math.floor(full / 2), await hp("CC Cleric"));
      await press(aura.id, '[data-gscc="saves"]');
      const all = await card(aura.id);
      check("Roll all rolls the saves that are left", all.targets.length > 2 && all.targets.every(t => /Saved|Failed/.test(t.text)), all.targets);
      await page.evaluate(id => game.messages.get(id).delete(), aura.id); await settle(900);
      const orphans = await page.evaluate(ids => (cc.since(ids).save ?? []).length, before);
      check("deleting the card deletes its saves", orphans === 0, String(orphans));
      await page.evaluate(() => cc.heal());
    }
  }
  if ( !skip("chat-trigger", "crit cut-ins") ) {
    await luck(0, 0.5);
    await target("CC Abomination");
    const cut = await attack("CC Cleaver");
    check("Triggered: a crit still makes one whole card", (await card(cut.attack))?.tiles.length === 3 && cut.counts.damage === 1, cut.counts);
    await luck(0.5); await settle(6000);
  }

  phase = "alongside Argon, dice and animations";
  const third = present.filter(id => !ours.includes(id));
  await useModules([...ours, ...third]);
  await luck(0.5);
  await target("CC Abomination");
  if ( !skip("enhancedcombathud", "attacks from Argon's bar") ) {
    await page.evaluate(async () => {
      for ( const [k, v] of Object.entries({ styleOnboarding: true, hudStyle: "fantasy" }) ) await game.settings.set("enhancedcombathud", k, v).catch(() => {});
      for ( const d of document.querySelectorAll("dialog.ech-onboarding") ) foundry.applications.instances.get(d.id)?.close();
      cc.select("CC Abomination"); await ui.ARGON.bind(cc.tok("CC Abomination"));
      cc.target("CC Knight");
    });
    await settle(3000);
    // Argon draws its bar in its own time, and again when it's bound to a token.
    const findButton = () => {
      const buttons = (ui.ARGON.components?.main ?? []).flatMap(p => p._buttons ?? []);
      const flat = buttons.flatMap(b => [b, ...(b.panel?._buttons ?? [])]);
      return flat.find(b => (b.item?.name === "CC Cleaver" || b.activity?.item?.name === "CC Cleaver") && b.element?.isConnected);
    };
    await page.evaluate(`cc.argonButton = ${findButton}`);
    await page.waitForFunction(() => !!cc.argonButton(), null, { timeout: 15000 }).catch(() => {});
    ids = await page.evaluate(() => [...cc.ids()]);
    const clicked = await page.evaluate(() => {
      const b = cc.argonButton();
      b?.element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
      return !!b;
    });
    const asked = clicked && await page.waitForSelector(POPUP, { timeout: 8000 }).then(() => true, () => false);
    if ( asked ) {
      const bar = await finish(ids);
      await landed(bar.attack);
      const barCard = await card(bar.attack);
      check("Argon: an attack from the bar gives one card with damage", bar.counts.attack === 1 && bar.counts.damage === 1 && barCard?.tiles.length === 3, { counts: bar.counts, targets: barCard?.targets });
      await shot("15-argon");
    }
    else check("Argon: an attack from the bar opens the popup", false, `button found: ${clicked}`);
  }
  if ( !skip("dice-so-nice", "3D dice") ) {
    await target("CC Abomination");
    ids = await start("CC Cleaver");
    await page.click(`${POPUP} button[data-action="normal"]`);
    const early = [];
    for ( let i = 0; i < 8; i++ ) { await settle(250); early.push(await page.evaluate(ids => { const s = cc.since(ids), c = s.attack && cc.shown(s.attack[0]) ? cc.card(s.attack[0]) : null; const m = game.messages.get(s.damage?.[0]); return { tiles: c?.tiles.length ?? 0, flying: !!m?._dice3danimating }; }, ids)); }
    const s = await page.evaluate(ids => cc.since(ids), ids);
    const ms = await landed(s.attack[0]);
    const dsn = await page.evaluate(id => ({ card: cc.card(id), shown: cc.shown(id) }), s.attack[0]);
    check("Dice So Nice: the card gives no damage away while its dice are in the air", !early.some(e => e.flying && e.tiles), early);
    check("Dice So Nice: once they land, the card is complete", dsn.shown && dsn.card?.tiles.length === 3 && !dsn.card.waiting && await page.evaluate(s => !cc.shown(s.usage[0]) && !cc.shown(s.damage[0]), s), { ms, tiles: dsn.card?.tiles });
    await shot("16-dice");
    const thrown = await page.evaluate(async () => { const ids = [...cc.ids()]; await cc.activity("CC Fireball").use({}, { configure: false }, {}); return ids; });
    await page.waitForFunction(b => cc.since(b).damage, thrown, { timeout: 15000 });
    const flying = await page.evaluate(b => { const s = cc.since(b); return { tiles: cc.card(s.usage[0])?.tiles.length, air: !!game.messages.get(s.damage[0])._dice3danimating }; }, thrown);
    const { usage: [thrownId] } = await page.evaluate(b => cc.since(b), thrown);
    await landed(thrownId);
    check("and the same goes for a save's damage", !(flying.air && flying.tiles) && (await card(thrownId))?.tiles.length === 1, flying);
  }
  if ( !skip("autoanimations", "animations") ) {
    const twice = await page.evaluate(async () => {
      let n = 0;
      const id = Hooks.on("aa.preAnimationStart", () => { n++; });
      return { ready: !!window.AutomatedAnimations, id, n };
    });
    const aa = await attack("CC Cleaver");
    await landed(aa.attack);
    check("Automated Animations: the attack goes through with it on", twice.ready && aa.counts.attack === 1 && aa.counts.damage === 1 && (await card(aa.attack)) !== null, aa.counts);
  }

  phase = "clean up";
  await luck();
  await page.evaluate(() => ui.ARGON?.bind?.(null)).catch(() => {});
  await removeFixtures();
  check("no errors or warnings from the module", !errors.length, errors.join("\n"));
  if ( others.size ) console.log("other page errors (not from this module):", [...others].join(" | "));
  await page.evaluate(() => game.logOut?.()).catch(() => {});
} catch (e) {
  check("run finished", false, e.stack);
} finally {
  await browser?.close().catch(() => {});
}
const passed = results.filter(r => r.ok).length;
console.log(`\n${passed}/${results.length} checks passed`);
process.exitCode = passed === results.length ? 0 : 1;
