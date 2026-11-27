import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

interface StockRow {
  id: string;
  sku: string;
  name: string;
  stockQty: number;
  reorderPoint: number;
  status: string;
}

function StockTableApp() {
  const [items, setItems] = useState<StockRow[]>([]);
  const theme = useDocumentTheme();
  const { app, isConnected, error } = useApp({
    appInfo: { name: "StockroomStockTable", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        const sc = result.structuredContent as { items?: StockRow[] } | undefined;
        if (sc?.items) setItems(sc.items);
      };
    },
  });
  useHostStyleVariables(app, app?.getHostContext());
  if (error) return <div>Error: {error.message}</div>;
  if (!isConnected) return <div>Loading stock table...</div>;
  const isDark = theme === "dark";
  return (
    <div style={{ fontFamily: "system-ui", padding: 16, color: isDark ? "#f4f4f5" : "#18181b" }}>
      <h3 style={{ margin: "0 0 12px" }}>Stockroom Inventory ({items.length})</h3>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr>
            <th align="left">SKU</th>
            <th align="left">Product</th>
            <th align="right">Qty</th>
            <th align="right">Reorder At</th>
            <th align="left">Status</th>
          </tr>
        </thead>
        <tbody>
          {items.map((row) => (
            <tr key={row.id} style={{ borderTop: "1px solid #3f3f46" }}>
              <td>{row.sku}</td>
              <td>{row.name}</td>
              <td align="right">{row.stockQty}</td>
              <td align="right">{row.reorderPoint}</td>
              <td>{row.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StockTableApp />);
