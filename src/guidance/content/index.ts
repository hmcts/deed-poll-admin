/** Every shipped guide, one file per audience (plan Tasks 3 and 4). */
import type { Guide } from "../guide.js";
import { CASEWORKER_GUIDES } from "./caseworker.js";
import { DELIVERY_MANAGER_GUIDES } from "./delivery-manager.js";
import { MASTER_GUIDES } from "./master.js";
import { TEAM_LEADER_GUIDES } from "./team-leader.js";

export const GUIDES: readonly Guide[] = [...CASEWORKER_GUIDES, ...TEAM_LEADER_GUIDES, ...DELIVERY_MANAGER_GUIDES, ...MASTER_GUIDES];
