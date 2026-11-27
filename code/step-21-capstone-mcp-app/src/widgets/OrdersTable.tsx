import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

interface OrderRow {
  order_id: string;
  customer_name: string;
  order_date: string;
  status: string;
  total_cents: number;
}

function OrdersTableApp() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const theme = useDocumentTheme();

  const { app, isConnected, error } = useApp({
    appInfo: { name: "StockroomOrdersTable", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        const sc = result.structuredContent as { orders?: OrderRow[] } | undefined;
        if (sc?.orders) setOrders(sc.orders);
      };
    },
  });

  useHostStyleVariables(app, app?.getHostContext());

  if (error) return <div>Error: {error.message}</div>;
  if (!isConnected) return <div>Loading orders...</div>;

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 12, color: theme === "dark" ? "#eee" : "#111" }}>
      <h3 style={{ margin: "0 0 8px" }}>Stockroom Orders ({orders.length})</h3>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr>
            <th align="left">Order</th>
            <th align="left">Customer</th>
            <th align="left">Date</th>
            <th align="left">Status</th>
            <th align="right">Total</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.order_id} style={{ borderTop: "1px solid #8884" }}>
              <td>{o.order_id}</td>
              <td>{o.customer_name}</td>
              <td>{o.order_date}</td>
              <td>{o.status}</td>
              <td align="right">{(o.total_cents / 100).toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<OrdersTableApp />);
