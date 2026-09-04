# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A FoundryVTT **module** (not a system) that adds the Manna currency from *The Long Rim* to the `lancer` game system: shared, world-level manna pools that pilots draw from to buy advancement.

The entire repo is 6 tracked files (~1200 lines): `module.json`, `scripts/main.mjs`, `scripts/manna-costs.mjs`, `templates/manna-app.hbs`, `styles/manna.css`, `lang/en.json`.

## Build / test / lint

There is **no build step and no toolchain** — no `package.json`, bundler, TypeScript, linter, test runner, or CI. This is verified, not assumed: `module.json` points `esmodules` directly at `scripts/main.mjs`, and the browser loads the raw ES module. Do not add a build step to make an edit work; edit the source files in place.

Testing is manual, inside Foundry:

1. Place (or symlink) this directory into Foundry's data dir as `Data/modules/Lancer-Manna-Foundry-Module-main` — **the folder name must match the module id exactly** (see below).
2. Open a world running the `lancer` system (>= 2.0.0) on Foundry v11–v12 and enable the module.
3. Open the UI: the Scene Controls **Notes** (journal) group gains a coin icon, or run `game.modules.get("Lancer-Manna-Foundry-Module-main").api.openMannaApp()` in the console.
4. After editing any file, **F5 / reload the Foundry client**. There is no HMR. Handlebars templates are cached, so a hard reload is safest after `.hbs` edits.
5. Anything touching `savePools` must be tested with **two clients** (GM + a player in a second browser or private window). The player path goes over a socket and cannot be exercised from a GM session.

Releases are "push to `main`": `module.json`'s `manifest`/`download` URLs point at the `main` branch, so bump `version` in `module.json` in the same commit as a user-facing change.

## The `-main` suffix in the module id

The module id is `Lancer-Manna-Foundry-Module-main` — the `-main` is an artifact of installing from the GitHub branch zip, and it is **load-bearing**. It appears in four places that must stay in sync:

- `module.json` → `id`
- `scripts/main.mjs` → `const MODULE_ID`
- the hardcoded template path in `MannaPoolApp.defaultOptions` (`"modules/Lancer-Manna-Foundry-Module-main/templates/manna-app.hbs"` — this string does *not* use `MODULE_ID`)
- the socket channel name `module.${MODULE_ID}` and the settings namespace

Renaming the module (or installing into a differently-named folder) 404s the template and orphans every saved pool.

## Where state lives

**There are no Actor or Item flags and no custom documents.** All state is one world-scoped setting:

```
game.settings.get(MODULE_ID, "mannaPools")  // Array, config: false, default []
```

Each pool is a plain object:

```js
{ id, name, balance, owner: actorId, members: [actorId],
  history: [{ id, type: "earn"|"spend", amount, reason, timestamp, by: userName }],
  createdAt }
```

