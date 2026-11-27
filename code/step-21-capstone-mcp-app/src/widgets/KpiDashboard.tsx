import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

interface InventoryKpi {
  totalSkus?: number;
  lowStockCount?: number;
  outOfStockCount?: number;
  openPoCount?: number;
}

function KpiDashboardApp() {
  const [kpi, setKpi] = useState<InventoryKpi>({});
  const theme = useDocumentTheme();
  const { app, isConnected, error } = useApp({
    appInfo: { name: "StockroomInventoryKpis", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        const sc = result.structuredContent as InventoryKpi | undefined;
        if (sc) setKpi(sc);
      };
    },
  });
  useHostStyleVariables(app, app?.getHostContext());
  if (error) return <div>Error: {error.message}</div>;
  if (!isConnected) return <div>Loading inventory dashboard...</div>;
  return (
    <div style={{ fontFamily: "system-ui", padding: 16, color: theme === "dark" ? "#f4f4f5" : "#18181b" }}>
      <h3 style={{ margin: "0 0 12px" }}>Stockroom Inventory Health</h3>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
        <div>SKUs: <strong>{kpi.totalSkus ?? 0}</strong></div>
        <div>Low Stock: <strong>{kpi.lowStockCount ?? 0}</strong></div>
        <div>Out of Stock: <strong>{kpi.outOfStockCount ?? 0}</strong></div>
        <div>Open POs: <strong>{kpi.openPoCount ?? 0}</strong></div>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<KpiDashboardApp />);
