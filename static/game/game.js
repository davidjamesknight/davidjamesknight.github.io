/* =========================
   Piece glyphs
   ========================= */
const pieceSymbols = {
  king: "♔",
  queen: "♕",
  rook: "♖",
  bishop: "♗",
  knight: "♘",
};

const pieceNames = {
  king: "King",
  queen: "Queen",
  rook: "Rook",
  bishop: "Bishop",
  knight: "Knight",
};

/* =========================
   Elements & state
   ========================= */
const $ = (id) => document.getElementById(id);
const finishOverlay = $("finish-overlay");
const moveCountEl = $("move-count");

let board = [];
let moveCount = 0;
let won = false;

// Best (fewest) moves per puzzle id. Trophies are derived from this when shown.
// Temporary: moves to @capacitor/preferences with the rest of progress.
let best = {};
try {
  best = JSON.parse(localStorage.getItem("best")) || {};
} catch (e) {}

// LEVELS holds the tutorial first, then the main puzzles. Each gets a display number
// within its group: tutorial 1–8, puzzles 1–100.
const FIRST_PUZZLE = LEVELS.findIndex((l) => !l.tutorial);
LEVELS.forEach((l, i) => (l.num = l.tutorial ? i + 1 : i - FIRST_PUZZLE + 1));

// Chapters: the tutorial, then groups of 10 puzzles ("Chapter 1" to "Chapter 10")
const CHAPTERS = [{ start: 0, end: FIRST_PUZZLE, name: "Tutorial" }];
for (let s = FIRST_PUZZLE; s < LEVELS.length; s += 10) {
  const end = Math.min(s + 10, LEVELS.length);
  CHAPTERS.push({ start: s, end, name: `Chapter ${CHAPTERS.length}` });
}
CHAPTERS.forEach((ch, n) => {
  for (let i = ch.start; i < ch.end; i++) LEVELS[i].chapter = n;
});

// Current puzzle, saved by id so adding puzzles never shifts it.
// Temporary: moves to @capacitor/preferences with the rest of progress.
const indexOfId = (id) => LEVELS.findIndex((l) => String(l.id) === String(id));
// New players (nothing saved) start at the tutorial's first puzzle.
let levelIndex = Math.max(0, indexOfId(localStorage.getItem("levelId")));

/* Unlocking is by chapter. The tutorial is always open and earns no points (its trophies
   are just for show); Chapter 1 opens once every tutorial puzzle is finished. Later chapters
   open from one running points total: they're worth more, and each opens only with real
   progress in the chapter just before it (Rules.chapterOpensAt). Every puzzle in an open
   chapter can be played in any order. */
const isDone = (i) => best[LEVELS[i].id] !== undefined;
const levelPoints = (i) =>
  LEVELS[i].tutorial ? 0 : Rules.pointsFor(best[LEVELS[i].id], LEVELS[i].par, LEVELS[i].chapter);
// Players who solved a numbered puzzle got through the tutorial already, even if it has since
// gained new puzzles they haven't seen
const tutorialDone = () =>
  LEVELS.every((l, i) => !l.tutorial || isDone(i)) || LEVELS.some((l, i) => !l.tutorial && isDone(i));
const chapterSize = (n) => CHAPTERS[n].end - CHAPTERS[n].start;

function totalPoints() {
  let total = 0;
  for (let i = 0; i < LEVELS.length; i++) total += levelPoints(i);
  return total;
}

// opensAt[n]: the running total that opens chapter n (n >= 2)
const chapterMaxPoints = CHAPTERS.map((_, n) => chapterSize(n) * Rules.TROPHY_POINTS.gold * n);
const opensAt = [];
for (let n = 2; n < CHAPTERS.length; n++) opensAt[n] = Rules.chapterOpensAt(n, chapterMaxPoints);

const isChapterOpen = (n) => n === 0 || (n === 1 ? tutorialDone() : totalPoints() >= opensAt[n]);
const isUnlocked = (i) => isChapterOpen(LEVELS[i].chapter);

// First unfinished puzzle that's open (or the first puzzle once everything's done)
function firstOpenUnfinished() {
  for (let i = 0; i < LEVELS.length; i++) {
    if (isUnlocked(i) && !isDone(i)) return i;
  }
  return 0;
}

// Earlier versions let players skip ahead; don't start on a puzzle that's now locked
if (!isUnlocked(levelIndex)) levelIndex = firstOpenUnfinished();

