const MODULE_ID = "ffxiv-ttrpg-core-rulebook-compendia";

export const LEGACY_COLLECTIONS = new Map([
  [`${MODULE_ID}.axes-compendium-stb-companions-and-pets`, `${MODULE_ID}.axes-compendium-ffxiv-companions-and-pets`],
  [`${MODULE_ID}.axes-compendium-stb-items`, `${MODULE_ID}.axes-compendium-items`],
  [`${MODULE_ID}.axes-compendium-stb-job-actions-and-traits`, `${MODULE_ID}.axes-compendium-job-actions-and-traits`],
  [`${MODULE_ID}.axes-compendium-stb-jobs`, `${MODULE_ID}.axes-compendium-jobs`],
]);

export function replaceLegacyCompendiumReferences(value) {
  if (typeof value === "string") {
    for (const [legacy, current] of LEGACY_COLLECTIONS) value = value.replaceAll(legacy, current);
    return value;
  }
  if (Array.isArray(value)) return value.map(replaceLegacyCompendiumReferences);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, replaceLegacyCompendiumReferences(entry)]),
  );
}
