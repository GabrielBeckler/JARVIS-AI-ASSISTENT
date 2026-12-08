import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  clampLayoutWidths,
  getLayoutLimits,
  LAYOUT_STORAGE_KEY,
  resizeLayoutArea,
  restoreLayoutWidths,
  type LayoutWidths,
  type ResizableArea,
} from "./layoutSizing.js";

export function useWorkspaceLayout() {
  const [preferredWidths, setPreferredWidths] = useState<LayoutWidths>(() => {
    try {
      return restoreLayoutWidths(localStorage.getItem(LAYOUT_STORAGE_KEY));
    } catch {
      return restoreLayoutWidths(null);
    }
  });
  const [shellWidth, setShellWidth] = useState(() => window.innerWidth);
  const appShellRef = useRef<HTMLDivElement>(null);
  const resizeStart = useRef<{
    pointerId: number;
    x: number;
    width: number;
  } | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(preferredWidths));
    } catch {
      /* Keep the current session usable if local storage is unavailable. */
    }
  }, [preferredWidths]);

  useEffect(() => {
    const shell = appShellRef.current;
    if (!shell || typeof ResizeObserver === "undefined") return;
    const resizeToFit = () => setShellWidth(shell.clientWidth);
    const observer = new ResizeObserver(resizeToFit);
    observer.observe(shell);
    resizeToFit();
    return () => {
      observer.disconnect();
    };
  }, []);

  const layoutWidths = clampLayoutWidths(preferredWidths, shellWidth);

  const adjustRail = (
    area: ResizableArea,
    delta: number,
    start = layoutWidths,
  ) => {
    const key = area === "sidebar" ? "sidebarWidth" : "dashboardWidth";
    const resized = resizeLayoutArea(start, area, delta, shellWidth);
    setPreferredWidths((current) =>
      current[key] === resized[key]
        ? current
        : { ...current, [key]: resized[key] },
    );
  };

  const startResize = (
    area: ResizableArea,
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeStart.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      width:
        area === "sidebar"
          ? layoutWidths.sidebarWidth
          : layoutWidths.dashboardWidth,
    };
  };

  const resizeFromPointer = (
    area: ResizableArea,
    event: ReactPointerEvent<HTMLDivElement>,
  ) => {
    const start = resizeStart.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const delta = (event.clientX - start.x) * (area === "sidebar" ? 1 : -1);
    adjustRail(area, delta, {
      ...layoutWidths,
      [area === "sidebar" ? "sidebarWidth" : "dashboardWidth"]: start.width,
    });
  };

  const resizeFromKeyboard = (
    area: ResizableArea,
    event: ReactKeyboardEvent<HTMLDivElement>,
  ) => {
    const step = event.shiftKey ? 48 : 16;
    const direction = area === "sidebar" ? 1 : -1;
    if (event.key === "ArrowLeft") adjustRail(area, -step * direction);
    else if (event.key === "ArrowRight") adjustRail(area, step * direction);
    else if (event.key === "Home" || event.key === "End") {
      const limits = getLayoutLimits(layoutWidths, shellWidth)[area];
      const width =
        area === "sidebar"
          ? layoutWidths.sidebarWidth
          : layoutWidths.dashboardWidth;
      adjustRail(
        area,
        (event.key === "Home" ? limits.min : limits.max) - width,
      );
    } else return;
    event.preventDefault();
  };

  const layoutLimits = getLayoutLimits(layoutWidths, shellWidth);
  const layoutStyle = {
    "--sidebar-width": `${layoutWidths.sidebarWidth}px`,
    "--dashboard-width": `${layoutWidths.dashboardWidth}px`,
  } as CSSProperties;

  function endResize(event: ReactPointerEvent<HTMLDivElement>) {
    if (resizeStart.current?.pointerId === event.pointerId)
      resizeStart.current = null;
  }

  return {
    appShellRef,
    layoutStyle,
    layoutWidths,
    layoutLimits,
    startResize,
    resizeFromPointer,
    resizeFromKeyboard,
    endResize,
  };
}
