// Commodities in the department's dispatch and inventory records today.
export const TRACKED_COMMODITIES = ['Eggs', 'BS Kit']

// Official Andhra Pradesh ICDS Supplementary Nutrition Programme Commodities
export const ICDS_COMMODITIES = [
  'Rice',
  'Dal',
  'P. Oil',
  'Milk',
  'Eggs',
  'Nutrition Kits',
  'Balamrutham'
]

// Legacy supply types preserved for backward compatibility
export const LEGACY_SUPPLY_TYPES = [
  'Disaster_Relief',
  'Medical_Supplies',
  'THR_Children',
  'THR_Lactating_Mothers',
  'THR_Pregnant_Women'
]

// Complete list of all supply types/commodities available (ICDS first)
export const ALL_SUPPLY_TYPES = [
  ...ICDS_COMMODITIES,
  ...LEGACY_SUPPLY_TYPES
]

/**
 * Format supply type or commodity for user-facing display.
 * Displays ICDS commodities as-is and formats legacy underscore names cleanly.
 */
export function formatSupplyType(type) {
  if (!type) return ''
  if (ICDS_COMMODITIES.includes(type)) return type
  return type.replace(/_/g, ' ')
}
