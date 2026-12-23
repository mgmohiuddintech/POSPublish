import { useSyncExternalStore } from "react";

/** How the side menu is folded. Kept in memory only, so it lasts until the page is reloaded. */
export interface MenuState {
  /** Icons only, whatever the screen width. */
  collapsed: boolean;
  /** Groups the user opened or closed by hand; a group not listed opens when it holds the current screen. */
  groups: Record<string, boolean>;
}

const START: MenuState = { collapsed: false, groups: {} };
let state = START;
const listeners = new Set<() => void>();

function set(next: MenuState) {
  state = next;
  for (const listener of listeners) listener();
}

export const toggleMenu = () => set({ ...state, collapsed: !state.collapsed });
export const setGroupOpen = (title: string, open: boolean) => set({ ...state, groups: { ...state.groups, [title]: open } });

/** Whether a group shows its lines: the user's own choice first, else open when it holds the current screen. */
export function groupOpen(groups: Record<string, boolean>, title: string, holdsCurrent: boolean): boolean {
  return groups[title] ?? holdsCurrent;
}

export function useMenuState(): MenuState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => START,
  );
}