// Persisted settings
// Hints: on/off ("hintsOn") plus seconds of idle time before they show ("hintDelay": 0 = always)
const HINT_DELAYS = [0, 15, 30, 60];
let hintsOn = localStorage.getItem("hintsOn") !== "false";
let hintDelay = parseInt(localStorage.getItem("hintDelay"), 10);
// With hints always on (0s), the wave still nudges you after this many seconds idle
const ALWAYS_WAVE_DELAY = 15;
const oldMode = localStorage.getItem("hintMode");
if (oldMode !== null) {
  // migrate from the single "Always / 15 / 30 / 60 / Never" setting
  hintsOn = oldMode !== "never";
  if (hintsOn) hintDelay = parseInt(oldMode, 10);
  localStorage.removeItem("hintMode");
}
if (!HINT_DELAYS.includes(hintDelay)) hintDelay = 30;
// Which piece you play: kings and queens move the same here (one step any way), so the
// player can be either; the other one is drawn for the puzzle's white pieces.
let playAs = localStorage.getItem("playAs") === "queen" ? "queen" : "king";
// The first tutorials (kingsOnly) draw only kings, your piece included, whatever the setting:
// a queen there would look as if it could slide across the blank squares. Their blockers are
// queens, which move exactly like kings, drawn as white kings.
const kingsOnly = () => !!LEVELS[levelIndex]?.kingsOnly;
const playing = () => (kingsOnly() ? "king" : playAs);
const shownType = (type) => {
  if (type !== "king" && type !== "queen") return type;
  if (kingsOnly()) return "king";
  return playAs === "queen" ? (type === "king" ? "queen" : "king") : type;
};
// The Player icon setting opens once you reach the tutorial that introduces queens (the first
// puzzle after the kings-only ones), and stays open
let iconOpen = localStorage.getItem("iconOpen") === "true";
// Show fewest moves: the "/12" beside your move count and the target on the win screen (on by
// default). The setting opens at the tutorial that explains the counter (opens: "fewest").
let showPar = localStorage.getItem("showPar") !== "false";
// Ask before restarting: confirm Restart puzzle from the menu (on by default)
let confirmRestart = localStorage.getItem("confirmRestart") !== "false";
let parOpen = localStorage.getItem("parOpen") === "true";
let menuPos = localStorage.getItem("menuPos");
// The menu button sits in the top left (the default) or top right corner; positions saved
// by older versions (bottom or middle corners) keep their side
if (menuPos && /^[mb][lr]$/.test(menuPos)) menuPos = "t" + menuPos[1];
if (menuPos !== "tl" && menuPos !== "tr") menuPos = "tl";

// Idle hint state
let hintActive = false;
let hintTimer = null;
let waveTimer = null;

// Square elements, rebuilt when the board's shape changes (8 x 2 classic, 7 x 3 wide). Each
// holds one persistent .piece span so CSS transitions survive re-renders.
let squares = [];
let boardRows = 0;
let boardCols = 0;
let goalAt = null; // [r, c] of the goal square on wide boards, kept once the king stands in it

function buildSquares(height, width) {
  boardRows = height;
  boardCols = width;
  document.body.dataset.rows = height;
  document.body.dataset.cols = width;
  const el = $("board");
  el.innerHTML = "";
  squares = [];
  for (let r = 0; r < boardRows; r++) {
    squares[r] = [];
    for (let c = 0; c < width; c++) {
      const sq = document.createElement("div");
      sq.className = "square";
      sq.innerHTML = '<span class="piece"></span>';
      sq.addEventListener("click", () => onSquare(r, c));
      sq.addEventListener("animationend", () => sq.classList.remove("wave"));
      el.appendChild(sq);
      squares[r][c] = { sq, piece: sq.firstChild };
    }
  }
}

/* =========================
   Rendering
   ========================= */
