export const FEATURES = {
  count: [1, 2, 3],
  color: ["red", "green", "purple"],
  shape: ["diamond", "oval", "squiggle"],
  fill: ["solid", "striped", "open"],
};

// Round modes. Easy uses only cards with count=1 (27 of 81); hard just demands a longer game.
export const MODES = {
  easy:   { label: "Easy",   target: 7,  reducedDeck: true },
  medium: { label: "Medium", target: 10, reducedDeck: false },
  hard:   { label: "Hard",   target: 15, reducedDeck: false },
};

export function normalizeMode(mode) {
  return Object.prototype.hasOwnProperty.call(MODES, mode) ? mode : "medium";
}

const KEYS = ["count", "color", "shape", "fill"];

export function makeDeck(mode = "medium") {
  const reduced = MODES[normalizeMode(mode)]?.reducedDeck;
  const deck = [];
  let id = 0;
  for (const count of FEATURES.count) {
    if (reduced && count !== 1) continue;
    for (const color of FEATURES.color)
      for (const shape of FEATURES.shape)
        for (const fill of FEATURES.fill)
          deck.push({ id: id++, count, color, shape, fill });
  }
  return deck; // 81, or 27 in easy mode
}

export function shuffle(arr, rand = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function isSet(a, b, c) {
  return KEYS.every((k) => {
    const same = a[k] === b[k] && b[k] === c[k];
    const diff = a[k] !== b[k] && b[k] !== c[k] && a[k] !== c[k];
    return same || diff;
  });
}

export function hasSet(cards) {
  for (let i = 0; i < cards.length; i++)
    for (let j = i + 1; j < cards.length; j++)
      for (let k = j + 1; k < cards.length; k++)
        if (isSet(cards[i], cards[j], cards[k])) return [cards[i], cards[j], cards[k]];
  return null;
}

export function dealRound(rand = Math.random, mode = "medium") {
  const deck = shuffle(makeDeck(mode), rand);
  let board = deck.splice(0, 12);
  // Guarantee at least one set; swap one card at a time until there is.
  let guard = 0;
  while (!hasSet(board) && deck.length > 0 && guard++ < 200) {
    deck.push(board.pop());
    board.unshift(deck.shift());
  }
  // Extremely defensive: if still no set (should not happen), reshuffle.
  while (!hasSet(board) && guard++ < 400) {
    const all = shuffle(board.concat(deck), rand);
    board = all.slice(0, 12);
    deck.splice(0, deck.length, ...all.slice(12));
  }
  return { board, deck, version: 0 };
}

export function removeIds(board, ids) {
  const set = new Set(ids);
  return board.filter((c) => !set.has(c.id));
}

// After a correct claim: replace the 3 cards in place (or shrink if deck empty).
export function refill(board, deck, ids) {
  const set = new Set(ids);
  const next = board.slice();
  for (let i = 0; i < next.length; i++) {
    if (set.has(next[i].id)) {
      next[i] = deck.length > 0 ? deck.shift() : null;
    }
  }
  let compact = next.filter(Boolean);
  // Keep dealing up to 12 (or in triples) until there is a set or deck empty.
  let guard = 0;
  while (!hasSet(compact) && deck.length > 0 && guard++ < 200) {
    const take = Math.min(3, deck.length);
    for (let i = 0; i < take; i++) compact.push(deck.shift());
  }
  // If board is large and already has a set, don't force more cards.
  return { board: compact, deck };
}
