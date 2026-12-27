import {
  BOT_DIFFICULTIES,
  CATEGORIES,
  DEFAULT_BOT_DIFFICULTY,
  UPPER_CATEGORIES,
  scoreCategory,
} from "./yahtzee.js";

const FACE = { ones: 1, twos: 2, threes: 3, fours: 4, fives: 5, sixes: 6 };
const KIND_NEED = { threeKind: 3, fourKind: 4, yahtzee: 5 };

// When several choices tie (often all zero), dump categories that are hardest
// to fill well later and keep flexible ones like Chance.
const SACRIFICE_ORDER = [
  "yahtzee", "fourKind", "threeKind", "fullHouse", "largeStraight",
  "smallStraight", "ones", "twos", "threes", "fours", "fives", "sixes", "chance",
];
const SACRIFICE_RANK = Object.fromEntries(SACRIFICE_ORDER.map((cat, i) => [cat, i]));

function countsOf(dice) {
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dice) counts[d] += 1;
  return counts;
}

function availableCategories(player) {
  const scores = player?.scores || {};
  return CATEGORIES.filter((cat) => scores[cat] == null);
}

function indicesOf(dice, predicate) {
  const out = [];
  for (let i = 0; i < dice.length; i++) if (predicate(dice[i])) out.push(i);
  return out;
}

function mostCommonFace(dice, { minCount = 2, player } = {}) {
  const counts = countsOf(dice);
  let bestFace = 0;
  let bestCount = 0;
  for (let face = 1; face <= 6; face++) {
    const c = counts[face];
    if (c < minCount) continue;
    const upperOpen = !player || player.scores?.[UPPER_CATEGORIES[face - 1]] == null;
    const bestUpperOpen = bestFace ? (!player || player.scores?.[UPPER_CATEGORIES[bestFace - 1]] == null) : false;
    if (c > bestCount
      || (c === bestCount && upperOpen && !bestUpperOpen)
      || (c === bestCount && upperOpen === bestUpperOpen && face > bestFace)) {
      bestFace = face;
      bestCount = c;
    }
  }
  return { face: bestFace, count: bestCount };
}

function upperState(player) {
  const scores = player?.scores || {};
  const upperNow = UPPER_CATEGORIES.reduce((sum, cat) => sum + (scores[cat] || 0), 0);
  const gap = Math.max(0, 63 - upperNow);
  const maxRemainingUpper = UPPER_CATEGORIES.reduce(
    (sum, cat) => sum + (scores[cat] == null ? FACE[cat] * 5 : 0),
    0,
  );
  return {
    upperNow,
    gap,
    bonusPossible: gap > 0 && upperNow + maxRemainingUpper >= 63,
  };
}

function bonusBoost(category, potential, player) {
  if (!FACE[category] || potential <= 0) return potential;
  const { gap, bonusPossible } = upperState(player);
  if (!bonusPossible) return potential;
  return potential + Math.min(potential, gap) * (35 / gap) * 0.9;
}

function chooseMediumCategory(dice, available) {
  const ranked = available
    .map((cat) => ({ cat, score: scoreCategory(cat, dice) }))
    .sort((a, b) => b.score - a.score
      || SACRIFICE_RANK[a.cat] - SACRIFICE_RANK[b.cat]);
  return ranked[0]?.cat || null;
}

function chooseHardCategory(dice, player, available) {
  const { gap, bonusPossible } = upperState(player);
  let bestCat = null;
  let bestValue = -Infinity;
  for (const cat of available) {
    const base = scoreCategory(cat, dice);
    let value = base;
    if (bonusPossible && FACE[cat]) {
      const fill = Math.min(base, gap);
      value += fill * (35 / gap) * 0.9;
      if (base === 0) value -= 4;
    }
    if (value > bestValue
      || (value === bestValue && SACRIFICE_RANK[cat] < (SACRIFICE_RANK[bestCat] ?? 99))) {
      bestCat = cat;
      bestValue = value;
    }
  }
  return bestCat;
}