function renderBoard() {
  const [er, ec] = Rules.findEmpty(board);
  const arrived = []; // pieces drawn on a square that held something else: no colour fade
  for (let r = 0; r < boardRows; r++) {
    for (let c = 0; c < boardCols; c++) {
      const type = board[r][c];
      const { sq, piece } = squares[r][c];
      // Gaps are unplayable and drawn as blank space; the goal is the exit only the king enters
      const gap = type === "gap";
      const isGoal = !!goalAt && r === goalAt[0] && c === goalAt[1];
      const isPiece = type && !gap && type !== "goal";
      sq.className = gap ? "square gap" : isGoal ? "square goal" : type ? "square" : "square empty";
      const shown = shownType(type);
      sq.setAttribute(
        "aria-label",
        gap ? "" : isGoal && !isPiece ? "Goal" : type ? pieceNames[shown] : "Empty"
      );
      sq.toggleAttribute("aria-hidden", gap);
      // The player's piece (stored as the king) is teal whichever piece it's drawn as
      const glyph = isPiece ? pieceSymbols[shown] : "";
      if (piece.textContent !== glyph) {
        piece.style.transition = "none";
        arrived.push(piece);
      }
      piece.className = isPiece ? `piece ${shown}${type === "king" ? " player" : ""}` : "piece";
      piece.textContent = glyph;
    }
  }
  syncHints(er, ec);
  // A piece takes its colour at once when it lands (the fade is only for hints dimming)
  if (arrived.length) {
    void arrived[0].offsetWidth;
    arrived.forEach((p) => (p.style.transition = ""));
  }
  checkWin();
}

// Dim pieces that can't move, only while hintActive. The king never dims.
function syncHints(er, ec) {
  if (er === undefined) [er, ec] = Rules.findEmpty(board);
  for (let r = 0; r < boardRows; r++) {
    for (let c = 0; c < boardCols; c++) {
      const type = board[r][c];
      const dim =
        hintActive &&
        type &&
        type !== "king" &&
        type !== "gap" &&
        type !== "goal" &&
        !Rules.canMove(board, r, c, er, ec);
      squares[r][c].piece.classList.toggle("hint-dim", !!dim);
    }
  }
}

function setMoveCount(n, flash) {
  moveCount = n;
  // "3/12": your moves, then the fewest it can be done in (unless Show fewest moves is off)
  moveCountEl.innerHTML = showPar ? `${n}<span class="fewest">/${LEVELS[levelIndex].par}</span>` : `${n}`;
  $("move-label").textContent = "moves";
  if (!flash) return;
  moveCountEl.classList.add("flash");
  clearTimeout(setMoveCount.t);
  setMoveCount.t = setTimeout(
    () => moveCountEl.classList.remove("flash"),
    400
  );
}

function kingPos() {
  return Rules.kingPos(board);
}

function kingRow() {
  return kingPos()[0];
}

/* One-shot wave of light that travels up from the king's row */
function playWave() {
  const kr = kingRow();
  for (let r = kr; r >= 0; r--) {
    for (let c = 0; c < boardCols; c++) {
      const sq = squares[r][c].sq;
      sq.classList.remove("wave");
      void sq.offsetWidth; // restart the animation
      sq.style.animationDelay = `${(kr - r) * 0.12}s`;
      sq.classList.add("wave");
    }
  }
}

function stopWave() {
  clearInterval(waveTimer);
  squares.forEach((row) =>
    row.forEach(({ sq }) => sq.classList.remove("wave"))
  );
}


/* =========================
   Idle hints
   ========================= */
function resetIdle() {
  clearTimeout(hintTimer);
  stopWave();
  const always = hintsOn && hintDelay === 0;
  if (hintActive && !always) {
    hintActive = false;
    syncHints();
  }
  if (hintsOn && !won) {
    if (always) {
      // Dim right away and keep it on; the wave still comes after a while idle
      hintActive = true;
      syncHints();
    }
    hintTimer = setTimeout(() => {
      hintActive = true;
      syncHints();
      playWave();
      waveTimer = setInterval(playWave, 9000);
    }, (always ? ALWAYS_WAVE_DELAY : hintDelay) * 1000);
  }
}

document.addEventListener("pointerdown", resetIdle);

/* =========================
   Modals & menu
   ========================= */
const toggleModal = (id, show) => $(id).classList.toggle("hidden", !show);

$("menu-btn").addEventListener("click", () => {
  // Skip is hidden when there's nowhere to skip to (in the tutorial it goes to the next unfinished
  // tutorial puzzle; All puzzles shows Chapter 1 opens when you finish the tutorial)
  $("menu-skip").classList.toggle("hidden", skipIndex() === undefined);
  toggleModal("menu-sheet", true);
});
$("menu-close").addEventListener("click", () => toggleModal("menu-sheet", false));

// Tap the dimmed area outside the sheet to close
$("menu-sheet").addEventListener("click", (e) => {
  if (e.target === $("menu-sheet")) toggleModal("menu-sheet", false);
});

