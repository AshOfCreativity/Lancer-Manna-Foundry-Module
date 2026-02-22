/**
 * LANCER Manna - Main Entry Point
 *
 * Manna pool system from The Long Rim
 */

import {
  MANNA_SYSTEMS,
  BASIC_COSTS,
  ALTERNATE_COSTS,
  MISSION_REWARDS,
  SPEND_PRESETS,
  calculateLL,
  canPurchase
} from './manna-costs.mjs';

const MODULE_ID = "Lancer-Manna-Foundry-Module-main";

const SETTINGS = {
  pools: "mannaPools"
};

/**
 * Register module settings
 */
function registerSettings() {
  game.settings.register(MODULE_ID, SETTINGS.pools, {
    name: "Manna Pools",
    hint: "All manna pools in this world",
    scope: "world",
    config: false,
    type: Array,
    default: []
  });
}

/**
 * Get all manna pools
 */
export function getPools() {
  return game.settings.get(MODULE_ID, SETTINGS.pools) || [];
}

/**
 * Save all pools.
 * World-scoped settings can only be written by GM clients.
 * If the current user is not a GM, proxy the save through the GM via socket.
 */
async function savePools(pools) {
  if (game.user.isGM) {
    await game.settings.set(MODULE_ID, SETTINGS.pools, pools);
    game.socket.emit(`module.${MODULE_ID}`, { type: "poolsUpdated" });
  } else {
    // Send save request to the GM client
    return new Promise((resolve, reject) => {
      const requestId = foundry.utils.randomID();
      const timeout = setTimeout(() => {
        game.socket.off(`module.${MODULE_ID}`);
        reject(new Error("GM did not respond to save request"));
      }, 5000);

      // Listen for the GM's acknowledgement
      const handler = (data) => {
        if (data.type === "saveAck" && data.requestId === requestId) {
          clearTimeout(timeout);
          game.socket.off(`module.${MODULE_ID}`, handler);
          resolve();
        }
      };
      game.socket.on(`module.${MODULE_ID}`, handler);

      game.socket.emit(`module.${MODULE_ID}`, {
        type: "saveRequest",
        requestId,
        pools
      });
    });
  }
}

/**
 * Create a new manna pool
 */
export async function createPool(name, ownerActorId) {
  const pools = getPools();
  const newPool = {
    id: foundry.utils.randomID(),
    name: name || "New Pool",
    balance: 0,
    owner: ownerActorId,
    members: [ownerActorId],
    history: [],
    createdAt: new Date().toISOString()
  };
  pools.push(newPool);
  await savePools(pools);
  return newPool;
}

/**
 * Get a pool by ID
 */
export function getPool(poolId) {
  const pools = getPools();
  return pools.find(p => p.id === poolId);
}

/**
 * Get pools an actor belongs to
 */
export function getPoolsForActor(actorId) {
  const pools = getPools();
  return pools.filter(p => p.members.includes(actorId));
}

/**
 * Add manna to a pool
 */
export async function addManna(poolId, amount, reason = "") {
  const pools = getPools();
  const pool = pools.find(p => p.id === poolId);
  if (!pool) return null;

  pool.balance += amount;
  pool.history.unshift({
    id: foundry.utils.randomID(),
    type: "earn",
    amount,
    reason,
    timestamp: new Date().toISOString(),
    by: game.user.name
  });

  await savePools(pools);
  return pool;
}

/**
 * Spend manna from a pool
 */
export async function spendManna(poolId, amount, reason = "") {
  const pools = getPools();
  const pool = pools.find(p => p.id === poolId);
  if (!pool) return null;
  if (pool.balance < amount) return null; // Insufficient funds

  pool.balance -= amount;
  pool.history.unshift({
    id: foundry.utils.randomID(),
    type: "spend",
    amount,
    reason,
    timestamp: new Date().toISOString(),
    by: game.user.name
  });

  await savePools(pools);
  return pool;
}

/**
 * Add a member to a pool
 */
export async function addMember(poolId, actorId) {
  const pools = getPools();
  const pool = pools.find(p => p.id === poolId);
  if (!pool) return null;
  if (pool.members.includes(actorId)) return pool;

  pool.members.push(actorId);
  await savePools(pools);
  return pool;
}

