/** Every shipped guide. Each audience's file is added here as its content lands (plan Tasks 3 and 4). */
import type { Guide } from "../guide.js";
import { CASEWORKER_GUIDES } from "./caseworker.js";

export const GUIDES: readonly Guide[] = [...CASEWORKER_GUIDES];
