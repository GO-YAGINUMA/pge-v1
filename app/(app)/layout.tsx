import { Suspense } from "react";
import { ReasonPrompt } from "@/components/changes/ReasonPrompt";
import { AppShell } from "@/components/shell/AppShell";
import { DataStoreProvider } from "@/components/store/DataStore";

/** データは開いてから /api/data で読むので、画面はすべてブラウザ側で組み立てる */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <DataStoreProvider dock={<Suspense><ReasonPrompt /></Suspense>}>
      <Suspense fallback={<div className="p-6 text-sm text-ink-muted">読み込んでいます…</div>}>
        <AppShell>{children}</AppShell>
      </Suspense>
    </DataStoreProvider>
  );
}
