/* =========================
   Chescape rules: pure functions, no DOM.
   A board is an array of rows (row 0 is the top) of piece names, "gap", "goal", or null (the
   empty square). Boards are 8 x 2 (the classic and tutorial boards) or 7 x 3 (the wide board).
   A gap is an unplayable square: nothing moves into or through it and it never moves, so
   there is still exactly one empty square.
   The goal (wide board, top middle) only the king may enter; reaching it wins. Boards without
   a goal are won by reaching the top row.
   Loaded as a plain script in the app (globals) and via require() in Node.
   ========================= */
(function (root) {
"use strict";

const ROWS = 8; // classic board; see rows() and cols() for any board
const COLS = 2;
const rows = (board) => board.length;
const cols = (board) => board[0].length;
// Board shape from the length of its string: classic 8 x 2, wide 7 x 3
const SHAPES = { 16: [8, 2], 21: [7, 3] };

const CODE_TO_PIECE = {
  K: "king",
  Q: "queen",
  R: "rook",
  B: "bishop",
  N: "knight",
  "#": "gap",
  G: "goal",
  ".": null,
};

// "RBBNRNNQQBBNRRK." -> 8x2 board; 21 characters -> 7x3 (row-major from the top)
function parseBoard(str) {
  if (!SHAPES[str.length]) throw new Error(`Bad board: ${str}`);
  const [height, width] = SHAPES[str.length];
  const board = [];
  for (let r = 0; r < height; r++) {
    board.push([]);
    for (let c = 0; c < width; c++) {
      const ch = str[r * width + c];
      if (!(ch in CODE_TO_PIECE)) throw new Error(`Bad board: ${str}`);
      board[r].push(CODE_TO_PIECE[ch]);
    }
  }
  return board;
}

function serializeBoard(board) {
  const code = { king: "K", queen: "Q", rook: "R", bishop: "B", knight: "N", gap: "#", goal: "G" };
  return board.map((row) => row.map((p) => (p ? code[p] : ".")).join("")).join("");
}

function cloneBoard(board) {
  return board.map((row) => [...row]);
}

function findEmpty(board) {
  for (let r = 0; r < rows(board); r++) {
    for (let c = 0; c < cols(board); c++) {
      if (!board[r][c]) return [r, c];
    }
  }
  return null;
}

function kingPos(board) {
  for (let r = 0; r < rows(board); r++) {
    const c = board[r].indexOf("king");
    if (c !== -1) return [r, c];
  }
  return null;
}

function goalPos(board) {
  for (let r = 0; r < rows(board); r++) {
    const c = board[r].indexOf("goal");
    if (c !== -1) return [r, c];
  }
  return null;
}

// Is the king at (r, c) one step from the goal?
function kingNextToGoal(board, r, c) {
  const g = goalPos(board);
  return !!g && board[r][c] === "king" && Math.abs(g[0] - r) <= 1 && Math.abs(g[1] - c) <= 1;
}

// Can the piece at (r, c) move into the empty square at (er, ec)?
function canMove(board, r, c, er, ec) {
  const piece = board[r][c];
  if (!piece || piece === "gap" || piece === "goal") return false;
  const dr = er - r,
    dc = ec - c;
  if (dr === 0 && dc === 0) return false;
  let valid = false;
  switch (piece) {
    case "king":
      valid = Math.abs(dr) <= 1 && Math.abs(dc) <= 1;
      break;
    case "queen":
      valid = dr === 0 || dc === 0 || Math.abs(dr) === Math.abs(dc);
      break;
    case "rook":
      valid = dr === 0 || dc === 0;
      break;
    case "bishop":
      valid = Math.abs(dr) === Math.abs(dc);
      break;
    case "knight":
      valid =
        (Math.abs(dr) === 2 && Math.abs(dc) === 1) ||
        (Math.abs(dr) === 1 && Math.abs(dc) === 2);
      break;
  }
  if (!valid) return false;
  if (piece === "knight" || piece === "king") return true;
  // Sliding pieces need a clear path (no captures, no jumping)
  const rStep = Math.sign(dr),
    cStep = Math.sign(dc);
  let currR = r + rStep,
    currC = c + cStep;
  while (currR !== er || currC !== ec) {
    if (board[currR][currC]) return false;
    currR += rStep;
    currC += cStep;
  }
  return true;
}

// Squares whose piece can move (into the empty square, or the king into the goal): [[r, c], ...]
function legalMoves(board) {
  const empty = findEmpty(board);
  if (!empty) return [];
  const [er, ec] = empty;
  const moves = [];
  for (let r = 0; r < rows(board); r++) {
    for (let c = 0; c < cols(board); c++) {
      if (canMove(board, r, c, er, ec) || kingNextToGoal(board, r, c)) moves.push([r, c]);
    }
  }
  return moves;
}

// Returns a new board with the piece at (r, c) moved, or null if illegal. A king next to the
// goal always steps into it (the winning move).
function applyMove(board, r, c) {
  if (kingNextToGoal(board, r, c)) {
    const [gr, gc] = goalPos(board);
    const next = cloneBoard(board);
    next[gr][gc] = "king";
    next[r][c] = null;
    return next;
  }
  const empty = findEmpty(board);
  if (!empty) return null;
  const [er, ec] = empty;
  if (!canMove(board, r, c, er, ec)) return null;
  const next = cloneBoard(board);
  next[er][ec] = next[r][c];
  next[r][c] = null;
  return next;
}

function isWon(board) {
  return board[0].includes("king");
}

/* Trophies. `fewest` is the puzzle's minimum possible moves (par in levels.json).
   Only raw move counts are stored, so these ratios can be retuned at any time. */
const TROPHY_RATIOS = { gold: 1.05, silver: 1.3 };

// Most moves that still earn each trophy (bronze is any finish)
function trophyThresholds(fewest) {
  return {
    gold: Math.floor(fewest * TROPHY_RATIOS.gold),
    silver: Math.floor(fewest * TROPHY_RATIOS.silver),
  };
}

function trophyFor(moves, fewest) {
  const t = trophyThresholds(fewest);
  if (moves <= t.gold) return "gold";
  if (moves <= t.silver) return "silver";
  return "bronze";
}

/* Points: each puzzle's best result is worth its trophy's points times its chapter number
   (gold is +30 in Chapter 1, +150 in Chapter 5), adding up to one running total (tutorial
   excluded). Gates make sure you can't get more than one chapter ahead on early golds:
   Chapter 2 opens at FIRST_GATE_SHARE of Chapter 1, and every later chapter at everything
   possible from the chapters up to two back plus LATEST_SHARE of the chapter just before. */
const TROPHY_POINTS = { gold: 30, silver: 20, bronze: 10 };
const FIRST_GATE_SHARE = 0.5;
const LATEST_SHARE = 0.25;

// Points for a best move count in a chapter (undefined = not finished yet)
function pointsFor(moves, fewest, chapter = 1) {
  return moves === undefined ? 0 : TROPHY_POINTS[trophyFor(moves, fewest)] * Math.max(1, chapter);
}

// Total that opens chapter n (n >= 2). chapterMax[k] = most points chapter k can give.
function chapterOpensAt(n, chapterMax) {
  let gate;
  if (n === 2) gate = FIRST_GATE_SHARE * chapterMax[1];
  else {
    gate = LATEST_SHARE * chapterMax[n - 1];
    for (let k = 1; k <= n - 2; k++) gate += chapterMax[k];
  }
  return Math.round(gate / 10) * 10;
}

const Rules = {
  ROWS,
  COLS,
  rows,
  cols,
  parseBoard,
  serializeBoard,
  cloneBoard,
  findEmpty,
  kingPos,
  goalPos,
  kingNextToGoal,
  canMove,
  legalMoves,
  applyMove,
  isWon,
  TROPHY_RATIOS,
  trophyThresholds,
  trophyFor,
  TROPHY_POINTS,
  FIRST_GATE_SHARE,
  LATEST_SHARE,
  pointsFor,
  chapterOpensAt,
};

if (typeof module !== "undefined" && module.exports) module.exports = Rules;
else root.Rules = Rules;
})(typeof window !== "undefined" ? window : globalThis);
