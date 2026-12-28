---
category: Running combat
audience: GM and players
---

# Combat Cards

Shows every attack, saving throw, damage and healing roll on the same tidy chat card, and rolls the damage for you straight away.

## What it's for

An attack used to take three stops: click the weapon or spell, roll to hit in the popup, then find the small damage button in the chat and roll again. The result was three separate boxes in the chat, and a save spell left even more. Now you click once, and the roll, the damage by type and what it does to each target land on one card. The card looks the same whatever you rolled.

## When to use it

It works on everything that rolls damage or healing, or asks for a saving throw: attacks, spells and monster features from a character sheet, from Argon's combat bar or from a Monster Prompts whisper, and damage you click in a description. There's nothing to set up.

## How it plays at the table

### Attacking

1. Target the creatures you're attacking.
2. Click the attack.
3. In the popup, add any modifiers and choose Normal, Advantage or Disadvantage.

The damage rolls straight after the attack. A critical hit rolls critical damage.

The popup has a **Damage** section at the bottom:

- **Damage bonus:** extra damage for this attack, such as `1d6`. To give it a type of its own, put the type in square brackets, such as `3d6[fire]`.
- **Damage type:** only there when the attack lets you choose, as Chromatic Orb does.

### Asking for a saving throw

1. Target the creatures that have to save.
2. Use the spell or feature.

The card shows the DC, what a success does to the damage, and the damage itself, already rolled. You only get a popup for the damage when there's a damage type to choose.

Each target has a **Save** button that rolls its save, with the usual popup for advantage and modifiers. Players can click it for their own character. **Roll all** at the top rolls every save that's left, without a popup for each. That includes any targeted player characters, so let players click theirs first if you want them to roll. If you had no target, select tokens and click **Roll save**.

Once a creature has saved, its line says **Saved** or **Failed** with its total, and its **Apply** button changes to what it really takes: everything, half or nothing. When a creature with Legendary Resistance fails, a **Resist** button spends one and turns the failure into a success, shown as **Resisted**.

Auras, curses and death bursts from the Icecrown Citadel Automation module work the same way when they need a save. Those cards are only for the GM, and so are the saves rolled from them. When a player rolls their own save from their sheet instead, press **Apply** if they fail, and **½** if they succeed and the ability still does half.

### Healing

A healing spell or feature shows the healing in green, with a **Heal** button for each target. If it only works on the one using it, such as Second Wind, that creature is already on the card.

### Reading the card

- **Top:** the name of what was used and who used it.
- **To hit:** for an attack, the total in large numbers, with the d20 and the bonus beside it. Critical hits are gold and critical misses are red.
- **DC:** for a saving throw, the number to reach and the ability.
- **Damage:** a coloured tile for each damage type with its icon, its amount and the dice behind it. With more than one type there's a total underneath. When it hurts nobody, because the attack missed or everyone saved, the tiles are faded.
- **Targets:** a line for each creature you targeted, saying how it went and which of the damage types it resists, is immune to or is vulnerable to.

Click the name or the arrow beside it to open the description and the original buttons, for example to roll the damage again.

### Applying the damage

Each target has its own buttons:

- **Apply** takes the damage off that creature. The number on the button already allows for its save, resistances and immunities.
- **½** applies half. After a successful save it's **Full** instead, and it isn't there when a success means no damage at all.
- **Undo** appears afterwards and gives the hit points back.
- **The small arrow** opens the game's own damage panel, for anything else, such as double damage or ignoring a resistance.

If you had no target, select one or more tokens and click **Apply to selected**. Damage that a macro posts as a plain roll has the look but no Apply button of its own: right-click it for Foundry's usual way to apply it.

When an attack or spell also puts an effect on its target, the card has an **Add effect** button that puts it on the creatures that were hit or that failed their save.

### Rolling the damage again on a later turn

Some spells, such as Spirit Guardians, deal their damage again every round. Open the original card and click its **Damage** button. If it's more than a couple of minutes since the last roll, the new damage gets its own card at the bottom of the chat, so nobody has to scroll up for it. It's for whoever you have targeted by then, and it has its own Save buttons, because creatures save again each time.

### What players see

Players see the same card for every roll they could see before. Whether they're told hit, miss and Armor Class still follows the game's own **Attack Result Visibility** setting, which hides all three unless you change it. The DC and whether a save succeeded follow its **Challenge Visibility** setting. Whether players can apply damage and effects themselves also follows the game's settings.

A private roll stays private, and so does its damage.

### Deleting a card

Deleting a card deletes everything on it, saves and damage included. It doesn't give back hit points, so click **Undo** first if you need to.

## Settings

| Setting | Who | Default | What it does |
| --- | --- | --- | --- |
| Roll damage straight away | GM, for everyone | On | Rolls the damage as soon as an attack is rolled or something that asks for a save is used. When off, the card has a **Roll damage** button instead. |
| One card for every attack, save, damage or healing roll | Each person | On | Shows everything on these cards. When off, you see the game's own separate boxes on your screen. |
