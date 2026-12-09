import { AppShell } from '@/components/app-shell';
import { Providers } from '@/components/providers';
import { ToastProvider } from '@/components/toast';

/**
 * Every authenticated page renders through here. It reads nothing from the request — the door
 * is src/proxy.ts, which turns away anyone without a valid session before a page is served —
 * so the shell and the pages are static files, served from the edge.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers>
      {/* Above the shell so the shell and everything it renders share one. */}
      <ToastProvider>
        <AppShell>{children}</AppShell>
      </ToastProvider>
    </Providers>
  );
}
