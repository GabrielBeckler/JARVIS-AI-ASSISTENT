import type { CustomCommand } from "./commandsService";

export const COMMAND_TOOL_MODEL: string;
export function isActivationPhrase(text: string): boolean;
export type CommandRoute =
  | { kind: "run"; command: CustomCommand; confirmed: boolean }
  | { kind: "offer"; commands: CustomCommand[]; uncertain: boolean }
  | { kind: "notice"; message: string };

export function matchCustomCommand(
  text: string,
  commands: readonly CustomCommand[],
  fromVoice: boolean,
): CommandRoute | null;
export function commandDecision(
  text: string,
  count: number,
):
  | { kind: "cancel" }
  | { kind: "choose" }
  | { kind: "select"; index: number }
  | null;
