import { useWindowDimensions, type ViewStyle } from "react-native";

import { space } from "./theme";

/** The widest a column of text and controls reads well, in points. */
export const READABLE_WIDTH = 640;

/**
 * Keeps a screen's content in one readable, centred column on tablets, foldables and landscape phones. Spread it
 * into a scroll view's `contentContainerStyle` (or a screen's content view); grounds, scenes and full-bleed art stay
 * outside it and run edge to edge.
 */
export const readable: ViewStyle = { width: "100%", maxWidth: READABLE_WIDTH, alignSelf: "center" };

/**
 * How many columns of at least `minWidth` fit the window, for grids that should grow on wide screens
 * (`numColumns={columns}`, `key={columns}` on a FlatList). `width` is each column's width inside the page margins;
 * `taken` is the width a panel beside the grid uses.
 */
export function useColumns(minWidth: number, gap: number = space.item, margin: number = space.margin, taken = 0) {
  const { width } = useWindowDimensions();
  const inner = width - taken - margin * 2;
  const columns = Math.max(1, Math.floor((inner + gap) / (minWidth + gap)));
  return { columns, width: (inner - gap * (columns - 1)) / columns };
}

/**
 * The till's cards in a row: the branch's own number, but never so many that a card gets narrower than
 * `minWidth`, so a phone shows as many as fit. `taken` is the width a panel beside the grid uses.
 */
export function useCardsPerRow(wanted: number, minWidth: number, gap: number = space.item, margin: number = space.margin, taken = 0) {
  const { width } = useWindowDimensions();
  const inner = width - taken - margin * 2;
  const fits = Math.max(1, Math.floor((inner + gap) / (minWidth + gap)));
  const columns = Math.max(1, Math.min(wanted, fits));
  return { columns, width: (inner - gap * (columns - 1)) / columns };
}

/**
 * Whether the window is wide enough for the current order to sit to the right of the menu, and how wide that
 * panel is; 0 on a phone, where the order is a screen of its own.
 */
export function useOrderBeside() {
  const { width } = useWindowDimensions();
  return width >= 900 ? Math.round(Math.min(440, Math.max(340, width * 0.34))) : 0;
}
