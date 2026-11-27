import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

interface PoView {
  poId?: string;
  supplierId?: string;
  status?: string;
  totalCents?: number;
}

function PurchaseOrderCardApp() {
  const [po, setPo] = useState<PoView>({});
  const theme = useDocumentTheme();
  const { app, isConnected, error } = useApp({
    appInfo: { name: "StockroomPurchaseOrderCard", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        const sc = result.structuredContent as PoView | undefined;
        if (sc) setPo(sc);
      };
    },
  });
  useHostStyleVariables(app, app?.getHostContext());
  if (error) return <div>Error: {error.message}</div>;
  if (!isConnected) return <div>Loading purchase order...</div>;
  return (
    <div style={{ fontFamily: "system-ui", padding: 16, color: theme === "dark" ? "#f4f4f5" : "#18181b" }}>
      <h3 style={{ margin: "0 0 8px" }}>Purchase Order {po.poId ?? "—"}</h3>
      <div>Supplier: {po.supplierId ?? "—"}</div>
      <div>Status: {po.status ?? "pending"}</div>
      <div>Total: ${((po.totalCents ?? 0) / 100).toFixed(2)}</div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<PurchaseOrderCardApp />);
