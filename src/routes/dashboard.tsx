import { createFileRoute } from "@tanstack/react-router";

import { FlowShell } from "@/components/beanz/flow-shell";
import { FullScreenLoading } from "@/components/beanz/states";
import { DashboardCharts } from "@/components/beanz/web-dashboard";
import { roleLabel } from "@/pos/dashboard";
import { useFlowGuard, useSession } from "@/session/session-provider";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard · BeanzPOS" },
      { name: "description", content: "Today's sales, payments and top selling items in charts." },
      { property: "og:title", content: "Dashboard · BeanzPOS" },
      { property: "og:description", content: "Today's sales, payments and top selling items in charts." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DashboardPage,
});

function DashboardPage() {
  const allowed = useFlowGuard("/pos");
  const { session, company, branch } = useSession();
  if (!allowed || !session || !company || !branch) return <FullScreenLoading />;
  return (
    <FlowShell bare title="Dashboard" description={<>{session.user.displayName} · {roleLabel(company.role)} · {company.name}, {branch.name}</>}>
      <DashboardCharts session={session} company={company} branch={branch} />
    </FlowShell>
  );
}
