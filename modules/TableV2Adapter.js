// 表格2 (st-memory-enhancement-v2) keeps its data under *_v2 keys, which the
// built-in 记忆增强 bridge (hash_sheets / sheets) does not cover. Declaring them
// lets route isolation snapshot and restore them per route in single-chat mode
// and keeps reply memory per swipe in native mode.

export const TABLE_V2_ADAPTER_ID = "st-memory-enhancement-v2";
export const TABLE_V2_MESSAGE_FIELDS = ["hash_sheets_v2", "tableEditMatches_v2", "two_step_links_v2", "two_step_waiting_v2"];
export const TABLE_V2_METADATA_FIELDS = ["sheets_v2", "selected_sheets_v2", "memory_enhancement_v2_summary",
  "memory_enhancement_v2_summary_undo", "memory_enhancement_v2_maps", "memory_enhancement_v2_character_card"];

export function tableV2Installed(host = globalThis) {
  const disabled = host.SillyTavern?.getContext?.()?.extensionSettings?.disabledExtensions ?? [];
  return Boolean(host.stMemoryEnhancementV2) && !disabled.some(name => /st-memory-enhancement-v2$/i.test(String(name)));
}

/** Registers once; returns an unregister function, or null when 表格2 is absent. */
export function connectTableV2(api, { host = globalThis, warn = () => {} } = {}) {
  if (!api?.registerRouteAdapter || !tableV2Installed(host)) return null;
  try {
    return api.registerRouteAdapter({
      id: TABLE_V2_ADAPTER_ID,
      messageFields: [...TABLE_V2_MESSAGE_FIELDS],
      metadataFields: [...TABLE_V2_METADATA_FIELDS],
      snapshotMode: "automatic",
      afterSwitch() { host.stMemoryEnhancementV2?.refresh?.(); },
    });
  } catch (error) {
    warn(error);
    return null;
  }
}
