import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

interface KpiSnapshot {
  period?: string;
  revenueCents?: number;
  orderCount?: number;
  avgOrderCents?: number;
}

function KpiCardApp() {
  const [kpi, setKpi] = useState<KpiSnapshot>({});
  const theme = useDocumentTheme();

  const { app, isConnected, error } = useApp({
    appInfo: { name: "StockroomKpiCard", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        const sc = result.structuredContent as KpiSnapshot | undefined;
        if (sc) setKpi(sc);
      };
    },
  });

  useHostStyleVariables(app, app?.getHostContext());

  if (error) return <div>Error: {error.message}</div>;
  if (!isConnected) return <div>Loading KPIs...</div>;

  const isDark = theme === "dark";
  return (
    <div style={{ fontFamily: "system-ui", padding: 16, color: isDark ? "#f4f4f5" : "#18181b" }}>
      <h3 style={{ margin: "0 0 12px" }}>Stockroom KPIs ({kpi.period ?? "30d"})</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12 }}>
        <div style={{ padding: 12, borderRadius: 8, border: "1px solid #3f3f46" }}>
          <div style={{ fontSize: 12, opacity: 0.7 }}>Revenue</div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>${((kpi.revenueCents ?? 0) / 100).toFixed(2)}</div>
        </div>
        <div style={{ padding: 12, borderRadius: 8, border: "1px solid #3f3f46" }}>
          <div style={{ fontSize: 12, opacity: 0.7 }}>Orders</div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{kpi.orderCount ?? 0}</div>
        </div>
        <div style={{ padding: 12, borderRadius: 8, border: "1px solid #3f3f46" }}>
          <div style={{ fontSize: 12, opacity: 0.7 }}>Avg Order</div>
          <div style={{ fontSize: 20, fontWeight: 700 }}>${((kpi.avgOrderCents ?? 0) / 100).toFixed(2)}</div>
        </div>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<KpiCardApp />);
