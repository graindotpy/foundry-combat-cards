# Combat Cards: design

## Why

Adam (2026-12-28): after confirming the attack popup you must find a tiny Damage button on the card above the attack
roll, and the chat boxes "are quite messy, and unpleasant to use". The damage "should then automatically be rolled
regardless of whether we hit or miss, and the breakdown of what damage types are in play should be obvious".
It has to work with the other Grainserver modules, so it is our own module.

## What it does

1. Attack from the sheet, a macro or Argon. dnd5e's popup is unchanged, plus a small Damage section: a bonus, and the
   damage type when the attack offers a choice.
2. The damage rolls by itself on a hit or a miss, as critical damage on a critical hit, with the same roll mode.
3. The usage, attack and damage messages show as one card (look chosen by Adam: "Compact rows"): the attack total, one
   coloured tile per damage type with its dice, and a row per target with Hit or Miss and buttons for that target's
   damage after resistances. The spell description and dnd5e's other buttons are behind the arrow at the top.

## Approaches

- **Redraw dnd5e's own three messages as one card (chosen).** The messages, rolls and hooks stay dnd5e's, so Minions,
  ICC Automation, Monster Prompts, Triggered, Automated Animations and Dice So Nice keep working. Turning the module
  off gives the old cards back, also for old messages.
- Post one message of our own instead. Simpler to draw, but everything that reads dnd5e's attack and damage messages
  would need changing.
- Replace the roll pipeline (Midi-QOL, RSReforged). Does more than was asked and clashes with the other modules.

## Rules

- The attack message is the card. A damage message belongs to the attack in its flag, otherwise to the latest attack of
  the same use before it. The newest damage is shown. The usage and damage messages are hidden, never deleted, as long
  as their card is on screen.
- A message whose content the viewer can't see (private rolls) keeps dnd5e's own card, and what players see about AC
  and hits follows dnd5e's settings.
- Applying goes through dnd5e's `applyDamage` with the damage message as origin. What was applied is stored on the
  damage message so everyone sees it, and can be undone.
- Deleting the card deletes its damage, and the usage when no other attack came from it.

## Not in the first version

Save spells and healing (added in 0.2, see `2026-12-28-every-damage-roll-design.md`), and applying damage without a click.
