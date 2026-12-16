import { createRoot } from "react-dom/client";
import { Inbox, Database, Activity, SunMoon } from "lucide-react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastContainer, ErrorBoundary } from "@/components/shared";
import { HostedApprovals } from "@/components/layout/console-context";
import { HostedRegistry } from "@/hooks/useAgentRegistry";
import { DeploymentSelectorProvider, ToastProvider, useTheme } from "@/hooks";
import { DataSection } from "@/pages/DataSection";
import { ApprovalInbox } from "@/pages/ApprovalInbox";
import { OperationsSection } from "@/pages/OperationsSection";
import "./index.css";

// A single purchased deployment. Only ship screens backed by bi-edge.
const sections = [
  { path: "/inbox", label: "Inbox", icon: Inbox },
  { path: "/data", label: "Leads", icon: Database },
  { path: "/operations", label: "Operations", icon: Activity },
];
function navigate(path: string) {
  if (sections.some(item => item.path === path)) window.location.assign(path);
}
function HostedConsole() {
  const { toggleTheme } = useTheme();
  const current = location.pathname === "/" ? "/inbox" : location.pathname;
  return <div className="mx-auto max-w-7xl px-4 pb-10 sm:px-8">
    <header className="mb-6 flex flex-wrap items-center gap-4 border-b border-border py-4">
      <strong className="text-xl tracking-tight text-foreground">Calla</strong>
      <nav className="order-last flex w-full flex-wrap gap-1 sm:order-none sm:w-auto" aria-label="Calla">
        {sections.map(({ path, label, icon: Icon }) =>
          <a key={path} href={path} aria-current={current === path ? "page" : undefined}
            className="flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-muted aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground">
            <Icon size={16} />{label}
          </a>)}
      </nav>
      <button type="button" className="ml-auto p-2" aria-label="Switch theme" onClick={toggleTheme}><SunMoon size={18}/></button>
    </header>
    <main>
      {current === "/data" ? <DataSection /> :
        current === "/operations" ? <OperationsSection onNavigate={navigate} /> :
          <HostedApprovals><ApprovalInbox onNavigate={navigate} /></HostedApprovals>}
    </main>
  </div>;
}

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <ToastProvider><ToastContainer /><HostedRegistry><DeploymentSelectorProvider>
      <ErrorBoundary><HostedConsole /></ErrorBoundary>
    </DeploymentSelectorProvider></HostedRegistry></ToastProvider>
  </QueryClientProvider>,
);