/**
 * Remove a member from a pool
 */
export async function removeMember(poolId, actorId) {
  const pools = getPools();
  const pool = pools.find(p => p.id === poolId);
  if (!pool) return null;
  if (pool.owner === actorId) return null; // Can't remove owner

  pool.members = pool.members.filter(m => m !== actorId);
  await savePools(pools);
  return pool;
}

/**
 * Delete a pool
 */
export async function deletePool(poolId) {
  const pools = getPools();
  const filtered = pools.filter(p => p.id !== poolId);
  await savePools(filtered);
}

/**
 * Rename a pool
 */
export async function renamePool(poolId, newName) {
  const pools = getPools();
  const pool = pools.find(p => p.id === poolId);
  if (!pool) return null;

  pool.name = newName;
  await savePools(pools);
  return pool;
}

// ========================================
// UI - Manna Pool App
// ========================================

class MannaPoolApp extends Application {
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: "lancer-manna-pools",
      title: "Manna Pools",
      template: "modules/Lancer-Manna-Foundry-Module-main/templates/manna-app.hbs",
      classes: ["lancer", "manna-app"],
      width: 500,
      height: 600,
      resizable: true
    });
  }

  async getData() {
    const pools = getPools();
    const actors = game.actors.filter(a => a.type === "pilot");

    // Enrich pools with actor names
    const enrichedPools = pools.map(pool => ({
      ...pool,
      ownerName: game.actors.get(pool.owner)?.name || "Unknown",
      memberNames: pool.members.map(m => game.actors.get(m)?.name || "Unknown"),
      isOwner: pool.members.some(m => {
        const actor = game.actors.get(m);
        return actor?.isOwner;
      })
    }));

    return {
      pools: enrichedPools,
      actors: actors.map(a => ({ id: a.id, name: a.name, img: a.img })),
      isGM: game.user.isGM
    };
  }

  activateListeners(html) {
    super.activateListeners(html);

    html.find(".create-pool").click(this._onCreatePool.bind(this));
    html.find(".add-manna").click(this._onAddManna.bind(this));
    html.find(".spend-manna").click(this._onSpendManna.bind(this));
    html.find(".add-member").click(this._onAddMember.bind(this));
    html.find(".remove-member").click(this._onRemoveMember.bind(this));
    html.find(".delete-pool").click(this._onDeletePool.bind(this));
    html.find(".buy-license").click(this._onBuyLicense.bind(this));
    html.find(".buy-license-rank").click(this._onBuyLicenseRank.bind(this));
    html.find(".buy-talent").click(this._onBuyTalent.bind(this));
    html.find(".buy-training").click(this._onBuyTraining.bind(this));
  }

  async _onCreatePool(event) {
    event.preventDefault();

    const actors = game.actors.filter(a => a.type === "pilot");
    if (actors.length === 0) {
      ui.notifications.warn("You need a pilot to create a pool");
      return;
    }

    const actorOptions = actors.map(a => `<option value="${a.id}">${a.name}</option>`).join("");

    new Dialog({
      title: "Create Manna Pool",
      content: `
        <form>
          <div class="form-group">
            <label>Pool Name:</label>
            <input type="text" name="poolName" value="My Pool"/>
          </div>
          <div class="form-group">
            <label>Owner:</label>
            <select name="owner">${actorOptions}</select>
          </div>
        </form>
      `,
      buttons: {
        create: {
          label: "Create",
          callback: async (html) => {
            const name = html.find('[name="poolName"]').val();
            const owner = html.find('[name="owner"]').val();
            await createPool(name, owner);
            this.render(false);
          }
        },
        cancel: { label: "Cancel" }
      }
    }).render(true);
  }

  async _onAddManna(event) {
    event.preventDefault();
    const poolId = event.currentTarget.dataset.poolId;

    new Dialog({
      title: "Add Manna",
      content: `
        <form>
          <div class="form-group">
            <label>Amount:</label>
            <input type="number" name="amount" value="100" min="1"/>
          </div>
          <div class="form-group">
            <label>Reason:</label>
            <input type="text" name="reason" placeholder="Mission reward"/>
          </div>
        </form>
      `,
      buttons: {
        add: {
          label: "Add",
          callback: async (html) => {
            const amount = parseInt(html.find('[name="amount"]').val()) || 0;
            const reason = html.find('[name="reason"]').val();
            await addManna(poolId, amount, reason);
            ui.notifications.info(`Added ${amount} manna`);
            this.render(false);
          }
        },
        cancel: { label: "Cancel" }
      }
    }).render(true);
  }

  async _onSpendManna(event) {
    event.preventDefault();
    const poolId = event.currentTarget.dataset.poolId;
    const pool = getPool(poolId);

    new Dialog({
      title: "Spend Manna",
      content: `
        <form>
          <div class="form-group">
            <label>Amount (Available: ${pool.balance}):</label>
            <input type="number" name="amount" value="100" min="1" max="${pool.balance}"/>
          </div>
          <div class="form-group">
            <label>Reason:</label>
            <input type="text" name="reason" placeholder="Equipment, services..."/>
          </div>
        </form>
      `,
      buttons: {
        spend: {
          label: "Spend",
          callback: async (html) => {
            const amount = parseInt(html.find('[name="amount"]').val()) || 0;
            const reason = html.find('[name="reason"]').val();
            const result = await spendManna(poolId, amount, reason);
            if (result) {
              ui.notifications.info(`Spent ${amount} manna`);
            } else {
              ui.notifications.error("Insufficient manna");
            }
            this.render(false);
          }
        },
        cancel: { label: "Cancel" }
      }
    }).render(true);
  }

  async _onAddMember(event) {
    event.preventDefault();
    const poolId = event.currentTarget.dataset.poolId;
    const pool = getPool(poolId);

    const actors = game.actors.filter(a =>
      a.type === "pilot" && !pool.members.includes(a.id)
    );

    if (actors.length === 0) {
      ui.notifications.warn("No pilots available to add");
      return;
    }

    const actorOptions = actors.map(a => `<option value="${a.id}">${a.name}</option>`).join("");

    new Dialog({
      title: "Add Member",
      content: `
        <form>
          <div class="form-group">
            <label>Select Pilot:</label>
            <select name="actor">${actorOptions}</select>
          </div>
        </form>
      `,
      buttons: {
        add: {
          label: "Add",
          callback: async (html) => {
            const actorId = html.find('[name="actor"]').val();
            await addMember(poolId, actorId);
            this.render(false);
          }
        },
        cancel: { label: "Cancel" }
      }
    }).render(true);
  }

  async _onRemoveMember(event) {
    event.preventDefault();
    const poolId = event.currentTarget.dataset.poolId;
    const actorId = event.currentTarget.dataset.actorId;
    await removeMember(poolId, actorId);
    this.render(false);
  }

  async _onDeletePool(event) {
    event.preventDefault();
    const poolId = event.currentTarget.dataset.poolId;

    const confirmed = await Dialog.confirm({
      title: "Delete Pool",
      content: "<p>Delete this manna pool? This cannot be undone.</p>"
    });

    if (confirmed) {
      await deletePool(poolId);
      this.render(false);
    }
  }

  async _onBuyLicense(event) {
    event.preventDefault();
    const poolId = event.currentTarget.dataset.poolId;
    const pool = getPool(poolId);

    if (pool.balance < BASIC_COSTS.LICENSE_LEVEL) {
      ui.notifications.error(`Need ${BASIC_COSTS.LICENSE_LEVEL} manna to buy a license level`);
      return;
    }

    const confirmed = await Dialog.confirm({
      title: "Buy License Level (Basic System)",
      content: `<p>Spend ${BASIC_COSTS.LICENSE_LEVEL} manna to purchase a full license level?</p>
        <p class="notes">Grants: +1 License Rank, +1 Talent Rank, +1 Pilot Trigger (+2), +1 Mech Skill</p>`
    });

    if (confirmed) {
      await spendManna(poolId, BASIC_COSTS.LICENSE_LEVEL, "License Level (Basic)");
      ui.notifications.info(`Purchased license level for ${BASIC_COSTS.LICENSE_LEVEL} manna`);
      this.render(false);
    }
  }

  async _onBuyLicenseRank(event) {
    event.preventDefault();
    const poolId = event.currentTarget.dataset.poolId;
    const pool = getPool(poolId);
    const cost = ALTERNATE_COSTS.LICENSE_RANK.cost;

    if (pool.balance < cost) {
      ui.notifications.error(`Need ${cost} manna to buy a license rank`);
      return;
    }

    const confirmed = await Dialog.confirm({
      title: "Buy License Rank (Alternate System)",
      content: `<p>Spend ${cost} manna to purchase one rank of a mech license?</p>`
    });

    if (confirmed) {
      await spendManna(poolId, cost, "License Rank");
      ui.notifications.info(`Purchased license rank for ${cost} manna`);
      this.render(false);
    }
  }

  async _onBuyTalent(event) {
    event.preventDefault();
    const poolId = event.currentTarget.dataset.poolId;
    const pool = getPool(poolId);
    const cost = ALTERNATE_COSTS.TALENT_RANK.cost;

    if (pool.balance < cost) {
      ui.notifications.error(`Need ${cost} manna to buy a talent rank`);
      return;
    }

    const confirmed = await Dialog.confirm({
      title: "Buy Talent Rank (Alternate System)",
      content: `<p>Spend ${cost} manna to purchase one rank of a talent?</p>`
    });

    if (confirmed) {
      await spendManna(poolId, cost, "Talent Rank");
      ui.notifications.info(`Purchased talent rank for ${cost} manna`);
      this.render(false);
    }
  }

  async _onBuyTraining(event) {
    event.preventDefault();
    const poolId = event.currentTarget.dataset.poolId;
    const pool = getPool(poolId);
    const cost = ALTERNATE_COSTS.TRAINING.cost;

    if (pool.balance < cost) {
      ui.notifications.error(`Need ${cost} manna to buy training`);
      return;
    }

    const confirmed = await Dialog.confirm({
      title: "Buy Training (Alternate System)",
      content: `<p>Spend ${cost} manna on training?</p>
        <p class="notes">Grants: +2 to a pilot trigger, +1 to a mech skill</p>`
    });

    if (confirmed) {
      await spendManna(poolId, cost, "Training");
      ui.notifications.info(`Purchased training for ${cost} manna`);
      this.render(false);
    }
  }
}

