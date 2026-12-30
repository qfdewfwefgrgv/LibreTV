'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gameSfx } from '@/lib/game-sfx';

/**
 * 五子棋 Pro（15×15 榧木棋盘）
 * - 拟真榧木纹 Canvas 棋盘 + 坐标刻度 + 9 星位 + 3D 蛤棋/那智黑棋质感；
 * - 3 档 AI（休闲 / 进阶 / 大师）：识别跳活三、冲四、双三/四三杀棋，大师档带 2 层候选邻域 Alpha-Beta；
 * - 支持双人同屏、手数显示、AI 推荐落点、移动端防误触「预览确认落子」开关与落子音效。
 */

const SIZE = 15;
const PADDING = 28;
const CELL = 28;
const BOARD_PX = PADDING * 2 + CELL * (SIZE - 1);

type Stone = 0 | 1 | 2; // 0 empty, 1 black, 2 white
type Mode = 'pve' | 'pvp';
type Difficulty = 'casual' | 'normal' | 'master';

const DIRS: [number, number][] = [[0, 1], [1, 0], [1, 1], [1, -1]];
const COL_LABELS = 'ABCDEFGHIJKLMNO'.split('');

function createBoard(): Stone[][] {
  return Array.from({ length: SIZE }, () => Array.from({ length: SIZE }, () => 0 as Stone));
}

function checkWin(board: Stone[][], r: number, c: number, stone: Stone): [number, number][] | null {
  for (const [dr, dc] of DIRS) {
    const line: [number, number][] = [[r, c]];
    for (let i = 1; i < 5; i++) {
      const nr = r + dr * i, nc = c + dc * i;
      if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE || board[nr][nc] !== stone) break;
      line.push([nr, nc]);
    }
    for (let i = 1; i < 5; i++) {
      const nr = r - dr * i, nc = c - dc * i;
      if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE || board[nr][nc] !== stone) break;
      line.unshift([nr, nc]);
    }
    if (line.length >= 5) return line.slice(0, 5);
  }
  return null;
}

/** 识别某方向以 (r,c) 为中心、允许最多 1 个跳空点的棋型强度 */
function evalDirectionPattern(board: Stone[][], r: number, c: number, dr: number, dc: number, stone: Stone): number {
  const sample = (step: number): number => {
    const nr = r + dr * step, nc = c + dc * step;
    if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) return -1;
    if (step === 0) return 1;
    return board[nr][nc] === stone ? 1 : board[nr][nc] === 0 ? 0 : -1;
  };

  // 先统计连续子数与两端空位
  let count = 1;
  let openL = 0, openR = 0;
  let gapL = 0, gapR = 0;

  let i = 1;
  while (i <= 5) {
    const v = sample(i);
    if (v === 1) count++;
    else if (v === 0) {
      openR = 1;
      // 检查跳一格后是否还有连子（跳活三 / 跳冲四）
      let j = i + 1;
      while (j <= 5 && sample(j) === 1) { gapR++; j++; }
      break;
    } else break;
    i++;
  }
  i = 1;
  while (i <= 5) {
    const v = sample(-i);
    if (v === 1) count++;
    else if (v === 0) {
      openL = 1;
      let j = i + 1;
      while (j <= 5 && sample(-j) === 1) { gapL++; j++; }
      break;
    } else break;
    i++;
  }

  const opens = openL + openR;
  if (count >= 5) return 200000;
  if (count === 4) {
    if (opens === 2) return 35000; // 活四
    if (opens === 1) return 4200;  // 冲四
    return 0;
  }
  // 跳冲四：如 ●●●_● 或 ●●_●●
  if (count + Math.max(gapL, gapR) >= 4) {
    return 3600;
  }
  if (count === 3) {
    if (opens === 2) return 3200; // 活三
    if (opens === 1) return 380;  // 眠三
    return 0;
  }
  // 跳活三：● ● _ ● 且两端均未封死
  if (count === 2 && ((gapR === 1 && openL === 1 && sample(count + 2) === 0) || (gapL === 1 && openR === 1 && sample(-(count + 2)) === 0))) {
    return 2400;
  }
  if (count === 2) {
    if (opens === 2) return 320;
    if (opens === 1) return 45;
    return 0;
  }
  return opens === 2 ? 18 : 4;
}

