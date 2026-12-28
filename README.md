# [Grainserver] Combat Cards

A Foundry VTT v14 module for dnd5e that draws attacks, saving throws, damage and healing as one kind of chat card, and
rolls the damage straight after an attack or with a save. The GM-facing guide is [GUIDE.md](GUIDE.md).

## Install

Manifest URL:

```
https://github.com/graindotpy/foundry-combat-cards/releases/latest/download/module.json
```

Foundry v14 only (verified 14.371), dnd5e 6.1 or later (verified 6.1.2).

## How it works

dnd5e's own rolls and messages stay as they are. Nothing in dnd5e is replaced or patched.

- **Automatic damage** (`scripts/auto-damage.mjs`): on `dnd5e.postRollAttack` the client that rolled the attack calls the
  activity's own `rollDamage` without its popup. The damage message carries the same `system.origin` and targets as the
  attack, so modules that read dnd5e's messages see an ordinary use, attack and damage. The Damage section in the attack
  popup is added on `renderAttackRollConfigurationDialog`; its bonus goes in on `dnd5e.postBuildDamageRollConfig` and its
  type on `dnd5e.preRollDamageV2`.
  For a save activity the client that used it does the same on `dnd5e.postUseActivity`. dnd5e already does so itself for
  damage and heal activities.
- **The card** (`scripts/card.mjs`, `scripts/rows.mjs`): on `dnd5e.renderChatMessage` one message is drawn as the card and
  the others that belong to it get the class `gscc-hidden`. `scripts/links.mjs` decides which:
  - an attack: the attack message, hiding its usage and damage. The usage is drawn again inside the card's details, so
    whatever other modules add to it still works;
  - a save, damage or healing feature: the usage message, hiding its saves and damage. Its own contents are the details;
  - any other damage or healing message, and plain messages whose rolls are all dnd5e `DamageRoll`s and that have no
    content of their own: the message itself.
- **Saves** (`scripts/saves.mjs`): `Actor5e#rollSavingThrow` with the usage as `system.origin`, as dnd5e's own button does. Damage
  from another module can ask for saves by itself (see below).
- **Applying** (`scripts/applied.mjs`): through dnd5e's `Actor5e#applyDamage`. What each creature lost is kept in
  `flags.grainserver-combat-cards.applied` on the damage or healing message for Undo. Damage applied with dnd5e's own tray counts
  too.
- Private rolls that the viewer can't read keep dnd5e's own card.
- `flags.grainserver-combat-cards.attack` on a damage message is the id of the attack it was rolled for.
- `scripts/rules.mjs` holds the decisions and touches no Foundry globals.

### From other modules and macros

Damage posted as a dnd5e `damage` (or `healing`) message gets the card with nothing more to do. Give it `system.targets` for
the target lines and `system.onSave` for what a save does. To name the card, set
`flags.grainserver-combat-cards.card` to `{ name, img }`; the message's flavor is then shown as text under the name.
If the flavor starts with that name in bold (`<strong>Name</strong>: …`), for when the card isn't drawn, the card leaves it out.
For a saving throw, add `save: { ability: "con", dc: 17 }` to that flag, on a message without `system.origin`: the card then
has the DC and a Save button per target. Everyone who can read the message may roll for their own creatures. Saves against a
whispered message go to the GM only. They're ordinary dnd5e saves with the damage message as their `system.origin`.

The designs are in `docs/superpowers/specs/`.

## Development

- `npm test` runs the unit tests.
- `node tests/live/run-live.mjs [instance]` runs the live test on a private Foundry v14 instance with FoundryKeeper's
  `fk-live` tool (Adam-PC, with `FK_LIVE_HOME` set to the `live-test-v14` folder). It also runs alongside Minions,
  Triggered, Monster Prompts, Mass Roller and ICC Automation (from their checkouts there) and Argon, Dice So Nice and Automated Animations (from
  unzipped copies in `combat-cards-modules`), and says which of them it skipped. Screenshots go to `combat-cards-shots`.

## Releases

Every merge to `main` publishes a GitHub release (`.github/workflows/release.yml`): version = MAJOR.MINOR from
`module.json` plus the workflow run number, and the zip + `module.json` are attached so the manifest URL above
always points at the latest build.
