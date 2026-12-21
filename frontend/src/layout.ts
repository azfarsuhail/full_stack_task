// Desktop floating-panel geometry, shared by the panel, the timeline and map framing,
// so nothing the map frames or anchors ends up hidden behind the panel.
export const PANEL_WIDTH = 420
export const GUTTER = 16
/** Width of the map strip covered by the panel on desktop. */
export const MAP_LEFT_INSET = PANEL_WIDTH + GUTTER * 2

/** Phones and small tablets: panel and map stack instead of floating (matches `max-[900px]:` classes). */
export const isNarrow = () => window.matchMedia('(max-width: 900px)').matches
export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
