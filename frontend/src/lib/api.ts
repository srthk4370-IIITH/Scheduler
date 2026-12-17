import { logWire, updateWire } from "./wire";

export const BACKEND_URL = (
  import.meta.env.VITE_BACKEND_URL || "http://localhost:8000"
).replace(/\/$/, "");

type TokenSource = () => Promise<string>;
let tokenSource: TokenSource = () => Promise.reject(new Error("Not signed in."));

export const setTokenSource = (source: TokenSource) => {
  tokenSource = source;
};
export const getToken = () => tokenSource();

export class ApiError extends Error {
  /** 0 means the browser never got a readable response. */
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const UNREADABLE =
  "No readable response. The server is not running, or this endpoint crashed with a 500. The uvicorn terminal says which.";

/**
 * Sends the Firebase token in the `Authorization: Bearer` header so tokens never
 * appear in server URL logs.
 */
export async function rest<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  const token = await getToken();
  const isForm = body instanceof FormData;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (!isForm && body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  const entry = logWire({
    channel: "REST",
    label: `${method} ${path}`,
    sent: isForm ? { files: body.getAll("files").map((file) => (file as File).name) } : body,
  });

  let response: Response;
  try {
    response = await fetch(BACKEND_URL + path, {
      method,
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
      headers,
    });
  } catch {
    // FastAPI's own 500 page skips the CORS middleware, so a crash inside an
    // endpoint looks the same as a dead server from here.
    updateWire(entry, { got: UNREADABLE, status: 0, verdict: "failed", ms: elapsed() });
    throw new ApiError(UNREADABLE, 0);
  }

  const text = await response.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    // Plain text body, keep as is.
  }
  updateWire(entry, {
    got: data,
    status: response.status,
    verdict: response.ok ? "ok" : "failed",
    ms: elapsed(),
  });

  if (!response.ok) {
    const detail = (data as { detail?: unknown } | null)?.detail;
    throw new ApiError(
      typeof detail === "string" ? detail : `The server answered ${response.status}.`,
      response.status,
    );
  }
  return data as T;
}
