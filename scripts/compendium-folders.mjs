import { replaceLegacyCompendiumReferences } from "./compendium-collections.mjs";

const MODULE_ID = "ffxiv-ttrpg-core-rulebook-compendia";

function referenceUpdate(document, fields) {
  const source = document.toObject();
  const update = { _id: document.id };
  let changed = false;
  for (const field of fields) {
    if (source[field] === undefined) continue;
    const value = replaceLegacyCompendiumReferences(source[field]);
    if (JSON.stringify(value) === JSON.stringify(source[field])) continue;
    update[field] = value;
    changed = true;
  }
  return changed ? update : null;
}

async function migrateWorldReferences() {
  const documentFields = ["system", "flags"];
  const effectFields = ["origin", "system", "flags"];
  const itemUpdates = game.items.map(item => referenceUpdate(item, documentFields)).filter(Boolean);
  const actorUpdates = game.actors.map(actor => referenceUpdate(actor, documentFields)).filter(Boolean);
  const macroUpdates = game.macros.map(macro => referenceUpdate(macro, ["command", "flags"])).filter(Boolean);
  if (itemUpdates.length) await CONFIG.Item.documentClass.updateDocuments(itemUpdates);
  if (actorUpdates.length) await CONFIG.Actor.documentClass.updateDocuments(actorUpdates);
  if (macroUpdates.length) await CONFIG.Macro.documentClass.updateDocuments(macroUpdates);

  for (const item of game.items) {
    const updates = item.effects.map(effect => referenceUpdate(effect, effectFields)).filter(Boolean);
    if (updates.length) await item.updateEmbeddedDocuments("ActiveEffect", updates);
  }
  for (const actor of game.actors) {
    const itemUpdates = actor.items.map(item => referenceUpdate(item, documentFields)).filter(Boolean);
    const effectUpdates = actor.effects.map(effect => referenceUpdate(effect, effectFields)).filter(Boolean);
    if (itemUpdates.length) await actor.updateEmbeddedDocuments("Item", itemUpdates);
    if (effectUpdates.length) await actor.updateEmbeddedDocuments("ActiveEffect", effectUpdates);
    for (const item of actor.items) {
      const updates = item.effects.map(effect => referenceUpdate(effect, effectFields)).filter(Boolean);
      if (updates.length) await item.updateEmbeddedDocuments("ActiveEffect", updates);
    }
  }
  for (const journal of game.journal) {
    const updates = journal.pages.map(page => referenceUpdate(page, ["text", "src", "video", "system", "flags"])).filter(Boolean);
    if (updates.length) await journal.updateEmbeddedDocuments("JournalEntryPage", updates);
  }
  for (const table of game.tables) {
    const updates = table.results.map(result => referenceUpdate(result, ["text", "documentCollection", "documentId", "flags"])).filter(Boolean);
    if (updates.length) await table.updateEmbeddedDocuments("TableResult", updates);
  }
}

Hooks.once("init", () => {
  game.settings.register(MODULE_ID, "rulebookFolderVersion", {
    scope: "world",
    config: false,
    type: Number,
    default: 0,
  });
});

Hooks.once("ready", async () => {
  if (game.users.activeGM?.id !== game.user.id) return;
  if (game.settings.get(MODULE_ID, "rulebookFolderVersion") >= 4) return;

  try {
    await migrateWorldReferences();
    const layout = [...game.modules.get(MODULE_ID).packFolders][0];
    const sourceFolders = new Set();
    const destinationFolders = new Set();
    const groups = [...layout.folders];
    const packNames = [
      ...layout.packs,
      ...groups.flatMap(group => [...group.packs]),
    ];
    for (const name of packNames) {
      const pack = game.packs.get(`${MODULE_ID}.${name}`);
      if (!pack) throw new Error(`Missing compendium: ${name}`);
      const folderId = pack.folder?.id ?? pack.config.folder;
      if (folderId) sourceFolders.add(folderId);
    }
    let root = game.folders.find(
      folder => folder.type === "Compendium" && !folder.folder && folder.name === layout.name,
    ) ?? game.folders.find(folder => folder.type === "Compendium" && folder.name === layout.name);
    if (!root) {
      root = await Folder.create({
        name: layout.name,
        type: "Compendium",
        sorting: layout.sorting,
        color: layout.color,
      });
    } else if (root.folder) {
      await root.update({ folder: null });
    }
    destinationFolders.add(root.id);

    for (const [index, name] of [...layout.packs].entries()) {
      const pack = game.packs.get(`${MODULE_ID}.${name}`);
      if (!pack) throw new Error(`Missing compendium: ${name}`);
      await pack.setFolder(root.id);
      await pack.configure({ sort: (index + 1) * 100000 });
    }

    for (const [index, group] of groups.entries()) {
      let folder = game.folders.find(
        folder => folder.type === "Compendium" && folder.folder?.id === root.id && folder.name === group.name,
      ) ?? game.folders.find(folder => folder.type === "Compendium" && folder.name === group.name);
      if (!folder) {
        folder = await Folder.create({
          name: group.name,
          type: "Compendium",
          folder: root.id,
          sorting: group.sorting,
          color: group.color,
          sort: (index + 1) * 100000,
        });
      } else {
        await folder.update({
          folder: root.id,
          sorting: group.sorting,
          color: group.color,
          sort: (index + 1) * 100000,
        });
      }
      destinationFolders.add(folder.id);
      for (const [index, name] of [...group.packs].entries()) {
        const pack = game.packs.get(`${MODULE_ID}.${name}`);
        if (!pack) throw new Error(`Missing compendium: ${name}`);
        await pack.setFolder(folder.id);
        await pack.configure({ sort: (index + 1) * 100000 });
      }
    }

    for (const id of sourceFolders) {
      if (destinationFolders.has(id)) continue;
      const folder = game.folders.get(id);
      if (!folder || folder.type !== "Compendium") continue;
      const hasPacks = [...game.packs.values()].some(
        pack => (pack.folder?.id ?? pack.config.folder) === folder.id,
      );
      const hasFolders = game.folders.some(child => child.folder?.id === folder.id);
      if (!hasPacks && !hasFolders) await folder.delete();
    }

    const legacyNames = new Set(["Core Rulebook", "Stormblood Rulebook"]);
    for (const folder of game.folders) {
      if (folder.type !== "Compendium" || folder.folder?.id !== root.id || !legacyNames.has(folder.name)) continue;
      const hasPacks = [...game.packs.values()].some(
        pack => (pack.folder?.id ?? pack.config.folder) === folder.id,
      );
      const hasFolders = game.folders.some(child => child.folder?.id === folder.id);
      if (!hasPacks && !hasFolders) await folder.delete();
    }

    await game.settings.set(MODULE_ID, "rulebookFolderVersion", 4);
  } catch (error) {
    console.error(`${MODULE_ID} | Rulebook compendium migration failed`, error);
    ui.notifications.error("Rulebook compendia could not be updated. See the console for details.");
  }
});
