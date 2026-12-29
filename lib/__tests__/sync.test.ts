import { describe, expect, it, vi } from "vitest";
import { diffData, isEmptyChange } from "@/lib/changes";
import { addTask, deleteInitiative, updateInitiative } from "@/lib/ops";
import { buildSeed } from "@/lib/seed";
import { SyncError, SyncStore, type Transport } from "@/lib/sync";

const NOW = "2026-12-29T10:00:00+09:00";
const seed = () => buildSeed(NOW);

function setup(over: Partial<Transport> = {}) {
  const t = {
    load: vi.fn<Transport["load"]>(over.load ?? (async () => seed())),
    save: vi.fn<Transport["save"]>(over.save ?? (async () => NOW)),
    replace: vi.fn<Transport["replace"]>(over.replace ?? (async () => NOW)),
  };
  return { t, store: new SyncStore(t) };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const title = (s: SyncStore) => s.getState().data!.initiatives[0].title;
const rename = (name: string) => (d: ReturnType<typeof seed>, now: string) => updateInitiative(d, "ini_maestro_beta", { title: name }, now);

describe("変わった分だけを取り出す", () => {
  it("変えた1件と、その親だけを送る", () => {
    const a = seed();
    const cs = diffData(a, addTask(a, "ini_corp_plan", "t", "2026-12-30T10:00:00+09:00"));
    expect(cs.upserts.initiative_tasks).toHaveLength(1);
    expect(cs.upserts.initiatives?.map((i) => i.initiative_id)).toEqual(["ini_corp_plan"]);
    expect(Object.keys(cs.upserts)).toHaveLength(2);
    expect(cs.deletes).toEqual({});
  });
  it("消した件は ID を送る。同じ中身なら何も送らない", () => {
    const a = seed();
    expect(diffData(a, deleteInitiative(a, "ini_corp_plan")).deletes).toEqual({ initiatives: ["ini_corp_plan"] });
    expect(isEmptyChange(diffData(a, seed()))).toBe(true);
    expect(diffData(a, { ...a, me_member_id: null }).me_member_id).toBeNull();
  });
});

describe("保存先とそろえる", () => {
  it("変更はすぐ画面に出て、裏で保存する。保存中の変更も続けて送る", async () => {
    let done = () => {};
    const save = vi.fn(() => new Promise<string>((r) => (done = () => r(NOW))));
    const { store } = setup({ save });
    await store.refresh();
    expect(store.update(rename("A"))).toBe(true);
    expect(title(store)).toBe("A");
    store.update(rename("B"));
    expect(save).toHaveBeenCalledTimes(1);
    done();
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    expect(store.dirty).toBe(true);
    done();
    await settle();
    expect(store.dirty).toBe(false);
    expect(store.getState().saving).toBe(false);
  });
  it("つながらないときは見るだけ。つながると戻る", async () => {
    const { t, store } = setup();
    await store.refresh();
    t.load.mockRejectedValueOnce(new SyncError("切れた", "network"));
    await store.refresh();
    expect(store.getState()).toMatchObject({ phase: "ready", offline: "切れた" });
    expect(store.update(rename("A"))).toBe(false);
    expect(title(store)).not.toBe("A");
    await store.refresh();
    expect(store.update(rename("A"))).toBe(true);
  });
  it("保存に失敗した変更は残し、もう一度保存できる。その間は読み直しで消さない", async () => {
    const { t, store } = setup();
    await store.refresh();
    t.save.mockRejectedValueOnce(new SyncError("切れた", "network"));
    store.update(rename("A"));
    await settle();
    expect(store.getState().saveError).toBe("切れた");
    await store.refresh();
    expect(title(store)).toBe("A");
    expect(store.update(rename("B"))).toBe(false);
    await store.retrySave();
    expect(store.getState()).toMatchObject({ saveError: null, offline: null });
    expect(t.save).toHaveBeenCalledTimes(2);
  });
  it("保存できない変更をやめると、保存済みのデータに戻る", async () => {
    const { t, store } = setup();
    await store.refresh();
    const before = title(store);
    t.save.mockRejectedValueOnce(new SyncError("だめ", "refused"));
    store.update(rename("A"));
    await settle();
    await store.discard();
    expect(title(store)).toBe(before);
    expect(store.canEdit).toBe(true);
  });
  it("読み直している間に変えた分は、読み直しで消えない", async () => {
    const { t, store } = setup();
    await store.refresh();
    let done = () => {};
    t.load.mockImplementationOnce(() => new Promise((r) => (done = () => r(seed()))));
    const p = store.refresh();
    store.update(rename("A"));
    await settle();
    done();
    await p;
    expect(title(store)).toBe("A");
  });
  it("空のときは初めの画面。入れ替えに失敗したら、いまのデータは変えない", async () => {
    const empty = { ...seed(), categories: [], lanes: [], members: [], initiatives: [], milestones: [] };
    const { t, store } = setup({ load: vi.fn(async () => empty) });
    await store.refresh();
    expect(store.getState().phase).toBe("empty");
    expect(await store.replace(seed())).toBeNull();
    expect(t.replace).toHaveBeenLastCalledWith(expect.anything(), true);
    expect(store.getState().phase).toBe("ready");
    t.replace.mockRejectedValueOnce(new SyncError("だめ", "refused"));
    expect(await store.replace(empty)).toBe("だめ");
    expect(store.getState().data!.initiatives).toHaveLength(8);
  });
});
