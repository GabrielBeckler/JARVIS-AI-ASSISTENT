import type { BrowserIntent, BrowserTarget } from "./browserIntent.js";

export type BrowserOption = {
  title: string;
  url?: string;
  target: BrowserTarget;
};
export type BrowserChoice = { messageId: string; options: BrowserOption[] };

export function runBrowserRequest(
  request: BrowserIntent,
  requestId: string,
  isCurrent: () => boolean,
  call?: (command: string, args: Record<string, unknown>) => Promise<unknown>,
): Promise<{
  message: string;
  options?: BrowserOption[];
  failed?: boolean;
} | null>;
