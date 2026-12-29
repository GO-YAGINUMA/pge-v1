/** 浮かぶ窓（メモ）の位置と大きさの計算。画面の外に出ないようにそろえる */
export interface WinRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Viewport {
  w: number;
  h: number;
}
/** 動かす辺。n・s・e・w の組み合わせ（"se" は右下の角） */
export type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const MIN_W = 300;
export const MIN_H = 240;
/** 最小化したときの高さ（題名の帯だけ） */
export const BAR_H = 40;
const MARGIN = 20;

const between = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi));

/** 初めて開くとき：右下 */
export function defaultRect(vp: Viewport): WinRect {
  return clampRect({ x: vp.w - 440 - MARGIN, y: vp.h - 420 - MARGIN, w: 440, h: 420 }, vp);
}

/** 画面に収める。大きすぎれば縮め、はみ出ていれば中に戻す */
export function clampRect(r: WinRect, vp: Viewport, minimized = false): WinRect {
  const w = between(r.w, Math.min(MIN_W, vp.w), vp.w);
  const h = between(r.h, Math.min(MIN_H, vp.h), vp.h);
  return { w, h, x: between(r.x, 0, vp.w - w), y: between(r.y, 0, vp.h - (minimized ? BAR_H : h)) };
}

/** 辺や角を引っぱったとき。反対側の辺は動かさない */
export function resizeRect(r: WinRect, edge: ResizeEdge, dx: number, dy: number, vp: Viewport): WinRect {
  let left = r.x;
  let top = r.y;
  let right = r.x + r.w;
  let bottom = r.y + r.h;
  if (edge.includes("w")) left = between(left + dx, 0, right - MIN_W);
  if (edge.includes("e")) right = between(right + dx, left + MIN_W, vp.w);
  if (edge.includes("n")) top = between(top + dy, 0, bottom - MIN_H);
  if (edge.includes("s")) bottom = between(bottom + dy, top + MIN_H, vp.h);
  return clampRect({ x: left, y: top, w: right - left, h: bottom - top }, vp);
}
