import type { User } from "firebase/auth";

const backendUrl = import.meta.env.VITE_BACKEND_URL || "http://localhost:8000";

export type BackendStatus = "idle" | "connecting" | "connected" | "error";

function websocketUrl(token: string) {
  const url = new URL(backendUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = `${url.pathname.replace(/\/$/, "")}/ws/${encodeURIComponent(token)}`;
  return url.toString();
}

export async function connectBackend(
  user: User,
  handlers: {
    onStatus: (status: BackendStatus, message?: string) => void;
    onMessage?: (message: { type?: string; message?: string }) => void;
  },
) {
  handlers.onStatus("connecting");
  const token = await user.getIdToken();
  const socket = new WebSocket(websocketUrl(token));

  socket.addEventListener("open", () => handlers.onStatus("connected"));
  socket.addEventListener("message", (event) => {
    try {
      handlers.onMessage?.(JSON.parse(event.data) as { type?: string; message?: string });
    } catch {
      handlers.onMessage?.({ type: "message", message: event.data });
    }
  });
  socket.addEventListener("error", () => {
    handlers.onStatus(
      "error",
      `Could not connect to ${backendUrl}. Check that your server is running.`,
    );
  });
  socket.addEventListener("close", () => handlers.onStatus("idle"));

  return socket;
}
