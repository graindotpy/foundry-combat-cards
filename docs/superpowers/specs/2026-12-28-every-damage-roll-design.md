# The same card for every damage roll: design

## Why

Adam (2026-12-28), with a screenshot of a monster's save feature used from Monster Prompts: "could you apply this to save
damage rolls as well? It should create one consistently look throughout foundry - so any time we're rolling damage, we
should be using those cards".

## What it does

1. Using something that asks for a save posts one card: the DC, the damage by type, and a line per target with its Save
   button, the result, and Apply for what it takes. The damage rolls by itself, as it does with an attack.
2. After a save, Apply takes the share dnd5e says: all on a failure, half, none or all on a success. Legendary Resistance
   has a button on the line of a creature that failed.
3. Features that only deal damage or heal, damage from a link in a description, fall damage and damage rolled by a macro
   or by Mass Roller get the same card, as far as each has targets, a save or a description.
4. Saves without damage (Hold Person) get the card too, because they are the same feature with the damage left out.

## Approaches

- **Draw one of dnd5e's own messages as the card, whichever there is (chosen).** An attack is still drawn on the attack
  message. A save, damage or healing feature is drawn on its usage message, which is there first and which the saves and
  the damage both point to. Damage with neither is drawn on itself.
- Draw everything on the damage message. Then nothing shows until the damage is rolled, and a save without damage has no
  card.
- Only restyle dnd5e's cards with CSS. That leaves the separate boxes and the multiplier tray Adam finds messy.

## Rules

- A damage message goes on its attack's card, else on the card of the feature it came from, else it's a card itself. It
  has to come from the same activity: a `[[/damage]]` link in an attack's description is not that attack's damage.
- The first damage goes on a feature's card however late. Another roll more than two minutes after the last one is taken
  for a new use (Spirit Guardians on a later turn) and gets its own card at the bottom of the chat, for the creatures
  targeted then.
- Each turn's damage has its own saves. A save rolled from a card is marked with its turn. For one rolled with dnd5e's
  button it's the latest damage before it, except that a creature's second save within two minutes before the next damage
  was for that damage.
- Saves are dnd5e's own, linked to the usage by `system.origin`, so its effects tray, its damage tray and Minions read
  them too. The latest save of each creature counts.
- "Roll all" skips the popup for each target; one creature's Save button shows it.
- Whether players see the DC and the result follows dnd5e's setting for that.
- Damage with a type to choose opens dnd5e's popup, because a save has no popup of its own to ask in.
- Used from a button in the chat, dnd5e takes the message around that button for the origin of what it rolls next. The
  click is replaced by the keys that were held, so the rolls point to their usage.

## Not included

Applying damage or rolling monsters' saves without a click.
