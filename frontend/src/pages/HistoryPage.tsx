import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Trash2 } from "lucide-react";
import { clearHistory, deleteHistoryItem, fetchHistory, type HistoryItem } from "../lib/api";
import { toolById } from "../data/tools";
import { useApp } from "../store/app";

const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function HistoryPage() {
  const user = useApp((s) => s.user);
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!user) {
      setLoading(false);
      return;
    }
    setLoading(true);
    fetchHistory()
      .then(setItems)
      .catch((e) => setError(e instanceof Error ? e.message : "Could not load history."))
      .finally(() => setLoading(false));
  }, [user]);

  const removeOne = async (id: string) => {
    await deleteHistoryItem(id);
    setItems((prev) => prev.filter((x) => x.id !== id));
  };

  const removeAll = async () => {
    await clearHistory();
    setItems([]);
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
      <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-mute hover:text-ink">
        <ArrowLeft size={14} /> All tools
      </Link>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Recently processed</h1>
          <p className="mt-1 text-sm text-mute">Metadata only (tool, filenames, output size, timestamp). Document files are never stored on the server.</p>
        </div>
        {user && items.length > 0 && (
          <button type="button" onClick={removeAll} className="rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-red-600 hover:border-red-500">
            Clear history
          </button>
        )}
      </div>

      {!user ? (
        <div className="mt-8 rounded-xl border border-line bg-surface p-6 text-sm text-mute">
          Sign in from the top bar to record and view metadata-only processing history.
        </div>
      ) : loading ? (
        <p className="mt-8 text-sm text-mute">Loading history…</p>
      ) : error ? (
        <p className="mt-8 text-sm text-red-600">{error}</p>
      ) : items.length === 0 ? (
        <div className="mt-8 rounded-xl border border-line bg-surface p-6 text-sm text-mute">
          No processed documents recorded yet. Run any tool while signed in to see it here.
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {items.map((item) => {
            const tool = toolById(item.tool_id);
            return (
              <li key={item.id} className="flex items-center justify-between gap-4 rounded-xl border border-line bg-surface p-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Link to={`/tool/${item.tool_id}`} className="font-display font-semibold hover:text-accent">
                      {tool?.name ?? item.tool_id}
                    </Link>
                    <span className="rounded bg-sunk px-2 py-0.5 text-xs text-mute">{fmtSize(item.output_size)}</span>
                  </div>
                  <p className="mt-1 truncate text-sm text-mute">
                    {item.input_names.join(", ")} → <span className="text-ink">{item.output_name}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-mute">{new Date(item.created_at * 1000).toLocaleString()}</p>
                </div>
                <button type="button" onClick={() => removeOne(item.id)} aria-label="Delete entry" className="rounded-lg p-2 text-mute hover:bg-sunk hover:text-red-500">
                  <Trash2 size={15} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
