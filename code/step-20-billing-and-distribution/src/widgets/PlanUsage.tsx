import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

interface PlanUsageView {
  planId?: string;
  planName?: string;
  used?: number;
  monthlyLimit?: number;
  upgradeUrl?: string;
}

function PlanUsageApp() {
  const [data, setData] = useState<PlanUsageView>({});
  const theme = useDocumentTheme();

  const { app, isConnected, error } = useApp({
    appInfo: { name: "StockroomPlanUsage", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        const sc = result.structuredContent as PlanUsageView | undefined;
        if (sc) setData(sc);
      };
    },
  });

  useHostStyleVariables(app, app?.getHostContext());

  if (error) return <div>Error: {error.message}</div>;
  if (!isConnected) return <div>Loading plan usage...</div>;

  const pct = data.monthlyLimit ? Math.min(100, Math.round(((data.used ?? 0) / data.monthlyLimit) * 100)) : 0;
  const isDark = theme === "dark";
  return (
    <div style={{ fontFamily: "system-ui", padding: 16, color: isDark ? "#f4f4f5" : "#18181b" }}>
      <h3 style={{ margin: "0 0 8px" }}>Plan: {data.planName ?? data.planId ?? "Free"}</h3>
      <div style={{ fontSize: 13, marginBottom: 8 }}>
        Monthly Usage: {data.used ?? 0} / {data.monthlyLimit ?? 100} ({pct}%)
      </div>
      <div style={{ height: 8, background: "#27272a", borderRadius: 4, overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: "#3b82f6" }} />
      </div>
      {data.upgradeUrl && (
        <p style={{ marginTop: 12, fontSize: 12 }}>
          Upgrade: <a href={data.upgradeUrl} target="_blank" rel="noreferrer">{data.upgradeUrl}</a>
        </p>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<PlanUsageApp />);