let mannaApp = null;

function openMannaApp() {
  if (!mannaApp) {
    mannaApp = new MannaPoolApp();
  }
  mannaApp.render(true);
}

// ========================================
// Hooks
// ========================================

Hooks.once("init", () => {
  console.log(`${MODULE_ID} | Initializing`);
  registerSettings();

  game.modules.get(MODULE_ID).api = {
    openMannaApp,
    getPools,
    getPool,
    getPoolsForActor,
    createPool,
    addManna,
    spendManna,
    addMember,
    removeMember,
    deletePool,
    // Cost data from The Long Rim
    costs: {
      MANNA_SYSTEMS,
      BASIC_COSTS,
      ALTERNATE_COSTS,
      MISSION_REWARDS,
      SPEND_PRESETS,
      calculateLL,
      canPurchase
    }
  };
});

Hooks.once("ready", () => {
  console.log(`${MODULE_ID} | Ready`);

  game.socket.on(`module.${MODULE_ID}`, async (data) => {
    // GM handles save requests from players
    if (data.type === "saveRequest" && game.user.isGM) {
      try {
        await game.settings.set(MODULE_ID, SETTINGS.pools, data.pools);
        // Acknowledge to the requesting player
        game.socket.emit(`module.${MODULE_ID}`, {
          type: "saveAck",
          requestId: data.requestId
        });
        // Notify all clients to refresh
        game.socket.emit(`module.${MODULE_ID}`, { type: "poolsUpdated" });
        if (mannaApp?.rendered) mannaApp.render(false);
      } catch (err) {
        console.error(`${MODULE_ID} | Failed to save pools for player request`, err);
      }
      return;
    }

    // All clients refresh when pools are updated
    if (data.type === "poolsUpdated" && mannaApp?.rendered) {
      mannaApp.render(false);
    }
  });
});

Hooks.on("getSceneControlButtons", (controls) => {
  const notesControl = controls.find(c => c.name === "notes");
  if (notesControl) {
    notesControl.tools.push({
      name: "manna-pools",
      title: "Manna Pools",
      icon: "fas fa-coins",
      button: true,
      onClick: () => openMannaApp()
    });
  }
});
