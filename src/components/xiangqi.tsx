'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gameSfx } from '@/lib/game-sfx';
import { recordMemory } from '@/lib/user-memory';

/**
 * 中国象棋 Pro
 * - 正统交叉点棋盘（SVG 木纹 + 九宫米字线 + 炮兵星位 + 楚河汉界）+ 3D 雕刻木质棋子；
 * - 完整合规走法：含「将帅不照面」与「禁止自陷将军（应将校验）」；
 * - 双模式：人机对弈（入门 / 进阶 / 大师 3 档 AI，含子力位置表 PST + MVV-LVA + Alpha-Beta）
 *   & 残局闯关（6 道经典杀法残局，含本地通关记录）；
 * - 支持悔棋、AI 提示、将军预警、吃子统计与 Web Audio 落子音效。
 */

type Color = 'r' | 'b'; // r = 红（下方玩家），b = 黑（上方 AI）
type PT = 'k' | 'a' | 'e' | 'h' | 'r' | 'c' | 'p';
interface Sq { t: PT; c: Color }
type Board = (Sq | null)[];
type Difficulty = 'easy' | 'normal' | 'master';
type PlayMode = 'free' | 'puzzle';

const COLS = 9;
const ROWS = 10;

const GLYPH: Record<string, string> = {
  rk: '帥', ra: '仕', re: '相', rh: '傌', rr: '俥', rc: '炮', rp: '兵',
  bk: '將', ba: '士', be: '象', bh: '馬', br: '車', bc: '砲', bp: '卒',
};

const VALUE: Record<PT, number> = {
  p: 100, a: 210, e: 210, h: 430, c: 470, r: 960, k: 10000,
};

// 红方视角位置加分表（行 0=黑底线 .. 行 9=红底线），黑方自动上下镜像
const PST_PAWN = [
  [ 9, 12, 16, 20, 22, 20, 16, 12,  9],
  [18, 28, 38, 46, 52, 46, 38, 28, 18],
  [20, 32, 44, 52, 58, 52, 44, 32, 20],
  [18, 28, 38, 46, 50, 46, 38, 28, 18],
  [12, 18, 26, 32, 36, 32, 26, 18, 12],
  [ 4,  0,  8,  0, 12,  0,  8,  0,  4],
  [ 0,  0,  4,  0,  8,  0,  4,  0,  0],
  [ 0,  0,  0,  0,  0,  0,  0,  0,  0],
  [ 0,  0,  0,  0,  0,  0,  0,  0,  0],
  [ 0,  0,  0,  0,  0,  0,  0,  0,  0],
];

const PST_HORSE = [
  [ 4,  8, 16, 12,  6, 12, 16,  8,  4],
  [ 4, 14, 24, 20, 16, 20, 24, 14,  4],
  [ 8, 18, 28, 32, 26, 32, 28, 18,  8],
  [ 8, 20, 26, 30, 32, 30, 26, 20,  8],
  [ 6, 18, 24, 28, 28, 28, 24, 18,  6],
  [ 4, 14, 22, 24, 26, 24, 22, 14,  4],
  [ 2, 10, 16, 18, 20, 18, 16, 10,  2],
  [ 2,  8, 14, 14, 14, 14, 14,  8,  2],
  [ 0,  4,  8,  8,  4,  8,  8,  4,  0],
  [-4,  2,  4,  4,  0,  4,  4,  2, -4],
];

const PST_CANNON = [
  [ 8, 10, 10, 14, 18, 14, 10, 10,  8],
  [ 8, 12, 12, 16, 18, 16, 12, 12,  8],
  [ 8, 12, 14, 18, 22, 18, 14, 12,  8],
  [ 6, 10, 12, 14, 18, 14, 12, 10,  6],
  [ 4,  8, 10, 14, 18, 14, 10,  8,  4],
  [ 4,  6,  8, 12, 16, 12,  8,  6,  4],
  [ 4,  6,  8, 12, 16, 12,  8,  6,  4],
  [ 4,  8, 10, 14, 18, 14, 10,  8,  4],
  [ 4,  6,  8, 10, 12, 10,  8,  6,  4],
  [ 2,  4,  6,  8, 10,  8,  6,  4,  2],
];

const PST_ROOK = [
  [14, 16, 14, 18, 20, 18, 14, 16, 14],
  [16, 20, 18, 22, 24, 22, 18, 20, 16],
  [12, 16, 16, 20, 22, 20, 16, 16, 12],
  [10, 16, 16, 20, 22, 20, 16, 16, 10],
  [10, 16, 16, 20, 22, 20, 16, 16, 10],
  [10, 14, 14, 18, 20, 18, 14, 14, 10],
  [ 8, 12, 12, 16, 18, 16, 12, 12,  8],
  [ 6, 10, 10, 14, 16, 14, 10, 10,  6],
  [ 4,  8,  8, 12, 14, 12,  8,  8,  4],
  [ 0,  6,  6, 12, 10, 12,  6,  6,  0],
];

const idx = (r: number, c: number) => r * COLS + c;
const rcOf = (i: number) => [Math.floor(i / COLS), i % COLS] as const;
const onBoard = (r: number, c: number) => r >= 0 && r < ROWS && c >= 0 && c < COLS;
const inPalace = (color: Color, r: number, c: number) =>
  c >= 3 && c <= 5 && (color === 'r' ? r >= 7 && r <= 9 : r >= 0 && r <= 2);

