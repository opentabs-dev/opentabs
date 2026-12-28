/** Replaced with the canonical package-derived name when bundling this adapter. */
declare const __OPENTABS_PLUGIN_NAME__: string;
export const adapterName = typeof __OPENTABS_PLUGIN_NAME__ === 'string' ? __OPENTABS_PLUGIN_NAME__ : undefined;

type Settings = Record<string, string | number | boolean>;

/** The binding belongs to this SDK bundle and remains stable across awaits. */
export const getConfig = (key: string): string | number | boolean | undefined => {
  const runtime = (globalThis as Record<string, unknown>).__openTabs as
    | { pluginConfigs?: Record<string, Settings>; pluginConfig?: Settings }
    | undefined;
  const settings = adapterName && runtime?.pluginConfigs ? runtime.pluginConfigs[adapterName] : runtime?.pluginConfig;
  return settings?.[key];
};
