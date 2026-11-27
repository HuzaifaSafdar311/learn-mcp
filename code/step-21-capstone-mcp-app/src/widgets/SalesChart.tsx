import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

interface SummaryRow {
  label: string;
  revenue_cents: number;
}

function SalesChartApp() {
  const [rows, setRows] = useState<SummaryRow[]>([]);
  const [groupBy, setGroupBy] = useState("month");
  const theme = useDocumentTheme();

  const { app, isConnected, error } = useApp({
    appInfo: { name: "StockroomSalesChart", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        const sc = result.structuredContent as
          | { groupBy?: string; rows?: SummaryRow[] }
          | undefined;
        if (sc?.groupBy) setGroupBy(sc.groupBy);
        if (sc?.rows) setRows(sc.rows);
      };
    },
  });

  useHostStyleVariables(app, app?.getHostContext());

  if (error) return <div>Error: {error.message}</div>;
  if (!isConnected) return <div>Loading sales chart...</div>;

  const maxRev = Math.max(1, ...rows.map((r) => r.revenue_cents));

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 12, color: theme === "dark" ? "#eee" : "#111" }}>
      <h3 style={{ margin: "0 0 10px" }}>Sales by {groupBy}</h3>
      {rows.map((r) => (
        <div key={r.label} style={{ marginBottom: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
            <span>{r.label}</span>
            <span>{(r.revenue_cents / 100).toFixed(2)}</span>
          </div>
          <div style={{ background: "#8883", height: 10, borderRadius: 4 }}>
            <div
              style={{
                width: `${Math.round((r.revenue_cents / maxRev) * 100)}%`,
                background: "#2563eb",
                height: 10,
                borderRadius: 4,
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<SalesChartApp />);
