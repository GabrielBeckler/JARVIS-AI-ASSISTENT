export type VoicePresenceState =
  | "waiting"
  | "listening"
  | "transcribing"
  | "thinking"
  | "working"
  | "speaking"
  | "paused"
  | "error";

export function voicePresence(state: {
  active: boolean;
  paused: boolean;
  sessionStage?: string;
  voiceStage: string;
  microphoneError?: string;
  pending?: boolean;
  phase?: string;
}): { state: VoicePresenceState; label: string };
