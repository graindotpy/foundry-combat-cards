import test from "node:test";
import assert from "node:assert/strict";
import { attackOf, damagesOf, damagesOnUsage, turnsOf, savesByTurn, deletedWith, AGAIN, splitAttack, outcome, missedAll, saveState, saveMultiplier, saveFromFlag,
  takesEffect, tidyFormula, traitsApplied, entryKey, hpLost,
  addApplied, undoHp } from "../scripts/rules.mjs";

const A1 = { id: "a1", origin: "u", time: 10 }, A2 = { id: "a2", origin: "u", time: 20 };

test("damage rolled for an attack belongs to it, whatever came later", () => {
  assert.equal(attackOf({ id: "d", origin: "u", time: 30, attack: "a1" }, [A1, A2]), "a1");
});
test("damage of a deleted attack belongs to no other", () => {
  assert.equal(attackOf({ id: "d", origin: "u", time: 30, attack: "gone" }, [A1, A2]), null);
});
test("damage from dnd5e's button belongs to the latest attack before it", () => {
  assert.equal(attackOf({ id: "d", origin: "u", time: 30 }, [A2, A1]), "a2");
  assert.equal(attackOf({ id: "d", origin: "u", time: 15 }, [A2, A1]), "a1");
  assert.equal(attackOf({ id: "d", origin: "u", time: 20 }, [A1, A2]), "a2");
  assert.equal(attackOf({ id: "d", origin: "u", time: 5 }, [A1, A2]), null);
  assert.equal(attackOf({ id: "d", origin: "other", time: 30 }, [A1, A2]), null);
  assert.equal(attackOf({ id: "d", origin: null, time: 30 }, [{ id: "a", origin: null, time: 1 }]), null);
});
test("an attack's damage comes oldest first", () => {
  const damages = [{ id: "d2", origin: "u", time: 40 }, { id: "d1", origin: "u", time: 30, attack: "a2" }, { id: "d0", origin: "u", time: 12 }];
  assert.deepEqual(damagesOf("a2", damages, [A1, A2]).map(d => d.id), ["d1", "d2"]);
  assert.deepEqual(damagesOf("a1", damages, [A1, A2]).map(d => d.id), ["d0"]);
});
test("deleting a card takes its damage, and the usage with the last one", () => {
  const d1 = { id: "d1", origin: "u", time: 11, attack: "a1" }, d2 = { id: "d2", origin: "u", time: 21, attack: "a2" };
  assert.deepEqual(deletedWith(A1, { attacks: [A2], damages: [d1, d2], others: [] }), ["d1"]);
  assert.deepEqual(deletedWith(A2, { attacks: [], damages: [d2], others: [] }), ["d2", "u"]);
  assert.deepEqual(deletedWith(A2, { attacks: [], damages: [d2], others: [{ id: "s", origin: "u", time: 9 }] }), ["d2"]);
  assert.deepEqual(deletedWith(A2, { attacks: [], damages: [d1, d2], others: [] }), ["d2"]);
  assert.deepEqual(deletedWith({ id: "a", origin: null, time: 1 }, { attacks: [], damages: [], others: [] }), []);
});

