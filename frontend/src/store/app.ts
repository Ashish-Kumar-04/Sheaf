import { create } from "zustand";
import { fetchSession, logoutUser, type UserProfile } from "../lib/api";

const read = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage unavailable */
  }
};

interface AppState {
  favorites: string[];
  recents: string[];
  /** Files dropped on the homepage. Held in memory only; never uploaded until a tool runs. */
  tray: File[];
  user: UserProfile | null;
  authChecked: boolean;
  toggleFavorite: (id: string) => void;
  pushRecent: (id: string) => void;
  addToTray: (f: File[]) => void;
  removeFromTray: (i: number) => void;
  clearTray: () => void;
  setUser: (u: UserProfile | null) => void;
  refreshSession: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const useApp = create<AppState>((set, get) => ({
  favorites: read("sheaf-favorites", []),
  recents: read("sheaf-recents", []),
  tray: [],
  user: null,
  authChecked: false,
  toggleFavorite: (id) => {
    const f = get().favorites;
    const n = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
    write("sheaf-favorites", n);
    set({ favorites: n });
  },
  pushRecent: (id) => {
    const n = [id, ...get().recents.filter((x) => x !== id)].slice(0, 6);
    write("sheaf-recents", n);
    set({ recents: n });
  },
  addToTray: (f) =>
    set((s) => {
      const key = (x: File) => `${x.name}:${x.size}:${x.lastModified}`;
      const have = new Set(s.tray.map(key));
      return { tray: [...s.tray, ...f.filter((x) => !have.has(key(x)))] };
    }),
  removeFromTray: (i) => set((s) => ({ tray: s.tray.filter((_, j) => j !== i) })),
  clearTray: () => set({ tray: [] }),
  setUser: (user) => set({ user, authChecked: true }),
  refreshSession: async () => {
    const user = await fetchSession();
    set({ user, authChecked: true });
  },
  signOut: async () => {
    await logoutUser();
    set({ user: null });
  },
}));
