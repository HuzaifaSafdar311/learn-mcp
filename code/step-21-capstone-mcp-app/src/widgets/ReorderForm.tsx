import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

function ReorderFormApp() {
  const [supplierId, setSupplierId] = useState("sup_1");
  const [productId, setProductId] = useState("prod_1");
  const [qty, setQty] = useState(20);
  const [msg, setMsg] = useState("");
  const theme = useDocumentTheme();
  const { app, isConnected, error } = useApp({
    appInfo: { name: "StockroomReorderForm", version: "0.1.0" },
    capabilities: {},
  });
  useHostStyleVariables(app, app?.getHostContext());
  if (error) return <div>Error: {error.message}</div>;
  if (!isConnected) return <div>Loading reorder form...</div>;

  async function submit() {
    if (!app) return;
    await app.callServerTool({
      name: "create_purchase_order",
      arguments: { supplierId, items: [{ productId, qty }] },
    });
    setMsg(`Submitted PO for ${qty}x ${productId}`);
  }

  return (
    <div style={{ fontFamily: "system-ui", padding: 16, color: theme === "dark" ? "#f4f4f5" : "#18181b" }}>
      <h3 style={{ margin: "0 0 12px" }}>Reorder Stock</h3>
      <div style={{ display: "grid", gap: 8, maxWidth: 280 }}>
        <input value={supplierId} onChange={(e) => setSupplierId(e.target.value)} placeholder="Supplier ID" />
        <input value={productId} onChange={(e) => setProductId(e.target.value)} placeholder="Product ID" />
        <input type="number" value={qty} onChange={(e) => setQty(Number(e.target.value))} min={1} />
        <button type="button" onClick={submit}>Create Purchase Order</button>
        {msg && <div style={{ fontSize: 12 }}>{msg}</div>}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<ReorderFormApp />);