`owner` / `members` are **Actor ids** of `type === "pilot"` (the Lancer system's pilot actor). Nothing cleans these up when an actor is deleted — lookups fall back to `"Unknown"`. `history` is `unshift`ed (newest first) and unbounded.

Every mutation (`addManna`, `spendManna`, `addMember`, `deletePool`, …) does a full read-modify-write of the whole array, so concurrent edits are last-write-wins with no merge.

## The GM save proxy (the one genuinely tricky flow)

World-scoped settings can only be written by a GM client, but players need to add/spend manna. `savePools()` in `scripts/main.mjs` branches on `game.user.isGM`:

- **GM:** writes the setting directly, then emits `{ type: "poolsUpdated" }` so other clients re-render.
- **Player:** emits `{ type: "saveRequest", requestId, pools }` (the *entire* pools array) on `module.<MODULE_ID>` and returns a Promise that resolves on a matching `{ type: "saveAck", requestId }`, rejecting after a 5s timeout.

The receiving side is the socket listener registered in the `ready` hook: a GM performs the actual `game.settings.set`, emits the `saveAck`, then emits `poolsUpdated`; every client re-renders the app on `poolsUpdated`. Foundry sockets do not echo to the sender, which is why the GM branch both writes and emits.

Consequences to keep in mind when changing this:

- The GM applies whatever array a player sends, **unvalidated** — the trust model is "any player can rewrite all pools." Server-side-ish checks would have to live in the GM's `saveRequest` handler.
- With multiple GMs connected, every GM handles the same `saveRequest` (duplicate writes and acks).
- Known landmine: the timeout path calls `game.socket.off()` with only the channel name and **without** the handler argument, which tears down *all* listeners on that channel for that client — including the `ready` one. A timed-out player stops receiving updates until reload. Fix by passing the handler.

## UI layer

One class, `MannaPoolApp` in `scripts/main.mjs`, extending the **legacy v1 `Application`** (not `ApplicationV2`), held as a module-level singleton (`let mannaApp`). There is no sheet class, no Actor/Item sheet registration, and no sheet hierarchy to speak of.

- `getData()` enriches pools with `ownerName` / `memberNames` / `isOwner` and passes `actors` (all pilots) plus `isGM`.
- `activateListeners()` binds click handlers by class name; every button carries `data-pool-id` (and `data-actor-id` for member removal). Adding a button means adding both the class in the `.hbs` and a `html.find(...)` line.
- All dialogs are **inline HTML strings** passed to `Dialog` / `Dialog.confirm` — there are no dialog templates. Handlers re-render with `this.render(false)` after mutating.
- The app is opened from a Scene Controls button injected in `getSceneControlButtons` into the control whose `name === "notes"`. This uses the **v11/v12 array shape** of `controls`; Foundry v13 changed it to a keyed record (and deprecates `Application` v1), so raising `compatibility.verified` past 12 means rewriting both this hook and the app base class.

## Templates and Handlebars

`templates/manna-app.hbs` is the only template. It is fetched lazily by Foundry from the `template` option — there is **no `loadTemplates()` call, no partials, and no `Handlebars.registerHelper`** anywhere in the module. The template relies on Foundry core comparison helpers (`eq`, `lt`). If you introduce a partial or a custom helper you must add the registration yourself, in the `init` hook.

Note the template currently iterates raw `this.members` (actor ids) and does `lookup @root.actors @index`, which indexes the pilot list by member position rather than by id — member names render wrong even though `getData()` already computed a correct `memberNames`. Rendering from `memberNames` (zipped with ids) is the intended fix.

## Localization

`lang/en.json` defines a `MANNA.*` tree (`Pool.*`, `Actions.*`, `Notifications.*`, the latter using `{amount}` placeholders for `game.i18n.format`), but **nothing in the code uses it** — every visible string in `main.mjs` and the `.hbs` is hardcoded English. When adding strings, either follow the existing hardcoded style or convert a whole surface to `game.i18n.localize`/`format` and keep `en.json` in sync; don't leave half-localized keys that no longer match.

## Cost rules

`scripts/manna-costs.mjs` is pure data + two helpers, holding both advancement systems from The Long Rim:

- `BASIC_COSTS` — 1000 manna = one full License Level.
- `ALTERNATE_COSTS` — granular point-buy: License Rank 500, Talent Rank 300, Training 200, each capped at 12 purchases.
- `MISSION_REWARDS`, `SPEND_PRESETS`, `calculateLL(totalSpent)`, `canPurchase(type, count)`.

**Costs are duplicated as literals in `manna-app.hbs`** (the `{{#if (lt this.balance 1000)}}disabled{{/if}}` guards and the button labels). Changing a price means editing both files.

`MANNA_SYSTEMS`, `MISSION_REWARDS`, `SPEND_PRESETS`, `calculateLL`, and `canPurchase` are exported and exposed on the API but currently unused by the UI: purchases only deduct manna and log history, they do not track per-type purchase counts, so the 12-purchase caps and LL derivation are not enforced anywhere yet.

## Public API

`init` attaches an api object to the module for macros, other modules, and console testing:

```js
game.modules.get("Lancer-Manna-Foundry-Module-main").api
// openMannaApp, getPools, getPool, getPoolsForActor, createPool,
// addManna, spendManna, addMember, removeMember, deletePool, costs { ... }
```

Treat this as the module's stable surface — it is the easiest way to drive the module while testing.

## Permissions in the UI

Only **Delete Pool** is gated (`{{#if @root.isGM}}` in the template). Create, add/spend, member changes and purchases are available to any player and go through the GM save proxy. `getData()`'s `isOwner` flag is computed but never used — wire it up rather than adding a parallel check if you need per-pool ownership gating.
