const COLORS = {
  red:    { stroke: "#d4544a", fill: "#e06a60", stripe: "#d4544a" },
  green:  { stroke: "#2a8a63", fill: "#3aa677", stripe: "#2a8a63" },
  purple: { stroke: "#7a5ab8", fill: "#8f6fca", stripe: "#7a5ab8" },
};

// Shapes drawn centered at origin in a 100x60 box.
const SHAPES = {
  diamond: "M50 4 L93 30 L50 56 L7 30 Z",
  oval:    "M25 4 H75 A26 26 0 0 1 75 56 H25 A26 26 0 0 1 25 4 Z",
  squiggle:"M18 18 C28 2, 50 2, 60 14 C70 26, 88 18, 90 34 C92 52, 74 58, 56 50 C40 42, 24 58, 12 46 C2 34, 8 22, 18 18 Z",
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
}

function patternId(card) {
  return `p-${card.color}-${card.fill}-${card.shape}-${card.count}`;
}

function defs(card, color) {
  if (card.fill !== "striped") return "";
  const id = patternId(card);
  return `<defs><pattern id="${id}" x="0" y="0" width="6" height="6" patternUnits="userSpaceOnUse">
    <line x1="0" y1="0" x2="0" y2="6" stroke="${color.stripe}" stroke-width="2.2"/>
  </pattern></defs>`;
}

function paint(card, color) {
  if (card.fill === "solid") return color.fill;
  if (card.fill === "striped") return `url(#${patternId(card)})`;
  return "none";
}

function oneShape(card, x, y, scale) {
  const color = COLORS[card.color];
  const d = SHAPES[card.shape];
  return `<g transform="translate(${x} ${y}) scale(${scale})">
    <path d="${d}" fill="${paint(card, color)}" stroke="${color.stroke}" stroke-width="4.5" stroke-linejoin="round"/>
  </g>`;
}

export function cardSvg(card) {
  const color = COLORS[card.color] || COLORS.red;
  const size = 120;
  const scale = card.count === 3 ? 0.52 : card.count === 2 ? 0.6 : 0.68;
  const shapeW = 100 * scale;
  const shapeH = 60 * scale; // path occupies ~y 4..56 inside 60
  const gap = card.count === 3 ? 6 : 10;
  const totalH = card.count * shapeH + (card.count - 1) * gap;
  const startY = (size - totalH) / 2 - 2 * scale; // nudge for path's internal top padding
  const x = (size - shapeW) / 2;

  let shapes = "";
  for (let i = 0; i < card.count; i++) {
    const y = startY + i * (shapeH + gap);
    shapes += oneShape(card, x, y, scale);
  }
  return `<svg viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label(card))}" xmlns="http://www.w3.org/2000/svg">
    ${defs(card, color)}
    ${shapes}
  </svg>`;
}

export function label(card) {
  return `${card.count} ${card.fill} ${card.color} ${card.shape}${card.count > 1 ? "s" : ""}`;
}
