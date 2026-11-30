export type EssayRequest = {
  paragraphs: number;
  topic?: string;
  title: boolean;
  providedOnly: boolean;
};
export function normalizeInstruction(text: string): string;
export function usesOnlyProvidedText(content: string): boolean;
export function topicFromInstruction(content: string): string | undefined;
export function essayRequestFor(content: string): EssayRequest | null;
