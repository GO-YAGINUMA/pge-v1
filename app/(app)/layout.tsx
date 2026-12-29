import { Suspense } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { DataStoreProvider } from "@/components/store/DataStore";

/** データはブラウザ（localStorage）にあるので、画面はすべてブラウザ側で組み立てる */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <DataStoreProvider>
      <Suspense fallback={<div className="p-6 text-sm text-ink-muted">読み込んでいます…</div>}>
        <AppShell>{children}</AppShell>
      </Suspense>
    </DataStoreProvider>
  );
}
