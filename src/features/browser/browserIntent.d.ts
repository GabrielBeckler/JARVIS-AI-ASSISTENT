export const BROWSER_TOOL_MODEL: string;
export type BrowserMode = "tab" | "window";
export type BrowserTarget =
  | { kind: "url"; url: string; label?: string; mode: BrowserMode }
  | {
      kind: "search";
      query: string;
      engine: "web" | "youtube";
      mode: BrowserMode;
    }
  | { kind: "blank"; mode: BrowserMode };
export type BrowserIntent =
  | BrowserTarget
  | {
      kind: "youtube";
      query: string;
      media: "channel" | "video";
      mode: BrowserMode;
    }
  | {
      kind: "application";
      mode: BrowserMode;
      site?: { label: string; url: string };
      application?: "spotify";
    }
  | { kind: "clarify"; message: string };
export function browserRequestFor(content: string): BrowserIntent | null;
export function browserChoiceFor(
  content: string,
  count: number,
  acceptConfirmation?: boolean,
): number | null;
