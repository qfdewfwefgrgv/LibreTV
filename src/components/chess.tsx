'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gameSfx } from '@/lib/game-sfx';
import { recordMemory } from '@/lib/user-memory';

/**
 * 国际象棋 · 锦标赛专业版
 * - 完整国际象棋规则：王车易位（短易位/长易位）、吃过路兵、兵底线自选升变（后/车/象/马）、将军/将死/逼和/子力不足判和；
 * - 三档 AI（入门 / 进阶 / 大师）：Alpha-Beta 剪枝 + 子力位置表（PST）+ MVV-LVA 吃子优先排序；
 * - 内置 4 道经典将杀战术题 + 走法提示 + 悔棋 + 翻转棋盘 + 被吃子力差统计 + 棋谱记录 + Web Audio 音效与战绩持久化。
 */

type Color = 'w' | 'b';
type PT = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
interface Sq { t: PT; c: Color }
type Board = (Sq | null)[];
type Difficulty = 'easy' | 'normal' | 'master';
type Mode = 'ai' | 'pvp' | 'puzzle';

interface CastlingRights {
  wk: boolean;
  wq: boolean;
  bk: boolean;
  bq: boolean;
}

interface ChessState {
  board: Board;
  turn: Color;
  castling: CastlingRights;
  /** 可吃过路兵的目标格（无则为 -1） */
  ep: number;
  lastMove: [number, number] | null;
  capturedByWhite: PT[];
  capturedByBlack: PT[];
  moves: string[];
}

interface Move {
  from: number;
  to: number;
  promo?: PT;
  isCastle?: 'k' | 'q';
  isEp?: boolean;
}

interface ChessStats {
  wins: number;
  losses: number;
  draws: number;
  puzzlesSolved: number[];
}

const STATS_KEY = 'libretv:chess:stats:v2';

const GLYPH: Record<string, string> = {
  wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
  bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟',
};
const VALUE: Record<PT, number> = { p: 100, n: 320, b: 335, r: 500, q: 900, k: 20000 };
const PIECE_LETTER: Record<PT, string> = { p: '', n: 'N', b: 'B', r: 'R', q: 'Q', k: 'K' };
const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

// 简明经典子力位置表（白方视角，a8=0 ... h1=63）
const PST_PAWN = [
   0,  0,  0,  0,  0,  0,  0,  0,
  50, 50, 50, 50, 50, 50, 50, 50,
  12, 12, 22, 32, 32, 22, 12, 12,
   6,  6, 12, 26, 26, 12,  6,  6,
   0,  0,  4, 22, 22,  4,  0,  0,
   5, -4, -8,  0,  0, -8, -4,  5,
   5, 10, 10,-20,-20, 10, 10,  5,
   0,  0,  0,  0,  0,  0,  0,  0,
];
const PST_KNIGHT = [
 -50,-40,-30,-30,-30,-30,-40,-50,
 -40,-20,  0,  0,  0,  0,-20,-40,
 -30,  0, 12, 16, 16, 12,  0,-30,
 -30,  6, 16, 22, 22, 16,  6,-30,
 -30,  0, 16, 22, 22, 16,  0,-30,
 -30,  6, 12, 16, 16, 12,  6,-30,
 -40,-20,  0,  6,  6,  0,-20,-40,
 -50,-40,-30,-30,-30,-30,-40,-50,
];
const PST_BISHOP = [
 -20,-10,-10,-10,-10,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  8, 12, 12,  8,  0,-10,
 -10,  6,  8, 12, 12,  8,  6,-10,
 -10,  0, 12, 12, 12, 12,  0,-10,
 -10, 10, 10, 10, 10, 10, 10,-10,
 -10,  6,  0,  0,  0,  0,  6,-10,
 -20,-10,-10,-10,-10,-10,-10,-20,
];
const PST_ROOK = [
   0,  0,  0,  0,  0,  0,  0,  0,
   6, 12, 12, 12, 12, 12, 12,  6,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
  -5,  0,  0,  0,  0,  0,  0, -5,
   0,  0,  4,  8,  8,  4,  0,  0,
];
const PST_QUEEN = [
 -20,-10,-10, -5, -5,-10,-10,-20,
 -10,  0,  0,  0,  0,  0,  0,-10,
 -10,  0,  6,  6,  6,  6,  0,-10,
  -5,  0,  6,  8,  8,  6,  0, -5,
   0,  0,  6,  8,  8,  6,  0, -5,
 -10,  5,  6,  6,  6,  6,  0,-10,
 -10,  0,  5,  0,  0,  0,  0,-10,
 -20,-10,-10, -5, -5,-10,-10,-20,
];
const PST_KING = [
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -30,-40,-40,-50,-50,-40,-40,-30,
 -20,-30,-30,-40,-40,-30,-30,-20,
 -10,-20,-20,-20,-20,-20,-20,-10,
  20, 20,  0,  0,  0,  0, 20, 20,
  20, 30, 10,  0,  0, 10, 30, 20,
];

const PST: Record<PT, number[]> = {
  p: PST_PAWN,
  n: PST_KNIGHT,
  b: PST_BISHOP,
  r: PST_ROOK,
  q: PST_QUEEN,
  k: PST_KING,
};