function emptyBoard(): Board {
  return Array(ROWS * COLS).fill(null);
}

function initBoard(): Board {
  const b = emptyBoard();
  const back: PT[] = ['r', 'h', 'e', 'a', 'k', 'a', 'e', 'h', 'r'];
  for (let c = 0; c < COLS; c++) {
    b[idx(0, c)] = { t: back[c], c: 'b' };
    b[idx(9, c)] = { t: back[c], c: 'r' };
  }
  b[idx(2, 1)] = { t: 'c', c: 'b' };
  b[idx(2, 7)] = { t: 'c', c: 'b' };
  b[idx(7, 1)] = { t: 'c', c: 'r' };
  b[idx(7, 7)] = { t: 'c', c: 'r' };
  for (const c of [0, 2, 4, 6, 8]) {
    b[idx(3, c)] = { t: 'p', c: 'b' };
    b[idx(6, c)] = { t: 'p', c: 'r' };
  }
  return b;
}

interface PuzzleDef {
  id: string;
  name: string;
  tag: string;
  hint: string;
  pieces: [number, number, Color, PT][];
}

const PUZZLES: PuzzleDef[] = [
  {
    id: 'chongpao',
    name: '第一局 · 重炮闷杀',
    tag: '1步杀',
    hint: '将后炮平到中路，借前炮为架、红马护驾一击绝杀',
    pieces: [
      [0, 4, 'b', 'k'], [0, 3, 'b', 'a'], [0, 5, 'b', 'a'], [8, 0, 'b', 'r'],
      [9, 5, 'r', 'k'], [1, 4, 'r', 'c'], [3, 5, 'r', 'h'], [5, 2, 'r', 'c'],
    ],
  },
  {
    id: 'mengong',
    name: '第二局 · 闷宫绝杀',
    tag: '1步杀',
    hint: '黑车反堵自家宫门，红炮直下底线隔士闷杀',
    pieces: [
      [0, 4, 'b', 'k'], [0, 3, 'b', 'a'], [0, 5, 'b', 'a'], [1, 4, 'b', 'r'],
      [9, 4, 'r', 'k'], [4, 7, 'r', 'c'], [6, 2, 'r', 'p'],
    ],
  },
  {
    id: 'diaoyuma',
    name: '第三局 · 钓鱼马杀',
    tag: '1步杀',
    hint: '红马已稳占三·七钓鱼位锁死将路，红车沉底即可绝杀',
    pieces: [
      [0, 4, 'b', 'k'], [0, 5, 'b', 'a'], [2, 5, 'b', 'a'], [7, 7, 'b', 'c'],
      [9, 5, 'r', 'k'], [2, 2, 'r', 'h'], [3, 1, 'r', 'r'],
    ],
  },
  {
    id: 'tiemenshuan',
    name: '第四局 · 铁门栓',
    tag: '2步杀',
    hint: '红车先沉底迫使黑士垫将，再仗老兵与帅力强吃绝杀',
    pieces: [
      [0, 4, 'b', 'k'], [1, 4, 'b', 'a'], [0, 5, 'b', 'a'], [2, 8, 'b', 'c'],
      [9, 3, 'r', 'k'], [1, 3, 'r', 'p'], [3, 0, 'r', 'r'],
    ],
  },
  {
    id: 'chema',
    name: '第五局 · 车马冷杀',
    tag: '2步杀',
    hint: '先沉底车逼黑将上二楼，再跃马吃士配合老兵锁死退路',
    pieces: [
      [0, 3, 'b', 'k'], [0, 5, 'b', 'a'], [2, 5, 'b', 'a'], [8, 8, 'b', 'r'],
      [9, 4, 'r', 'k'], [4, 4, 'r', 'h'], [3, 1, 'r', 'r'], [2, 2, 'r', 'p'],
    ],
  },
  {
    id: 'shuangchecuo',
    name: '第六局 · 双车错',
    tag: '3步杀',
    hint: '红帅坐镇中路锁死侧翼，双车轮番从底线至三线步步紧逼',
    pieces: [
      [0, 3, 'b', 'k'], [4, 2, 'b', 'e'], [6, 8, 'b', 'p'],
      [9, 4, 'r', 'k'], [3, 0, 'r', 'r'], [3, 1, 'r', 'r'],
    ],
  },
];

function buildPuzzleBoard(p: PuzzleDef): Board {
  const b = emptyBoard();
  for (const [r, c, color, t] of p.pieces) {
    b[idx(r, c)] = { t, c: color };
  }
  return b;
}

const ORTHO = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIAG = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const HORSE: [number, number, number, number][] = [
  [-2, -1, -1, 0], [-2, 1, -1, 0], [2, -1, 1, 0], [2, 1, 1, 0],
  [-1, -2, 0, -1], [1, -2, 0, -1], [-1, 2, 0, 1], [1, 2, 0, 1],
];

