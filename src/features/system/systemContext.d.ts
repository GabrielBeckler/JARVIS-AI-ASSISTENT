import type { SystemSnapshot } from "./systemMonitor";

type Message = { role: string; content: string; delivery?: string };
type SystemFields = Record<
  | "platform"
  | "desktop"
  | "cpu"
  | "gpu"
  | "memory"
  | "vram"
  | "storage"
  | "battery"
  | "network"
  | "temperature"
  | "usage",
  boolean
>;
export function isClockQuestion(prompt: string): boolean;
export function isSystemQuestion(
  prompt: string,
  history?: readonly Message[],
): boolean;
export function systemQuestionFor(
  prompt: string,
  history?: readonly Message[],
): SystemFields | null;
export function readSystemClock(
  clock?: () => Date,
  timeZone?: string,
): Record<string, string>;
export function systemEvidence(
  fields: SystemFields,
  snapshot: SystemSnapshot | null,
  now?: number,
): object;
