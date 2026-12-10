export interface UserProfile {
  id: string;
  email: string;
  name: string;
  created_at: number;
}

export interface HistoryItem {
  id: string;
  tool_id: string;
  input_names: string[];
  output_name: string;
  output_size: number;
  status: string;
  summary: string;
  created_at: number;
}

export interface JobResponse {
  job_id: string;
  tool_id: string;
  filename: string;
  media_type: string;
  size_bytes: number;
  download_url: string;
  preview: Record<string, unknown>;
  expires_in_seconds: number;
}

export interface Capabilities {
  max_upload_mb: number;
  rate_limit_per_minute: number;
  llm_configured: boolean;
  server_tools: string[];
}

const TOKEN_KEY = "sheaf-auth-token";

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

function authHeaders(): Record<string, string> {
  const tok = getStoredToken();
  return tok ? { Authorization: `Bearer ${tok}` } : {};
}

async function parseError(resp: Response): Promise<string> {
  try {
    const data = await resp.json();
    if (typeof data?.detail === "string") return data.detail;
  } catch {
    /* ignore */
  }
  return `Request failed (${resp.status})`;
}

export async function fetchCapabilities(): Promise<Capabilities> {
  const resp = await fetch("/api/v1/tools/capabilities");
  if (!resp.ok) throw new Error(await parseError(resp));
  return resp.json();
}

export async function runServerTool(
  toolId: string,
  files: File[],
  options: Record<string, unknown>,
): Promise<{ job: JobResponse; blob: Blob }> {
  const form = new FormData();
  for (const f of files) form.append("files", f, f.name);
  form.append("options", JSON.stringify(options));

  const resp = await fetch(`/api/v1/jobs/${encodeURIComponent(toolId)}`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
  if (!resp.ok) throw new Error(await parseError(resp));
  const job: JobResponse = await resp.json();

  // Fetch output immediately into browser memory so server deletes ephemeral job dir right away.
  const dl = await fetch(job.download_url, { headers: authHeaders() });
  if (!dl.ok) throw new Error(await parseError(dl));
  const blob = await dl.blob();
  return { job, blob };
}

export async function fetchSession(): Promise<UserProfile | null> {
  const resp = await fetch("/api/v1/auth/session", { headers: authHeaders() });
  if (!resp.ok) return null;
  const data = await resp.json();
  return data.user ?? null;
}

export async function registerUser(email: string, name: string, password: string): Promise<UserProfile> {
  const resp = await fetch("/api/v1/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, name, password }),
  });
  if (!resp.ok) throw new Error(await parseError(resp));
  const data = await resp.json();
  setStoredToken(data.token);
  return data.user;
}

export async function loginUser(email: string, password: string): Promise<UserProfile> {
  const resp = await fetch("/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!resp.ok) throw new Error(await parseError(resp));
  const data = await resp.json();
  setStoredToken(data.token);
  return data.user;
}

export async function logoutUser(): Promise<void> {
  await fetch("/api/v1/auth/logout", { method: "POST", headers: authHeaders() });
  setStoredToken(null);
}

export async function fetchHistory(): Promise<HistoryItem[]> {
  const resp = await fetch("/api/v1/history", { headers: authHeaders() });
  if (!resp.ok) throw new Error(await parseError(resp));
  const data = await resp.json();
  return data.items ?? [];
}

export async function recordBrowserHistory(payload: {
  tool_id: string;
  input_names: string[];
  output_name: string;
  output_size: number;
  summary?: string;
}): Promise<void> {
  if (!getStoredToken()) return;
  try {
    await fetch("/api/v1/history", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders() },
      body: JSON.stringify(payload),
    });
  } catch {
    /* non-blocking */
  }
}

export async function deleteHistoryItem(id: string): Promise<void> {
  const resp = await fetch(`/api/v1/history/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!resp.ok) throw new Error(await parseError(resp));
}

export async function clearHistory(): Promise<void> {
  const resp = await fetch("/api/v1/history", { method: "DELETE", headers: authHeaders() });
  if (!resp.ok) throw new Error(await parseError(resp));
}
