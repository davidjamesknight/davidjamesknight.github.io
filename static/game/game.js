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

/* Modes, picked on the main menu each time: the tutorial, Quest (the numbered rooms, with
   trophies and points; both "challenge" here) or Zen (an endless run of generated boards, no
   trophies). body[data-mode] is "tutorial", "quest", "zen", or "menu" while the main menu is up. */
let mode = "challenge"; // the tutorial and Quest; body[data-mode] tells them apart
let sliding = false; // on the way to the next room: no moves until it lands
let endSlide = null; // cuts a slide short (see slideToNext)
const zen = () => mode === "zen";
const menuShown = () => !$("splash").classList.contains("gone");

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

// Chapters (called castles): the tutorial, then groups of 10 rooms ("Castle 1" to "Castle 10")
const CHAPTERS = [{ start: 0, end: FIRST_PUZZLE, name: "Tutorial" }];
for (let s = FIRST_PUZZLE; s < LEVELS.length; s += 10) {
  const end = Math.min(s + 10, LEVELS.length);
  CHAPTERS.push({ start: s, end, name: `Castle ${CHAPTERS.length}` });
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
// gained new puzzles they haven't seen; "tutorialPassed" keeps that after a Quest reset
const tutorialDone = () =>
  LEVELS.every((l, i) => !l.tutorial || isDone(i)) ||
  LEVELS.some((l, i) => !l.tutorial && isDone(i)) ||
  localStorage.getItem("tutorialPassed") === "true";
// The highest castle you've finished: every room solved, with any trophy (0: none yet)
const finishedCastle = () =>
  CHAPTERS.reduce((top, ch, n) => {
    for (let i = ch.start; i < ch.end; i++) if (!isDone(i)) return top;
    return n;
  }, 0);
// Zen opens the first time you finish a castle. "zenUnlocked" keeps it open after a reset, and
// for anyone who played it when it opened sooner.
if (localStorage.getItem("zenStep") !== null) localStorage.setItem("zenUnlocked", "true");
const zenOpen = () => localStorage.getItem("zenUnlocked") === "true" || finishedCastle() > 0;
const chapterSize = (n) => CHAPTERS[n].end - CHAPTERS[n].start;

// Zen rooms earn a little too, so nobody is stuck for good at a castle they can't win enough
// trophies for: this many points times the highest castle you've finished, which is a tenth of a
// bronze there. (Not the highest open: Zen could then raise its own pay, and stand in for
// playing the castles.) Kept as a running total ("zenPoints").
const ZEN_POINTS = 1;
let zenPoints = parseInt(localStorage.getItem("zenPoints"), 10) || 0;
const zenPay = () => ZEN_POINTS * Math.max(1, finishedCastle());

function totalPoints() {
  let total = zenPoints;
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
const DEFAULT_HINT_DELAY = 30;
if (!HINT_DELAYS.includes(hintDelay)) hintDelay = DEFAULT_HINT_DELAY;
// Which piece you play: kings and queens move the same here (one step any way), so the
// player can be either; the other one is drawn for the puzzle's white pieces.
let playAs = localStorage.getItem("playAs") === "queen" ? "queen" : "king";
const inTutorial = () => !zen() && !!LEVELS[levelIndex]?.tutorial;
// The first tutorials (kingsOnly) draw only kings, your piece included, whatever the Player icon
// setting: a queen there would look as if it could slide across the blank squares. Their
// blockers are queens, which move exactly like kings, drawn as white kings.
const kingsOnly = () => inTutorial() && !!LEVELS[levelIndex]?.kingsOnly;
const playing = () => (kingsOnly() ? "king" : playAs);
const shownType = (type) => {
  if (type !== "king" && type !== "queen") return type;
  if (kingsOnly()) return "king";
  return playing() === "queen" ? (type === "king" ? "queen" : "king") : type;
};
// Settings saved by older versions that no longer exist
["iconOpen", "parOpen", "showPar"].forEach((k) => localStorage.removeItem(k));
// Confirm before restarting: confirm Restart room from the menu (on by default)
let confirmRestart = localStorage.getItem("confirmRestart") !== "false";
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
  // "3/12": your moves, then the fewest it can be done in (never in Zen mode, which keeps the
  // fewest to itself)
  const level = zen() ? zenLevel : LEVELS[levelIndex];
  const fewest = !zen();
  moveCountEl.innerHTML = fewest ? `${n}<span class="fewest">/${level.par}</span>` : `${n}`;
  $("move-label").textContent = "moves";
  if (!flash) return;
  // The flash takes the trophy this count is still on track for in Quest (gold, then silver,
  // then bronze); teal in the tutorial, which has no trophies, and in Zen
  if (fewest && !level.tutorial) moveCountEl.dataset.trophy = Rules.trophyFor(n, level.par);
  else delete moveCountEl.dataset.trophy;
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

/* One-shot wave of light that travels up from the bottom row, wherever the king is
   (the lowest row with any floor: short rooms have only gaps below that) */
function playWave() {
  let bottom = boardRows - 1;
  while (board[bottom].every((type) => type === "gap")) bottom--;
  for (let r = bottom; r >= 0; r--) {
    for (let c = 0; c < boardCols; c++) {
      const sq = squares[r][c].sq;
      sq.classList.remove("wave");
      void sq.offsetWidth; // restart the animation
      sq.style.animationDelay = `${(bottom - r) * 0.12}s`;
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
  if (hintsOn && !won && !menuShown()) {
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
  // Skip is greyed out in the tutorial until it's been finished (it's taught only in its last
  // room), so replays can skip ahead; hidden when there's nowhere to skip to (Zen always has
  // another board)
  const locked = inTutorial() && !tutorialDone();
  $("menu-skip").disabled = locked;
  $("menu-puzzles").disabled = locked; // likewise All rooms, which lists only tutorial rooms there
  $("menu-skip").classList.toggle("hidden", !zen() && !locked && skipIndex() === undefined);
  toggleModal("menu-sheet", true);
});
$("menu-close").addEventListener("click", () => toggleModal("menu-sheet", false));

// Tap the dimmed area outside the sheet to close
$("menu-sheet").addEventListener("click", (e) => {
  if (e.target === $("menu-sheet")) toggleModal("menu-sheet", false);
});

let pendingAction = null;
// Yes/Cancel prompt; detail and the Yes label are for prompts that need more (Reset progress)
function ask(title, action, detail = "", yes = "Yes") {
  $("confirm-title").textContent = title;
  $("confirm-detail").textContent = detail;
  $("confirm-detail").classList.toggle("hidden", !detail);
  $("confirm-yes").textContent = yes;
  pendingAction = action;
  toggleModal("confirm-overlay", true);
}
// Asks only when there's a try in progress to lose
function confirmThen(title, action) {
  if (moveCount === 0 || won) return action();
  ask(title, action);
}

/* Reset progress (Settings): erases scores, and with them trophies, points and open chapters,
   Zen rooms, and where you were. Settings stay. Reloads into the main menu. */
/* Reset progress: just the mode you're in (there's none in the tutorial). Quest keeps your
   tutorial results, so Quest and Zen stay open; either way you're back on the main menu. */
function syncResetSetting() {
  $("reset-progress").textContent = zen() ? "Reset Zen progress" : "Reset progress";
  $("reset-note").textContent = zen()
    ? "Starts Zen over from room 1. You keep your points."
    : "Erases your trophies and points, and closes every castle but the first." +
      (zenOpen() ? " Zen stays open." : "");
}

$("reset-progress").addEventListener("click", () =>
  zen()
    ? ask(
        "Reset Zen progress?",
        () => {
          ZEN_KEYS.forEach((k) => localStorage.removeItem(k));
          location.reload();
        },
        "Zen will start over from room 1. This can't be undone.",
        "Reset"
      )
    : ask(
        "Reset progress?",
        () => {
          if (tutorialDone()) localStorage.setItem("tutorialPassed", "true");
          if (zenOpen()) localStorage.setItem("zenUnlocked", "true");
          LEVELS.forEach((l) => !l.tutorial && delete best[l.id]);
          localStorage.setItem("best", JSON.stringify(best));
          localStorage.removeItem("levelId");
          localStorage.removeItem("replayNote");
          localStorage.removeItem("zenPoints");
          location.reload();
        },
        "Your trophies, points and castles will be lost. This can't be undone.",
        "Reset"
      )
);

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
  else confirmThen("Restart this room?", restartLevel);
});
$("menu-skip").addEventListener("click", () => {
  toggleModal("menu-sheet", false);
  confirmThen("Skip this room?", () => (zen() ? zenSkip() : skipRoom()));
});
$("menu-main").addEventListener("click", () => {
  toggleModal("menu-sheet", false);
  confirmThen("Leave this room?", showMainMenu);
});
$("menu-puzzles").addEventListener("click", () => {
  toggleModal("menu-sheet", false);
  openPuzzles();
});
$("menu-settings").addEventListener("click", () => {
  syncResetSetting();
  toggleModal("menu-sheet", false);
  toggleModal("settings-overlay", true);
});
$("menu-rules").addEventListener("click", () => {
  toggleModal("menu-sheet", false);
  $("rules-piece").textContent = playing();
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
// How quickly hints fade in, for CSS
function syncHintMode() {
  document.body.dataset.hints = hintsOn && hintDelay === 0 ? "always" : "idle";
}

function applySettings() {
  $("hints-check").checked = hintsOn;
  $("confirm-restart-check").checked = confirmRestart;
  $("hint-delays").classList.toggle("off", !hintsOn);
  document.querySelectorAll("#hint-delays button").forEach((b) => {
    b.setAttribute("aria-pressed", String(Number(b.dataset.delay) === hintDelay));
    b.disabled = !hintsOn;
  });
  syncHintMode();
  document.body.dataset.menuPos = menuPos;
  document.body.dataset.playAs = playAs;
  // Your piece in the doorways (main menu, Zen milestones)
  document.querySelectorAll(".door-piece").forEach((p) => (p.textContent = pieceSymbols[playAs]));
  document.querySelectorAll(".piece-toggle button").forEach((b) =>
    b.setAttribute("aria-pressed", String(b.dataset.piece === playAs))
  );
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
// wave: false when the board slides in, which plays the wave once it's in place
function loadLevel(index, showIntro = true, wave = true) {
  if (index < 0 || index >= LEVELS.length || !isUnlocked(index)) return;
  levelIndex = index;
  const tutorial = !!LEVELS[levelIndex].tutorial;
  document.body.dataset.mode = tutorial ? "tutorial" : "quest";
  // Where you are in Quest; the tutorial picks up at its first unfinished room instead
  if (!tutorial) localStorage.setItem("levelId", LEVELS[levelIndex].id);
  syncHintMode();
  $("puzzle-number").textContent = levelLabel(levelIndex);
  startBoard(LEVELS[levelIndex].board);
  // The wave plays when the board comes into view: now, or once the card in front of it goes
  if (showIntro && LEVELS[levelIndex].intro) showIntroCard(LEVELS[levelIndex]);
  else if (wave && !menuShown()) playWave();
}

// Sets up a fresh try at a board (either mode)
function startBoard(str) {
  if (endSlide) endSlide(); // a fresh board is always playable, even mid-slide
  board = Rules.parseBoard(str);
  if (Rules.rows(board) !== boardRows || Rules.cols(board) !== boardCols)
    buildSquares(Rules.rows(board), Rules.cols(board));
  goalAt = Rules.goalPos(board);
  won = false;
  hintActive = false;
  history = [];
  setMoveCount(0, false);
  finishOverlay.classList.add("hidden");
  renderBoard();
  resetIdle();
}

const restartLevel = () => (zen() ? loadZen() : loadLevel(levelIndex, false));

// Nothing new to play: every unlocked room is solved (the next castle may still be locked)
const allSolved = () => LEVELS.every((l, i) => l.tutorial || !isUnlocked(i) || isDone(i));

/* Next room: the one after this, in order, even when replaying earlier rooms. If that one's
   locked (or this was the last), the next unlocked room you haven't solved, going on through
   the castles and round to room 1, never back into the tutorial. Once every unlocked room is
   solved, the next one without gold instead; failing that, All rooms. */
function nextIndex() {
  const after = levelIndex + 1;
  // In the tutorial: its next room (after its last, the main menu: see nextLevel)
  if (LEVELS[levelIndex].tutorial) return LEVELS[after]?.tutorial ? after : undefined;
  const order = [];
  for (let i = after; i < LEVELS.length; i++) order.push(i);
  for (let i = FIRST_PUZZLE; i < levelIndex; i++) order.push(i);
  if (allSolved())
    return order.find((i) => isUnlocked(i) && levelPoints(i) < Rules.TROPHY_POINTS.gold * LEVELS[i].chapter);
  if (after < LEVELS.length && isUnlocked(after)) return after;
  return order.find((i) => isUnlocked(i) && !isDone(i));
}

/* Skip puzzle: somewhere you still have something to win, never a gold. Both steps go on
   from this puzzle in number order, then round from the start:
   1. the next open puzzle you haven't played;
   2. failing that, the next puzzle you've solved without gold (outside the tutorial, which
      earns no points). Easier puzzles come first, whether bronze or silver, so a stuck
      player gets the likeliest win. */
function skipIndex() {
  // Replaying the finished tutorial: on to its next room, in order (none from the last)
  if (inTutorial() && tutorialDone()) return LEVELS[levelIndex + 1]?.tutorial ? levelIndex + 1 : undefined;
  const others = [];
  for (let i = levelIndex + 1; i < LEVELS.length; i++) others.push(i);
  for (let i = 0; i < levelIndex; i++) others.push(i);
  // The tutorial skips to tutorial rooms, Quest to Quest rooms
  const sameGroup = (i) => !!LEVELS[i].tutorial === !!LEVELS[levelIndex].tutorial;
  const open = others.filter((i) => sameGroup(i) && isUnlocked(i));
  const notGold = (i) =>
    !LEVELS[i].tutorial && isDone(i) && Rules.trophyFor(best[LEVELS[i].id], LEVELS[i].par) !== "gold";
  return open.find((i) => !isDone(i)) ?? open.find(notGold);
}

/* With no new rooms left, Skip room and Next room go round the ones you haven't won gold in.
   A card says so first, once for each castle you reach ("replayNote": the next castle to
   unlock when it last showed, or "all"); go() follows once it's closed. */
let afterReplayNote = null;
function replayNote(text, go) {
  const locked = CHAPTERS.findIndex((_, n) => !isChapterOpen(n));
  const reached = locked < 0 ? "all" : String(locked);
  if (localStorage.getItem("replayNote") === reached) return go();
  localStorage.setItem("replayNote", reached);
  $("replay-text").innerHTML = text;
  $("replay-goal").textContent =
    "Beat your best to earn more points" + (locked < 0 ? "." : ` and unlock ${CHAPTERS[locked].name}.`);
  // The other way to unlock it
  $("replay-zen").classList.toggle("hidden", locked < 0 || !zenOpen());
  afterReplayNote = go;
  finishOverlay.classList.add("hidden");
  toggleModal("replay-overlay", true);
}

$("replay-ok").addEventListener("click", () => {
  toggleModal("replay-overlay", false);
  const go = afterReplayNote;
  afterReplayNote = null;
  if (go) go();
});

// Skip room in the menu
function skipRoom() {
  const next = skipIndex();
  const go = () => loadLevel(next);
  if (inTutorial() || !isDone(next)) return go();
  replayNote(
    'You\'ve solved every other unlocked room. <span class="control-text">Skip room</span> will now take you to rooms where you haven\'t won gold.',
    go
  );
}

// The tutorial's last room: the first time through, on into Quest's first room; replays go
// back to the main menu
const tutorialEnds = () => inTutorial() && !LEVELS[levelIndex + 1]?.tutorial;
let tutorialJustFinished = false; // set by the win that finished the tutorial for the first time

function nextLevel() {
  if (tutorialEnds()) {
    if (!tutorialJustFinished) return showMainMenu();
    tutorialJustFinished = false;
    return loadLevel(questStart());
  }
  const next = nextIndex();
  if (next === undefined) openPuzzles();
  // Quest rooms slide in; tutorial rooms, whose shapes differ, just appear with their card
  else if (inTutorial()) loadLevel(next);
  else {
    const go = () => slideToNext(() => loadLevel(next, true, false));
    if (allSolved())
      replayNote("You've solved every unlocked room. Next up are rooms where you haven't won gold.", go);
    else go();
  }
}

// Where the main menu's buttons start: Quest picks up where you left it (or the first open
// room you haven't solved); the tutorial at its first unfinished room, or from the start
function questStart() {
  const saved = indexOfId(localStorage.getItem("levelId"));
  if (saved >= 0 && !LEVELS[saved].tutorial && isUnlocked(saved)) return saved;
  const i = LEVELS.findIndex((l, k) => !l.tutorial && isUnlocked(k) && !isDone(k));
  return i >= 0 ? i : FIRST_PUZZLE;
}

function tutorialStart() {
  const i = LEVELS.findIndex((l, k) => l.tutorial && !isDone(k));
  return i >= 0 ? i : 0;
}

/* Sliding on to the next room (Zen after every solve; Quest once the win screen and any
   castle card are closed): both boards move together so the next one's start
   square lands where the exit was, your piece already in it. The finished board fades as it
   leaves; the wave runs up the new one once it's in place. load() sets up the next board
   without a wave; arrived() runs once it's in place. Moves wait for the slide, so it must
   always end: a timer ends it if the browser never reports the animation finished, and so
   does setting up any other board. */
const SLIDE_MS = 1000;
function slideToNext(load, arrived) {
  const from = goalAt;
  const leaving = $("board").cloneNode(true);
  leaving.removeAttribute("id");
  leaving.className = "board-leaving";
  leaving.setAttribute("aria-hidden", "true");
  $("board-wrapper").prepend(leaving);
  load();
  let over = false;
  const finish = () => {
    if (over) return false;
    over = true;
    sliding = false;
    endSlide = null;
    leaving.remove();
    return true;
  };
  const done = () => {
    if (!finish()) return;
    // (a tutorial card in front plays it when it's closed)
    if ($("intro-overlay").classList.contains("hidden") && !menuShown()) playWave();
    if (arrived) arrived();
  };
  if (reduceMotion() || !from) return done();
  sliding = true;
  const [kr, kc] = kingPos();
  const dy = (from[0] - kr) * (squares[1][0].sq.offsetTop - squares[0][0].sq.offsetTop);
  const dx = (from[1] - kc) * (squares[0][1].sq.offsetLeft - squares[0][0].sq.offsetLeft);
  const timing = { duration: SLIDE_MS, easing: "cubic-bezier(0.45, 0, 0.25, 1)" };
  leaving.animate(
    [{ transform: "none", opacity: 1 }, { transform: `translate(${-dx}px, ${-dy}px)`, opacity: 0 }],
    timing
  );
  const slide = $("board").animate(
    [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
    timing
  );
  endSlide = () => {
    finish();
    slide.cancel();
  };
  slide.finished.then(done, done);
  setTimeout(() => {
    if (over) return;
    done();
    slide.cancel();
  }, SLIDE_MS + 300);
}

// Numbered as on the All rooms page: "Room 12" (counting on through the castles), or
// "Tutorial 3"
const levelLabel = (i) => (LEVELS[i].tutorial ? `Tutorial ${LEVELS[i].num}` : `Room ${LEVELS[i].num}`);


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
// go: in Zen, where points can open a castle too, what "Go to Castle 5" does; closing the card
// any other way stays in Zen
let chapterGo = null;
function showChapterOpened(n, go = null) {
  chapterGo = go;
  $("chapter-ok").textContent = go ? `Go to ${CHAPTERS[n].name}` : "Got it!";
  $("chapter-stay").classList.toggle("hidden", !go);
  $("chapter-title").textContent = `${CHAPTERS[n].name} unlocked!`;
  // Gold in this chapter: its trophy points times the chapter number
  $("chapter-sub").innerHTML = `Harder rooms, bigger rewards—<em>up to ${Rules.TROPHY_POINTS.gold * n} points each!</em>`;
  toggleModal("chapter-overlay", true);
}

// Unlocks (Zen, a castle) your last win brought: each gets its own card after the win screen,
// once you go on, then the next room
let toAnnounce = [];
let afterChapter = null; // what happens once the card is closed

function announceNext() {
  const show = toAnnounce.shift();
  if (!show) return nextLevel();
  afterChapter = announceNext;
  show();
}

function showZenOpened() {
  chapterGo = null;
  $("chapter-ok").textContent = "Got it!";
  $("chapter-stay").classList.add("hidden");
  $("chapter-title").textContent = "Zen mode unlocked!";
  $("chapter-sub").innerHTML =
    'No trophies, no pressure. Select <span class="control-text">Zen</span> at the main menu to play casually and earn a few extra points.';
  toggleModal("chapter-overlay", true);
}
function closeChapterOpened() {
  toggleModal("chapter-overlay", false);
  const next = afterChapter;
  afterChapter = null;
  if (next) next();
}

$("chapter-close").addEventListener("click", closeChapterOpened);
$("chapter-stay").addEventListener("click", closeChapterOpened);
$("chapter-ok").addEventListener("click", () => {
  if (chapterGo) afterChapter = chapterGo;
  closeChapterOpened();
});
$("chapter-overlay").addEventListener("click", (e) => {
  if (e.target === $("chapter-overlay")) closeChapterOpened();
});

function checkWin() {
  if (!won && Rules.isWon(board)) { // once per solve, even if the board is drawn again
    won = true;
    clearTimeout(hintTimer);
    stopWave();
    if (zen()) return zenWin();
    const level = LEVELS[levelIndex];
    const fewest = level.par;
    const trophy = Rules.trophyFor(moveCount, fewest);
    const openBefore = CHAPTERS.map((_, n) => isChapterOpen(n));
    const zenBefore = zenOpen();
    const tutorialBefore = tutorialDone();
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
      moveCount <= fewest ? "That's the fewest possible." : `It can be done in ${fewest}.`;
    // Gold is the top result, so there's nothing to replay for
    $("try-again").classList.toggle("hidden", trophy === "gold");
    const showFinish = () => {
      renderMeter($("win-meter"), totalPoints(), totalBefore, trophy);
      // With nothing left to play, it takes you to all the puzzles instead
      $("new-game").textContent = tutorialEnds()
        ? tutorialJustFinished ? "Next room" : "Main menu"
        : nextIndex() === undefined ? "All rooms" : "Next room";
      finishOverlay.classList.remove("hidden");
    };
    tutorialJustFinished = !tutorialBefore && tutorialDone();
    // Zen or a new castle gets its own moment after the win screen, when you go on
    toAnnounce = [];
    if (!zenBefore && zenOpen()) {
      localStorage.setItem("zenUnlocked", "true");
      toAnnounce.push(showZenOpened);
    }
    if (opened > 0) toAnnounce.push(() => showChapterOpened(opened));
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
  if (won || sliding) return;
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
  // The win screen's "+12 points" says what the number is; the Rooms panel spells it out
  el.querySelector(".meter-total").textContent =
    after.toLocaleString("en-US") + (el.id === "win-meter" ? "" : after === 1 ? " point" : " points");
  // The win screen keeps it short (a lock and the target); the puzzle grid spells it out
  const target = to === null ? "" : to.toLocaleString("en-US");
  el.querySelector(".meter-next").innerHTML =
    to === null
      ? "All castles open"
      : el.id === "win-meter"
      ? LOCK_SVG + target
      : `Next castle: ${target}`;
  el.setAttribute(
    "aria-label",
    to === null
      ? `${after} points, all castles open`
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
  // In the tutorial, just its rooms (no points); in Quest, its castles
  const tutorial = inTutorial();
  $("grid-meter").classList.toggle("hidden", tutorial);
  if (!tutorial) renderMeter($("grid-meter"), totalPoints());
  CHAPTERS.forEach(({ start, end, name }, n) => {
    if ((n === 0) !== tutorial) return;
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

      let label = `${level.tutorial ? "Tutorial" : "Room"} ${level.num}`;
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
  confirmThen("Leave this room?", () => loadLevel(i));
}

$("puzzles-close").addEventListener("click", () =>
  toggleModal("puzzles-overlay", false)
);

$("try-again").addEventListener("click", restartLevel);
$("new-game").addEventListener("click", () => {
  if (toAnnounce.length) finishOverlay.classList.add("hidden");
  announceNext();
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

/* =========================
   Zen mode: an endless climb through generated boards (build/zen.js), no trophies; each
   room quietly earns a few points (ZEN_POINTS)
   ========================= */
// step counts every board served, solved or skipped. The boards repeat after the last one,
// reshuffled on each pass and mirrored left to right on every other pass. Rooms count solves;
// every ZEN_MILESTONE rooms gets a moment.
const ZEN_KEYS = ["zenStep", "zenSolved"];
const ZEN_MILESTONE = 25;
const zenSaved = (k) => parseInt(localStorage.getItem(k), 10) || 0;
let zenStep = zenSaved("zenStep");
let zenSolved = zenSaved("zenSolved");
let zenLevel = null; // the board being played: { board, par }

function saveZen() {
  localStorage.setItem("zenStep", zenStep);
  localStorage.setItem("zenSolved", zenSolved);
}

const mirrorBoard = (b) => b.match(/.{3}/g).map((row) => [...row].reverse().join("")).join("");

// The first pass is the generated order (a warm-up, then mixed); later passes are shuffled the
// same way every time, never two of the hardest in a row
const zenOrders = [];
function zenOrder(pass) {
  if (zenOrders[pass]) return zenOrders[pass];
  const order = ZEN.map((_, i) => i);
  if (pass > 0) {
    let seed = pass * 7919;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    // Swap the second of a hard pair with an easier board between two easier ones
    const hard = (k) => k >= 0 && k < order.length && ZEN[order[k]][1] >= ZEN_HARD;
    for (let i = 1; i < order.length; i++) {
      if (!hard(i) || !hard(i - 1)) continue;
      const j = order.findIndex((_, k) => !hard(k) && !hard(k - 1) && !hard(k + 1) && Math.abs(k - i) > 1);
      if (j >= 0) [order[i], order[j]] = [order[j], order[i]];
    }
  }
  return (zenOrders[pass] = order);
}

function zenBoardAt(step) {
  const pass = Math.floor(step / ZEN.length);
  const [board, par] = ZEN[zenOrder(pass)[step % ZEN.length]];
  return { board: pass % 2 ? mirrorBoard(board) : board, par };
}

const roomLabel = () => `Room ${zenSolved + 1}`;

function loadZen(wave = true) {
  zenLevel = zenBoardAt(zenStep);
  $("puzzle-number").textContent = roomLabel();
  startBoard(zenLevel.board);
  if (wave && !menuShown()) playWave();
}

// The bottom label flashes like the move counter when the next room arrives
function flashLabel(text) {
  const el = $("puzzle-number");
  el.textContent = text;
  el.classList.add("flash");
  clearTimeout(flashLabel.t);
  flashLabel.t = setTimeout(() => el.classList.remove("flash"), 400);
}

function zenWin() {
  zenSolved++;
  zenStep++;
  saveZen();
  const openBefore = CHAPTERS.map((_, n) => isChapterOpen(n));
  zenPoints += zenPay();
  localStorage.setItem("zenPoints", zenPoints);
  const opened = CHAPTERS.findIndex((_, n) => !openBefore[n] && isChapterOpen(n));
  const milestone = zenSolved % ZEN_MILESTONE === 0 ? zenSolved : 0;
  // A moment in the exit, then on up (Zen says nothing about your moves or points, unless
  // the points have just opened a castle)
  setTimeout(() => {
    if (opened < 0) return zenScroll(milestone);
    if (!zen() || menuShown()) return; // left in the meantime
    toggleModal("menu-sheet", false);
    afterChapter = () => zenScroll(milestone);
    showChapterOpened(opened, () => {
      mode = "challenge";
      loadLevel(CHAPTERS[opened].start);
    });
  }, reduceMotion() ? 200 : 450);
}

function zenSkip() {
  if (sliding) return;
  zenStep++;
  saveZen();
  zenScroll(0);
}

// On to the next room (see slideToNext)
function zenScroll(milestone) {
  if (!zen() || menuShown()) return; // left for the main menu in the meantime
  slideToNext(
    () => {
      loadZen(false);
      $("puzzle-number").textContent = roomLabel();
      if (milestone) showMilestone(milestone);
    },
    () => flashLabel(roomLabel())
  );
}

// Every 25 rooms: the count glows in the middle of the screen for a moment; nothing to dismiss
function showMilestone(n) {
  const el = $("zen-milestone");
  el.textContent = `${n} rooms`;
  el.classList.remove("show");
  void el.offsetWidth;
  el.classList.add("show");
}

/* =========================
   Main menu: your piece rising into the exit, the name, the two modes and Settings. Picking a
   mode fades it into the game; Main menu in the game's menu brings it back.
   ========================= */
function refreshMainMenu() {
  // One button to start with: Play, which runs the tutorial and then the main game (Continue
  // once you've solved a room). Zen appears once it's unlocked, and the tutorial, in grey for
  // replays, once it's done.
  const started = LEVELS.some((l, i) => isDone(i));
  $("splash-challenge").textContent = started ? "Continue" : "Play";
  $("splash-zen").classList.toggle("hidden", !zenOpen());
  $("splash-tutorial").classList.toggle("hidden", !tutorialDone());
}

function showMainMenu() {
  clearTimeout(hintTimer);
  stopWave();
  finishOverlay.classList.add("hidden");
  document.body.dataset.mode = "menu";
  refreshMainMenu();
  $("splash").classList.remove("gone");
}

// m: "tutorial", "quest" or "zen"
function enterMode(m) {
  mode = m === "zen" ? "zen" : "challenge";
  $("splash").classList.add("gone");
  if (zen()) {
    document.body.dataset.mode = "zen";
    syncHintMode();
    loadZen();
  } else loadLevel(m === "tutorial" ? tutorialStart() : questStart());
}

$("splash-version").textContent = window.APP_VERSION || "";
$("splash-tutorial").addEventListener("click", () => enterMode("tutorial"));
$("splash-challenge").addEventListener("click", () => enterMode(tutorialDone() ? "quest" : "tutorial"));
$("splash-zen").addEventListener("click", () => enterMode("zen"));

applySettings();
document.body.dataset.mode = "menu";
refreshMainMenu();
