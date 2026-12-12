const EMPTY = 0, X = 1, O = 2;
const DEFAULT_CELL = 36, MIN_CELL = 16, MAX_CELL = 72;
const $ = id => document.getElementById(id);
const screens = { home: $("homeScreen"), online: $("onlineScreen"), game: $("gameScreen") };

// Bàn cờ vô cực lưu bằng Map("r,c" => X | O)
let cells = new Map();
let moves = [];
let winLine = null;
let turn = X, gameOver = false, mode = "offline", roomCode = "", myMark = null, starter = X;
let drawOfferFrom = null; // X | O | null (dùng cho chế độ online)
let lastOutcome = null; // { type: "win" | "lose" | "draw", title, detail, badge }
let supabaseClient = null, channel = null, onlineBusy = false;

// Camera: tự zoom/pan bằng tay
let cellSize = DEFAULT_CELL;
let camC = 0.5, camR = 0.5;
let pointers = new Map(), gesture = null, movedDist = 0;

const viewport = $("boardViewport");
const canvas = $("boardCanvas");
const ctx = canvas.getContext("2d");

const keyOf = (r, c) => `${r},${c}`;
const getCell = (r, c) => cells.get(keyOf(r, c)) || EMPTY;
const setCell = (r, c, v) => {
  if (v === EMPTY) cells.delete(keyOf(r, c));
  else cells.set(keyOf(r, c), v);
};

function showScreen(name) {
  Object.entries(screens).forEach(([k, v]) => v.classList.toggle("hidden", k !== name));
  $("homeBtn").classList.toggle("hidden", name === "home");
  if (name === "game") requestAnimationFrame(resizeCanvas);
}

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), 2300);
}

function markHTML(m) {
  return m === X ? '<span class="red">X</span>' : '<span class="blue">O</span>';
}

function syncResultUI() {
  const modal = $("resultModal");
  const drawBox = $("drawRequestBox");

  if (!gameOver || !lastOutcome) {
    modal.classList.add("hidden");
  } else {
    modal.classList.remove("hidden");
    const badge = $("resultBadge");
    const title = $("resultTitle");
    badge.textContent = lastOutcome.badge;
    badge.className = `result-badge ${lastOutcome.type}`;
    title.textContent = lastOutcome.title;
    title.className = `result-title ${lastOutcome.type}`;
    $("resultDetail").textContent = lastOutcome.detail;
  }

  if (mode === "online" && !gameOver && drawOfferFrom && drawOfferFrom !== myMark) {
    drawBox.classList.remove("hidden");
  } else {
    drawBox.classList.add("hidden");
  }
}

function updateHUD() {
  const isOnline = mode === "online";
  $("undoBtn").classList.toggle("hidden", isOnline);
  $("surrenderBtn").disabled = gameOver;
  $("drawBtn").disabled = gameOver || (isOnline && drawOfferFrom === myMark);
  $("undoBtn").disabled = gameOver || moves.length === 0;

  if (gameOver && lastOutcome) {
    $("turnText").innerHTML = lastOutcome.title;
  } else {
    $("turnText").innerHTML = `${markHTML(turn)} đến lượt`;
  }
  syncResultUI();
}

function buildOutcomeForViewer(rawOutcome) {
  if (!rawOutcome) return null;
  if (rawOutcome.kind === "draw") {
    return {
      type: "draw",
      badge: "HÒA CỜ",
      title: "HÒA NHAU",
      detail: rawOutcome.reason || "Hai bên đồng ý kết thúc hòa."
    };
  }
  const winner = rawOutcome.winner;
  if (mode === "ai") {
    const playerWon = winner === X;
    return {
      type: playerWon ? "win" : "lose",
      badge: playerWon ? "CHIẾN THẮNG" : "THẤT BẠI",
      title: playerWon ? "BẠN ĐÃ THẮNG!" : "BẠN ĐÃ THUA!",
      detail: rawOutcome.reason || (playerWon ? "Bạn đã giành chiến thắng trước máy." : "Máy đã giành chiến thắng ván này.")
    };
  }
  if (mode === "online" && myMark) {
    const iWon = winner === myMark;
    return {
      type: iWon ? "win" : "lose",
      badge: iWon ? "CHIẾN THẮNG" : "THẤT BẠI",
      title: iWon ? "CHIẾN THẮNG!" : "THẤT BẠI!",
      detail: rawOutcome.reason || (iWon ? "Đối thủ đã đầu hàng hoặc bạn nối đủ 5 quân." : "Bạn đã thua ván này.")
    };
  }
  // Chế độ offline 2 người cùng máy
  const markName = winner === X ? "X (Đỏ)" : "O (Xanh)";
  return {
    type: "win",
    badge: "KẾT THÚC VÁN",
    title: `${markName} THẮNG!`,
    detail: rawOutcome.reason || `${markName} giành chiến thắng.`
  };
}

