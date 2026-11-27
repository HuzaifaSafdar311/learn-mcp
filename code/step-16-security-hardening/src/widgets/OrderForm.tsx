import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

function OrderFormApp() {
  const [customerId, setCustomerId] = useState("cust_1");
  const [productId, setProductId] = useState("prod_1");
  const [quantity, setQuantity] = useState(1);
  const [status, setStatus] = useState("");
  const theme = useDocumentTheme();

  const { app, isConnected, error } = useApp({
    appInfo: { name: "StockroomOrderForm", version: "0.1.0" },
    capabilities: {},
  });

  useHostStyleVariables(app, app?.getHostContext());

  if (error) return <div>Error: {error.message}</div>;
  if (!isConnected || !app) return <div>Loading order form...</div>;

  async function submitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!app) return;
    setStatus("Submitting...");
    const res = await app.callServerTool({
      name: "create_order",
      arguments: { customerId, items: [{ productId, quantity }] },
    });
    const first = res.content[0];
    setStatus(first && "text" in first ? first.text : "Done");
  }

  return (
    <form onSubmit={submitOrder} style={{ fontFamily: "system-ui, sans-serif", padding: 12, color: theme === "dark" ? "#eee" : "#111" }}>
      <h3 style={{ margin: "0 0 8px" }}>New Sales Order</h3>
      <div style={{ display: "grid", gap: 8, maxWidth: 280 }}>
        <input value={customerId} onChange={(e) => setCustomerId(e.target.value)} placeholder="Customer ID" />
        <input value={productId} onChange={(e) => setProductId(e.target.value)} placeholder="Product ID" />
        <input type="number" min={1} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} />
        <button type="submit">Create Order</button>
        {status && <div style={{ fontSize: 12 }}>{status}</div>}
      </div>
    </form>
  );
}

createRoot(document.getElementById("root")!).render(<OrderFormApp />);