test("an attack total splits into die, other dice and bonus", () => {
  assert.deepEqual(splitAttack({ total: 23, d20: [{ result: 10, active: true }], dice: [] }), { kept: 10, dropped: [], dice: [], bonus: 13 });
  assert.deepEqual(splitAttack({ total: 27, d20: [{ result: 4, active: false }, { result: 15, active: true }], dice: [{ total: 3, formula: "1d4" }] }),
    { kept: 15, dropped: [4], dice: [{ total: 3, formula: "1d4" }], bonus: 9 });
  assert.equal(splitAttack({ total: 5, d20: [{ result: 9, active: true }], dice: [{ total: -4, formula: "1d4" }] }).bonus, 0);
  assert.equal(splitAttack({ total: 12, d20: [{ result: 9, active: true }], dice: null }).bonus, 3);
});
test("the outcome is only told to those who may know", () => {
  const roll = { isMiss: false, isCritical: false, isFumble: false, showResult: true };
  assert.equal(outcome(roll), "hit");
  assert.equal(outcome({ ...roll, isCritical: true }), "critical");
  assert.equal(outcome({ ...roll, isMiss: true }), "miss");
  assert.equal(outcome({ ...roll, isMiss: true, isFumble: true }), "fumble");
  assert.equal(outcome({ ...roll, isMiss: true, isCritical: true }), "miss");
  assert.equal(outcome({ ...roll, showResult: false }), null);
});
test("damage fades only when everyone was missed", () => {
  assert.equal(missedAll(["miss", "fumble"]), true);
  assert.equal(missedAll(["miss", "hit"]), false);
  assert.equal(missedAll([null]), false);
  assert.equal(missedAll([]), false);
});
test("formulas read like a person wrote them", () => {
  assert.equal(tidyFormula("+ 4d6"), "4d6");
  assert.equal(tidyFormula("+ 2d6[slashing] + 4 + 1"), "2d6 + 5");
  assert.equal(tidyFormula("2d6 + 4 - 6"), "2d6 - 2");
  assert.equal(tidyFormula("2d6 + 1d8 - 1d4"), "2d6 + 1d8 - 1d4");
  assert.equal(tidyFormula("5 + 2"), "7");
  assert.equal(tidyFormula("+ (2d6 + 3) * 2"), "(2d6 + 3) * 2");
  assert.equal(tidyFormula("2d6r<3 + 2"), "2d6r<3 + 2");
  assert.equal(tidyFormula(null), "");
});
test("what a target resists is read from dnd5e's result", () => {
  assert.deepEqual(traitsApplied([
    { type: "poison", active: { type: { immunity: true } } }, { type: "fire", active: { all: { resistance: true } } },
    { type: "slashing", active: { special: { silver: { resistance: true } } } }, { type: "cold", active: { type: { vulnerability: true }, multiplier: 2 } },
    { type: "cold", active: { type: { vulnerability: true } } }, { type: "acid", active: { type: { modification: true } } }, { type: "force" }
  ]), { immunity: ["poison"], resistance: ["fire", "slashing"], vulnerability: ["cold"] });
  assert.deepEqual(traitsApplied(null), { immunity: [], resistance: [], vulnerability: [] });
});

test("applied damage adds up and undoes", () => {
  assert.equal(entryKey("Scene.a.Token.b.Actor.c"), "Scene-a-Token-b-Actor-c");
  const lost = hpLost({ value: 30, temp: 5, tempmax: 0 }, { value: 21, temp: 0, tempmax: 0 });
  assert.deepEqual(lost, { value: 9, temp: 5, tempmax: 0 });
  const first = addApplied(null, { uuid: "x", name: "X", amount: 14, lost });
  assert.deepEqual(first, { uuid: "x", name: "X", amount: 14, lost });
  const second = addApplied(first, { uuid: "x", name: "X", amount: 7, lost: { value: 7, temp: 0, tempmax: 0 } });
  assert.deepEqual([second.amount, second.lost.value, second.lost.temp], [21, 16, 5]);
  assert.deepEqual(undoHp({ value: 14, temp: 0, tempmax: 0, max: 40 }, second.lost), { value: 30, temp: 5, tempmax: 0 });
});
test("undoing never goes past the maximum or below zero", () => {
  assert.equal(undoHp({ value: 38, temp: 0, tempmax: 0, max: 40 }, { value: 9, temp: 0, tempmax: 0 }).value, 40);
  assert.equal(undoHp({ value: 3, temp: 0, tempmax: 0, max: 40 }, { value: -9, temp: 0, tempmax: 0 }).value, 0);
  assert.deepEqual(undoHp({ value: 30, temp: 0, tempmax: -10, max: 30 }, { value: 10, temp: 0, tempmax: 10 }), { value: 40, temp: 0, tempmax: 0 });
});