function finishMatch(rawOutcome, fromRemote = false) {
  gameOver = true;
  drawOfferFrom = null;
  lastOutcome = buildOutcomeForViewer(rawOutcome);
  $("gameMessage").textContent = lastOutcome ? `${lastOutcome.title} · ${lastOutcome.detail}` : "Ván đấu kết thúc";
  updateHUD();
  drawBoard();
  if (!fromRemote) {
    toast(lastOutcome ? lastOutcome.title : "Kết thúc ván");
    if (mode === "online") publishState(rawOutcome);
  }
}

function resizeCanvas() {
  const rect = viewport.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawBoard();
}
window.addEventListener("resize", () => {
  if (!screens.game.classList.contains("hidden")) resizeCanvas();
});

function drawBoard() {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  if (!w || !h) return;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  const halfW = w / 2;
  const halfH = h / 2;

  const minC = Math.floor(camC - halfW / cellSize) - 1;
  const maxC = Math.ceil(camC + halfW / cellSize) + 1;
  const minR = Math.floor(camR - halfH / cellSize) - 1;
  const maxR = Math.ceil(camR + halfH / cellSize) + 1;

  const originX = halfW + (0 - camC) * cellSize;
  const originY = halfH + (0 - camR) * cellSize;
  if (originX + cellSize >= 0 && originX <= w && originY + cellSize >= 0 && originY <= h) {
    ctx.fillStyle = "#fafafa";
    ctx.fillRect(originX, originY, cellSize, cellSize);
  }

  const last = moves.length ? moves[moves.length - 1] : null;
  if (last) {
    const lx = halfW + (last.c - camC) * cellSize;
    const ly = halfH + (last.r - camR) * cellSize;
    if (lx + cellSize >= 0 && lx <= w && ly + cellSize >= 0 && ly <= h) {
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(lx, ly, cellSize, cellSize);
    }
  }

  if (winLine) {
    ctx.fillStyle = "#fef3c7";
    for (const p of winLine) {
      const wx = halfW + (p.c - camC) * cellSize;
      const wy = halfH + (p.r - camR) * cellSize;
      ctx.fillRect(wx, wy, cellSize, cellSize);
    }
  }

  ctx.beginPath();
  ctx.strokeStyle = "#d8d8d8";
  ctx.lineWidth = 1;
  for (let c = minC; c <= maxC; c++) {
    const x = Math.round(halfW + (c - camC) * cellSize) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let r = minR; r <= maxR; r++) {
    const y = Math.round(halfH + (r - camR) * cellSize) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  ctx.fillStyle = "#bbb";
  ctx.beginPath();
  ctx.arc(originX + cellSize / 2, originY + cellSize / 2, Math.max(2, cellSize * 0.06), 0, Math.PI * 2);
  ctx.fill();

  const pad = cellSize * 0.24;
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(2.2, cellSize * 0.11);

  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      const v = getCell(r, c);
      if (!v) continue;

      const x = halfW + (c - camC) * cellSize;
      const y = halfH + (r - camR) * cellSize;

      if (v === X) {
        ctx.strokeStyle = "#e53935";
        ctx.beginPath();
        ctx.moveTo(x + pad, y + pad);
        ctx.lineTo(x + cellSize - pad, y + cellSize - pad);
        ctx.moveTo(x + cellSize - pad, y + pad);
        ctx.lineTo(x + pad, y + cellSize - pad);
        ctx.stroke();
      } else {
        ctx.strokeStyle = "#1976d2";
        ctx.beginPath();
        ctx.arc(x + cellSize / 2, y + cellSize / 2, cellSize / 2 - pad, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  if (winLine && winLine.length >= 2) {
    const first = winLine[0];
    const end = winLine[winLine.length - 1];
    ctx.strokeStyle = first.m === X ? "rgba(229,57,53,0.75)" : "rgba(25,118,210,0.75)";
    ctx.lineWidth = Math.max(3, cellSize * 0.12);
    ctx.beginPath();
    ctx.moveTo(halfW + (first.c + 0.5 - camC) * cellSize, halfH + (first.r + 0.5 - camR) * cellSize);
    ctx.lineTo(halfW + (end.c + 0.5 - camC) * cellSize, halfH + (end.r + 0.5 - camR) * cellSize);
    ctx.stroke();
  }
}

function resetBoard(nextStarter) {
  cells.clear();
  moves = [];
  winLine = null;
  drawOfferFrom = null;
  lastOutcome = null;
  starter = nextStarter || starter;
  turn = starter;
  gameOver = false;
  $("gameMessage").textContent = `${starter === X ? "X" : "O"} đi trước · Tâm (0, 0)`;
  updateHUD();
  centerOn(0, 0, true);
}

function centerOn(r, c, resetScale = false) {
  if (resetScale) cellSize = DEFAULT_CELL;
  camR = r + 0.5;
  camC = c + 0.5;
  drawBoard();
}

function checkWin(r, c, m) {
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (const [dr, dc] of dirs) {
    const line = [{ r, c, m }];
    let rr = r - dr, cc = c - dc;
    while (getCell(rr, cc) === m) {
      line.unshift({ r: rr, c: cc, m });
      rr -= dr; cc -= dc;
    }
    rr = r + dr; cc = c + dc;
    while (getCell(rr, cc) === m) {
      line.push({ r: rr, c: cc, m });
      rr += dr; cc += dc;
    }
    if (line.length >= 5) return line;
  }
  return null;
}

function applyMove(r, c, m, fromRemote = false) {
  if (gameOver || getCell(r, c) !== EMPTY) return false;
  setCell(r, c, m);
  moves.push({ r, c, m });
  drawOfferFrom = null;
  turn = m === X ? O : X;

  const won = checkWin(r, c, m);
  if (won) {
    winLine = won;
    const raw = {
      kind: "win",
      winner: m,
      reason: `${m === X ? "X" : "O"} nối đủ 5 quân tại (${r}, ${c})`
    };
    finishMatch(raw, fromRemote);
    return true;
  }

  $("gameMessage").textContent = `${turn === X ? "X" : "O"} đến lượt · Nước ${moves.length}`;
  updateHUD();
  drawBoard();
  if (mode === "online" && !fromRemote) publishState(null);
  return true;
}

function play(r, c) {
  if (gameOver) return;
  if (mode === "online") {
    if (turn !== myMark) { toast("Đang chờ đối thủ đi."); return; }
    if (onlineBusy) return;
    applyMove(r, c, myMark);
  } else {
    if (applyMove(r, c, turn) && mode === "ai" && !gameOver && turn === O) {
      setTimeout(aiMove, 180);
    }
  }
}

function undo() {
  if (!moves.length || gameOver) return;
  if (mode === "ai" && moves[moves.length - 1].m === O) {
    const aiLast = moves.pop();
    setCell(aiLast.r, aiLast.c, EMPTY);
  }
  const last = moves.pop();
  if (!last) return;
  setCell(last.r, last.c, EMPTY);
  turn = last.m;
  gameOver = false;
  winLine = null;
  lastOutcome = null;
  $("gameMessage").textContent = `${turn === X ? "X" : "O"} đến lượt`;
  updateHUD();
  drawBoard();
}

// Đầu hàng & Xin hòa
function handleSurrender() {
  if (gameOver) return;
  if (mode === "online") {
    const winner = myMark === X ? O : X;
    finishMatch({
      kind: "win",
      winner,
      reason: `${myMark === X ? "X" : "O"} đã đầu hàng`
    });
  } else if (mode === "ai") {
    finishMatch({
      kind: "win",
      winner: O,
      reason: "Bạn đã đầu hàng"
    });
  } else {
    const winner = turn === X ? O : X;
    finishMatch({
      kind: "win",
      winner,
      reason: `${turn === X ? "X" : "O"} đầu hàng`
    });
  }
}

function handleDrawRequest() {
  if (gameOver) return;
  if (mode === "online") {
    if (drawOfferFrom === myMark) {
      toast("Đã gửi lời xin hòa, chờ đối thủ phản hồi.");
      return;
    }
    drawOfferFrom = myMark;
    $("gameMessage").textContent = "Đã gửi lời xin hòa, đang chờ đối thủ...";
    updateHUD();
    publishState(null);
    toast("Đã gửi lời xin hòa");
  } else {
    finishMatch({
      kind: "draw",
      reason: "Hai bên đồng ý hòa ván cờ"
    });
  }
}

$("surrenderBtn").onclick = handleSurrender;
$("drawBtn").onclick = handleDrawRequest;

$("acceptDrawBtn").onclick = () => {
  if (gameOver) return;
  finishMatch({
    kind: "draw",
    reason: "Hai bên đồng ý hòa ván cờ"
  });
};

$("declineDrawBtn").onclick = () => {
  drawOfferFrom = null;
  $("gameMessage").textContent = `Đã từ chối hòa · ${turn === X ? "X" : "O"} đến lượt`;
  updateHUD();
  if (mode === "online") {
    publishState(null);
    toast("Đã từ chối lời xin hòa");
  }
};

function startNewMatch() {
  const nextStarter = starter === X ? O : X;
  if (mode === "online") {
    const s = emptyState(nextStarter);
    applyRemoteState(s);
    publishState(null);
  } else {
    resetBoard(nextStarter);
  }
}

$("newMatchBtn").onclick = startNewMatch;
$("restartBtn").onclick = startNewMatch;

// AI trên bàn cờ vô cực
function aiMove() {
  if (mode !== "ai" || gameOver || turn !== O) return;
  if (moves.length === 0) {
    applyMove(0, 0, O);
    return;
  }

  const candidateSet = new Set();
  for (const mv of moves) {
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const rr = mv.r + dr, cc = mv.c + dc;
        if (getCell(rr, cc) === EMPTY) candidateSet.add(keyOf(rr, cc));
      }
    }
  }

  let best = null, bestScore = -Infinity;
  for (const k of candidateSet) {
    const [r, c] = k.split(",").map(Number);
    setCell(r, c, O);
    const atk = scoreMove(r, c, O);
    setCell(r, c, EMPTY);

    setCell(r, c, X);
    const def = scoreMove(r, c, X);
    setCell(r, c, EMPTY);

    let score = atk * 1.1 + def;
    if (atk >= 100000) score += 500000;
    else if (def >= 100000) score += 250000;

    score += Math.random() * 0.2;
    if (score > bestScore) {
      bestScore = score;
      best = [r, c];
    }
  }

  if (!best) best = [0, 0];
  applyMove(best[0], best[1], O);

  const w = viewport.clientWidth, h = viewport.clientHeight;
  const sx = w / 2 + (best[1] + 0.5 - camC) * cellSize;
  const sy = h / 2 + (best[0] + 0.5 - camR) * cellSize;
  if (sx < cellSize || sx > w - cellSize || sy < cellSize || sy > h - cellSize) {
    centerOn(best[0], best[1], false);
  }
}

function scoreMove(r, c, m) {
  let score = 0;
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (const [dr, dc] of dirs) {
    let count = 1, open = 0;
    for (const s of [-1, 1]) {
      let rr = r + dr * s, cc = c + dc * s;
      while (getCell(rr, cc) === m) {
        count++;
        rr += dr * s;
        cc += dc * s;
      }
      if (getCell(rr, cc) === EMPTY) open++;
    }
    if (count >= 5) score += 100000;
    else if (count === 4) score += open === 2 ? 25000 : open === 1 ? 6000 : 0;
    else if (count === 3) score += open === 2 ? 3500 : open === 1 ? 450 : 0;
    else if (count === 2) score += open === 2 ? 200 : open === 1 ? 40 : 0;
    else score += open === 2 ? 15 : 3;
  }
  return score;
}

function startGame(m) {
  mode = m;
  roomCode = "";
  myMark = null;
  $("modeLabel").textContent = m === "ai" ? "ĐẤU VỚI MÁY · ∞" : "OFFLINE · ∞";
  $("roomBadge").classList.add("hidden");
  $("leaveRoom").classList.add("hidden");
  showScreen("game");
  resetBoard(X);
}

// Zoom & Pan hoàn toàn bằng tay (2 ngón zoom, 1 ngón kéo, chuột cuộn)
function changeZoom(newSize, focalX = viewport.clientWidth / 2, focalY = viewport.clientHeight / 2) {
  const clamped = Math.max(MIN_CELL, Math.min(MAX_CELL, newSize));
  if (clamped === cellSize) return;
  const w = viewport.clientWidth, h = viewport.clientHeight;
  const worldC = camC + (focalX - w / 2) / cellSize;
  const worldR = camR + (focalY - h / 2) / cellSize;
  cellSize = clamped;
  camC = worldC - (focalX - w / 2) / cellSize;
  camR = worldR - (focalY - h / 2) / cellSize;
  drawBoard();
}

$("centerBtn").onclick = () => {
  if (moves.length) {
    const last = moves[moves.length - 1];
    centerOn(last.r, last.c, false);
  } else {
    centerOn(0, 0, false);
  }
};

function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function midpoint(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

viewport.addEventListener("pointerdown", e => {
  if (e.pointerType === "mouse" && e.button !== 0) return;
  viewport.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 1) {
    movedDist = 0;
    gesture = { type: "pan", x: e.clientX, y: e.clientY, camC, camR };
  } else if (pointers.size === 2) {
    movedDist = 999;
    const pts = [...pointers.values()];
    const rect = viewport.getBoundingClientRect();
    const mid = midpoint(pts[0], pts[1]);
    gesture = {
      type: "pinch",
      dist: distance(pts[0], pts[1]),
      cellSize,
      fx: mid.x - rect.left,
      fy: mid.y - rect.top
    };
  }
});

viewport.addEventListener("pointermove", e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

  if (pointers.size === 2 && gesture?.type === "pinch") {
    const pts = [...pointers.values()];
    const scale = distance(pts[0], pts[1]) / Math.max(1, gesture.dist);
    changeZoom(gesture.cellSize * scale, gesture.fx, gesture.fy);
  } else if (pointers.size === 1 && gesture?.type === "pan") {
    const dx = e.clientX - gesture.x;
    const dy = e.clientY - gesture.y;
    movedDist = Math.max(movedDist, Math.hypot(dx, dy));
    camC = gesture.camC - dx / cellSize;
    camR = gesture.camR - dy / cellSize;
    drawBoard();
  }
});

