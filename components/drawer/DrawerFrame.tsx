"use client";

import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { cx } from "@/components/ui";

/** 右から出るドロワーの枠。Esc と背景のクリックで閉じる */
export function DrawerFrame({
  title,
  onClose,
  children,
  footer,
  badge,
  wide,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  badge?: ReactNode;
  /** 表を置くとき */
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // 日本語の変換を取りやめる Esc では閉じない
      if (e.key === "Escape" && !e.isComposing) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40">
      <button type="button" aria-label="閉じる" className="absolute inset-0 bg-ink/20" onClick={onClose} />
      <aside role="dialog" aria-modal className={cx("absolute right-0 top-0 flex h-full w-full flex-col border-l border-line bg-surface shadow-2xl", wide ? "max-w-[960px]" : "max-w-[600px]")}>
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-[15px] font-bold leading-snug">{title}</div>
            {badge && <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{badge}</div>}
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-ink-muted hover:bg-surface-sub" aria-label="閉じる">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex items-center gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </aside>
    </div>
  );
}