let pendingAction = null;
function confirmThen(title, action) {
  if (moveCount === 0 || won) return action();
  $("confirm-title").textContent = title;
  pendingAction = action;
  toggleModal("confirm-overlay", true);
}

$("confirm-yes").addEventListener("click", () => {
  toggleModal("confirm-overlay", false);
  if (pendingAction) pendingAction();
  pendingAction = null;
});
$("confirm-no").addEventListener("click", () => {
  toggleModal("confirm-overlay", false);
  pendingAction = null;
});

$("menu-restart").addEventListener("click", () => {
  toggleModal("menu-sheet", false);
  if (!confirmRestart) restartLevel();
  else confirmThen("Restart this puzzle?", restartLevel);
});
$("menu-skip").addEventListener("click", () => {
  toggleModal("menu-sheet", false);
  confirmThen("Skip this puzzle?", () => loadLevel(skipIndex()));
});
$("menu-puzzles").addEventListener("click", () => {
  toggleModal("menu-sheet", false);
  openPuzzles();
});
$("menu-settings").addEventListener("click", () => {
  toggleModal("menu-sheet", false);
  toggleModal("settings-overlay", true);
});
$("menu-rules").addEventListener("click", () => {
  toggleModal("menu-sheet", false);
  toggleModal("rules-overlay", true);
});

$("settings-done-btn").addEventListener("click", () =>
  toggleModal("settings-overlay", false)
);
$("rules-got-it-btn").addEventListener("click", () =>
  toggleModal("rules-overlay", false)
);

/* =========================
   Settings
   ========================= */
function applySettings() {
  $("hints-check").checked = hintsOn;
  $("par-check").checked = showPar;
  $("confirm-restart-check").checked = confirmRestart;
  $("par-check").disabled = !parOpen;
  $("par-setting").classList.toggle("off", !parOpen);
  $("par-note").textContent = parOpen
    ? "Shows the fewest moves possible next to your move count and when you finish."
    : "Available once the tutorial introduces the move counter.";
  $("hint-delays").classList.toggle("off", !hintsOn);
  document.querySelectorAll("#hint-delays button").forEach((b) => {
    b.setAttribute("aria-pressed", String(Number(b.dataset.delay) === hintDelay));
    b.disabled = !hintsOn;
  });
  document.body.dataset.hints = hintsOn && hintDelay === 0 ? "always" : "idle";
  document.body.dataset.menuPos = menuPos;
  document.body.dataset.playAs = playAs;
  document.querySelectorAll(".piece-toggle button").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.piece === playAs));
    b.disabled = !iconOpen;
  });
  document.querySelector(".piece-toggle").classList.toggle("off", !iconOpen);
  $("play-as-note").textContent = iconOpen
    ? "This doesn't affect how your piece moves."
    : "Available once the tutorial introduces queens.";
  $("rules-piece").textContent = playAs;
  document.querySelectorAll("#menu-side button").forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.pos === menuPos))
  );
}

document.querySelectorAll(".piece-toggle button").forEach((b) =>
  b.addEventListener("click", () => {
    playAs = b.dataset.piece;
    localStorage.setItem("playAs", playAs);
    applySettings();
    if (board.length) renderBoard();
  })
);

$("confirm-restart-check").addEventListener("change", (e) => {
  confirmRestart = e.target.checked;
  localStorage.setItem("confirmRestart", String(confirmRestart));
});
$("par-check").addEventListener("change", (e) => {
  showPar = e.target.checked;
  localStorage.setItem("showPar", String(showPar));
  if (board.length) setMoveCount(moveCount, false);
});

$("hints-check").addEventListener("change", (e) => {
  hintsOn = e.target.checked;
  localStorage.setItem("hintsOn", String(hintsOn));
  applySettings();
  resetIdle();
});

document.querySelectorAll("#hint-delays button").forEach((b) =>
  b.addEventListener("click", () => {
    hintDelay = Number(b.dataset.delay);
    localStorage.setItem("hintDelay", String(hintDelay));
    applySettings();
    resetIdle();
  })
);

document.querySelectorAll("#menu-side button").forEach((d) =>
  d.addEventListener("click", () => {
    menuPos = d.dataset.pos;
    localStorage.setItem("menuPos", menuPos);
    applySettings();
  })
);

/* =========================
   Game logic
   ========================= */
