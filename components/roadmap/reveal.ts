/**
 * 追加したものがロードマップの表示期間の外にあるとき、期間を動かして見えるようにするための合図。
 * ドロワー（追加する側）とロードマップ（期間を持つ側）は離れているので、ここでつなぐ。
 */
type Listener = (from: string, to: string) => void;
const listeners = new Set<Listener>();

/** from〜to（マイルストーンは同じ日）が見えるようにする。ロードマップを開いていなければ何もしない */
export function revealOnRoadmap(from: string, to: string = from): void {
  listeners.forEach((l) => l(from, to));
}

export function onReveal(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
