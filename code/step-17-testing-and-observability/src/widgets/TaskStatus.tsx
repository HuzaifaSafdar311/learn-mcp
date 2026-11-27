import { useApp, useDocumentTheme, useHostStyleVariables } from "@modelcontextprotocol/ext-apps/react";
import { useState } from "react";
import { createRoot } from "react-dom/client";

interface TaskViewState {
  taskId?: string;
  status?: string;
  summary?: { order_count?: number; revenue_cents?: number };
}

function TaskStatusApp() {
  const [state, setState] = useState<TaskViewState>({});
  const theme = useDocumentTheme();

  const { app, isConnected, error } = useApp({
    appInfo: { name: "StockroomTaskStatus", version: "0.1.0" },
    capabilities: {},
    onAppCreated(instance) {
      instance.ontoolresult = (result) => {
        const sc = result.structuredContent as TaskViewState | undefined;
        if (sc) setState(sc);
      };
    },
  });

  useHostStyleVariables(app, app?.getHostContext());

  if (error) return <div>Error: {error.message}</div>;
  if (!isConnected) return <div>Loading task status...</div>;

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 12, color: theme === "dark" ? "#eee" : "#111" }}>
      <h3 style={{ margin: "0 0 8px" }}>Task {state.taskId ?? "Status"}</h3>
      <div>Status: <strong>{state.status ?? "unknown"}</strong></div>
      {state.summary && (
        <div style={{ marginTop: 8, fontSize: 13 }}>
          Orders: {state.summary.order_count ?? 0} · Revenue: {((state.summary.revenue_cents ?? 0) / 100).toFixed(2)}
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<TaskStatusApp />);