// showIntro: tutorial intro cards show when a puzzle is opened, not on restart
function loadLevel(index, showIntro = true) {
  if (index < 0 || index >= LEVELS.length || !isUnlocked(index)) return;
  levelIndex = index;
  localStorage.setItem("levelId", LEVELS[levelIndex].id);
  if (!parOpen && LEVELS.findIndex((l) => l.opens === "fewest") <= levelIndex) {
    parOpen = true;
    localStorage.setItem("parOpen", "true");
  }
  if (!iconOpen && !LEVELS[levelIndex].kingsOnly) {
    iconOpen = true;
    localStorage.setItem("iconOpen", "true");
    applySettings();
  }
  board = Rules.parseBoard(LEVELS[levelIndex].board);
  if (Rules.rows(board) !== boardRows || Rules.cols(board) !== boardCols)
    buildSquares(Rules.rows(board), Rules.cols(board));
  goalAt = Rules.goalPos(board);
  $("puzzle-number").textContent = levelLabel(levelIndex);
  won = false;
  hintActive = false;
  history = [];
  setMoveCount(0, false);
  finishOverlay.classList.add("hidden");
  renderBoard();
  resetIdle();
  // The wave plays when the board comes into view: now, or once the card (or the loading
  // screen) in front of it goes
  if (showIntro && LEVELS[levelIndex].intro) showIntroCard(LEVELS[levelIndex]);
  else if (!$("splash")) playWave();
}

const restartLevel = () => loadLevel(levelIndex, false);

/* Next puzzle: the one after this, in order, even when replaying earlier puzzles. If that
   one's locked (or this was the last), the next open puzzle you haven't finished (going on
   through the chapters and round to puzzle 1, never back into the tutorial); failing that,
   the next open one without gold; failing that, the puzzle grid */
function nextIndex() {
  const after = levelIndex + 1;
  if (after < LEVELS.length && isUnlocked(after)) return after;
  const order = [];
  for (let i = levelIndex + 1; i < LEVELS.length; i++) order.push(i);
  for (let i = FIRST_PUZZLE; i < levelIndex; i++) order.push(i);
  return (
    order.find((i) => isUnlocked(i) && !isDone(i)) ??
    order.find((i) => isUnlocked(i) && levelPoints(i) < Rules.TROPHY_POINTS.gold)
  );
}

/* Skip puzzle: somewhere you still have something to win, never a gold. Both steps go on
   from this puzzle in number order, then round from the start:
   1. the next open puzzle you haven't played;
   2. failing that, the next puzzle you've solved without gold (outside the tutorial, which
      earns no points). Easier puzzles come first, whether bronze or silver, so a stuck
      player gets the likeliest win. */
function skipIndex() {
  const others = [];
  for (let i = levelIndex + 1; i < LEVELS.length; i++) others.push(i);
  for (let i = 0; i < levelIndex; i++) others.push(i);
  const open = others.filter(isUnlocked);
  const notGold = (i) =>
    !LEVELS[i].tutorial && isDone(i) && Rules.trophyFor(best[LEVELS[i].id], LEVELS[i].par) !== "gold";
  return open.find((i) => !isDone(i)) ?? open.find(notGold);
}

function nextLevel() {
  const next = nextIndex();
  if (next === undefined) openPuzzles();
  else loadLevel(next);
}

// Numbered as on the All puzzles page: "Puzzle 12" (counting on through the chapters), or
// "Tutorial 3"
const levelLabel = (i) => (LEVELS[i].tutorial ? `Tutorial ${LEVELS[i].num}` : `Puzzle ${LEVELS[i].num}`);


