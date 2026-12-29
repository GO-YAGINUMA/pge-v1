"use client";

/**
 * URL で持つ画面の状態：カテゴリーのタブ（?cat=）と、開いているドロワー（?open= / ?new=）。
 * サイドメニューで移ってもタブは引き継ぐ。
 */
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { useStore } from "@/components/store/DataStore";
import { normalizeTab, type TabId } from "@/lib/view";

export type DrawerTarget =
  | { kind: "initiative"; id: string }
  | { kind: "milestone"; id: string }
  | { kind: "new_initiative"; category_id?: string; lane_id?: string }
  | { kind: "new_milestone"; category_id?: string }
  | null;

export function useNav() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const { data } = useStore();
  const tab: TabId = normalizeTab(data, params.get("cat"));

  const withParams = useCallback(
    (path: string, patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) next.delete(k);
        else next.set(k, v);
      }
      const q = next.toString();
      return q ? `${path}?${q}` : path;
    },
    [params],
  );

  /** サイドメニューのリンク：タブだけ引き継ぐ */
  const hrefFor = useCallback((path: string) => (tab === "all" ? path : `${path}?cat=${tab}`), [tab]);

  const setTab = useCallback(
    (next: TabId) => router.replace(withParams(pathname, { cat: next === "all" ? null : next }), { scroll: false }),
    [router, withParams, pathname],
  );

  const open = params.get("open");
  const fresh = params.get("new");
  let drawer: DrawerTarget = null;
  if (open?.startsWith("ms_") || (open && data.milestones.some((m) => m.milestone_id === open))) {
    drawer = data.milestones.some((m) => m.milestone_id === open) ? { kind: "milestone", id: open } : null;
  } else if (open) {
    drawer = data.initiatives.some((i) => i.initiative_id === open) ? { kind: "initiative", id: open } : null;
  } else if (fresh === "project") {
    drawer = { kind: "new_initiative", category_id: params.get("in_cat") ?? undefined, lane_id: params.get("in_lane") ?? undefined };
  } else if (fresh === "milestone") {
    drawer = { kind: "new_milestone", category_id: params.get("in_cat") ?? undefined };
  }

  const openDrawer = useCallback(
    (target: DrawerTarget) => {
      const clear = { open: null, new: null, in_cat: null, in_lane: null };
      let patch: Record<string, string | null> = clear;
      if (target?.kind === "initiative" || target?.kind === "milestone") patch = { ...clear, open: target.id };
      if (target?.kind === "new_initiative") patch = { ...clear, new: "project", in_cat: target.category_id ?? null, in_lane: target.lane_id ?? null };
      if (target?.kind === "new_milestone") patch = { ...clear, new: "milestone", in_cat: target.category_id ?? null };
      router.replace(withParams(pathname, patch), { scroll: false });
    },
    [router, withParams, pathname],
  );

  return { tab, setTab, hrefFor, drawer, openDrawer, pathname };
}
