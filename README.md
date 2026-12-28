# [Grainserver] Combat Cards

A Foundry VTT v14 module for dnd5e that rolls an attack's damage straight after the attack and draws the attack, its
damage and its targets as one chat card. The GM-facing guide is [GUIDE.md](GUIDE.md).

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
- **The card** (`scripts/card.mjs`): on `dnd5e.renderChatMessage` the attack message is drawn as the card. Its usage and
  damage messages get the class `gscc-hidden`, and the usage message is drawn again inside the card's details, so
  whatever other modules add to it still works. `scripts/links.mjs` decides which messages belong together.
- **Applying** (`scripts/applied.mjs`): through dnd5e's `Actor5e#applyDamage`. What each creature lost is kept in
  `flags.grainserver-combat-cards.applied` on the damage message for Undo. Damage applied with dnd5e's own tray counts
  too.
- Private rolls that the viewer can't read keep dnd5e's own card.
- `flags.grainserver-combat-cards.attack` on a damage message is the id of the attack it was rolled for.
- `scripts/rules.mjs` holds the decisions and touches no Foundry globals.

The design is in `docs/superpowers/specs/`.

## Development

- `npm test` runs the unit tests.
- `node tests/live/run-live.mjs [instance]` runs the live test on a private Foundry v14 instance with FoundryKeeper's
  `fk-live` tool (Adam-PC, with `FK_LIVE_HOME` set to the `live-test-v14` folder). It also runs alongside Minions,
  Triggered and Monster Prompts (from their checkouts there) and Argon, Dice So Nice and Automated Animations (from
  unzipped copies in `combat-cards-modules`), and says which of them it skipped. Screenshots go to `combat-cards-shots`.

## Releases

Every merge to `main` publishes a GitHub release (`.github/workflows/release.yml`): version = MAJOR.MINOR from
`module.json` plus the workflow run number, and the zip + `module.json` are attached so the manifest URL above
always points at the latest build.
