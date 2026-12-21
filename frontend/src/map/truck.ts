// Top-down mini truck pointing north (0°): blue cab in front, trailer behind.
// Trailer and outline use theme colours (see .truck in index.css) so it inverts with the theme.
export const TRUCK_SVG = `<svg class="truck" viewBox="0 0 18 40" width="18" height="40" aria-hidden="true">
  <rect class="truck-trailer" x="2" y="13" width="14" height="26" rx="2" />
  <rect class="truck-cab" x="3" y="1" width="12" height="10.5" rx="3" />
  <rect class="truck-glass" x="4.75" y="2.6" width="8.5" height="3" rx="1" />
</svg>`

export function createTruckElement(): HTMLElement {
  const el = document.createElement('div')
  el.className = 'truck-marker'
  el.innerHTML = TRUCK_SVG
  return el
}