const rc = (i: number) => [Math.floor(i / 8), i % 8] as const;
const idx = (r: number, c: number) => r * 8 + c;
const inBoard = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;
const sqName = (i: number) => `${FILES[i % 8]}${8 - Math.floor(i / 8)}`;
const mirrorIdx = (i: number) => (7 - Math.floor(i / 8)) * 8 + (i % 8);
const opp = (c: Color): Color => (c === 'w' ? 'b' : 'w');

const ROOK_DIR = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const BISHOP_DIR = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const KING_DIR = [...ROOK_DIR, ...BISHOP_DIR];
const KNIGHT_DIR = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];

function initBoard(): Board {
  const b: Board = Array(64).fill(null);
  const back: PT[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  for (let c = 0; c < 8; c++) {
    b[idx(0, c)] = { t: back[c], c: 'b' };
    b[idx(1, c)] = { t: 'p', c: 'b' };
    b[idx(6, c)] = { t: 'p', c: 'w' };
    b[idx(7, c)] = { t: back[c], c: 'w' };
  }
  return b;
}

function initialState(): ChessState {
  return {
    board: initBoard(),
    turn: 'w',
    castling: { wk: true, wq: true, bk: true, bq: true },
    ep: -1,
    lastMove: null,
    capturedByWhite: [],
    capturedByBlack: [],
    moves: [],
  };
}

function parseFenBoard(fen: string): Board {
  const b: Board = Array(64).fill(null);
  const rows = fen.split(' ')[0].split('/');
  for (let r = 0; r < 8; r++) {
    let c = 0;
    for (const ch of rows[r] || '') {
      if (ch >= '1' && ch <= '8') {
        c += Number(ch);
      } else {
        const color: Color = ch === ch.toUpperCase() ? 'w' : 'b';
        const pt = ch.toLowerCase() as PT;
        b[idx(r, c)] = { t: pt, c: color };
        c += 1;
      }
    }
  }
  return b;
}

interface ChessPuzzle {
  id: number;
  title: string;
  goal: string;
  fen: string;
  hint: string;
}

const PUZZLES: ChessPuzzle[] = [
  {
    id: 1,
    title: '底线杀王（1 步杀）',
    goal: '白方先行，一步将死黑王',
    fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1',
    hint: '利用黑方底线无逃跑格的弱点，白车直冲 8 线！',
  },
  {
    id: 2,
    title: '后王协同绝杀（1 步杀）',
    goal: '白方先行，用白后在白王掩护下贴身将杀',
    fen: '6k1/8/6K1/8/8/8/1Q6/8',
    hint: '白王已封锁 f7 和 h7，白后斜走到 g7，由白王保护。',
  },
  {
    id: 3,
    title: '马后闷杀格局（1 步杀）',
    goal: '白方先行，白马一步完成经典闷杀',
    fen: '6rk/6pp/7N/8/8/8/5PPP/6K1',
    hint: '黑王被自家车和兵堵死，白马从 h6 跳到 f7 即可将杀。',
  },
  {
    id: 4,
    title: '双车阶梯绝杀（2 步内）',
    goal: '白方先行，用双车封锁底线完成将杀',
    fen: '4k3/8/8/8/8/8/R6R/4K3',
    hint: '先用一只车占领 7 线压制黑王，再用另一只车直杀 8 线。',
  },
];

function isSquareAttacked(b: Board, sq: number, byColor: Color): boolean {
  const [r, c] = rc(sq);
  // 兵攻击
  const pDir = byColor === 'w' ? 1 : -1;
  for (const dc of [-1, 1]) {
    const rr = r + pDir, cc = c + dc;
    if (inBoard(rr, cc)) {
      const s = b[idx(rr, cc)];
      if (s && s.c === byColor && s.t === 'p') return true;
    }
  }
  // 马攻击
  for (const [dr, dc] of KNIGHT_DIR) {
    const rr = r + dr, cc = c + dc;
    if (inBoard(rr, cc)) {
      const s = b[idx(rr, cc)];
      if (s && s.c === byColor && s.t === 'n') return true;
    }
  }
  // 王攻击
  for (const [dr, dc] of KING_DIR) {
    const rr = r + dr, cc = c + dc;
    if (inBoard(rr, cc)) {
      const s = b[idx(rr, cc)];
      if (s && s.c === byColor && s.t === 'k') return true;
    }
  }
  // 直线（车/后）
  for (const [dr, dc] of ROOK_DIR) {
    let rr = r + dr, cc = c + dc;
    while (inBoard(rr, cc)) {
      const s = b[idx(rr, cc)];
      if (s) {
        if (s.c === byColor && (s.t === 'r' || s.t === 'q')) return true;
        break;
      }
      rr += dr; cc += dc;
    }
  }
  // 斜线（象/后）
  for (const [dr, dc] of BISHOP_DIR) {
    let rr = r + dr, cc = c + dc;
    while (inBoard(rr, cc)) {
      const s = b[idx(rr, cc)];
      if (s) {
        if (s.c === byColor && (s.t === 'b' || s.t === 'q')) return true;
        break;
      }
      rr += dr; cc += dc;
    }
  }
  return false;
}

function findKing(b: Board, color: Color): number {
  for (let i = 0; i < 64; i++) {
    const s = b[i];
    if (s && s.t === 'k' && s.c === color) return i;
  }
  return -1;
}

function inCheck(b: Board, color: Color): boolean {
  const k = findKing(b, color);
  return k >= 0 && isSquareAttacked(b, k, opp(color));
}

function pseudoMovesFor(st: ChessState, from: number): Move[] {
  const b = st.board;
  const p = b[from];
  if (!p) return [];
  const [r, c] = rc(from);
  const out: Move[] = [];

  const slide = (dirs: number[][]) => {
    for (const [dr, dc] of dirs) {
      let rr = r + dr, cc = c + dc;
      while (inBoard(rr, cc)) {
        const to = idx(rr, cc);
        const t = b[to];
        if (!t) out.push({ from, to });
        else {
          if (t.c !== p.c) out.push({ from, to });
          break;
        }
        rr += dr; cc += dc;
      }
    }
  };

  switch (p.t) {
    case 'r': slide(ROOK_DIR); break;
    case 'b': slide(BISHOP_DIR); break;
    case 'q': slide(KING_DIR); break;
    case 'n':
      for (const [dr, dc] of KNIGHT_DIR) {
        const rr = r + dr, cc = c + dc;
        if (!inBoard(rr, cc)) continue;
        const to = idx(rr, cc);
        const t = b[to];
        if (!t || t.c !== p.c) out.push({ from, to });
      }
      break;
    case 'k':
      for (const [dr, dc] of KING_DIR) {
        const rr = r + dr, cc = c + dc;
        if (!inBoard(rr, cc)) continue;
        const to = idx(rr, cc);
        const t = b[to];
        if (!t || t.c !== p.c) out.push({ from, to });
      }
      // 王车易位
      if (p.c === 'w' && from === 60 && !inCheck(b, 'w')) {
        if (st.castling.wk && !b[61] && !b[62] && b[63]?.t === 'r' && b[63]?.c === 'w' &&
          !isSquareAttacked(b, 61, 'b') && !isSquareAttacked(b, 62, 'b')) {
          out.push({ from: 60, to: 62, isCastle: 'k' });
        }
        if (st.castling.wq && !b[59] && !b[58] && !b[57] && b[56]?.t === 'r' && b[56]?.c === 'w' &&
          !isSquareAttacked(b, 59, 'b') && !isSquareAttacked(b, 58, 'b')) {
          out.push({ from: 60, to: 58, isCastle: 'q' });
        }
      } else if (p.c === 'b' && from === 4 && !inCheck(b, 'b')) {
        if (st.castling.bk && !b[5] && !b[6] && b[7]?.t === 'r' && b[7]?.c === 'b' &&
          !isSquareAttacked(b, 5, 'w') && !isSquareAttacked(b, 6, 'w')) {
          out.push({ from: 4, to: 6, isCastle: 'k' });
        }
        if (st.castling.bq && !b[3] && !b[2] && !b[1] && b[0]?.t === 'r' && b[0]?.c === 'b' &&
          !isSquareAttacked(b, 3, 'w') && !isSquareAttacked(b, 2, 'w')) {
          out.push({ from: 4, to: 2, isCastle: 'q' });
        }
      }
      break;
    case 'p': {
      const dir = p.c === 'w' ? -1 : 1;
      const startRow = p.c === 'w' ? 6 : 1;
      const promoRow = p.c === 'w' ? 0 : 7;
      const r1 = r + dir;
      if (inBoard(r1, c) && !b[idx(r1, c)]) {
        const to = idx(r1, c);
        if (r1 === promoRow) {
          out.push({ from, to, promo: 'q' });
        } else {
          out.push({ from, to });
          const r2 = r + dir * 2;
          if (r === startRow && !b[idx(r2, c)]) out.push({ from, to: idx(r2, c) });
        }
      }
      for (const dc of [-1, 1]) {
        const cc = c + dc;
        if (!inBoard(r1, cc)) continue;
        const to = idx(r1, cc);
        const t = b[to];
        if (t && t.c !== p.c) {
          out.push(r1 === promoRow ? { from, to, promo: 'q' } : { from, to });
        } else if (st.ep === to) {
          out.push({ from, to, isEp: true });
        }
      }
      break;
    }
  }
  return out;
}

function applyMove(st: ChessState, mv: Move): ChessState {
  const b = st.board.slice();
  const piece = b[mv.from]!;
  let captured: PT | null = b[mv.to]?.t ?? null;

  b[mv.to] = mv.promo ? { t: mv.promo, c: piece.c } : piece;
  b[mv.from] = null;

  if (mv.isEp) {
    const capSq = piece.c === 'w' ? mv.to + 8 : mv.to - 8;
    captured = b[capSq]?.t ?? 'p';
    b[capSq] = null;
  }
  if (mv.isCastle === 'k') {
    if (piece.c === 'w') { b[61] = b[63]; b[63] = null; }
    else { b[5] = b[7]; b[7] = null; }
  } else if (mv.isCastle === 'q') {
    if (piece.c === 'w') { b[59] = b[56]; b[56] = null; }
    else { b[3] = b[0]; b[0] = null; }
  }

  const castling = { ...st.castling };
  if (mv.from === 60 || mv.to === 60) { castling.wk = false; castling.wq = false; }
  if (mv.from === 4 || mv.to === 4) { castling.bk = false; castling.bq = false; }
  if (mv.from === 63 || mv.to === 63) castling.wk = false;
  if (mv.from === 56 || mv.to === 56) castling.wq = false;
  if (mv.from === 7 || mv.to === 7) castling.bk = false;
  if (mv.from === 0 || mv.to === 0) castling.bq = false;

  let ep = -1;
  if (piece.t === 'p' && Math.abs(mv.to - mv.from) === 16) {
    ep = (mv.from + mv.to) / 2;
  }

  const nextTurn = opp(st.turn);
  const checkMark = inCheck(b, nextTurn) ? '+' : '';
  let notation = '';
  if (mv.isCastle === 'k') notation = 'O-O';
  else if (mv.isCastle === 'q') notation = 'O-O-O';
  else {
    const prefix = piece.t === 'p' ? (captured ? FILES[mv.from % 8] : '') : PIECE_LETTER[piece.t];
    const cap = captured ? 'x' : '';
    const promo = mv.promo ? `=${PIECE_LETTER[mv.promo]}` : '';
    notation = `${prefix}${cap}${sqName(mv.to)}${promo}`;
  }
  notation += checkMark;

  return {
    board: b,
    turn: nextTurn,
    castling,
    ep,
    lastMove: [mv.from, mv.to],
    capturedByWhite: captured && piece.c === 'w' ? [...st.capturedByWhite, captured] : st.capturedByWhite,
    capturedByBlack: captured && piece.c === 'b' ? [...st.capturedByBlack, captured] : st.capturedByBlack,
    moves: [...st.moves, notation],
  };
}

function legalMovesFor(st: ChessState, from: number): Move[] {
  const p = st.board[from];
  if (!p || p.c !== st.turn) return [];
  return pseudoMovesFor(st, from).filter((mv) => {
    const next = applyMove(st, mv);
    return !inCheck(next.board, p.c);
  });
}

function allLegalMoves(st: ChessState): Move[] {
  const out: Move[] = [];
  for (let i = 0; i < 64; i++) {
    const s = st.board[i];
    if (s && s.c === st.turn) out.push(...legalMovesFor(st, i));
  }
  return out;
}

function isInsufficientMaterial(b: Board): boolean {
  const minors: PT[] = [];
  for (const s of b) {
    if (!s || s.t === 'k') continue;
    if (s.t === 'p' || s.t === 'r' || s.t === 'q') return false;
    minors.push(s.t);
  }
  return minors.length <= 1;
}

/** 从白方视角评估局面分数（正值利白，负值利黑） */
function evaluate(b: Board): number {
  let score = 0;
  for (let i = 0; i < 64; i++) {
    const s = b[i];
    if (!s) continue;
    const pst = PST[s.t][s.c === 'w' ? i : mirrorIdx(i)];
    const val = VALUE[s.t] + pst;
    score += s.c === 'w' ? val : -val;
  }
  return score;
}

function orderMoves(b: Board, moves: Move[]): Move[] {
  return moves.slice().sort((a, z) => {
    const sa = (b[a.to] ? VALUE[b[a.to]!.t] * 10 - VALUE[b[a.from]!.t] : 0) + (a.promo ? 800 : 0);
    const sz = (b[z.to] ? VALUE[b[z.to]!.t] * 10 - VALUE[b[z.from]!.t] : 0) + (z.promo ? 800 : 0);
    return sz - sa;
  });
}

function minimax(st: ChessState, depth: number, alpha: number, beta: number, maximizing: boolean): number {
  const moves = allLegalMoves(st);
  if (moves.length === 0) {
    if (inCheck(st.board, st.turn)) return maximizing ? -100000 - depth : 100000 + depth;
    return 0;
  }
  if (depth === 0) return evaluate(st.board);

  const ordered = orderMoves(st.board, moves);
  if (maximizing) {
    let best = -Infinity;
    for (const mv of ordered) {
      const val = minimax(applyMove(st, mv), depth - 1, alpha, beta, false);
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const mv of ordered) {
      const val = minimax(applyMove(st, mv), depth - 1, alpha, beta, true);
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }
}

function pickBestMove(st: ChessState, diff: Difficulty): Move | null {
  const moves = allLegalMoves(st);
  if (moves.length === 0) return null;
  const maximizing = st.turn === 'w';
  if (diff === 'easy' && Math.random() < 0.35) {
    return moves[Math.floor(Math.random() * moves.length)];
  }
  const depth = diff === 'easy' ? 1 : diff === 'normal' ? 2 : 3;
  const ordered = orderMoves(st.board, moves);
  let bestVal = maximizing ? -Infinity : Infinity;
  let bestMoves: Move[] = [];
  for (const mv of ordered) {
    const val = minimax(applyMove(st, mv), depth - 1, -Infinity, Infinity, !maximizing);
    if (maximizing ? val > bestVal : val < bestVal) {
      bestVal = val;
      bestMoves = [mv];
    } else if (val === bestVal) {
      bestMoves.push(mv);
    }
  }
  return bestMoves[Math.floor(Math.random() * bestMoves.length)] || ordered[0];
}

function loadStats(): ChessStats {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    if (!raw) return { wins: 0, losses: 0, draws: 0, puzzlesSolved: [] };
    const p = JSON.parse(raw) as Partial<ChessStats>;
    return {
      wins: Number(p.wins) || 0,
      losses: Number(p.losses) || 0,
      draws: Number(p.draws) || 0,
      puzzlesSolved: Array.isArray(p.puzzlesSolved) ? p.puzzlesSolved.filter((x): x is number => typeof x === 'number') : [],
    };
  } catch {
    return { wins: 0, losses: 0, draws: 0, puzzlesSolved: [] };
  }
}

function saveStats(s: ChessStats): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(s));
  } catch { /* 忽略 */ }
}