function pseudoMoves(b: Board, from: number): number[] {
  const p = b[from];
  if (!p) return [];
  const [r, c] = rcOf(from);
  const out: number[] = [];
  const enemy = (t: Sq | null) => !!t && t.c !== p.c;

  switch (p.t) {
    case 'r':
      for (const [dr, dc] of ORTHO) {
        let rr = r + dr, cc = c + dc;
        while (onBoard(rr, cc)) {
          const t = b[idx(rr, cc)];
          if (!t) out.push(idx(rr, cc));
          else { if (enemy(t)) out.push(idx(rr, cc)); break; }
          rr += dr; cc += dc;
        }
      }
      break;
    case 'c':
      for (const [dr, dc] of ORTHO) {
        let rr = r + dr, cc = c + dc;
        let screen = false;
        while (onBoard(rr, cc)) {
          const t = b[idx(rr, cc)];
          if (!screen) {
            if (!t) out.push(idx(rr, cc));
            else screen = true;
          } else if (t) {
            if (enemy(t)) out.push(idx(rr, cc));
            break;
          }
          rr += dr; cc += dc;
        }
      }
      break;
    case 'k':
      for (const [dr, dc] of ORTHO) {
        const rr = r + dr, cc = c + dc;
        if (!onBoard(rr, cc) || !inPalace(p.c, rr, cc)) continue;
        const t = b[idx(rr, cc)];
        if (!t || enemy(t)) out.push(idx(rr, cc));
      }
      break;
    case 'a':
      for (const [dr, dc] of DIAG) {
        const rr = r + dr, cc = c + dc;
        if (!onBoard(rr, cc) || !inPalace(p.c, rr, cc)) continue;
        const t = b[idx(rr, cc)];
        if (!t || enemy(t)) out.push(idx(rr, cc));
      }
      break;
    case 'e':
      for (const [dr, dc] of DIAG) {
        const rr = r + dr * 2, cc = c + dc * 2;
        if (!onBoard(rr, cc)) continue;
        if (p.c === 'r' && rr < 5) continue;
        if (p.c === 'b' && rr > 4) continue;
        if (b[idx(r + dr, c + dc)]) continue;
        const t = b[idx(rr, cc)];
        if (!t || enemy(t)) out.push(idx(rr, cc));
      }
      break;
    case 'h':
      for (const [dr, dc, lr, lc] of HORSE) {
        const rr = r + dr, cc = c + dc;
        if (!onBoard(rr, cc)) continue;
        if (b[idx(r + lr, c + lc)]) continue;
        const t = b[idx(rr, cc)];
        if (!t || enemy(t)) out.push(idx(rr, cc));
      }
      break;
    case 'p': {
      const fwd = p.c === 'r' ? -1 : 1;
      const rr = r + fwd;
      if (onBoard(rr, c)) {
        const t = b[idx(rr, c)];
        if (!t || enemy(t)) out.push(idx(rr, c));
      }
      const crossed = p.c === 'r' ? r <= 4 : r >= 5;
      if (crossed) {
        for (const dc of [-1, 1]) {
          const cc = c + dc;
          if (!onBoard(r, cc)) continue;
          const t = b[idx(r, cc)];
          if (!t || enemy(t)) out.push(idx(r, cc));
        }
      }
      break;
    }
  }
  return out;
}

function findGeneral(b: Board, color: Color): number {
  for (let i = 0; i < b.length; i++) {
    const s = b[i];
    if (s && s.t === 'k' && s.c === color) return i;
  }
  return -1;
}

function generalsFacing(b: Board): boolean {
  const gr = findGeneral(b, 'r');
  const gb = findGeneral(b, 'b');
  if (gr < 0 || gb < 0) return false;
  const [rr, rc] = rcOf(gr);
  const [br, bc] = rcOf(gb);
  if (rc !== bc) return false;
  const lo = Math.min(rr, br), hi = Math.max(rr, br);
  for (let r = lo + 1; r < hi; r++) if (b[idx(r, rc)]) return false;
  return true;
}

/** 快速判断 color 的将/帅是否正在被将军 */
function isInCheck(b: Board, color: Color): boolean {
  const g = findGeneral(b, color);
  if (g < 0) return true;
  if (generalsFacing(b)) return true;
  const [kr, kc] = rcOf(g);
  const opp: Color = color === 'r' ? 'b' : 'r';

  // 1. 车 & 炮（正交射线）
  for (const [dr, dc] of ORTHO) {
    let rr = kr + dr, cc = kc + dc;
    let screen = false;
    while (onBoard(rr, cc)) {
      const s = b[idx(rr, cc)];
      if (s) {
        if (!screen) {
          if (s.c === opp && s.t === 'r') return true;
          screen = true;
        } else {
          if (s.c === opp && s.t === 'c') return true;
          break;
        }
      }
      rr += dr; cc += dc;
    }
  }
  // 2. 马（反查 8 个马位及其蹩腿点）
  for (const [dr, dc] of HORSE) {
    const hr = kr + dr, hc = kc + dc;
    if (!onBoard(hr, hc)) continue;
    const s = b[idx(hr, hc)];
    if (!s || s.c !== opp || s.t !== 'h') continue;
    // 从马 (hr,hc) 跳到将 (kr,kc) 的蹩腿位：在长轴方向走 1 步
    const lr = Math.abs(dr) === 2 ? hr - Math.sign(dr) : hr;
    const lc = Math.abs(dc) === 2 ? hc - Math.sign(dc) : hc;
    if (!b[idx(lr, lc)]) return true;
  }
  // 3. 兵/卒（敌兵从前方或左右一步攻击）
  const enemyPawnFromR = opp === 'r' ? kr + 1 : kr - 1;
  if (onBoard(enemyPawnFromR, kc)) {
    const s = b[idx(enemyPawnFromR, kc)];
    if (s && s.c === opp && s.t === 'p') return true;
  }
  for (const dc of [-1, 1]) {
    if (!onBoard(kr, kc + dc)) continue;
    const s = b[idx(kr, kc + dc)];
    if (s && s.c === opp && s.t === 'p') return true;
  }
  return false;
}