function endPointer(e) {
  const wasTap = pointers.size === 1 && gesture?.type === "pan" && movedDist < 8;
  pointers.delete(e.pointerId);

  if (wasTap) {
    const rect = viewport.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const c = Math.floor(camC + (px - rect.width / 2) / cellSize);
    const r = Math.floor(camR + (py - rect.height / 2) / cellSize);
    play(r, c);
  }

  if (pointers.size === 0) {
    gesture = null;
  } else if (pointers.size === 1) {
    const p = [...pointers.values()][0];
    gesture = { type: "pan", x: p.x, y: p.y, camC, camR };
  }
}

viewport.addEventListener("pointerup", endPointer);
viewport.addEventListener("pointercancel", endPointer);
viewport.addEventListener("wheel", e => {
  e.preventDefault();
  const rect = viewport.getBoundingClientRect();
  changeZoom(cellSize * (e.deltaY < 0 ? 1.12 : 0.88), e.clientX - rect.left, e.clientY - rect.top);
}, { passive: false });

// Navigation & Buttons
$("homeBtn").onclick = () => { if (mode === "online" && channel) leaveOnline(); showScreen("home"); };
$("backHome1").onclick = () => showScreen("home");
document.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => {
  const m = b.dataset.mode;
  if (m === "online") { showScreen("online"); return; }
  startGame(m);
});
$("undoBtn").onclick = undo;
$("leaveRoom").onclick = () => { leaveOnline(); showScreen("home"); };
$("roomInput").addEventListener("input", e => e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4));

