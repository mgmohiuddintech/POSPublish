import { useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { isRemoveSwipe } from "@/pos/swipe";

export function SwipeOrderItem({ children, className, onRemove }: {
  children: ReactNode;
  className: string;
  onRemove: () => void;
}) {
  const start = useRef<{ id: number; x: number; y: number; width: number } | null>(null);
  const [sliding, setSliding] = useState(false);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const resetSwipe = () => { start.current = null; setSliding(false); setOffset(0); setDragging(false); };
  return (
    <li
      className={cn(className, "touch-pan-y motion-reduce:transition-none", !dragging && "transition-transform", sliding && "bg-destructive/10")}
      style={{ transform: `translateX(${offset}px)` }}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0 || (event.target instanceof Element && event.target.closest("button"))) return;
        start.current = { id: event.pointerId, x: event.clientX, y: event.clientY, width: event.currentTarget.getBoundingClientRect().width };
        setDragging(true);
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const origin = start.current;
        if (!origin || origin.id !== event.pointerId) return;
        const dx = event.clientX - origin.x;
        const dy = event.clientY - origin.y;
        setOffset(Math.abs(dx) > Math.abs(dy) * 1.5 ? Math.max(-origin.width, Math.min(0, dx)) : 0);
        setSliding(isRemoveSwipe(dx, dy, origin.width));
      }}
      onPointerUp={(event) => {
        const origin = start.current;
        resetSwipe();
        if (origin && origin.id === event.pointerId && isRemoveSwipe(event.clientX - origin.x, event.clientY - origin.y, origin.width)) onRemove();
      }}
      onPointerCancel={resetSwipe}
      onLostPointerCapture={resetSwipe}
    >
      {children}
    </li>
  );
}