export function chooseBotCategory(difficulty, dice, player, rng = Math.random) {
  const available = availableCategories(player);
  if (!available.length) return null;
  const level = BOT_DIFFICULTIES.includes(difficulty) ? difficulty : DEFAULT_BOT_DIFFICULTY;
  if (level === "easy") {
    const r = Math.min(0.999999, Math.max(0, Number(rng()) || 0));
    return available[Math.floor(r * available.length)];
  }
  if (level === "medium") return chooseMediumCategory(dice, available);
  return chooseHardCategory(dice, player, available);
}

function planUpper(face, dice, rollsLeft) {
  const holds = indicesOf(dice, (d) => d === face);
  const p = 1 - (5 / 6) ** rollsLeft;
  const expectedCount = holds.length + (5 - holds.length) * p;
  return { holds, potential: expectedCount * face };
}

function binomialTail(n, k, p) {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let total = 0;
  let coef = 1;
  for (let i = 0; i <= n; i++) {
    if (i >= k) total += coef * (p ** i) * ((1 - p) ** (n - i));
    coef = (coef * (n - i)) / (i + 1);
  }
  return total;
}

function planKind(category, dice, rollsLeft) {
  const need = KIND_NEED[category];
  const counts = countsOf(dice);
  let face = 1;
  for (let f = 2; f <= 6; f++) if (counts[f] > counts[face]) face = f;
  const count = counts[face];
  const holds = indicesOf(dice, (d) => d === face);

  if (count >= need) {
    if (count === 5) return { holds: indicesOf(dice, () => true), potential: 50 };
    const expectedSum = count * face + (5 - count) * 3.5;
    return { holds, potential: Math.max(scoreCategory(category, dice), expectedSum * 0.9) };
  }
  // Without a pair, reroll everything rather than chase a single die.
  if (count < 2) return { holds: [], potential: 0 };
  const p = 1 - (5 / 6) ** rollsLeft;
  const prob = binomialTail(5 - count, need - count, p);
  const expectedSumOnHit = count * face + (5 - count) * 3.5;
  return { holds, potential: prob * expectedSumOnHit };
}

function planFullHouse(dice, rollsLeft) {
  if (scoreCategory("fullHouse", dice) === 25) {
    return { holds: indicesOf(dice, () => true), potential: 25 };
  }
  const counts = countsOf(dice);
  const tripleFace = counts.findIndex((c, f) => f > 0 && c === 3);
  const quadFace = counts.findIndex((c, f) => f > 0 && c === 4);
  const pairs = [];
  for (let f = 1; f <= 6; f++) if (counts[f] === 2) pairs.push(f);

  if (quadFace > 0) {
    const p = 1 - (5 / 6) ** rollsLeft;
    return { holds: indicesOf(dice, (d) => d === quadFace), potential: 25 * p };
  }
  if (tripleFace > 0) {
    const p = rollsLeft >= 2 ? 0.35 : 0.194;
    return { holds: indicesOf(dice, (d) => d === tripleFace), potential: 25 * p };
  }
  if (pairs.length >= 2) {
    const p = 1 - (4 / 6) ** rollsLeft;
    return {
      holds: indicesOf(dice, (d) => d === pairs[0] || d === pairs[1]),
      potential: 25 * p,
    };
  }
  if (pairs.length === 1) {
    const p = rollsLeft >= 2 ? 0.09 : 0.035;
    return { holds: indicesOf(dice, (d) => d === pairs[0]), potential: 25 * p };
  }
  return { holds: [], potential: 0 };
}

const SMALL_STRAIGHT_P = {
  2: { 3: 0.52, 2: 0.2, 1: 0.04 },
  1: { 3: 0.3, 2: 0.09, 1: 0.015 },
};
const LARGE_STRAIGHT_P = {
  2: { 4: 0.55, 3: 0.14, 2: 0.02 },
  1: { 4: 1 / 3, 3: 0.045, 2: 0.005 },
};

