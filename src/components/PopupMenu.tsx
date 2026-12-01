import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { placePopup } from "./popupPlacement";

export function PopupMenu({
  anchor,
  label,
  id,
  focusLast = false,
  onDismiss,
  children,
}: {
  anchor: HTMLButtonElement;
  label: string;
  id?: string;
  focusLast?: boolean;
  onDismiss: (restoreFocus: boolean) => void;
  children: ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const place = () => placePopup(anchor, menu, "right");
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menu.contains(event.target) &&
        !anchor.contains(event.target)
      )
        onDismiss(false);
    };
    const scroll = (event: Event) => {
      if (event.target !== menu) onDismiss(false);
    };
    place();
    const items = menu.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
    const initialItem = items[focusLast ? items.length - 1 : 0];
    (initialItem ?? menu).focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", place);
    };
  }, [anchor, focusLast, onDismiss]);

  return createPortal(
    <div
      ref={menuRef}
      id={id}
      className="popup-menu"
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onClick={(event) => event.stopPropagation()}
      onFocus={(event) => {
        const menu = event.currentTarget;
        if (event.target === menu) return;
        const item = event.target.getBoundingClientRect();
        const top = menu.getBoundingClientRect().top + menu.clientTop;
        const bottom = top + menu.clientHeight;
        if (item.top < top) menu.scrollTop += item.top - top;
        else if (item.bottom > bottom) menu.scrollTop += item.bottom - bottom;
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" || event.key === "Tab") {
          if (event.key === "Escape") event.preventDefault();
          event.stopPropagation();
          onDismiss(true);
          return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        const items = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
        ];
        if (!items.length) return;
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        let next = 0;
        if (event.key === "End" || (event.key === "ArrowUp" && current <= 0)) {
          next = items.length - 1;
        } else if (event.key === "ArrowDown") {
          next = (current + 1) % items.length;
        } else if (event.key === "ArrowUp") {
          next = current - 1;
        }
        event.preventDefault();
        items[next].focus({ preventScroll: true });
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
