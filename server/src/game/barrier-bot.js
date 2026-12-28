import {
  BR_DEFAULT_BOT_DIFFICULTY,
  BR_DIFFICULTIES,
  canPlaceWall,
  distanceToRow,
  pawnMoves,
  wallSlotIndex,
} from "./barrier.js";

const WALL_WEIGHT = 2;
const WIN = 1_000_000;

function clampRng(rng) {
  const value = Number(rng());
  if (!Number.isFinite(value)) return 0;
  return Math.min(0.999999, Math.max(0, value));
}

function pick(list, rng) {
  return list[Math.floor(clampRng(rng) * list.length)];
}

export function botState(room) {
  return {
    size: room.size,
    seats: [...room.seats],
    positions: Object.fromEntries(Object.entries(room.positions).map(([id, p]) => [id, { ...p }])),
    walls: [...room.walls],
    wallsLeft: { ...room.wallsLeft },
  };
}

function cloneState(st) {
  return {
    size: st.size,
    seats: st.seats,
    positions: Object.fromEntries(Object.entries(st.positions).map(([id, p]) => [id, { ...p }])),
    walls: [...st.walls],
    wallsLeft: { ...st.wallsLeft },
  };
}

function goalOf(st, id) {
  return st.seats[0] === id ? 0 : st.size - 1;
}

function dist(st, id) {
  return distanceToRow(st.walls, st.size, st.positions[id], goalOf(st, id));
}

function evaluate(st, me, opp) {
  return (dist(st, opp) - dist(st, me)) * 10 + (st.wallsLeft[me] - st.wallsLeft[opp]) * WALL_WEIGHT;
}

function applyMoveSim(st, id, to) {
  st.positions[id] = { r: to.r, c: to.c };
  return st.positions[id].r === goalOf(st, id);
}

function applyWallSim(st, id, wall) {
  st.walls[wallSlotIndex(st.size, wall.orient, wall.r, wall.c)] = 1;
  st.wallsLeft[id] -= 1;
}

function moveActions(st, id) {
  return pawnMoves(st, id).map((to) => ({ type: "move", to }));
}

function wallActions(st, id) {
  if ((st.wallsLeft[id] || 0) <= 0) return [];
  const slots = st.size - 1;
  const out = [];
  for (const orient of ["h", "v"]) {
    for (let r = 0; r < slots; r++) {
      for (let c = 0; c < slots; c++) {
        if (!canPlaceWall(st, orient, r, c)) out.push({ type: "wall", orient, r, c });
      }
    }
  }
  return out;
}

// Immediate value of an action for `id` (higher is better).
function actionValue(st, id, action, opp) {
  const sim = cloneState(st);
  if (action.type === "move") {
    if (applyMoveSim(sim, id, action.to)) return WIN;
  } else {
    applyWallSim(sim, id, action);
  }
  return evaluate(sim, id, opp);
}

function rankedActions(st, id, limitWalls, rng) {
  const opp = st.seats.find((s) => s !== id);
  const moves = moveActions(st, id).map((action) => ({ action, value: actionValue(st, id, action, opp) }));
  const walls = wallActions(st, id)
    .map((action) => ({ action, value: actionValue(st, id, action, opp) }))
    .sort((a, b) => b.value - a.value || clampRng(rng) - 0.5);
  const topWalls = walls.slice(0, limitWalls);
  return { moves, walls: topWalls, opp };
}

function bestOf(list, rng) {
  let best = -Infinity;
  for (const item of list) if (item.value > best) best = item.value;
  const top = list.filter((item) => item.value >= best - 0.001);
  return pick(top, rng);
}

function chooseEasy(st, id, rng) {
  const actions = [...moveActions(st, id), ...wallActions(st, id)];
  if (!actions.length) return null;
  const moves = actions.filter((a) => a.type === "move");
  if (moves.length && (clampRng(rng) < 0.75 || actions.length === moves.length)) return pick(moves, rng);
  return pick(actions, rng);
}

function chooseMedium(st, id, rng) {
  const { moves, walls } = rankedActions(st, id, 16, rng);
  const all = [...moves, ...walls];
  if (!all.length) return null;
  const best = bestOf(all, rng);
  return best.action;
}

function searchReply(st, me, opp, depth) {
  // Opponent's turn: minimize the evaluation for `me`.
  const { moves, walls } = rankedActions(st, opp, 6, Math.random);
  const actions = [...moves, ...walls];
  if (!actions.length) return evaluate(st, me, opp);
  let best = Infinity;
  for (const { action } of actions) {
    const sim = cloneState(st);
    let value;
    if (action.type === "move") {
      if (applyMoveSim(sim, opp, action.to)) value = -WIN;
      else value = depth <= 1 ? evaluate(sim, me, opp) : searchOurReply(sim, me, opp, depth - 1);
    } else {
      applyWallSim(sim, opp, action);
      value = depth <= 1 ? evaluate(sim, me, opp) : searchOurReply(sim, me, opp, depth - 1);
    }
    if (value < best) best = value;
  }
  return best;
}

function searchOurReply(st, me, opp, depth) {
  // Our turn: maximize the evaluation; a move that reaches the goal is terminal.
  const { moves, walls } = rankedActions(st, me, 5, Math.random);
  const actions = [...moves, ...walls];
  if (!actions.length) return evaluate(st, me, opp);
  let best = -Infinity;
  for (const { action } of actions) {
    const sim = cloneState(st);
    let value;
    if (action.type === "move") {
      if (applyMoveSim(sim, me, action.to)) value = WIN;
      else value = depth <= 1 ? evaluate(sim, me, opp) : searchReply(sim, me, opp, depth - 1);
    } else {
      applyWallSim(sim, me, action);
      value = depth <= 1 ? evaluate(sim, me, opp) : searchReply(sim, me, opp, depth - 1);
    }
    if (value > best) best = value;
  }
  return best;
}

function chooseHard(st, id, rng) {
  const { moves, walls, opp } = rankedActions(st, id, 7, rng);
  const actions = [...moves, ...walls];
  if (!actions.length) return null;
  const scored = [];
  for (const { action } of actions) {
    const sim = cloneState(st);
    let value;
    if (action.type === "move") {
      if (applyMoveSim(sim, id, action.to)) value = WIN;
      else value = searchReply(sim, id, opp, 2);
    } else {
      applyWallSim(sim, id, action);
      value = searchReply(sim, id, opp, 2);
    }
    scored.push({ action, value });
  }
  return bestOf(scored, rng).action;
}

export function chooseBotAction(difficulty, state, id, rng = Math.random) {
  const level = BR_DIFFICULTIES.includes(difficulty) ? difficulty : BR_DEFAULT_BOT_DIFFICULTY;
  const st = cloneState(state);
  if (level === "easy") return chooseEasy(st, id, rng);
  if (level === "medium") return chooseMedium(st, id, rng);
  return chooseHard(st, id, rng);
}