function applyMove(b: Board, from: number, to: number): Board {
  const nb = b.slice();
  nb[to] = nb[from];
  nb[from] = null;
  return nb;
}

function legalMoves(b: Board, from: number): number[] {
  const p = b[from];
  if (!p) return [];
  return pseudoMoves(b, from).filter((to) => {
    const nb = applyMove(b, from, to);
    return !isInCheck(nb, p.c);
  });
}

interface Move { from: number; to: number }

function allLegal(b: Board, color: Color): Move[] {
  const out: Move[] = [];
  for (let i = 0; i < b.length; i++) {
    const s = b[i];
    if (!s || s.c !== color) continue;
    for (const to of legalMoves(b, i)) out.push({ from: i, to });
  }
  return out;
}

function pstScore(t: PT, c: Color, r: number, col: number): number {
  const rr = c === 'r' ? r : 9 - r;
  switch (t) {
    case 'p': return PST_PAWN[rr][col];
    case 'h': return PST_HORSE[rr][col];
    case 'c': return PST_CANNON[rr][col];
    case 'r': return PST_ROOK[rr][col];
    default: return 0;
  }
}

function evaluate(b: Board, color: Color, usePst: boolean): number {
  let score = 0;
  for (let i = 0; i < b.length; i++) {
    const s = b[i];
    if (!s) continue;
    const [r, c] = rcOf(i);
    const v = VALUE[s.t] + (usePst ? pstScore(s.t, s.c, r, c) : 0);
    score += s.c === color ? v : -v;
  }
  return score;
}

const MATE = 100000;

function orderMoves(b: Board, moves: Move[]): void {
  moves.sort((x, y) => {
    const vx = b[x.to] ? VALUE[b[x.to]!.t] * 10 - VALUE[b[x.from]!.t] : 0;
    const vy = b[y.to] ? VALUE[b[y.to]!.t] * 10 - VALUE[b[y.from]!.t] : 0;
    return vy - vx;
  });
}

