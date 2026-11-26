import { CONFIG_EXTRA_ACTIONS, SHOW_SECTIONS } from "./tr.js";
import { L2_ACTIONS, L2_SHOW } from "./advancedL2.js";
import { L3SEC_ACTIONS, L3SEC_SHOW, parseRelayStatus, parseTimeRanges } from "./advancedL3Sec.js";
import { MAINT_ACTIONS, MAINT_SHOW, pickConfigLines, parseUsers } from "./maintenance.js";
import { DIAG_ACTIONS, DIAG_SHOW, COLLECT_COMMANDS, maskSecrets, parseCableDetect } from "./diagnosis.js";
import type { ActionBuilder } from "./tr.js";

// One lookup for every Configuration/Advanced action and show section, so the controller does not
// care which file a feature lives in. Add new groups (Layer 3, Security) here.
export const ALL_ACTIONS: Record<string, ActionBuilder> = { ...CONFIG_EXTRA_ACTIONS, ...L2_ACTIONS, ...L3SEC_ACTIONS, ...MAINT_ACTIONS, ...DIAG_ACTIONS };
export const ALL_SHOW: Record<string, (q: Record<string, unknown>) => Record<string, string>> = { ...SHOW_SECTIONS, ...L2_SHOW, ...L3SEC_SHOW, ...MAINT_SHOW, ...DIAG_SHOW };
export const isShowSection = (s: string): boolean => Object.prototype.hasOwnProperty.call(ALL_SHOW, s);
export {
  ValidationError,
  parseIpSourceBindings,
  parseStormControl,
  parseIsolation,
  parseDnsConfig,
  parseDnsHosts,
  parseErrdisableDetails,
  parseRateLimit,
} from "./tr.js";
export { pickConfigLines, parseUsers };
export type { SecretSpec } from "./tr.js";
export { COLLECT_COMMANDS, maskSecrets, parseCableDetect, parseRelayStatus, parseTimeRanges };