// Online Supabase
function emptyState(next = X) {
  return {
    moves: [],
    turn: next,
    gameOver: false,
    winLine: null,
    drawOfferFrom: null,
    rawOutcome: null,
    message: `${next === X ? "X" : "O"} đi trước`,
    starter: next
  };
}

function getState(rawOutcome = null) {
  return {
    moves,
    turn,
    gameOver,
    winLine,
    drawOfferFrom,
    rawOutcome,
    message: $("gameMessage").textContent,
    starter
  };
}

function applyRemoteState(s) {
  if (!s || !Array.isArray(s.moves)) return;
  cells.clear();
  moves = s.moves;
  for (const mv of moves) setCell(mv.r, mv.c, mv.m);
  turn = s.turn;
  gameOver = !!s.gameOver;
  winLine = s.winLine || null;
  drawOfferFrom = s.drawOfferFrom || null;
  starter = s.starter || X;
  lastOutcome = gameOver ? buildOutcomeForViewer(s.rawOutcome || { kind: "draw", reason: "Ván đấu đã kết thúc" }) : null;
  $("gameMessage").textContent = s.message || "";
  updateHUD();
  drawBoard();
}

function supa() {
  const url = localStorage.getItem("caro_supabase_url"), key = localStorage.getItem("caro_supabase_key");
  if (!url || !key) {
    const u = prompt("Dán Supabase Project URL:");
    if (!u) return null;
    const k = prompt("Dán Supabase anon/public key:");
    if (!k) return null;
    localStorage.setItem("caro_supabase_url", u.trim());
    localStorage.setItem("caro_supabase_key", k.trim());
  }
  try {
    supabaseClient = window.supabase.createClient(localStorage.getItem("caro_supabase_url"), localStorage.getItem("caro_supabase_key"));
    return supabaseClient;
  } catch (e) {
    toast("Thông tin Supabase không hợp lệ.");
    return null;
  }
}

function randomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

async function createOnline() {
  const db = supa(); if (!db) return;
  $("onlineStatus").textContent = "Đang tạo phòng...";
  const state = emptyState(X); let code;
  for (let i = 0; i < 8; i++) {
    code = randomCode();
    const { error } = await db.from("caro_rooms").insert({ code, state });
    if (!error) break;
    if (i === 7) { $("onlineStatus").textContent = "Không tạo được phòng. Kiểm tra bảng và quyền Supabase."; return; }
  }
  enterRoom(code, X, state);
}

async function joinOnline() {
  const code = $("roomInput").value.trim();
  if (code.length !== 4) { toast("Nhập đủ mã phòng 4 ký tự."); return; }
  const db = supa(); if (!db) return;
  $("onlineStatus").textContent = "Đang tìm phòng...";
  const { data, error } = await db.from("caro_rooms").select("code,state").eq("code", code).maybeSingle();
  if (error || !data) { $("onlineStatus").textContent = "Không tìm thấy phòng. Kiểm tra mã và thử lại."; return; }
  enterRoom(code, O, data.state);
}

function enterRoom(code, mark, state) {
  roomCode = code; myMark = mark; mode = "online";
  $("modeLabel").textContent = "ONLINE · ∞";
  $("roomCode").textContent = code;
  $("roomBadge").classList.remove("hidden");
  $("leaveRoom").classList.remove("hidden");
  showScreen("game");
  applyRemoteState(state);
  centerOn(0, 0, true);

  channel = supabaseClient.channel("caro-" + code)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "caro_rooms", filter: "code=eq." + code }, payload => {
      if (payload.new?.state) applyRemoteState(payload.new.state);
    })
    .subscribe(status => { if (status === "SUBSCRIBED") toast(`Đã vào phòng ${code}`); });
}

async function publishState(rawOutcome = null) {
  if (!supabaseClient || !roomCode) return;
  onlineBusy = true;
  const { error } = await supabaseClient.from("caro_rooms").update({
    state: getState(rawOutcome),
    updated_at: new Date().toISOString()
  }).eq("code", roomCode);
  onlineBusy = false;
  if (error) toast("Chưa đồng bộ được. Kiểm tra kết nối mạng.");
}

async function leaveOnline() {
  if (channel && supabaseClient) { await supabaseClient.removeChannel(channel); channel = null; }
  roomCode = ""; myMark = null;
}

$("createRoom").onclick = createOnline;
$("joinRoom").onclick = joinOnline;

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
if (location.protocol === "file:") $("installHint").textContent = "Để cài như ứng dụng, hãy đưa thư mục lên GitHub Pages theo README.";
updateHUD();
