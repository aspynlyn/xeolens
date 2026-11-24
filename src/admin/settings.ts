import { loadSettingsView } from "../settings";
import { DEFAULT_INSTRUCTIONS } from "../suggest/instructions";
import type { SettingsOut } from "../metrics/types";

export async function getSettingsOut(): Promise<SettingsOut> {
  const v = await loadSettingsView();
  return {
    appSecretOk: v.appSecretOk,
    platforms: v.platforms,
    samplesPerPrompt: v.samples,
    scheduleIntervalHours: v.intervalHours,
    scheduleHour: v.scheduleHour,
    scheduleTimeZone: v.timeZone,
    envOverrides: {
      samplesPerPrompt: v.envOverrides.samples,
      scheduleIntervalHours: v.envOverrides.interval,
      scheduleHour: v.envOverrides.hour,
    },
    suggestInstructions: v.instructions,
    defaultSuggestInstructions: DEFAULT_INSTRUCTIONS,
  };
}