/* Tutorial intro: the piece being taught and one line about how it moves */
function showIntroCard(level) {
  // The picture: the piece being taught (the first non-king piece, or the king on king-only
  // boards), or the card's own icon: goal (your piece → the exit), king (general tips about
  // your piece) or trophy (points)
  const taught =
    level.icon === "trophy" ? null :
    level.icon ? "king" :
    Rules.parseBoard(level.board)
      .flat()
      .find((p) => p && p !== "king" && p !== "gap" && p !== "goal") || "king";
  const pic = $("intro-piece");
  pic.classList.toggle("king", taught === "king");
  pic.classList.toggle("goal-pic", level.icon === "goal");
  if (level.icon === "goal")
    pic.innerHTML =
      `${pieceSymbols[shownType("king")]}` +
      '<svg class="intro-arrow" viewBox="0 0 24 24"><path d="M4 12h15M13 6l6 6-6 6" /></svg>' +
      '<span class="intro-door"></span>';
  else if (level.icon === "trophy")
    pic.innerHTML = `<div class="trophy" data-trophy="gold">${TROPHY_SVG}</div>`;
  else pic.textContent = pieceSymbols[shownType(taught)];
  // Playing as the queen swaps how kings and queens are drawn, so swap the words too
  let text =
    playing() === "queen"
      ? level.intro.replace(/\b(k|K)ing|\b(q|Q)ueen/g, (w) =>
          ({ k: "queen", K: "Queen", q: "king", Q: "King" })[w[0]])
      : level.intro;
  // "exit" in teal, and your piece's name on the cards about your piece (as in How to play).
  // Only your piece's: in "Kings and queens", the other is a white piece on the board.
  const words = taught === "king" ? new RegExp(`\\bexit\\b|\\b${playing()}s?\\b`, "gi") : /\bexit\b/g;
  text = text.replace(words, (w) => `<span class="king-text">${w}</span>`);
  // Filled in: the puzzle's fewest moves, and which side the counter is on (opposite the menu)
  text = text
    .replace(/\{par\}/g, level.par)
    .replace(/\{counterSide\}/g, menuPos.endsWith("l") ? "right" : "left");
  // [Menu items and buttons] in teal too, as controls
  text = text.replace(/\[([^\]]+)\]/g, '<span class="control-text">$1</span>');
  // A blank line starts a new paragraph. Intros are the app's own text (levels.js).
  $("intro-text").innerHTML = text.split("\n\n").map((t) => `<p>${t}</p>`).join("");
  toggleModal("intro-overlay", true);
}

$("intro-ok").addEventListener("click", () => {
  toggleModal("intro-overlay", false);
  playWave();
});

const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/* Chapter opened: a celebration modal shown after the win screen, when you tap Next puzzle;
   the next puzzle follows once it's closed (the X, Got it! or the backdrop) */
function showChapterOpened(n) {
  $("chapter-title").textContent = `${CHAPTERS[n].name} unlocked!`;
  // Gold in this chapter: its trophy points times the chapter number
  $("chapter-points").textContent = `up to ${Rules.TROPHY_POINTS.gold * n} points each!`;
  toggleModal("chapter-overlay", true);
}

let afterChapter = null; // loads the next puzzle once the chapter modal is closed
let chapterToAnnounce = 0; // a chapter your last win opened, announced at Next puzzle
function closeChapterOpened() {
  toggleModal("chapter-overlay", false);
  const next = afterChapter;
  afterChapter = null;
  if (next) next();
}

$("chapter-close").addEventListener("click", closeChapterOpened);
$("chapter-ok").addEventListener("click", closeChapterOpened);
$("chapter-overlay").addEventListener("click", (e) => {
  if (e.target === $("chapter-overlay")) closeChapterOpened();
});

function checkWin() {
  if (!won && Rules.isWon(board)) { // once per solve, even if the board is drawn again
    won = true;
    clearTimeout(hintTimer);
    stopWave();
    const level = LEVELS[levelIndex];
    const fewest = level.par;
    const trophy = Rules.trophyFor(moveCount, fewest);
    const openBefore = CHAPTERS.map((_, n) => isChapterOpen(n));
    const totalBefore = totalPoints();
    const before = levelPoints(levelIndex);

    if (!(best[level.id] <= moveCount)) {
      best[level.id] = moveCount;
      localStorage.setItem("best", JSON.stringify(best));
    }
    // Only an improvement on your best earns points, and only the difference
    const gained = levelPoints(levelIndex) - before;

    $("result-trophy").dataset.trophy = trophy;
    $("result-trophy").setAttribute("aria-label", trophyName(trophy));
    $("result-trophy-name").textContent = gained > 0 ? `+${gained} points` : "";
    const opened = CHAPTERS.findIndex((_, n) => !openBefore[n] && isChapterOpen(n));
    $("win-meter").classList.toggle("hidden", !!level.tutorial); // no points in the tutorial
    $("result-moves").textContent = moveCount;
    $("result-moves-label").textContent = moveCount === 1 ? "move" : "moves";
    $("result-note").textContent =
      moveCount <= fewest
        ? "That's the fewest possible."
        : showPar
          ? `It can be done in ${fewest}.`
          : "It can be done in fewer."; // Show fewest moves off: don't give the number away
    // Gold is the top result, so there's nothing to replay for
    $("try-again").classList.toggle("hidden", trophy === "gold");
    const showFinish = () => {
      renderMeter($("win-meter"), totalPoints(), totalBefore, trophy);
      // With nothing left to play, it takes you to all the puzzles instead
      $("new-game").textContent = nextIndex() === undefined ? "All puzzles" : "Next puzzle";
      finishOverlay.classList.remove("hidden");
    };
    // A new chapter gets its own moment after the win screen, when you go on
    if (opened > 0) chapterToAnnounce = opened;
    showFinish();
  }
}

