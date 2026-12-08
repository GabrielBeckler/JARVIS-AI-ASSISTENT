import type { ReactNode } from "react";

export function MarkdownMessage(props: {
  content: string;
  allowLinks?: boolean;
}): ReactNode;
export function safeMarkdownUrl(value: unknown): string | undefined;