function straightPlan(dice, windows, kind, rollsLeft) {
  const unique = [...new Set(dice)];
  let bestWindow = null;
  let bestHave = -1;
  for (const window of windows) {
    const present = window.filter((v) => unique.includes(v));
    if (present.length > bestHave) {
      bestHave = present.length;
      bestWindow = window;
    }
  }
  if (!bestWindow || bestHave === 0) return { holds: [], potential: 0 };
  if (kind === "smallStraight" && bestHave >= 4) {
    return { holds: indicesOf(dice, () => true), potential: 30 };
  }
  const present = bestWindow.filter((v) => unique.includes(v));
  const holds = [];
  for (const v of present) holds.push(dice.indexOf(v));

  if (kind === "smallStraight") {
    const p = SMALL_STRAIGHT_P[rollsLeft]?.[bestHave] || 0;
    return { holds, potential: 30 * p };
  }

  let p;
  if (bestHave >= 5) {
    p = 1;
  } else if (bestHave === 4) {
    const accepted = new Set();
    for (const window of windows) {
      if (window.filter((v) => unique.includes(v)).length !== 4) continue;
      for (const v of window) if (!unique.includes(v)) accepted.add(v);
    }
    const perRollMiss = Math.max(0, 1 - accepted.size / 6);
    p = 1 - perRollMiss ** rollsLeft;
  } else {
    p = LARGE_STRAIGHT_P[rollsLeft]?.[bestHave] || 0;
  }
  return { holds, potential: 40 * p };
}

function planCategory(category, dice, rollsLeft, player) {
  if (FACE[category]) return planUpper(FACE[category], dice, rollsLeft);
  if (KIND_NEED[category]) return planKind(category, dice, rollsLeft);
  if (category === "fullHouse") return planFullHouse(dice, rollsLeft);
  if (category === "smallStraight") {
    return straightPlan(dice, [[1, 2, 3, 4], [2, 3, 4, 5], [3, 4, 5, 6]], "smallStraight", rollsLeft);
  }
  if (category === "largeStraight") {
    return straightPlan(dice, [[1, 2, 3, 4, 5], [2, 3, 4, 5, 6]], "largeStraight", rollsLeft);
  }
  if (category === "chance") {
    const holds = indicesOf(dice, (d) => d >= 4);
    const kept = holds.reduce((sum, i) => sum + dice[i], 0);
    const expectedDie = rollsLeft >= 2 ? 4.25 : 3.5;
    return { holds, potential: kept + (5 - holds.length) * expectedDie };
  }
  return { holds: [], potential: 0 };
}

function chooseMediumHolds(dice, player) {
  const { face, count } = mostCommonFace(dice, { player });
  if (count < 2) return [];
  return indicesOf(dice, (d) => d === face);
}

function chooseHardHolds(dice, rollsLeft, player, available) {
  let bestHolds = [];
  let bestValue = -Infinity;
  for (const cat of available) {
    const plan = planCategory(cat, dice, rollsLeft, player);
    const value = bonusBoost(cat, plan.potential, player);
    if (value > bestValue) {
      bestValue = value;
      bestHolds = plan.holds;
    }
  }
  return [...new Set(bestHolds)].sort((a, b) => a - b);
}

export function chooseBotHolds(difficulty, dice, rollsLeft, player, rng = Math.random) {
  const level = BOT_DIFFICULTIES.includes(difficulty) ? difficulty : DEFAULT_BOT_DIFFICULTY;
  if (level === "easy") return [];
  if (!Array.isArray(dice) || dice.length !== 5 || rollsLeft <= 0 || rollsLeft >= 3) return [];
  if (level === "medium") return chooseMediumHolds(dice, player);
  return chooseHardHolds(dice, rollsLeft, player, availableCategories(player));
}

export function chooseBotAction(difficulty, dice, rollsLeft, player, rng = Math.random) {
  const level = BOT_DIFFICULTIES.includes(difficulty) ? difficulty : DEFAULT_BOT_DIFFICULTY;
  if (rollsLeft >= 3) return { type: "roll", holds: [] };
  if (rollsLeft <= 0) {
    return { type: "score", category: chooseBotCategory(level, dice, player, rng) };
  }
  const holds = chooseBotHolds(level, dice, rollsLeft, player, rng);
  if (holds.length >= 5) {
    return { type: "score", category: chooseBotCategory(level, dice, player, rng) };
  }
  return { type: "roll", holds };
}