function bestMove(b: Board, color: Color, difficulty: Difficulty): Move | null {
  const moves = allLegal(b, color);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  const maxDepth = difficulty === 'easy' ? 2 : 3;
  const usePst = difficulty !== 'easy';
  const nodeBudget = difficulty === 'master' ? 26000 : difficulty === 'normal' ? 14000 : 4000;
  let nodes = 0;

  const quiesce = (board: Board, side: Color, alpha: number, beta: number, qd: number): number => {
    nodes++;
    const stand = evaluate(board, side, true);
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (qd <= 0 || nodes > nodeBudget) return alpha;

    const caps = allLegal(board, side).filter((m) => board[m.to] !== null);
    orderMoves(board, caps);
    for (const m of caps.slice(0, 6)) {
      const nb = applyMove(board, m.from, m.to);
      const sc = -quiesce(nb, side === 'r' ? 'b' : 'r', -beta, -alpha, qd - 1);
      if (sc >= beta) return beta;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  };

  const alphaBeta = (board: Board, side: Color, depth: number, alpha: number, beta: number): number => {
    nodes++;
    const ms = allLegal(board, side);
    if (ms.length === 0) return -MATE - depth * 10;
    if (depth === 0 || nodes > nodeBudget) {
      return difficulty === 'master' ? quiesce(board, side, alpha, beta, 2) : evaluate(board, side, usePst);
    }
    orderMoves(board, ms);
    let best = -Infinity;
    for (const m of ms) {
      const nb = applyMove(board, m.from, m.to);
      const v = -alphaBeta(nb, side === 'r' ? 'b' : 'r', depth - 1, -beta, -alpha);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  };

  orderMoves(b, moves);
  let chosen = moves[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;

  for (const m of moves) {
    const nb = applyMove(b, m.from, m.to);
    const jitter = difficulty === 'easy' ? (Math.random() - 0.5) * 45 : 0;
    const sc = -alphaBeta(nb, color === 'r' ? 'b' : 'r', maxDepth - 1, -Infinity, -alpha) + jitter;
    if (sc > bestScore) {
      bestScore = sc;
      chosen = m;
    }
    if (sc > alpha) alpha = sc;
  }
  return chosen;
}

const RED_FILE = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];
const BLK_FILE = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

function moveNotation(b: Board, from: number, to: number): string {
  const p = b[from];
  if (!p) return '';
  const [fr, fc] = rcOf(from);
  const [tr, tc] = rcOf(to);
  const g = GLYPH[p.c + p.t];
  const files = p.c === 'r' ? RED_FILE : BLK_FILE;
  const fFile = files[fc];
  const tFile = files[tc];
  if (fr === tr) return `${g}${fFile}平${tFile}`;
  const forward = p.c === 'r' ? tr < fr : tr > fr;
  const dir = forward ? '进' : '退';
  if (p.t === 'h' || p.t === 'e' || p.t === 'a') return `${g}${fFile}${dir}${tFile}`;
  const steps = Math.abs(tr - fr);
  const stepText = p.c === 'r' ? ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'][steps] : String(steps);
  return `${g}${fFile}${dir}${stepText}`;
}

const PUZZLE_SAVE_KEY = 'libretv:xiangqi:puzzles:v1';

interface HistoryEntry {
  board: Board;
  turn: Color;
  lastMove: Move | null;
  capturedByRed: Sq[];
  capturedByBlack: Sq[];
  notation: string;
}

/** 传统交叉点象棋盘 SVG 背景（九宫斜线 + 炮兵星位 + 楚河汉界） */
function XiangqiBoardSvg() {
  // 9 列中心在 x = 0.5 .. 8.5；10 行中心在 y = 0.5 .. 9.5
  const starPoints: [number, number][] = [
    [2, 1], [2, 7], [7, 1], [7, 7],
    [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
    [6, 0], [6, 2], [6, 4], [6, 6], [6, 8],
  ];

  const renderStar = (r: number, c: number) => {
    const cx = c + 0.5;
    const cy = r + 0.5;
    const d = 0.08;
    const len = 0.16;
    const segs: string[] = [];
    if (c > 0) {
      segs.push(`M ${cx - d - len} ${cy - d} H ${cx - d} V ${cy - d - len}`);
      segs.push(`M ${cx - d - len} ${cy + d} H ${cx - d} V ${cy + d + len}`);
    }
    if (c < 8) {
      segs.push(`M ${cx + d + len} ${cy - d} H ${cx + d} V ${cy - d - len}`);
      segs.push(`M ${cx + d + len} ${cy + d} H ${cx + d} V ${cy + d + len}`);
    }
    return <path key={`${r}-${c}`} d={segs.join(' ')} fill="none" stroke="#6E4926" strokeWidth="0.032" />;
  };

  return (
    <svg viewBox="0 0 9 10" className="absolute inset-0 h-full w-full pointer-events-none select-none">
      <defs>
        <linearGradient id="xqWood" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F2D7A7" />
          <stop offset="50%" stopColor="#E6C287" />
          <stop offset="100%" stopColor="#D8AD6D" />
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="9" height="10" fill="url(#xqWood)" />
      {/* 细腻木纹 */}
      {[1.1, 2.6, 4.1, 5.9, 7.4, 8.8].map((y) => (
        <line key={y} x1="0" y1={y} x2="9" y2={y + 0.12} stroke="#8D5E2F" strokeOpacity="0.06" strokeWidth="0.09" />
      ))}
      {/* 外双框 */}
      <rect x="0.34" y="0.34" width="8.32" height="9.32" fill="none" stroke="#5A391B" strokeWidth="0.075" />
      <rect x="0.5" y="0.5" width="8" height="9" fill="none" stroke="#5A391B" strokeWidth="0.042" />

      {/* 10 条横线 */}
      {Array.from({ length: 10 }, (_, r) => (
        <line key={`h${r}`} x1="0.5" y1={r + 0.5} x2="8.5" y2={r + 0.5} stroke="#5A391B" strokeWidth="0.036" />
      ))}
      {/* 7 条中间竖线在楚河汉界断开 */}
      {Array.from({ length: 7 }, (_, i) => {
        const x = i + 1.5;
        return (
          <g key={`v${i}`}>
            <line x1={x} y1="0.5" x2={x} y2="4.5" stroke="#5A391B" strokeWidth="0.036" />
            <line x1={x} y1="5.5" x2={x} y2="9.5" stroke="#5A391B" strokeWidth="0.036" />
          </g>
        );
      })}
      {/* 九宫斜线 */}
      <line x1="3.5" y1="0.5" x2="5.5" y2="2.5" stroke="#5A391B" strokeWidth="0.036" />
      <line x1="5.5" y1="0.5" x2="3.5" y2="2.5" stroke="#5A391B" strokeWidth="0.036" />
      <line x1="3.5" y1="7.5" x2="5.5" y2="9.5" stroke="#5A391B" strokeWidth="0.036" />
      <line x1="5.5" y1="7.5" x2="3.5" y2="9.5" stroke="#5A391B" strokeWidth="0.036" />

      {/* 炮位/兵位十字标 */}
      {starPoints.map(([r, c]) => renderStar(r, c))}

      {/* 楚河 汉界 */}
      <text x="2.35" y="5.18" textAnchor="middle" fill="#6E4926" fillOpacity="0.72" fontSize="0.52" fontWeight="700" fontFamily="serif" letterSpacing="0.12">
        楚 河
      </text>
      <text x="6.65" y="5.18" textAnchor="middle" fill="#6E4926" fillOpacity="0.72" fontSize="0.52" fontWeight="700" fontFamily="serif" letterSpacing="0.12">
        漢 界
      </text>
    </svg>
  );
}

export function XiangqiGame() {
  const [mode, setMode] = useState<PlayMode>('free');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [puzzleIdx, setPuzzleIdx] = useState(0);
  const [solvedPuzzles, setSolvedPuzzles] = useState<string[]>([]);

  const [board, setBoard] = useState<Board>(initBoard);
  const [turn, setTurn] = useState<Color>('r');
  const [sel, setSel] = useState<number | null>(null);
  const [lastMove, setLastMove] = useState<Move | null>(null);
  const [hintMove, setHintMove] = useState<Move | null>(null);
  const [hist, setHist] = useState<HistoryEntry[]>([]);
  const [capturedByRed, setCapturedByRed] = useState<Sq[]>([]);
  const [capturedByBlack, setCapturedByBlack] = useState<Sq[]>([]);
  const [note, setNote] = useState('红方先行（你在下方），点击棋子落子');
  const [thinking, setThinking] = useState(false);
  const [over, setOver] = useState<'' | 'win' | 'lose'>('');
  const aiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(PUZZLE_SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSolvedPuzzles(parsed);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => () => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
  }, []);

  const markPuzzleSolved = useCallback((id: string) => {
    setSolvedPuzzles((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      try { window.localStorage.setItem(PUZZLE_SAVE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      recordMemory({
        id: 'game:xiangqi',
        kind: 'game',
        title: '中国象棋',
        detail: `残局闯关已通关 ${next.length}/${PUZZLES.length} 局`,
        tag: '棋类',
        href: '/game?play=xiangqi',
        incrementCount: false,
      });
      return next;
    });
  }, []);

  const startBoard = useCallback((nextMode: PlayMode, nextPuzzleIdx = puzzleIdx) => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    setThinking(false);
    const b = nextMode === 'puzzle' ? buildPuzzleBoard(PUZZLES[nextPuzzleIdx]) : initBoard();
    setBoard(b);
    setTurn('r');
    setSel(null);
    setLastMove(null);
    setHintMove(null);
    setHist([]);
    setCapturedByRed([]);
    setCapturedByBlack([]);
    setOver('');
    setNote(
      nextMode === 'puzzle'
        ? `${PUZZLES[nextPuzzleIdx].name}（${PUZZLES[nextPuzzleIdx].tag}）：${PUZZLES[nextPuzzleIdx].hint}`
        : '红方先行（你在下方），点击棋子落子',
    );
  }, [puzzleIdx]);

  const settle = useCallback((b: Board, next: Color, currentMode: PlayMode, currentPuzzleIdx: number) => {
    const nextLegal = allLegal(b, next);
    const checked = isInCheck(b, next);

    if (nextLegal.length === 0) {
      if (next === 'b') {
        setOver('win');
        gameSfx.win();
        if (currentMode === 'puzzle') {
          markPuzzleSolved(PUZZLES[currentPuzzleIdx].id);
          setNote(`绝杀通关！「${PUZZLES[currentPuzzleIdx].name}」已攻克！`);
        } else {
          setNote(checked ? '将死黑方，你赢了！' : '黑方无子可动（困毙），你赢了！');
        }
      } else {
        setOver('lose');
        gameSfx.lose();
        setNote(checked ? '红方被将死，遗憾落败' : '红方无子可动（困毙），遗憾落败');
      }
      return true;
    }
    if (checked) {
      gameSfx.checkAlert();
      setNote(next === 'r' ? '⚠️ 黑方将军！请立即应将' : '🔥 将军！AI 正在寻路应将…');
    } else {
      setNote(next === 'r' ? '轮到你走棋（红方）' : 'AI 思考中…');
    }
    return false;
  }, [markPuzzleSolved]);

  const aiReply = useCallback((b: Board, capRed: Sq[], capBlk: Sq[], currentMode: PlayMode, currentPuzzleIdx: number) => {
    setThinking(true);
    aiTimerRef.current = setTimeout(() => {
      const aiDiff: Difficulty = currentMode === 'puzzle' ? 'normal' : difficulty;
      const m = bestMove(b, 'b', aiDiff);
      setThinking(false);
      if (!m) {
        settle(b, 'b', currentMode, currentPuzzleIdx);
        return;
      }
      const cap = b[m.to];
      const notation = moveNotation(b, m.from, m.to);
      const nb = applyMove(b, m.from, m.to);
      const nextCapBlk = cap ? [...capBlk, cap] : capBlk;

      setHist((h) => [...h, { board: b, turn: 'b', lastMove, capturedByRed: capRed, capturedByBlack: capBlk, notation: `黑 ${notation}` }]);
      setBoard(nb);
      setLastMove(m);
      setCapturedByBlack(nextCapBlk);
      setTurn('r');
      gameSfx.woodClack();
      settle(nb, 'r', currentMode, currentPuzzleIdx);
    }, 240);
  }, [difficulty, lastMove, settle]);

  const click = (i: number) => {
    if (over || thinking || turn !== 'r') return;
    const piece = board[i];
    if (sel === null) {
      if (piece && piece.c === 'r') {
        setSel(i);
        setHintMove(null);
        gameSfx.click();
      }
      return;
    }
    if (i === sel) {
      setSel(null);
      return;
    }

    const legal = legalMoves(board, sel);
    if (!legal.includes(i)) {
      if (piece && piece.c === 'r') {
        setSel(i);
        gameSfx.click();
      } else {
        setNote('该步不合规则或会导致己方被将军');
      }
      return;
    }

    const cap = board[i];
    const notation = moveNotation(board, sel, i);
    const nb = applyMove(board, sel, i);
    const nextCapRed = cap ? [...capturedByRed, cap] : capturedByRed;

    setHist((h) => [...h, { board, turn: 'r', lastMove, capturedByRed, capturedByBlack, notation: `红 ${notation}` }]);
    setBoard(nb);
    setSel(null);
    setHintMove(null);
    setLastMove({ from: sel, to: i });
    setCapturedByRed(nextCapRed);
    setTurn('b');
    gameSfx.woodClack();

    if (!settle(nb, 'b', mode, puzzleIdx)) {
      aiReply(nb, nextCapRed, capturedByBlack, mode, puzzleIdx);
    }
  };

  const undo = () => {
    if (!hist.length || thinking) return;
    const h = hist.slice();
    let restored: HistoryEntry | null = null;
    for (let k = 0; k < 2 && h.length; k++) {
      const last = h.pop()!;
      restored = last;
      if (last.turn === 'r') break;
    }
    if (!restored) return;
    setBoard(restored.board);
    setTurn(restored.turn);
    setLastMove(restored.lastMove);
    setCapturedByRed(restored.capturedByRed);
    setCapturedByBlack(restored.capturedByBlack);
    setHist(h);
    setSel(null);
    setHintMove(null);
    setOver('');
    setNote('已悔棋，请重新落子');
    gameSfx.click();
  };

  const requestHint = () => {
    if (over || thinking || turn !== 'r') return;
    setThinking(true);
    setNote('正在为你推演招法…');
    aiTimerRef.current = setTimeout(() => {
      const m = bestMove(board, 'r', mode === 'puzzle' ? 'master' : 'normal');
      setThinking(false);
      if (m) {
        setHintMove(m);
        setSel(m.from);
        setNote(`💡 推荐招法：${moveNotation(board, m.from, m.to)}`);
        gameSfx.click();
      }
    }, 80);
  };

  const legalNow = useMemo(() => (sel !== null ? legalMoves(board, sel) : []), [board, sel]);
  const redChecked = !over && isInCheck(board, 'r');
  const blackChecked = !over && isInCheck(board, 'b');
  const lastNotation = hist.length ? hist[hist.length - 1].notation : '';

  return (
    <div className="w-full max-w-[440px] mx-auto select-none">
      {/* 模式 & 难度栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="inline-flex rounded-lg border border-line bg-card p-0.5 text-xs">
          <button
            type="button"
            onClick={() => { setMode('free'); startBoard('free'); }}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              mode === 'free' ? 'bg-[#9E2A2B] text-white shadow-sm' : 'text-muted hover:text-content'
            }`}
          >
            人机对弈
          </button>
          <button
            type="button"
            onClick={() => { setMode('puzzle'); startBoard('puzzle', puzzleIdx); }}
            className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
              mode === 'puzzle' ? 'bg-[#9E2A2B] text-white shadow-sm' : 'text-muted hover:text-content'
            }`}
          >
            残局闯关 ({solvedPuzzles.length}/{PUZZLES.length})
          </button>
        </div>

        {mode === 'free' ? (
          <div className="inline-flex rounded-lg border border-line bg-card p-0.5 text-[11px]">
            {([['easy', '入门'], ['normal', '进阶'], ['master', '大师']] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDifficulty(key)}
                className={`px-2 py-1 rounded-md transition-colors ${
                  difficulty === key ? 'bg-[#B45309] text-white font-medium' : 'text-muted hover:text-content'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        ) : (
          <select
            value={puzzleIdx}
            onChange={(e) => {
              const nextIdx = Number(e.target.value);
              setPuzzleIdx(nextIdx);
              startBoard('puzzle', nextIdx);
            }}
            className="rounded-lg border border-line bg-card px-2 py-1 text-xs text-content outline-none"
          >
            {PUZZLES.map((p, i) => (
              <option key={p.id} value={i}>
                {solvedPuzzles.includes(p.id) ? '✓ ' : ''}{p.name} ({p.tag})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* 对阵状态条 */}
      <div className="flex items-center justify-between gap-2 mb-2 px-2.5 py-1.5 rounded-lg border border-line bg-card text-xs">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`inline-block h-2 w-2 rounded-full ${turn === 'b' ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}`} />
          <span className="font-medium text-content truncate">
            {thinking ? 'AI 推演中…' : turn === 'r' ? '红方回合' : '黑方回合'}
          </span>
          {lastNotation && <span className="text-[11px] text-faint">· {lastNotation}</span>}
        </div>
        <div className="flex items-center gap-1 text-[11px] text-faint shrink-0">
          <span>吃子：</span>
          {capturedByRed.length === 0 ? (
            <span>无</span>
          ) : (
            <span className="font-serif text-content">
              {capturedByRed.slice(-6).map((q, idx2) => (
                <span key={idx2} className="mr-0.5">{GLYPH[q.c + q.t]}</span>
              ))}
            </span>
          )}
        </div>
      </div>

      {/* 棋盘主体 */}
      <div className="relative rounded-xl p-1.5 shadow-[0_12px_30px_rgba(62,36,14,0.38)] bg-gradient-to-br from-[#7A4E28] via-[#5E3A1C] to-[#452811]">
        <div className="relative aspect-[9/10] w-full rounded-lg overflow-hidden">
          <XiangqiBoardSvg />

          <div className="relative z-10 grid grid-cols-9 grid-rows-10 h-full w-full">
            {board.map((sq, i) => {
              const isSel = sel === i;
              const isTarget = legalNow.includes(i);
              const isLastFrom = lastMove?.from === i;
              const isLastTo = lastMove?.to === i;
              const isHintFrom = hintMove?.from === i;
              const isHintTo = hintMove?.to === i;
              const isCheckedKing = sq?.t === 'k' && ((sq.c === 'r' && redChecked) || (sq.c === 'b' && blackChecked));

              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => click(i)}
                  className="relative flex items-center justify-center focus:outline-none"
                  aria-label={sq ? GLYPH[sq.c + sq.t] : `格 ${i}`}
                >
                  {/* 上一步起点标记 */}
                  {isLastFrom && !sq && (
                    <span className="w-2.5 h-2.5 rounded-full border-2 border-[#B45309]/80 bg-[#F59E0B]/25" />
                  )}

                  {/* AI 提示目标圈 */}
                  {(isHintFrom || isHintTo) && (
                    <span className="absolute inset-[8%] rounded-full border-2 border-dashed border-emerald-500 animate-pulse pointer-events-none" />
                  )}

                  {/* 可走落点（空位圆点 / 吃子光环） */}
                  {isTarget && !sq && (
                    <span className="w-3 h-3 rounded-full bg-[#15803D]/75 ring-2 ring-[#DCFCE7]/80 shadow-sm" />
                  )}
                  {isTarget && sq && (
                    <span className="absolute inset-[3%] rounded-full ring-[3px] ring-[#16A34A] pointer-events-none z-20" />
                  )}

                  {/* 棋子本体（3D 雕木质感） */}
                  {sq && (
                    <span
                      className={`relative flex items-center justify-center w-[88%] h-[88%] rounded-full font-serif font-bold text-[clamp(14px,4.2vw,23px)] leading-none transition-transform duration-150 ${
                        isSel ? '-translate-y-0.5 scale-105 ring-[3px] ring-[#F59E0B]' : ''
                      } ${isLastTo ? 'ring-2 ring-[#D97706]' : ''} ${
                        isCheckedKing ? 'ring-[3px] ring-red-600 animate-pulse' : ''
                      }`}
                      style={{
                        background: sq.c === 'r'
                          ? 'radial-gradient(circle at 32% 28%, #FFFDF6 0%, #F7E8CC 68%, #DFC08E 100%)'
                          : 'radial-gradient(circle at 32% 28%, #FBF8F1 0%, #E9DEC7 68%, #CBB893 100%)',
                        color: sq.c === 'r' ? '#B21E1E' : '#1B2026',
                        boxShadow: isSel
                          ? '0 6px 12px rgba(45,24,8,0.45), inset 0 1px 0 rgba(255,255,255,0.85)'
                          : '0 2.5px 4px rgba(45,24,8,0.42), 0 1px 0 #7C5630, inset 0 1px 0 rgba(255,255,255,0.8)',
                        border: `1.5px solid ${sq.c === 'r' ? '#C07B56' : '#7D705C'}`,
                      }}
                    >
                      {/* 内雕刻环 */}
                      <span
                        className="absolute inset-[10%] rounded-full pointer-events-none"
                        style={{
                          border: `1px solid ${sq.c === 'r' ? 'rgba(178,30,30,0.32)' : 'rgba(27,32,38,0.28)'}`,
                        }}
                      />
                      <span className="relative drop-shadow-[0_0.5px_0_rgba(255,255,255,0.65)]">
                        {GLYPH[sq.c + sq.t]}
                      </span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 胜负横幅 */}
      {over && (
        <div
          className={`mt-2.5 flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
            over === 'win'
              ? 'bg-emerald-500/15 text-emerald-500 border border-emerald-500/30'
              : 'bg-red-500/15 text-red-500 border border-red-500/30'
          }`}
        >
          <span>{over === 'win' ? '🎉 恭喜获胜！' : '💥 棋差一招，再战一局'}</span>
          {mode === 'puzzle' && over === 'win' && puzzleIdx < PUZZLES.length - 1 ? (
            <button
              type="button"
              onClick={() => {
                const next = puzzleIdx + 1;
                setPuzzleIdx(next);
                startBoard('puzzle', next);
              }}
              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] text-white hover:bg-emerald-500"
            >
              下一残局 ›
            </button>
          ) : (
            <button
              type="button"
              onClick={() => startBoard(mode, puzzleIdx)}
              className="rounded-lg bg-card border border-line px-2.5 py-1 text-[11px] text-content"
            >
              再来一局
            </button>
          )}
        </div>
      )}

      <p className="mt-2 text-center text-xs text-muted min-h-[18px]">{note}</p>

      {/* 底部操作栏 */}
      <div className="mt-2.5 flex flex-wrap gap-2 justify-center">
        <button
          type="button"
          onClick={undo}
          disabled={!hist.length || thinking}
          className="px-3 py-1.5 rounded-lg border border-line bg-card text-xs text-content hover:border-accent/50 disabled:opacity-40"
        >
          ↩ 悔棋
        </button>
        <button
          type="button"
          onClick={requestHint}
          disabled={Boolean(over) || thinking || turn !== 'r'}
          className="px-3 py-1.5 rounded-lg border border-line bg-card text-xs text-content hover:border-accent/50 disabled:opacity-40"
        >
          💡 提示招法
        </button>
        <button
          type="button"
          onClick={() => startBoard(mode, puzzleIdx)}
          className="px-3 py-1.5 rounded-lg border border-line bg-card text-xs text-content hover:border-accent/50"
        >
          ⟳ 重新开局
        </button>
      </div>
    </div>
  );
}