/* Like heat left on a keypad, a move leaves a print: the square the piece landed on lightens
   and slowly cools back to grey, and the square it left keeps a fainter one. They cool over
   several seconds, so the last few moves stay faintly visible: a subtle hint for retracing. */
function warm(to, from) {
  if (reduceMotion()) return;
  const glow = (pos, colour, ms) => {
    if (!pos || (goalAt && pos[0] === goalAt[0] && pos[1] === goalAt[1])) return;
    squares[pos[0]][pos[1]].sq.animate(
      [{ backgroundColor: colour }, { backgroundColor: getComputedStyle(document.body).getPropertyValue("--grey-900") }],
      { duration: ms, easing: "cubic-bezier(0.3, 0, 0.6, 1)" }
    );
  };
  glow(to, "#363636", 6000);
  glow(from, "#2b2b2b", 6000);
}

/* Moves made, as [fromRow, fromCol, toRow, toCol]. Retracing them in reverse order takes
   them back: moving a piece straight back to where it just came from removes that move,
   so the count is always the moves still standing. */
let history = [];

function onSquare(r, c) {
  if (won) return;
  const next = Rules.applyMove(board, r, c);
  if (next) {
    // Where the piece went: the one other square that changed
    let to = null;
    next.forEach((row, rr) => row.forEach((p, cc) => {
      if ((rr !== r || cc !== c) && p !== board[rr][cc]) to = [rr, cc];
    }));
    const last = history[history.length - 1];
    if (last && to && last[2] === r && last[3] === c && last[0] === to[0] && last[1] === to[1]) history.pop();
    else history.push([r, c, ...(to || [r, c])]);
    board = next;
    hintActive = false;
    setMoveCount(history.length, true);
    warm(to, [r, c]);
    renderBoard();
    resetIdle();
  }
}



/* =========================
   Points meter: like an XP bar, it fills from the last chapter gate passed to the next one
   ========================= */
const LOCK_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true">' +
  '<rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>';

function meterSegment(total) {
  let from = 0;
  for (let n = 2; n < CHAPTERS.length; n++) {
    if (total < opensAt[n]) return { from, to: opensAt[n], next: n };
    from = opensAt[n];
  }
  return { from, to: null, next: null }; // every chapter is open
}

// Fill a .meter for a total of `after`. Points gained since `before` slide in using the
// trophy's tint; crossing a gate shows the new segment with the gain from its start.
function renderMeter(el, after, before = after, trophy = "") {
  const { from, to, next } = meterSegment(after);
  const span = to === null ? 1 : to - from;
  const base = to === null ? 1 : (Math.max(before, from) - from) / span;
  const full = to === null ? 1 : (after - from) / span;
  el.dataset.trophy = trophy;
  el.querySelector(".meter-fill").style.width = `${base * 100}%`;
  const gain = el.querySelector(".meter-gain");
  gain.style.left = `${base * 100}%`;
  gain.style.transition = "none";
  gain.style.width = "0%";
  void gain.offsetWidth; // restart the slide-in
  gain.style.transition = "";
  gain.style.width = `${(full - base) * 100}%`;
  el.querySelector(".meter-total").textContent = after.toLocaleString("en-US");
  // The win screen keeps it short (a lock and the target); the puzzle grid spells it out
  const target = to === null ? "" : to.toLocaleString("en-US");
  el.querySelector(".meter-next").innerHTML =
    to === null
      ? "All chapters open"
      : el.id === "win-meter"
      ? LOCK_SVG + target
      : `Next chapter: ${target}`;
  el.setAttribute(
    "aria-label",
    to === null
      ? `${after} points, all chapters open`
      : `${after} points, ${CHAPTERS[next].name} opens at ${to}`
  );
}

/* =========================
   Puzzle select: the tutorial, then chapters of 10, with the trophy on finished puzzles
   ========================= */
function trophyName(t) {
  return t[0].toUpperCase() + t.slice(1);
}

