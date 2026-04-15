import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface ConfigState {
  scrollSpeed: number;
  globalOffset: number;
  dimmer: number;
  favorites: string[];

  setScrollSpeed: (v: number) => void;
  setGlobalOffset: (v: number) => void;
  setDimmer: (v: number) => void;
  addFavorite: (url: string) => void;
  removeFavorite: (url: string) => void;
}

export const useConfigStore = create<ConfigState>()(
  persist(
    (set) => ({
      scrollSpeed: 1.0,
      globalOffset: 0,
      dimmer: 70,
      favorites: [],

      setScrollSpeed: (v) => set({ scrollSpeed: Math.max(0.5, Math.min(3.0, v)) }),
      setGlobalOffset: (v) => set({ globalOffset: Math.max(-500, Math.min(500, v)) }),
      setDimmer: (v) => set({ dimmer: Math.max(0, Math.min(100, v)) }),
      addFavorite: (url) =>
        set((s) => ({
          favorites: [url, ...s.favorites.filter((f) => f !== url)].slice(0, 12),
        })),
      removeFavorite: (url) =>
        set((s) => ({ favorites: s.favorites.filter((f) => f !== url) })),
    }),
    { name: "keybeat_config" }
  )
);
