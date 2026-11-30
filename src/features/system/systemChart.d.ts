export const CHART_WINDOW_MS: number;
export function chartPath(
  samples: { timestampMs: number; value: number | null }[],
  end: number,
  interval: number,
): string;
