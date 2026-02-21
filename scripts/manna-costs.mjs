/**
 * Manna Costs from The Long Rim
 *
 * Two systems available:
 * - Basic: 1000 manna = 1 License Level
 * - Alternate: Granular point-buy system
 */

export const MANNA_SYSTEMS = {
  BASIC: "basic",
  ALTERNATE: "alternate"
};

/**
 * Basic Manna System
 * Each license level costs 1000 manna and grants:
 * - +1 License Rank
 * - +1 Talent Rank
 * - +1 Pilot Trigger (+2)
 * - +1 Mech Skill
 */
export const BASIC_COSTS = {
  LICENSE_LEVEL: 1000
};

/**
 * Alternate Manna System (Granular)
 * Track total manna spent - LL increases each 1000 manna spent
 * Each option can only be taken 12 times, in any order
 */
export const ALTERNATE_COSTS = {
  LICENSE_RANK: {
    cost: 500,
    label: "License Rank",
    description: "One rank of a mech license",
    maxPurchases: 12
  },
  TALENT_RANK: {
    cost: 300,
    label: "Talent Rank",
    description: "One rank of a talent",
    maxPurchases: 12
  },
  TRAINING: {
    cost: 200,
    label: "Training",
    description: "Increase a pilot trigger by +2 and a mech skill by +1",
    maxPurchases: 12
  }
};

/**
 * Mission Reward Guidelines
 * Objectives vary from 50-700 manna based on difficulty/importance
 */
export const MISSION_REWARDS = {
  TERTIARY: {
    min: 50,
    max: 100,
    label: "Tertiary Objective",
    description: "Minor or optional objectives"
  },
  SECONDARY: {
    min: 100,
    max: 300,
    label: "Secondary Objective",
    description: "Important but not critical objectives"
  },
  PRIMARY: {
    min: 300,
    max: 700,
    label: "Primary Objective",
    description: "Main mission objectives"
  }
};

/**
 * Quick-spend presets for the UI
 */
export const SPEND_PRESETS = [
  { id: "license", ...ALTERNATE_COSTS.LICENSE_RANK },
  { id: "talent", ...ALTERNATE_COSTS.TALENT_RANK },
  { id: "training", ...ALTERNATE_COSTS.TRAINING },
  { id: "level", cost: BASIC_COSTS.LICENSE_LEVEL, label: "License Level (Basic)", description: "Full license level under basic system" }
];

/**
 * Calculate License Level from total manna spent
 * @param {number} totalSpent - Total manna spent on advancement
 * @returns {number} Current License Level (0-12)
 */
export function calculateLL(totalSpent) {
  return Math.min(12, Math.floor(totalSpent / 1000));
}

/**
 * Validate a purchase under alternate system
 * @param {string} type - Purchase type (LICENSE_RANK, TALENT_RANK, TRAINING)
 * @param {number} currentCount - How many times this has been purchased
 * @returns {boolean} Whether purchase is valid
 */
export function canPurchase(type, currentCount) {
  const cost = ALTERNATE_COSTS[type];
  if (!cost) return false;
  return currentCount < cost.maxPurchases;
}
