import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Theme = "light" | "dark" | "system";

interface Preferences {
  theme: Theme;
  workspaceId: string | null;
  setTheme: (theme: Theme) => void;
  setWorkspaceId: (id: string | null) => void;
}

/** UI preferences only: nothing sensitive is persisted to localStorage. */
export const usePreferences = create<Preferences>()(
  persist(
    (set) => ({
      theme: "system",
      workspaceId: null,
      setTheme: (theme) => set({ theme }),
      setWorkspaceId: (workspaceId) => set({ workspaceId }),
    }),
    { name: "docuflow.prefs", version: 1 },
  ),
);

export function applyTheme(theme: Theme): void {
  const dark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}
