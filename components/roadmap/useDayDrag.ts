"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";

interface Drag<M> {
  x: number;
  mode: M;
  days: number;
  moved: boolean;
}

/**
 * ロードマップの上で、つかんで左右に動かす操作（1日単位・Esc で取りやめ）。バーとマイルストーンで使う。
 * modeOf はつかんだ場所から動かし方を決める。onDrop は指を離したときに1度だけ呼ぶ。
 */
export function useDayDrag<M>(dayPx: number, modeOf: (target: HTMLElement) => M, onDrop: (mode: M, days: number) => void, onClick: () => void) {
  const [drag, setDrag] = useState<Drag<M> | null>(null);
  /** 動かした直後のクリックで詳細を開かないための印 */
  const skipClick = useRef(false);
  const dragging = drag?.moved ?? false;

  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrag(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dragging]);

  const daysAt = (e: PointerEvent) => (drag ? Math.round((e.clientX - drag.x) / dayPx) : 0);
  const handlers = {
    onClick: () => {
      if (skipClick.current) skipClick.current = false;
      else onClick();
    },
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      skipClick.current = false;
      // 指での操作は、画面の横スクロールを優先する
      if (e.button !== 0 || e.pointerType === "touch") return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ x: e.clientX, mode: modeOf(e.target as HTMLElement), days: 0, moved: false });
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      if (!drag || (!drag.moved && Math.abs(e.clientX - drag.x) < 4)) return;
      skipClick.current = true;
      setDrag({ ...drag, days: daysAt(e), moved: true });
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      if (drag?.moved) onDrop(drag.mode, daysAt(e));
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
  };
  /** 動かしている間だけ入る */
  return { moving: drag?.moved ? { mode: drag.mode, days: drag.days } : null, handlers };
}
