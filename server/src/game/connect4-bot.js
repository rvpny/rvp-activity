import {
  C4_DEFAULT_BOT_DIFFICULTY,
  C4_DIFFICULTIES,
  COLS,
  ROWS,
  cellIndex,
  dropRow,
  findWinningLine,
  validColumns,
} from "./connect4.js";

const CENTER_ORDER = [3, 2, 4, 1, 5, 0, 6];
const WIN_SCORE = 1_000_000;

const WINDOWS = (() => {
  const out = [];
  const add = (cells) => out.push(cells);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c <= COLS - 4; c++) add([0, 1, 2, 3].map((d) => cellIndex(r, c + d)));
  }
  for (let c = 0; c < COLS; c++) {
    for (let r = 0; r <= ROWS - 4; r++) add([0, 1, 2, 3].map((d) => cellIndex(r + d, c)));
  }
  for (let r = 0; r <= ROWS - 4; r++) {
    for (let c = 0; c <= COLS - 4; c++) add([0, 1, 2, 3].map((d) => cellIndex(r + d, c + d)));
  }
  for (let r = 0; r <= ROWS - 4; r++) {
    for (let c = 3; c < COLS; c++) add([0, 1, 2, 3].map((d) => cellIndex(r + d, c - d)));
  }
  return out;
})();

function clampRng(rng) {
  const value = Number(rng());
  if (!Number.isFinite(value)) return 0;
  return Math.min(0.999999, Math.max(0, value));
}

function orderedValidColumns(board) {
  const valid = new Set(validColumns(board));
  return CENTER_ORDER.filter((c) => valid.has(c));
}

function pickRandom(columns, rng) {
  return columns[Math.floor(clampRng(rng) * columns.length)];
}

function pickCentral(columns) {
  for (const c of CENTER_ORDER) if (columns.includes(c)) return c;
  return columns[0];
}

function winsWith(board, col, disc) {
  const row = dropRow(board, col);
  if (row < 0) return false;
  const cell = cellIndex(row, col);
  board[cell] = disc;
  const line = findWinningLine(board, row, col, disc);
  board[cell] = 0;
  return !!line;
}

function evaluate(board, botDisc, oppDisc) {
  let score = 0;
  for (let r = 0; r < ROWS; r++) {
    const cell = board[cellIndex(r, 3)];
    if (cell === botDisc) score += 6;
    else if (cell === oppDisc) score -= 6;
  }
  const weights = [0, 1, 10, 60, 0];
  for (const window of WINDOWS) {
    let bot = 0;
    let opp = 0;
    for (const i of window) {
      if (board[i] === botDisc) bot += 1;
      else if (board[i] === oppDisc) opp += 1;
    }
    if (bot && opp) continue;
    score += weights[bot] - weights[opp] * 1.15;
  }
  return score;
}

function search(board, depth, alpha, beta, maximizing, botDisc, oppDisc, ply) {
  const columns = orderedValidColumns(board);
  if (!columns.length) return 0;
  if (maximizing) {
    let best = -Infinity;
    for (const col of columns) {
      const row = dropRow(board, col);
      const cell = cellIndex(row, col);
      board[cell] = botDisc;
      let score;
      if (findWinningLine(board, row, col, botDisc)) score = WIN_SCORE - ply;
      else if (depth <= 1) score = evaluate(board, botDisc, oppDisc);
      else score = search(board, depth - 1, alpha, beta, false, botDisc, oppDisc, ply + 1);
      board[cell] = 0;
      if (score > best) best = score;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }
  let best = Infinity;
  for (const col of columns) {
    const row = dropRow(board, col);
    const cell = cellIndex(row, col);
    board[cell] = oppDisc;
    let score;
    if (findWinningLine(board, row, col, oppDisc)) score = -WIN_SCORE + ply;
    else if (depth <= 1) score = evaluate(board, botDisc, oppDisc);
    else score = search(board, depth - 1, alpha, beta, true, botDisc, oppDisc, ply + 1);
    board[cell] = 0;
    if (score < best) best = score;
    if (best < beta) beta = best;
    if (alpha >= beta) break;
  }
  return best;
}

function chooseHard(board, disc, rng) {
  const opp = disc === 1 ? 2 : 1;
  const columns = orderedValidColumns(board);
  const depth = 6;
  let bestScore = -Infinity;
  let candidates = [];
  for (const col of columns) {
    const row = dropRow(board, col);
    const cell = cellIndex(row, col);
    board[cell] = disc;
    let score;
    if (findWinningLine(board, row, col, disc)) score = WIN_SCORE;
    else if (depth <= 1) score = evaluate(board, disc, opp);
    else score = search(board, depth - 1, -Infinity, Infinity, false, disc, opp, 1);
    board[cell] = 0;
    if (score > bestScore) {
      bestScore = score;
      candidates = [col];
    } else if (score === bestScore) {
      candidates.push(col);
    }
  }
  return pickRandom(candidates, rng);
}

export function chooseBotMove(difficulty, board, disc, rng = Math.random) {
  const level = C4_DIFFICULTIES.includes(difficulty) ? difficulty : C4_DEFAULT_BOT_DIFFICULTY;
  const valid = orderedValidColumns(board);
  if (!valid.length) return null;
  if (level === "easy") return pickRandom(valid, rng);

  const opp = disc === 1 ? 2 : 1;
  const winning = valid.filter((c) => winsWith(board, c, disc));
  if (winning.length) return pickCentral(winning);
  const blocking = valid.filter((c) => winsWith(board, c, opp));
  if (blocking.length) return pickCentral(blocking);
  if (level === "medium") {
    return valid.includes(3) ? 3 : pickRandom(valid, rng);
  }
  return chooseHard(board, disc, rng);
}