test("damage from a link in an attack's description isn't the attack's", () => {
  const attack = { ...A1, activity: "bite" };
  assert.equal(attackOf({ id: "d", origin: "u", time: 30, activity: "bite" }, [attack]), "a1");
  assert.equal(attackOf({ id: "d", origin: "u", time: 30, activity: null }, [attack]), null);
  assert.equal(attackOf({ id: "d", origin: "u", time: 30, activity: null, attack: "a1" }, [attack]), "a1");
});
test("a feature's card takes its first damage however late, and rolls soon after it", () => {
  const usage = { id: "u", origin: null, time: 0, activity: "aura" };
  const d = (id, time, more) => ({ id, origin: "u", time, activity: "aura", ...more });
  const first = 10 * AGAIN;
  assert.deepEqual(damagesOnUsage(usage, [d("d2", first + 5000), d("d1", first)]).map(x => x.id), ["d1", "d2"]);
  assert.deepEqual(damagesOnUsage(usage, [d("d1", first), d("d2", first + AGAIN + 1), d("d3", first + AGAIN + 2)]).map(x => x.id), ["d1"]);
  assert.deepEqual(damagesOnUsage(usage, [d("other", 5, { origin: "v" }), d("link", 6, { activity: null })]), []);
});
test("a save counts for the damage of its own turn", () => {
  const T1 = 10 * AGAIN, T2 = 20 * AGAIN;
  const d = (id, time) => ({ id, origin: "u", time, activity: "aura" });
  const usage = { id: "u", origin: null, time: 0, activity: "aura" };
  const turns = turnsOf(usage, [d("d3", T2 + 5), d("d1", T1), d("d2", T2)]);
  assert.deepEqual(turns.map(t => t.map(x => x.id)), [["d1"], ["d2", "d3"]]);
  assert.deepEqual(turnsOf(usage, []), [[]]);
  const s = (id, time, who = "a", turn) => ({ id, time, who, turn });
  const by = (...saves) => savesByTurn("u", turns, saves);
  assert.deepEqual(by(s("s2", T2 + 9), s("s1", T1 + 9)), [["s1"], ["s2"]]);
  assert.deepEqual(by(s("slow", T2 - 5)), [["slow"], []], "a first save, however late, is for the damage it follows");
  assert.deepEqual(by(s("s1", T1 + 9), s("again", T2 - 5), s("other", T2 - 4, "b")), [["s1", "other"], ["again"]]);
  assert.deepEqual(by(s("s1", T1 + 9), s("reroll", T1 + 20)), [["s1", "reroll"], []]);
  assert.deepEqual(by(s("marked", T2 + 9, "a", "u"), s("late", T2 + 9, "b", "d2")), [["marked"], ["late"]]);
  assert.deepEqual(by(s("orphan", T2 + 9, "a", "deleted")), [[], []]);
  assert.deepEqual(savesByTurn("u", [[]], [s("early", 1)]), [["early"]]);
});
test("a save says how it went, to those who may know", () => {
  const save = { total: 12, target: 15, resisted: false, showResult: true };
  assert.equal(saveState(save), "failed");
  assert.equal(saveState({ ...save, total: 15 }), "saved");
  assert.equal(saveState({ ...save, resisted: true }), "saved");
  assert.equal(saveState({ ...save, showResult: false }), "rolled");
  assert.equal(saveState({ ...save, target: undefined }), "rolled");
  assert.equal(saveState({ ...save, total: undefined }), null);
});
test("another module's damage can ask for a save", () => {
  const abilities = ["str", "con"];
  assert.deepEqual(saveFromFlag({ name: "Stench", save: { ability: "con", dc: 17 } }, abilities), { ability: "con", dc: 17 });
  assert.deepEqual(saveFromFlag({ save: { ability: "con", dc: "17" } }, abilities), { ability: "con", dc: 17 });
  assert.deepEqual(saveFromFlag({ save: { ability: "con" } }, abilities), { ability: "con", dc: null });
  assert.equal(saveFromFlag({ save: { ability: "luck", dc: 17 } }, abilities), null);
  assert.equal(saveFromFlag({ name: "Shroud" }, abilities), null);
  assert.equal(saveFromFlag(undefined, abilities), null);
});
test("a successful save takes half, none or all of the damage", () => {
  assert.equal(saveMultiplier("half", true), 0.5);
  assert.equal(saveMultiplier("none", true), 0);
  assert.equal(saveMultiplier("full", true), 1);
  assert.equal(saveMultiplier(null, true), 1);
  assert.equal(saveMultiplier("half", false), 1);
  assert.equal(saveMultiplier("none", undefined), 1);
});
test("effects go on those hit or who failed, and on everyone while nothing is known", () => {
  assert.deepEqual(takesEffect(["hit", "miss", "critical", "fumble"]), [true, false, true, false]);
  assert.deepEqual(takesEffect([null, null]), [true, true]);
  assert.deepEqual(takesEffect(["failed", "saved", null]), [true, false, false]);
  assert.deepEqual(takesEffect(["failed", "saved", null], true), [true, true, true]);
  assert.deepEqual(takesEffect(["saved"]), [false]);
});
