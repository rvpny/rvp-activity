import {
  BD_DEFAULT_BOT_DIFFICULTY,
  BD_DIFFICULTIES,
  adjacentBoxes,
  boxCompleted,
  edgeIndex,
} from "./boxdot.js";

function clampRng(rng) {
  const value = Number(rng());
  if (!Number.isFinite(value)) return 0;
  return Math.min(0.999999, Math.max(0, value));
}

function pick(list, rng) {
  return list[Math.floor(clampRng(rng) * list.length)];
}

export function botState(room) {
  return cloneState({
    size: room.size,
    seats: [...room.seats],
    hEdges: room.hEdges,
    vEdges: room.vEdges,
    boxes: room.boxes,
    scores: room.scores,
  });
}

function cloneState(st) {
  return {
    size: st.size,
    seats: [...st.seats],
    hEdges: [...st.hEdges],
    vEdges: [...st.vEdges],
    boxes: [...st.boxes],
    scores: { ...st.scores },
  };
}

function sideOf(st, id) {
  return st.seats[0] === id ? 1 : 2;
}

function otherSide(side) {
  return side === 1 ? 2 : 1;
}

function idOfSide(st, side) {
  return st.seats[side - 1];
}

function legalEdges(st) {
  const size = st.size;
  const out = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size - 1; c++) {
      if (st.hEdges[r * (size - 1) + c] === 0) out.push({ orient: "h", r, c });
    }
  }
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size; c++) {
      if (st.vEdges[r * size + c] === 0) out.push({ orient: "v", r, c });
    }
  }
  return out;
}

function boxesClosedBy(st, side, orient, r, c) {
  const arr = orient === "h" ? st.hEdges : st.vEdges;
  arr[edgeIndex(st.size, orient, r, c)] = side;
  const boxSide = st.size - 1;
  const closed = [];
  for (const [br, bc] of adjacentBoxes(st, orient, r, c)) {
    const bi = br * boxSide + bc;
    if (st.boxes[bi] === 0 && boxCompleted(st, br, bc)) closed.push(bi);
  }
  return closed;
}

function allDrawn(st) {
  return st.hEdges.every((v) => v !== 0) && st.vEdges.every((v) => v !== 0);
}

// Apply edge for `side`, close boxes, return gained count.
function applyEdge(st, side, edge) {
  const closed = boxesClosedBy(st, side, edge.orient, edge.r, edge.c);
  for (const bi of closed) {
    st.boxes[bi] = side;
    const id = idOfSide(st, side);
    st.scores[id] = (st.scores[id] || 0) + 1;
  }
  return closed.length;
}

function threeSidedBoxes(st, side) {
  const size = st.size;
  const boxSide = size - 1;
  let count = 0;
  for (let br = 0; br < boxSide; br++) {
    for (let bc = 0; bc < boxSide; bc++) {
      const bi = br * boxSide + bc;
      if (st.boxes[bi] !== 0) continue;
      const edges = [
        st.hEdges[br * boxSide + bc],
        st.hEdges[(br + 1) * boxSide + bc],
        st.vEdges[br * size + bc],
        st.vEdges[br * size + bc + 1],
      ];
      const filled = edges.filter((v) => v !== 0).length;
      if (filled === 3) count += 1;
    }
  }
  return count;
}

// Keep capturing boxes on the same turn while any legal edge closes one.
function greedyContinue(st, side, rng) {
  let total = 0;
  while (!allDrawn(st)) {
    const claims = [];
    for (const edge of legalEdges(st)) {
      const arr = edge.orient === "h" ? st.hEdges : st.vEdges;
      const idx = edgeIndex(st.size, edge.orient, edge.r, edge.c);
      arr[idx] = side;
      let gain = 0;
      for (const [br, bc] of adjacentBoxes(st, edge.orient, edge.r, edge.c)) {
        const bi = br * (st.size - 1) + bc;
        if (st.boxes[bi] === 0 && boxCompleted(st, br, bc)) gain += 1;
      }
      arr[idx] = 0;
      if (gain > 0) claims.push({ edge, gain });
    }
    if (!claims.length) break;
    const best = Math.max(...claims.map((c) => c.gain));
    const top = claims.filter((c) => c.gain >= best);
    const chosen = pick(top, rng).edge;
    total += applyEdge(st, side, chosen);
  }
  return total;
}

function chooseEasy(st, id, rng) {
  const edges = legalEdges(st);
  if (!edges.length) return null;
  return { type: "edge", ...pick(edges, rng) };
}

function chooseMedium(st, id, rng) {
  const side = sideOf(st, id);
  const edges = legalEdges(st);
  if (!edges.length) return null;
  const scored = edges.map((edge) => {
    const sim = cloneState(st);
    const gain = applyEdge(sim, side, edge);
    const danger = threeSidedBoxes(sim, side);
    return { edge, gain, danger };
  });
  const maxGain = Math.max(...scored.map((s) => s.gain));
  if (maxGain > 0) {
    return { type: "edge", ...pick(scored.filter((s) => s.gain === maxGain), rng).edge };
  }
  const minDanger = Math.min(...scored.map((s) => s.danger));
  return { type: "edge", ...pick(scored.filter((s) => s.danger === minDanger), rng).edge };
}

function chooseHard(st, id, rng) {
  const side = sideOf(st, id);
  const opp = otherSide(side);
  const edges = legalEdges(st);
  if (!edges.length) return null;
  const scored = edges.map((edge) => {
    const sim = cloneState(st);
    let mine = applyEdge(sim, side, edge);
    if (mine > 0 && !allDrawn(sim)) mine += greedyContinue(sim, side, rng);
    if (allDrawn(sim)) {
      const myScore = sim.scores[idOfSide(sim, side)] || 0;
      const oppScore = sim.scores[idOfSide(sim, opp)] || 0;
      return { edge, value: (myScore - oppScore) * 1000 + mine };
    }
    const oppGain = greedyContinue(cloneState(sim), opp, rng);
    const danger = threeSidedBoxes(sim, side);
    return { edge, value: (mine - oppGain) * 100 - danger };
  });
  const best = Math.max(...scored.map((s) => s.value));
  return { type: "edge", ...pick(scored.filter((s) => s.value === best), rng).edge };
}

export function chooseBotAction(difficulty, state, id, rng = Math.random) {
  const level = BD_DIFFICULTIES.includes(difficulty) ? difficulty : BD_DEFAULT_BOT_DIFFICULTY;
  const st = cloneState(state);
  if (level === "easy") return chooseEasy(st, id, rng);
  if (level === "medium") return chooseMedium(st, id, rng);
  return chooseHard(st, id, rng);
}