// Same cup as the win screen, small, tinted by the tile's --metal
const TROPHY_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true">' +
  '<path class="cup" d="M7 4h10v5a5 5 0 0 1-10 0V4z" />' +
  '<path d="M7 6H4.5v1.5A3.5 3.5 0 0 0 8 11M17 6h2.5v1.5A3.5 3.5 0 0 1 16 11M12 14v3.5M8.5 20.5h7M9.5 17.5h5" />' +
  "</svg>";

function renderPuzzles() {
  const list = $("puzzles-list");
  list.innerHTML = "";
  renderMeter($("grid-meter"), totalPoints());
  CHAPTERS.forEach(({ start, end, name }, n) => {
    if (end === start) return; // a build without a tutorial
    // Header: name, plus a lock and the total that opens it for locked chapters
    const title = document.createElement("div");
    title.className = "chapter-title";
    const label = document.createElement("span");
    label.textContent = name;
    const detail = document.createElement("span");
    detail.className = "chapter-detail";
    if (!isChapterOpen(n)) {
      const need = n === 1 ? "Finish the tutorial" : opensAt[n].toLocaleString("en-US");
      detail.innerHTML = LOCK_SVG + need;
      detail.setAttribute("aria-label", n === 1 ? "Opens when you finish the tutorial" : `Opens at ${opensAt[n]} points`);
    }
    title.append(label, detail);
    const grid = document.createElement("div");
    grid.className = "chapter-grid";

    for (let i = start; i < end; i++) {
      const level = LEVELS[i];
      const tile = document.createElement("button");
      tile.className = "puzzle-tile";
      const num = document.createElement("span");
      num.className = "num";
      num.textContent = level.num;
      tile.appendChild(num);

      let label = `${level.tutorial ? "Tutorial" : "Puzzle"} ${level.num}`;
      if (!isUnlocked(i)) {
        tile.classList.add("locked");
        tile.disabled = true;
        label += ", locked";
      } else if (isDone(i)) {
        const trophy = Rules.trophyFor(best[level.id], level.par);
        tile.classList.add("done");
        tile.dataset.trophy = trophy;
        tile.insertAdjacentHTML("beforeend", TROPHY_SVG);
        label += `, ${trophyName(trophy)}`;
      }
      if (i === levelIndex) {
        tile.classList.add("current");
        tile.setAttribute("aria-current", "true");
      }
      tile.setAttribute("aria-label", label);
      tile.addEventListener("click", () => pickPuzzle(i));
      grid.appendChild(tile);
    }
    list.append(title, grid);
  });
}

function openPuzzles() {
  renderPuzzles();
  toggleModal("puzzles-overlay", true);
  const current = $("puzzles-list").querySelector(".current");
  if (current) current.scrollIntoView({ block: "center" });
}

function pickPuzzle(i) {
  toggleModal("puzzles-overlay", false);
  if (i === levelIndex && !won) return; // already playing it
  confirmThen("Leave this puzzle?", () => loadLevel(i));
}

$("puzzles-close").addEventListener("click", () =>
  toggleModal("puzzles-overlay", false)
);

$("try-again").addEventListener("click", restartLevel);
$("new-game").addEventListener("click", () => {
  if (!chapterToAnnounce) return nextLevel();
  finishOverlay.classList.add("hidden");
  afterChapter = nextLevel;
  showChapterOpened(chapterToAnnounce);
  chapterToAnnounce = 0;
});

// Piece halos pulse via an animated custom property, which needs registering.
// Where that isn't supported, halos stay steady instead of flickering.
try {
  CSS.registerProperty({
    name: "--halo",
    syntax: "<color>",
    inherits: true,
    initialValue: "#757575",
  });
  document.body.classList.add("halo-pulse");
} catch (e) {}

applySettings();
loadLevel(levelIndex);

/* Loading screen: shows your piece (king or queen) in the exit, then fades into the game.
   A tap skips it. */
(function splash() {
  const el = $("splash");
  $("splash-piece").textContent = pieceSymbols[playAs];
  $("splash-version").textContent = window.APP_VERSION || "";
  const hide = () => {
    if (el.classList.contains("gone")) return;
    el.classList.add("gone");
    if ($("intro-overlay").classList.contains("hidden")) playWave();
    setTimeout(() => el.remove(), 600);
  };
  const timer = setTimeout(hide, reduceMotion() ? 600 : 1600);
  el.addEventListener("click", () => {
    clearTimeout(timer);
    hide();
  });
})();
