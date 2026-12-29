"use client";

/**
 * 常に手前に出る小窓（Chrome・Edge の Document Picture-in-Picture）。ほかのタブやアプリの上にも出る。
 * 使えないブラウザでは supported が false。PGE のタブを閉じるか再読み込みすると、小窓も閉じる。
 */
import { useCallback, useEffect, useState } from "react";

interface PipApi {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}
const api = (): PipApi | undefined => (window as unknown as { documentPictureInPicture?: PipApi }).documentPictureInPicture;

/** 画面と同じ見た目になるよう、スタイルを小窓に写す */
function copyStyles(to: Document) {
  for (const el of document.querySelectorAll<HTMLElement>('link[rel="stylesheet"], style')) {
    const copy = to.importNode(el, true);
    if (el instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = el.href;
    to.head.append(copy);
  }
  to.documentElement.lang = "ja";
  to.documentElement.className = document.documentElement.className;
  to.title = "PGE メモ";
}

export function usePipWindow() {
  const [pip, setPip] = useState<Window | null>(null);

  useEffect(() => {
    if (!pip) return;
    const onHide = () => setPip(null);
    pip.addEventListener("pagehide", onHide);
    return () => {
      pip.removeEventListener("pagehide", onHide);
      pip.close();
    };
  }, [pip]);

  /** 開けたら true。ボタンを押した直後にだけ開ける（ブラウザの決まり） */
  const open = useCallback(async (width: number, height: number): Promise<boolean> => {
    try {
      const w = await api()?.requestWindow({ width: Math.round(width), height: Math.round(height) });
      if (!w) return false;
      copyStyles(w.document);
      setPip(w);
      return true;
    } catch {
      return false;
    }
  }, []);
  const close = useCallback(() => setPip(null), []);

  return { pip, open, close, supported: !!api() };
}
