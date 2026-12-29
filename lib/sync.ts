/**
 * 画面のデータと保存先をそろえる（React を知らない部分。components/store/DataStore.tsx から使う）。
 *
 * - 変更は先に画面へ出し、変わった分だけを裏で保存する
 * - つながらないとき・保存に失敗したときは「見るだけ」にし、変更を受け付けない
 * - 画面に戻ったときは読み直す。保存していない変更があるうちは読み直さない（消さないため）
 */
import { diffData, isEmptyChange, type ChangeSet } from "@/lib/changes";
import { nowJst } from "@/lib/dates";
import type { PgeData } from "@/lib/types";

/** kind: network＝つながらない、server＝保存先の都合、refused＝内容を受け付けてもらえない */
export class SyncError extends Error {
  constructor(
    message: string,
    readonly kind: "network" | "server" | "refused",
  ) {
    super(message);
  }
}

export interface Transport {
  load(): Promise<PgeData>;
  save(changes: ChangeSet): Promise<string>;
  replace(data: PgeData, expectEmpty: boolean): Promise<string>;
}

export interface SyncState {
  phase: "loading" | "load_failed" | "empty" | "ready";
  data: PgeData | null;
  /** つながらない理由。null はつながっている */
  offline: string | null;
  saving: boolean;
  /** 保存に失敗して、手元にだけ残っている変更があるときの理由 */
  saveError: string | null;
}

export type SavedListener = (at: string, changes: ChangeSet) => void;

const asSyncError = (e: unknown) => (e instanceof SyncError ? e : new SyncError("予期しないエラーが起きました", "server"));

export class SyncStore {
  private state: SyncState = { phase: "loading", data: null, offline: null, saving: false, saveError: null };
  /** 保存先にあると分かっているデータ。state.data との差が「まだ保存していない変更」 */
  private saved: PgeData | null = null;
  private loading: Promise<void> | null = null;
  private listeners = new Set<() => void>();

  private savedListeners = new Set<SavedListener>();

  constructor(private readonly transport: Transport) {}

  /** 1回保存するたびに、保存先の日時と、変わった分を知らせる（変更理由を聞くため） */
  onSaved = (listener: SavedListener) => {
    this.savedListeners.add(listener);
    return () => {
      this.savedListeners.delete(listener);
    };
  };

  getState = (): SyncState => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(patch: Partial<SyncState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }

  get dirty(): boolean {
    return this.state.data !== this.saved;
  }

  get canEdit(): boolean {
    const s = this.state;
    return s.phase === "ready" && s.offline === null && s.saveError === null;
  }

  /** 読み直す。終わったときの最新のデータを返す */
  refresh = async (): Promise<PgeData | null> => {
    this.loading ??= this.load().finally(() => {
      this.loading = null;
    });
    await this.loading;
    return this.state.data;
  };

  private async load() {
    if (this.dirty || this.state.saving) return;
    const before = this.state.data;
    try {
      const data = await this.transport.load();
      // 読んでいる間に画面で変えていたら、そちらを残す（次に戻ったときに読み直す）
      if (this.state.data !== before || this.state.saving) return;
      const same = before && before.saved_at === data.saved_at && isEmptyChange(diffData(before, data));
      const next = same ? before : data;
      this.saved = next;
      this.set({ phase: data.categories.length ? "ready" : "empty", data: next, offline: null });
    } catch (e) {
      const { message } = asSyncError(e);
      this.set({ offline: message, phase: this.state.data ? this.state.phase : "load_failed" });
    }
  }

  markOffline = () => this.set({ offline: "インターネットにつながっていません" });

  /** 変更を入れる。受け付けなかったら false */
  update = (fn: (data: PgeData, now: string) => PgeData): boolean => {
    const cur = this.state.data;
    if (!this.canEdit || !cur) return false;
    const now = nowJst();
    const next = fn(cur, now);
    if (next !== cur) {
      this.set({ data: { ...next, saved_at: now } });
      void this.flush();
    }
    return true;
  };

  private async flush() {
    if (this.state.saving) return;
    this.set({ saving: true });
    try {
      while (this.dirty) {
        const target = this.state.data!;
        const changes = diffData(this.saved!, target);
        const at = isEmptyChange(changes) ? null : await this.transport.save(changes);
        this.saved = target;
        if (at) this.savedListeners.forEach((l) => l(at, changes));
      }
      this.set({ saving: false, saveError: null, offline: null });
    } catch (e) {
      const err = asSyncError(e);
      this.set({ saving: false, saveError: err.message, offline: err.kind === "refused" ? this.state.offline : err.message });
    }
  }

  retrySave = () => this.flush();

  /** 保存できていない変更をやめて、保存先のデータに戻す */
  discard = async () => {
    this.set({ data: this.saved, saveError: null });
    await this.refresh();
  };

  /** 全部を入れ替える（取り込み・初期化）。失敗したら理由を返し、いまのデータは変えない */
  replace = async (data: PgeData): Promise<string | null> => {
    const first = this.state.phase === "empty";
    if (!first && !this.canEdit) return "いまは変更できません";
    if (this.dirty || this.state.saving) return "保存の途中です。少し待ってから、もう一度お試しください";
    this.set({ saving: true });
    try {
      const saved_at = await this.transport.replace(data, first);
      this.saved = { ...data, saved_at };
      this.set({ phase: "ready", data: this.saved, saving: false, offline: null });
      return null;
    } catch (e) {
      const err = asSyncError(e);
      this.set({ saving: false, offline: err.kind === "refused" ? this.state.offline : err.message });
      return err.message;
    }
  };
}