function evaluatePoint(board: Stone[][], r: number, c: number, stone: Stone): number {
  let total = 0;
  let threats = 0; // 活三 / 冲四数量，用于识别双三与四三杀棋
  for (const [dr, dc] of DIRS) {
    const s = evalDirectionPattern(board, r, c, dr, dc, stone);
    total += s;
    if (s >= 2400 && s < 200000) threats++;
  }
  if (threats >= 2) total += 16000;
  return total;
}

function getCandidates(board: Stone[][], radius = 2): [number, number][] {
  const out: [number, number][] = [];
  const seen = new Uint8Array(SIZE * SIZE);
  let hasAny = false;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (board[r][c] === 0) continue;
      hasAny = true;
      for (let dr = -radius; dr <= radius; dr++) {
        for (let dc = -radius; dc <= radius; dc++) {
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE || board[nr][nc] !== 0) continue;
          const k = nr * SIZE + nc;
          if (!seen[k]) {
            seen[k] = 1;
            out.push([nr, nc]);
          }
        }
      }
    }
  }
  if (!hasAny) return [[7, 7]];
  return out;
}

function quickMoveScore(board: Stone[][], r: number, c: number, myStone: Stone): number {
  const opp: Stone = myStone === 1 ? 2 : 1;
  const atk = evaluatePoint(board, r, c, myStone);
  const def = evaluatePoint(board, r, c, opp);
  const center = 8 - Math.max(Math.abs(r - 7), Math.abs(c - 7));
  return atk * 1.12 + def * 1.0 + center * 2;
}

function pickAiMove(board: Stone[][], myStone: Stone, difficulty: Difficulty): [number, number] {
  const opp: Stone = myStone === 1 ? 2 : 1;
  const candidates = getCandidates(board, 2);
  if (candidates.length === 1) return candidates[0];

  // 立即必胜或必须堵五
  for (const [r, c] of candidates) {
    if (evaluatePoint(board, r, c, myStone) >= 200000) return [r, c];
  }
  for (const [r, c] of candidates) {
    if (evaluatePoint(board, r, c, opp) >= 200000) return [r, c];
  }

  const scored = candidates
    .map(([r, c]) => ({ r, c, s: quickMoveScore(board, r, c, myStone) }))
    .sort((a, b) => b.s - a.s);

  if (difficulty === 'casual') {
    const pool = scored.slice(0, Math.min(3, scored.length));
    const pick = pool[Math.floor(Math.random() * pool.length)];
    return [pick.r, pick.c];
  }

  if (difficulty === 'normal' || scored[0].s >= 30000) {
    return [scored[0].r, scored[0].c];
  }

  // 大师档：对前 10 个候选点做 2 层极大极小搜索，避开对手反杀陷阱
  const top = scored.slice(0, Math.min(10, scored.length));
  let best: [number, number] = [top[0].r, top[0].c];
  let bestVal = -Infinity;

  for (const cand of top) {
    board[cand.r][cand.c] = myStone;
    if (checkWin(board, cand.r, cand.c, myStone)) {
      board[cand.r][cand.c] = 0;
      return [cand.r, cand.c];
    }
    const replies = getCandidates(board, 2);
    let oppMax = -Infinity;
    for (const [rr, rc] of replies) {
      const rs = quickMoveScore(board, rr, rc, opp);
      if (rs > oppMax) oppMax = rs;
    }
    board[cand.r][cand.c] = 0;
    const val = cand.s - oppMax * 0.72;
    if (val > bestVal) {
      bestVal = val;
      best = [cand.r, cand.c];
    }
  }
  return best;
}