export function ChessGame() {
  const [mode, setMode] = useState<Mode>('ai');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [puzzleIdx, setPuzzleIdx] = useState(0);
  const [showPuzzleHint, setShowPuzzleHint] = useState(false);
  const [flipped, setFlipped] = useState(false);

  const [state, setState] = useState<ChessState>(() => initialState());
  const [history, setHistory] = useState<ChessState[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: number; to: number } | null>(null);
  const [hintMove, setHintMove] = useState<[number, number] | null>(null);
  const [thinking, setThinking] = useState(false);
  const [stats, setStats] = useState<ChessStats>({ wins: 0, losses: 0, draws: 0, puzzlesSolved: [] });
  const resultRecordedRef = useRef(false);

  useEffect(() => {
    setStats(loadStats());
  }, []);

  const legalMoves = useMemo(
    () => (selected !== null ? legalMovesFor(state, selected) : []),
    [state, selected]
  );

  const allMoves = useMemo(() => allLegalMoves(state), [state]);
  const whiteInCheck = useMemo(() => inCheck(state.board, 'w'), [state.board]);
  const blackInCheck = useMemo(() => inCheck(state.board, 'b'), [state.board]);
  const currentInCheck = state.turn === 'w' ? whiteInCheck : blackInCheck;

  const gameResult = useMemo(() => {
    if (allMoves.length === 0) {
      if (currentInCheck) {
        const winner = opp(state.turn);
        return { over: true, winner, label: winner === 'w' ? '白方将死获胜！' : '黑方将死获胜！' };
      }
      return { over: true, winner: null as Color | null, label: '逼和（无子可动）' };
    }
    if (isInsufficientMaterial(state.board)) {
      return { over: true, winner: null as Color | null, label: '子力不足 · 和棋' };
    }
    return { over: false, winner: null as Color | null, label: '' };
  }, [allMoves.length, currentInCheck, state.turn, state.board]);

  // 结算音效、本地战绩与记忆系统写入
  useEffect(() => {
    if (!gameResult.over || resultRecordedRef.current) return;
    resultRecordedRef.current = true;
    const nextStats = { ...stats, puzzlesSolved: [...stats.puzzlesSolved] };
    if (mode === 'puzzle') {
      if (gameResult.winner === 'w') {
        gameSfx.win();
        const pid = PUZZLES[puzzleIdx].id;
        if (!nextStats.puzzlesSolved.includes(pid)) nextStats.puzzlesSolved.push(pid);
        recordMemory({
          id: `game:chess:puzzle:${pid}`,
          kind: 'game',
          title: `国际象棋 · ${PUZZLES[puzzleIdx].title}`,
          detail: `${state.moves.length} 步完成战术将杀`,
          tag: '棋类解谜',
          href: '/game?play=chess',
        });
      } else {
        gameSfx.lose();
      }
    } else if (mode === 'ai') {
      if (gameResult.winner === 'w') {
        gameSfx.win();
        nextStats.wins += 1;
      } else if (gameResult.winner === 'b') {
        gameSfx.lose();
        nextStats.losses += 1;
      } else {
        nextStats.draws += 1;
      }
      recordMemory({
        id: 'game:chess',
        kind: 'game',
        title: '国际象棋（锦标赛版）',
        detail: `${gameResult.label} · 战绩 ${nextStats.wins}胜 ${nextStats.draws}和 ${nextStats.losses}负`,
        tag: '棋类',
        href: '/game?play=chess',
      });
    } else {
      gameSfx.win();
    }
    setStats(nextStats);
    saveStats(nextStats);
  }, [gameResult, mode, puzzleIdx, state.moves.length, stats]);

  const startNewGame = useCallback((nextMode: Mode = mode, pIdx: number = puzzleIdx) => {
    resultRecordedRef.current = false;
    setSelected(null);
    setPendingPromo(null);
    setHintMove(null);
    setThinking(false);
    setShowPuzzleHint(false);
    setHistory([]);
    if (nextMode === 'puzzle') {
      const puz = PUZZLES[pIdx] || PUZZLES[0];
      setState({
        board: parseFenBoard(puz.fen),
        turn: 'w',
        castling: { wk: false, wq: false, bk: false, bq: false },
        ep: -1,
        lastMove: null,
        capturedByWhite: [],
        capturedByBlack: [],
        moves: [],
      });
    } else {
      setState(initialState());
    }
  }, [mode, puzzleIdx]);

  const commitMove = useCallback((mv: Move) => {
    const isCap = Boolean(state.board[mv.to] || mv.isEp);
    setHistory((h) => [...h, state]);
    const next = applyMove(state, mv);
    setState(next);
    setSelected(null);
    setPendingPromo(null);
    setHintMove(null);
    if (inCheck(next.board, next.turn)) gameSfx.checkAlert();
    else gameSfx.woodClack(isCap);
  }, [state]);

  // AI 回合自动思考（AI 模式与残局模式黑方）
  useEffect(() => {
    if (gameResult.over) return;
    if (mode === 'pvp') return;
    if (state.turn !== 'b') return;
    setThinking(true);
    const t = window.setTimeout(() => {
      const mv = pickBestMove(state, mode === 'puzzle' ? 'normal' : difficulty);
      setThinking(false);
      if (mv) commitMove(mv);
    }, 240);
    return () => window.clearTimeout(t);
  }, [state, mode, difficulty, gameResult.over, commitMove]);

  const handleSquareClick = (sqIdx: number) => {
    if (gameResult.over || thinking || pendingPromo) return;
    if (mode !== 'pvp' && state.turn !== 'w') return;

    const hit = legalMoves.find((m) => m.to === sqIdx);
    if (hit && selected !== null) {
      const moving = state.board[selected];
      const [toR] = rc(sqIdx);
      if (moving?.t === 'p' && (toR === 0 || toR === 7)) {
        setPendingPromo({ from: selected, to: sqIdx });
        gameSfx.click();
        return;
      }
      commitMove(hit);
      return;
    }

    const piece = state.board[sqIdx];
    if (piece && piece.c === state.turn) {
      setSelected(sqIdx === selected ? null : sqIdx);
      gameSfx.click();
    } else {
      setSelected(null);
    }
  };

  const handleUndo = () => {
    if (thinking || history.length === 0) return;
    const stepsBack = mode === 'pvp' ? 1 : Math.min(2, history.length);
    const targetIdx = history.length - stepsBack;
    resultRecordedRef.current = false;
    setState(history[targetIdx]);
    setHistory((h) => h.slice(0, targetIdx));
    setSelected(null);
    setPendingPromo(null);
    setHintMove(null);
    gameSfx.click();
  };

  const handleHint = () => {
    if (gameResult.over || thinking) return;
    const mv = pickBestMove(state, 'normal');
    if (mv) {
      setHintMove([mv.from, mv.to]);
      setSelected(mv.from);
      gameSfx.click();
    }
  };

  // 子力差计算
  const whiteMat = state.capturedByWhite.reduce((s, p) => s + Math.round(VALUE[p] / 100), 0);
  const blackMat = state.capturedByBlack.reduce((s, p) => s + Math.round(VALUE[p] / 100), 0);
  const matDiff = whiteMat - blackMat;

  const displayOrder = useMemo(() => {
    const arr = Array.from({ length: 64 }, (_, i) => i);
    return flipped ? arr.reverse() : arr;
  }, [flipped]);

  const movePairs = useMemo(() => {
    const pairs: { num: number; w: string; b?: string }[] = [];
    for (let i = 0; i < state.moves.length; i += 2) {
      pairs.push({ num: i / 2 + 1, w: state.moves[i], b: state.moves[i + 1] });
    }
    return pairs;
  }, [state.moves]);

  return (
    <div className="w-full max-w-4xl mx-auto select-none">
      {/* 顶部模式与难度切换 */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-raised p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {([
            ['ai', '🤖 人机对弈'],
            ['pvp', '👥 双人同屏'],
            ['puzzle', `🧩 战术题 (${stats.puzzlesSolved.length}/${PUZZLES.length})`],
          ] as const).map(([m, label]) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                startNewGame(m, puzzleIdx);
                gameSfx.click();
              }}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                mode === m ? 'bg-accent text-white shadow-sm' : 'bg-card text-muted hover:text-content'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {mode === 'ai' && (
            <div className="flex items-center rounded-lg border border-line bg-card p-0.5 text-[11px]">
              {([
                ['easy', '入门'],
                ['normal', '进阶'],
                ['master', '大师'],
              ] as const).map(([d, label]) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => {
                    setDifficulty(d);
                    gameSfx.click();
                  }}
                  className={`rounded-md px-2 py-0.5 transition-colors ${
                    difficulty === d ? 'bg-amber-600 text-white font-medium' : 'text-muted hover:text-content'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <span className="rounded-lg bg-card px-2 py-1 text-[11px] text-muted tabular-nums">
            战绩 {stats.wins}胜 {stats.draws}和 {stats.losses}负
          </span>
        </div>
      </div>

      {/* 战术题横幅 */}
      {mode === 'puzzle' && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs">
          <div>
            <p className="font-semibold text-content">
              第 {puzzleIdx + 1} 题：{PUZZLES[puzzleIdx].title}
              {stats.puzzlesSolved.includes(PUZZLES[puzzleIdx].id) && (
                <span className="ml-2 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-500">已通关</span>
              )}
            </p>
            <p className="text-muted mt-0.5">{showPuzzleHint ? `💡 ${PUZZLES[puzzleIdx].hint}` : PUZZLES[puzzleIdx].goal}</p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="rounded-md border border-line bg-card px-2 py-1 text-[11px] text-content hover:border-accent/50"
              onClick={() => setShowPuzzleHint((v) => !v)}
            >
              {showPuzzleHint ? '隐藏提示' : '💡 提示'}
            </button>
            {PUZZLES.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPuzzleIdx(i);
                  startNewGame('puzzle', i);
                }}
                className={`h-6 w-6 rounded-md text-[11px] font-medium ${
                  i === puzzleIdx ? 'bg-amber-600 text-white' : 'bg-card text-muted hover:text-content'
                }`}
              >
                {i + 1}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_240px] gap-4 items-start">
        {/* 左侧：胡桃木锦标赛棋盘 */}
        <div className="mx-auto w-full max-w-[460px]">
          {/* 上方被吃子条（对手） */}
          <div className="mb-1.5 flex items-center justify-between px-1 text-xs">
            <div className="flex items-center gap-1.5 min-h-[20px]">
              <span className="font-medium text-content">{flipped ? '⚪ 白方' : '⚫ 黑方'}</span>
              <span className="text-base leading-none tracking-tight text-muted">
                {(flipped ? state.capturedByWhite : state.capturedByBlack).map((p, i) => (
                  <span key={i}>{GLYPH[`${flipped ? 'b' : 'w'}${p}`]}</span>
                ))}
              </span>
              {(flipped ? matDiff > 0 : matDiff < 0) && (
                <span className="rounded bg-chip px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                  +{Math.abs(matDiff)}
                </span>
              )}
            </div>
            <span className="text-[11px] text-faint">
              {thinking ? 'AI 深度计算中…' : gameResult.over ? gameResult.label : state.turn === 'w' ? '轮到白方行棋' : '轮到黑方行棋'}
            </span>
          </div>

          <div
            className="relative aspect-square w-full overflow-hidden rounded-xl border-4 shadow-xl"
            style={{ borderColor: '#5C3A21', background: '#4A2E1A' }}
          >
            <div className="grid h-full w-full grid-cols-8 grid-rows-8">
              {displayOrder.map((sqIdx) => {
                const [r, c] = rc(sqIdx);
                const isLight = (r + c) % 2 === 0;
                const piece = state.board[sqIdx];
                const isSel = selected === sqIdx;
                const isLast = state.lastMove && (state.lastMove[0] === sqIdx || state.lastMove[1] === sqIdx);
                const isHint = hintMove && (hintMove[0] === sqIdx || hintMove[1] === sqIdx);
                const moveTarget = legalMoves.find((m) => m.to === sqIdx);
                const isKingChecked =
                  (piece?.t === 'k' && piece.c === 'w' && whiteInCheck) ||
                  (piece?.t === 'k' && piece.c === 'b' && blackInCheck);

                const baseBg = isLight ? '#F0D9B5' : '#B58863';
                const overlay = isKingChecked
                  ? 'radial-gradient(circle, rgba(239,68,68,0.85) 20%, rgba(239,68,68,0.2) 80%)'
                  : isSel
                    ? 'rgba(37,99,235,0.45)'
                    : isHint
                      ? 'rgba(16,185,129,0.45)'
                      : isLast
                        ? 'rgba(245,158,11,0.38)'
                        : undefined;

                const showRank = flipped ? c === 7 : c === 0;
                const showFile = flipped ? r === 0 : r === 7;

                return (
                  <button
                    key={sqIdx}
                    type="button"
                    onClick={() => handleSquareClick(sqIdx)}
                    className="relative flex items-center justify-center focus:outline-none"
                    style={{ background: baseBg }}
                    aria-label={`${sqName(sqIdx)}${piece ? ` ${piece.c}${piece.t}` : ''}`}
                  >
                    {overlay && <span className="pointer-events-none absolute inset-0" style={{ background: overlay }} />}
                    {showRank && (
                      <span
                        className="pointer-events-none absolute left-0.5 top-0.5 text-[9px] font-bold leading-none"
                        style={{ color: isLight ? '#9E6E47' : '#F0D9B5' }}
                      >
                        {8 - r}
                      </span>
                    )}
                    {showFile && (
                      <span
                        className="pointer-events-none absolute bottom-0.5 right-0.5 text-[9px] font-bold leading-none"
                        style={{ color: isLight ? '#9E6E47' : '#F0D9B5' }}
                      >
                        {FILES[c]}
                      </span>
                    )}
                    {piece && (
                      <span
                        className="relative z-10 text-[clamp(24px,6vw,40px)] leading-none transition-transform duration-150"
                        style={{
                          color: piece.c === 'w' ? '#FFFFFF' : '#18181B',
                          textShadow:
                            piece.c === 'w'
                              ? '0 1px 2px rgba(0,0,0,0.85), 0 0 1px #000'
                              : '0 1px 1px rgba(255,255,255,0.35)',
                          transform: isSel ? 'scale(1.1)' : undefined,
                        }}
                      >
                        {GLYPH[`${piece.c}${piece.t}`]}
                      </span>
                    )}
                    {moveTarget && !piece && (
                      <span className="pointer-events-none relative z-10 h-3 w-3 rounded-full bg-black/25" />
                    )}
                    {moveTarget && piece && (
                      <span className="pointer-events-none absolute inset-1 z-10 rounded-full border-[3px] border-black/30" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* 兵底线升变选择浮层 */}
            {pendingPromo && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 backdrop-blur-[2px]">
                <div className="rounded-xl border border-line bg-surface p-4 text-center shadow-2xl">
                  <p className="text-xs font-semibold text-content mb-2.5">选择升变棋子</p>
                  <div className="flex gap-2">
                    {(['q', 'r', 'b', 'n'] as PT[]).map((pt) => (
                      <button
                        key={pt}
                        type="button"
                        onClick={() => commitMove({ from: pendingPromo.from, to: pendingPromo.to, promo: pt })}
                        className="flex h-12 w-12 items-center justify-center rounded-lg border border-line bg-card text-3xl hover:border-accent hover:bg-accent/10"
                      >
                        {GLYPH[`${state.turn}${pt}`]}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 对局结束浮层 */}
            {gameResult.over && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4">
                <div className="rounded-2xl border border-white/15 bg-zinc-900/95 px-6 py-5 text-center text-white shadow-2xl">
                  <div className="text-3xl mb-1">{gameResult.winner === 'w' ? '🏆' : gameResult.winner === 'b' ? '♟️' : '🤝'}</div>
                  <p className="text-base font-bold">{gameResult.label}</p>
                  <p className="text-xs text-white/60 mt-1">共行棋 {state.moves.length} 步</p>
                  <div className="mt-4 flex justify-center gap-2">
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={() => startNewGame(mode, mode === 'puzzle' ? (puzzleIdx + 1) % PUZZLES.length : puzzleIdx)}
                    >
                      {mode === 'puzzle' ? '下一题' : '再来一局'}
                    </button>
                    <button type="button" className="btn-ghost btn-sm !text-white !border-white/25" onClick={handleUndo}>
                      悔棋复盘
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 下方被吃子条（己方） */}
          <div className="mt-1.5 flex items-center justify-between px-1 text-xs">
            <div className="flex items-center gap-1.5 min-h-[20px]">
              <span className="font-medium text-content">{flipped ? '⚫ 黑方' : '⚪ 白方（你）'}</span>
              <span className="text-base leading-none tracking-tight text-muted">
                {(flipped ? state.capturedByBlack : state.capturedByWhite).map((p, i) => (
                  <span key={i}>{GLYPH[`${flipped ? 'w' : 'b'}${p}`]}</span>
                ))}
              </span>
              {(flipped ? matDiff < 0 : matDiff > 0) && (
                <span className="rounded bg-chip px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                  +{Math.abs(matDiff)}
                </span>
              )}
            </div>
            {currentInCheck && !gameResult.over && (
              <span className="rounded-full bg-danger/15 px-2 py-0.5 text-[11px] font-semibold text-danger">
                ⚠ 将军！
              </span>
            )}
          </div>
        </div>

        {/* 右侧：操作按钮 + 标准代数棋谱 */}
        <div className="rounded-xl border border-line bg-surface-raised p-3 space-y-3">
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" className="btn-ghost btn-sm justify-center" onClick={handleUndo} disabled={history.length === 0 || thinking}>
              ↩ 悔棋
            </button>
            <button type="button" className="btn-ghost btn-sm justify-center" onClick={handleHint} disabled={gameResult.over || thinking}>
              💡 走法提示
            </button>
            <button type="button" className="btn-ghost btn-sm justify-center" onClick={() => setFlipped((f) => !f)}>
              ⇅ 翻转棋盘
            </button>
            <button type="button" className="btn-ghost btn-sm justify-center" onClick={() => startNewGame(mode, puzzleIdx)}>
              ↻ 重新开局
            </button>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] text-faint mb-1.5">
              <span>对局棋谱（SAN）</span>
              <span>{state.moves.length} 半步</span>
            </div>
            <div className="h-52 overflow-y-auto rounded-lg border border-line/70 bg-card p-2 text-xs font-mono space-y-1">
              {movePairs.length === 0 ? (
                <p className="text-faint text-center py-8 font-sans">支持王车易位、吃过路兵与兵底线升变</p>
              ) : (
                movePairs.map((pair) => (
                  <div key={pair.num} className="grid grid-cols-[28px_1fr_1fr] gap-1 text-[11px]">
                    <span className="text-faint">{pair.num}.</span>
                    <span className="text-content">{pair.w}</span>
                    <span className="text-muted">{pair.b || ''}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