export function GomokuGame() {
  const [mode, setMode] = useState<Mode>('pve');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [board, setBoard] = useState<Stone[][]>(() => createBoard());
  const [turn, setTurn] = useState<Stone>(1);
  const [history, setHistory] = useState<[number, number][]>([]);
  const [winner, setWinner] = useState<Stone | null>(null);
  const [winLine, setWinLine] = useState<[number, number][] | null>(null);
  const [showNumbers, setShowNumbers] = useState(false);
  const [confirmMode, setConfirmMode] = useState(false);
  const [pendingPt, setPendingPt] = useState<[number, number] | null>(null);
  const [hoverPt, setHoverPt] = useState<[number, number] | null>(null);
  const [hintPt, setHintPt] = useState<[number, number] | null>(null);
  const [scores, setScores] = useState({ black: 0, white: 0 });
  const [thinking, setThinking] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = BOARD_PX * dpr;
    canvas.height = BOARD_PX * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 榧木底色渐变
    const bg = ctx.createLinearGradient(0, 0, BOARD_PX, BOARD_PX);
    bg.addColorStop(0, '#EED096');
    bg.addColorStop(0.5, '#E3BC78');
    bg.addColorStop(1, '#D4A45B');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, BOARD_PX, BOARD_PX);

    // 细腻木纹横丝
    ctx.strokeStyle = 'rgba(120, 74, 24, 0.065)';
    ctx.lineWidth = 1.4;
    for (let y = 8; y < BOARD_PX; y += 11) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(BOARD_PX * 0.33, y + Math.sin(y) * 2.5, BOARD_PX * 0.66, y - Math.cos(y) * 2.5, BOARD_PX, y);
      ctx.stroke();
    }

    // 边框与网格
    ctx.strokeStyle = '#6C4A22';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(PADDING, PADDING, CELL * (SIZE - 1), CELL * (SIZE - 1));
    ctx.lineWidth = 1;
    for (let i = 1; i < SIZE - 1; i++) {
      const p = PADDING + CELL * i;
      ctx.beginPath(); ctx.moveTo(PADDING, p); ctx.lineTo(BOARD_PX - PADDING, p); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p, PADDING); ctx.lineTo(p, BOARD_PX - PADDING); ctx.stroke();
    }

    // 坐标刻度（A-O / 1-15）
    ctx.fillStyle = 'rgba(92, 58, 22, 0.72)';
    ctx.font = '600 9px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < SIZE; i++) {
      const p = PADDING + CELL * i;
      ctx.fillText(COL_LABELS[i], p, 12);
      ctx.fillText(String(SIZE - i), 12, p);
    }

    // 9 星位
    const stars = [[3, 3], [3, 7], [3, 11], [7, 3], [7, 7], [7, 11], [11, 3], [11, 7], [11, 11]];
    ctx.fillStyle = '#5B3B18';
    for (const [r, c] of stars) {
      ctx.beginPath();
      ctx.arc(PADDING + CELL * c, PADDING + CELL * r, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 手数索引表
    const moveIdx = new Map<string, number>();
    history.forEach(([r, c], idx2) => moveIdx.set(`${r},${c}`, idx2 + 1));

    // 棋子
    const radius = CELL * 0.43;
    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const stone = board[r][c];
        if (stone === 0) continue;
        const cx = PADDING + CELL * c;
        const cy = PADDING + CELL * r;

        // 接触阴影
        ctx.fillStyle = 'rgba(35, 20, 6, 0.34)';
        ctx.beginPath();
        ctx.arc(cx + 1.6, cy + 2.4, radius, 0, Math.PI * 2);
        ctx.fill();

        const grad = ctx.createRadialGradient(
          cx - radius * 0.32, cy - radius * 0.32, radius * 0.08,
          cx, cy, radius,
        );
        if (stone === 1) {
          grad.addColorStop(0, '#5A6068');
          grad.addColorStop(0.42, '#1E2126');
          grad.addColorStop(1, '#08090B');
        } else {
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.72, '#F1EEE7');
          grad.addColorStop(1, '#C9C2B5');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fill();

        // 柔和边缘
        ctx.strokeStyle = stone === 1 ? 'rgba(255,255,255,0.12)' : 'rgba(90,75,55,0.28)';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        // 可选手数
        if (showNumbers) {
          const num = moveIdx.get(`${r},${c}`);
          if (num) {
            ctx.fillStyle = stone === 1 ? '#F8FAFC' : '#1E293B';
            ctx.font = '700 9.5px ui-sans-serif, system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(String(num), cx, cy + 0.5);
          }
        }
      }
    }

    // 推荐落点
    if (hintPt && !winner) {
      const [hr, hc] = hintPt;
      const hx = PADDING + CELL * hc, hy = PADDING + CELL * hr;
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(hx, hy, radius * 0.85, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 悬停预览 / 移动端防误触确认准星
    const preview = pendingPt || (!confirmMode ? hoverPt : null);
    if (preview && !winner && !thinking) {
      const [pr, pc] = preview;
      if (board[pr][pc] === 0) {
        const px = PADDING + CELL * pc, py = PADDING + CELL * pr;
        ctx.fillStyle = turn === 1 ? 'rgba(20, 22, 26, 0.36)' : 'rgba(255, 255, 255, 0.58)';
        ctx.beginPath();
        ctx.arc(px, py, radius * 0.92, 0, Math.PI * 2);
        ctx.fill();
        if (pendingPt) {
          ctx.strokeStyle = '#EA580C';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, radius * 1.05, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }

    // 最后一手标记
    if (history.length > 0 && !winLine) {
      const [lr, lc] = history[history.length - 1];
      const lx = PADDING + CELL * lc, ly = PADDING + CELL * lr;
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(lx, ly, showNumbers ? radius * 0.92 : 3.6, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 获胜五连金光
    if (winLine) {
      const first = winLine[0], last = winLine[winLine.length - 1];
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(PADDING + CELL * first[1], PADDING + CELL * first[0]);
      ctx.lineTo(PADDING + CELL * last[1], PADDING + CELL * last[0]);
      ctx.stroke();

      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }
  }, [board, winLine, history, showNumbers, hoverPt, pendingPt, hintPt, confirmMode, winner, thinking, turn]);

  useEffect(() => { draw(); }, [draw]);

  // AI 自动落子
  useEffect(() => {
    if (mode !== 'pve' || winner || turn === 1) return;
    setThinking(true);
    const t = setTimeout(() => {
      const copy = board.map((row) => row.slice()) as Stone[][];
      const [r, c] = pickAiMove(copy, 2, difficulty);
      copy[r][c] = 2;
      const win = checkWin(copy, r, c, 2);
      setBoard(copy);
      setHistory((h) => [...h, [r, c]]);
      setThinking(false);
      gameSfx.woodClack();
      if (win) {
        setWinner(2);
        setWinLine(win);
        setScores((s) => ({ ...s, white: s.white + 1 }));
        gameSfx.lose();
      } else {
        setTurn(1);
      }
    }, difficulty === 'master' ? 220 : 160);
    return () => clearTimeout(t);
  }, [mode, turn, board, winner, difficulty]);

  const placeStone = useCallback((r: number, c: number) => {
    if (winner || thinking || board[r][c] !== 0) return;
    if (mode === 'pve' && turn !== 1) return;

    const next = board.map((row) => row.slice()) as Stone[][];
    next[r][c] = turn;
    const win = checkWin(next, r, c, turn);
    setBoard(next);
    setHistory((h) => [...h, [r, c]]);
    setPendingPt(null);
    setHintPt(null);
    gameSfx.woodClack();
    if (win) {
      setWinner(turn);
      setWinLine(win);
      setScores((s) => turn === 1 ? { ...s, black: s.black + 1 } : { ...s, white: s.white + 1 });
      gameSfx.win();
    } else {
      setTurn(turn === 1 ? 2 : 1);
    }
  }, [board, mode, thinking, turn, winner]);

  const pointerToCell = (clientX: number, clientY: number): [number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = (clientX - rect.left) * (BOARD_PX / (rect.width || BOARD_PX));
    const y = (clientY - rect.top) * (BOARD_PX / (rect.height || BOARD_PX));
    const c = Math.round((x - PADDING) / CELL);
    const r = Math.round((y - PADDING) / CELL);
    if (r < 0 || r >= SIZE || c < 0 || c >= SIZE) return null;
    if (Math.abs(x - (PADDING + CELL * c)) > CELL * 0.55 || Math.abs(y - (PADDING + CELL * r)) > CELL * 0.55) return null;
    return [r, c];
  };

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (winner || thinking) return;
    const pt = pointerToCell(e.clientX, e.clientY);
    if (!pt) return;
    const [r, c] = pt;
    if (board[r][c] !== 0) return;
    if (confirmMode) {
      if (pendingPt && pendingPt[0] === r && pendingPt[1] === c) {
        placeStone(r, c);
      } else {
        setPendingPt([r, c]);
        gameSfx.click();
      }
      return;
    }
    placeStone(r, c);
  };

  const reset = () => {
    setBoard(createBoard());
    setTurn(1);
    setHistory([]);
    setWinner(null);
    setWinLine(null);
    setPendingPt(null);
    setHintPt(null);
    setThinking(false);
    gameSfx.click();
  };

  const undo = () => {
    if (thinking || history.length === 0) return;
    const steps = mode === 'pve' && history.length >= 2 && !winner ? 2 : 1;
    if (history.length < steps) return;
    const next = board.map((row) => row.slice()) as Stone[][];
    for (let i = 0; i < steps; i++) {
      const [r, c] = history[history.length - 1 - i];
      next[r][c] = 0;
    }
    const nextHist = history.slice(0, -steps);
    setBoard(next);
    setHistory(nextHist);
    setWinner(null);
    setWinLine(null);
    setPendingPt(null);
    setHintPt(null);
    setTurn(mode === 'pve' ? 1 : (nextHist.length % 2 === 0 ? 1 : 2));
    gameSfx.click();
  };

  const showHint = () => {
    if (winner || thinking) return;
    const copy = board.map((row) => row.slice()) as Stone[][];
    const pt = pickAiMove(copy, turn, 'normal');
    setHintPt(pt);
    gameSfx.click();
  };

  return (
    <div className="flex flex-col items-center gap-2.5 w-full max-w-[460px] mx-auto select-none">
      {/* 顶部控制栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 w-full">
        <div className="inline-flex rounded-lg border border-line bg-card p-0.5 text-xs">
          <button
            type="button"
            onClick={() => { setMode('pve'); reset(); }}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              mode === 'pve' ? 'bg-[#B45309] text-white' : 'text-muted hover:text-content'
            }`}
          >
            单人 vs AI
          </button>
          <button
            type="button"
            onClick={() => { setMode('pvp'); reset(); }}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              mode === 'pvp' ? 'bg-[#B45309] text-white' : 'text-muted hover:text-content'
            }`}
          >
            双人同屏
          </button>
        </div>

        {mode === 'pve' && (
          <div className="inline-flex rounded-lg border border-line bg-card p-0.5 text-[11px]">
            {([['casual', '休闲'], ['normal', '进阶'], ['master', '大师']] as const).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setDifficulty(k)}
                className={`px-2 py-1 rounded-md transition-colors ${
                  difficulty === k ? 'bg-[#D97706] text-white font-medium' : 'text-muted hover:text-content'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 状态与比分条 */}
      <div className="flex items-center justify-between w-full rounded-lg border border-line bg-card px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          {winner ? (
            <span className="font-semibold text-emerald-500">
              {winner === 1 ? '⚫ 黑棋五连胜！' : '⚪ 白棋五连胜！'}
            </span>
          ) : (
            <span className="text-content font-medium">
              {turn === 1 ? '⚫ 黑棋落子' : '⚪ 白棋落子'}
              {thinking && <span className="ml-1.5 text-amber-500 animate-pulse">AI 思考中…</span>}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2.5 text-[11px] text-muted font-mono">
          <span>⚫ {scores.black}</span>
          <span className="text-faint">:</span>
          <span>⚪ {scores.white}</span>
          <span className="text-faint">第 {history.length} 手</span>
        </div>
      </div>

      {/* 棋盘 */}
      <div className="w-full rounded-xl p-1.5 shadow-[0_12px_28px_rgba(72,44,14,0.34)] bg-gradient-to-br from-[#8A5A2B] via-[#6D441D] to-[#4E2F12]">
        <canvas
          ref={canvasRef}
          onClick={handleClick}
          onMouseMove={(e) => setHoverPt(pointerToCell(e.clientX, e.clientY))}
          onMouseLeave={() => setHoverPt(null)}
          className="rounded-lg cursor-pointer w-full aspect-square block"
          style={{ touchAction: 'manipulation' }}
        />
      </div>

      {/* 防误触确认条 */}
      {confirmMode && pendingPt && !winner && (
        <div className="flex items-center justify-between gap-2 w-full rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
          <span className="text-content">
            已预选 <strong>{COL_LABELS[pendingPt[1]]}{SIZE - pendingPt[0]}</strong>，再次点击或按右侧确认落子
          </span>
          <div className="flex gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPendingPt(null)}
              className="px-2 py-1 rounded-md border border-line bg-card text-muted"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => placeStone(pendingPt[0], pendingPt[1])}
              className="px-3 py-1 rounded-md bg-[#EA580C] text-white font-semibold"
            >
              确认落子
            </button>
          </div>
        </div>
      )}

      {/* 底部操作条 */}
      <div className="flex flex-wrap items-center justify-center gap-1.5 w-full">
        <button
          type="button"
          onClick={undo}
          disabled={history.length === 0 || thinking}
          className="text-xs px-2.5 py-1.5 rounded-lg border border-line bg-card text-content hover:border-accent/50 disabled:opacity-40"
        >
          ↶ 悔棋
        </button>
        <button
          type="button"
          onClick={showHint}
          disabled={Boolean(winner) || thinking}
          className="text-xs px-2.5 py-1.5 rounded-lg border border-line bg-card text-content hover:border-accent/50 disabled:opacity-40"
        >
          💡 建议
        </button>
        <button
          type="button"
          onClick={() => setShowNumbers((v) => !v)}
          className={`text-xs px-2.5 py-1.5 rounded-lg border transition-colors ${
            showNumbers ? 'border-amber-500/50 bg-amber-500/15 text-amber-500' : 'border-line bg-card text-muted hover:text-content'
          }`}
        >
          # 手数
        </button>
        <button
          type="button"
          onClick={() => { setConfirmMode((v) => !v); setPendingPt(null); }}
          className={`text-xs px-2.5 py-1.5 rounded-lg border transition-colors ${
            confirmMode ? 'border-amber-500/50 bg-amber-500/15 text-amber-500' : 'border-line bg-card text-muted hover:text-content'
          }`}
        >
          🎯 防误触
        </button>
        <button
          type="button"
          onClick={reset}
          className="text-xs px-2.5 py-1.5 rounded-lg border border-line bg-card text-content hover:border-accent/50"
        >
          ⟳ 重开
        </button>
      </div>
    </div>
  );
}
