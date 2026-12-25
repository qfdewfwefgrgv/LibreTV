'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gameSfx } from '@/lib/game-sfx';

/**
 * 开心消消乐 Pro（60fps Canvas 物理下落 + 特效合成 + 破冰闯关/限时双模式）
 * - 6 种手绘矢量宝石/果冻图标（告别生硬 emoji）
 * - 4 连条纹（整行/整列激光）、L/T 型范围炸弹（3×3）、5 连炫彩魔力鸟（全屏同类消除）
 * - 双特效互换超级连锁（双鸟清屏、条纹+炸弹 3 行 3 列巨十字等）
 * - 5 秒无操作智能提示 + 死局自动洗牌 + 触屏拖拽滑动与点击双操作
 */

const COLS = 8;
const ROWS = 8;
const TYPES = 6;
const BOARD_PX = 480;
const PAD = 12;
const CELL = (BOARD_PX - PAD * 2) / COLS;

type Special = 'none' | 'row' | 'col' | 'bomb' | 'rainbow';
type GameMode = 'stage' | 'timed';

interface Tile {
  id: number;
  type: number; // 0..5, -1 for rainbow
  special: Special;
  x: number;
  y: number;
  vx: number;
  vy: number;
  scale: number;
  alpha: number;
  clearing?: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  color: string;
  life: number;
  maxLife: number;
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

interface Beam {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  life: number;
  maxLife: number;
  width: number;
}

interface StageDef {
  level: number;
  name: string;
  moves: number;
  targetScore: number;
  ice: number[][]; // 0 = none, 1 = thin ice, 2 = thick ice
}

const GEM_PALETTE = [
  { fill: '#ef4444', light: '#fca5a5', dark: '#991b1b', shape: 'heart' as const },
  { fill: '#f59e0b', light: '#fde68a', dark: '#b45309', shape: 'sun' as const },
  { fill: '#10b981', light: '#6ee7b7', dark: '#047857', shape: 'leaf' as const },
  { fill: '#3b82f6', light: '#93c5fd', dark: '#1d4ed8', shape: 'drop' as const },
  { fill: '#a855f7', light: '#d8b4fe', dark: '#6b21a8', shape: 'star' as const },
  { fill: '#ec4899', light: '#f9a8d4', dark: '#9d174d', shape: 'hex' as const },
];

function makeIcePattern(kind: number): number[][] {
  const g = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  if (kind === 1) {
    for (let r = 2; r <= 5; r++) for (let c = 2; c <= 5; c++) g[r][c] = 1;
  } else if (kind === 2) {
    for (let r = 1; r <= 6; r++) for (let c = 1; c <= 6; c++) {
      if (r === 1 || r === 6 || c === 1 || c === 6) g[r][c] = 1;
      if (r >= 3 && r <= 4 && c >= 3 && c <= 4) g[r][c] = 2;
    }
  } else if (kind === 3) {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if ((r + c) % 2 === 0 && r >= 1 && r <= 6) g[r][c] = r >= 3 && r <= 4 ? 2 : 1;
    }
  } else if (kind === 4) {
    for (let r = 1; r <= 6; r++) for (let c = 1; c <= 6; c++) {
      const dist = Math.abs(r - 3.5) + Math.abs(c - 3.5);
      if (dist <= 3.5) g[r][c] = dist <= 1.5 ? 2 : 1;
    }
  } else {
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      if (r >= 1 && r <= 6 && c >= 1 && c <= 6) g[r][c] = (r === 3 || r === 4 || c === 3 || c === 4) ? 2 : 1;
    }
  }
  return g;
}

const STAGES: StageDef[] = [
  { level: 1, name: '初遇冰晶', moves: 22, targetScore: 1500, ice: makeIcePattern(1) },
  { level: 2, name: '双层回廊', moves: 25, targetScore: 2600, ice: makeIcePattern(2) },
  { level: 3, name: '星格迷阵', moves: 26, targetScore: 3400, ice: makeIcePattern(3) },
  { level: 4, name: '菱镜核心', moves: 28, targetScore: 4200, ice: makeIcePattern(4) },
  { level: 5, name: '冰封王座', moves: 32, targetScore: 5500, ice: makeIcePattern(5) },
];

const cellCenter = (r: number, c: number) => ({
  x: PAD + c * CELL + CELL / 2,
  y: PAD + r * CELL + CELL / 2,
});

let nextTileId = 1;
function makeTile(r: number, c: number, type: number, special: Special = 'none', yOffset = 0): Tile {
  const p = cellCenter(r, c);
  return { id: nextTileId++, type, special, x: p.x, y: p.y + yOffset, vx: 0, vy: 0, scale: 1, alpha: 1 };
}

interface MatchRun {
  cells: [number, number][];
  dir: 'h' | 'v';
  type: number;
}

function findMatchRuns(grid: (Tile | null)[][]): MatchRun[] {
  const runs: MatchRun[] = [];
  for (let r = 0; r < ROWS; r++) {
    let start = 0;
    for (let c = 1; c <= COLS; c++) {
      const a = grid[r][start];
      const b = c < COLS ? grid[r][c] : null;
      if (a && b && a.type >= 0 && b.type === a.type) continue;
      if (a && a.type >= 0 && c - start >= 3) {
        const cells: [number, number][] = [];
        for (let k = start; k < c; k++) cells.push([r, k]);
        runs.push({ cells, dir: 'h', type: a.type });
      }
      start = c;
    }
  }
  for (let c = 0; c < COLS; c++) {
    let start = 0;
    for (let r = 1; r <= ROWS; r++) {
      const a = grid[start][c];
      const b = r < ROWS ? grid[r][c] : null;
      if (a && b && a.type >= 0 && b.type === a.type) continue;
      if (a && a.type >= 0 && r - start >= 3) {
        const cells: [number, number][] = [];
        for (let k = start; k < r; k++) cells.push([k, c]);
        runs.push({ cells, dir: 'v', type: a.type });
      }
      start = r;
    }
  }
  return runs;
}

function createInitialGrid(): (Tile | null)[][] {
  const g: (Tile | null)[][] = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      let t = 0;
      do {
        t = Math.floor(Math.random() * TYPES);
      } while (
        (c >= 2 && g[r][c - 1]?.type === t && g[r][c - 2]?.type === t) ||
        (r >= 2 && g[r - 1][c]?.type === t && g[r - 2][c]?.type === t)
      );
      g[r][c] = makeTile(r, c, t, 'none', -(ROWS - r) * 18);
    }
  }
  return g;
}

function findValidHint(grid: (Tile | null)[][]): [[number, number], [number, number]] | null {
  const tryPair = (r1: number, c1: number, r2: number, c2: number): boolean => {
    const a = grid[r1][c1];
    const b = grid[r2][c2];
    if (!a || !b) return false;
    if (a.special === 'rainbow' || b.special === 'rainbow') return true;
    if (a.special !== 'none' && b.special !== 'none') return true;
    if (a.type === b.type) return false;
    grid[r1][c1] = b;
    grid[r2][c2] = a;
    const ok = findMatchRuns(grid).length > 0;
    grid[r1][c1] = a;
    grid[r2][c2] = b;
    return ok;
  };
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (c + 1 < COLS && tryPair(r, c, r, c + 1)) return [[r, c], [r, c + 1]];
      if (r + 1 < ROWS && tryPair(r, c, r + 1, c)) return [[r, c], [r + 1, c]];
    }
  }
  return null;
}

function drawGem(ctx: CanvasRenderingContext2D, tile: Tile, now: number) {
  const rad = CELL * 0.39 * tile.scale;
  if (rad <= 0.5) return;
  ctx.save();
  ctx.globalAlpha = tile.alpha;
  ctx.translate(tile.x, tile.y);

  // 炫彩魔力鸟
  if (tile.special === 'rainbow' || tile.type < 0) {
    const rot = now * 0.0025;
    const colors = ['#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#a855f7', '#ec4899'];
    ctx.save();
    ctx.rotate(rot);
    for (let i = 0; i < 6; i++) {
      const a0 = (i * Math.PI) / 3;
      const a1 = ((i + 1) * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, rad, a0, a1);
      ctx.closePath();
      ctx.fillStyle = colors[i];
      ctx.fill();
    }
    ctx.restore();
    const core = ctx.createRadialGradient(-rad * 0.25, -rad * 0.25, 2, 0, 0, rad * 0.72);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.55, '#fef08a');
    core.addColorStop(1, 'rgba(255,255,255,0.15)');
    ctx.beginPath();
    ctx.arc(0, 0, rad * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = core;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(0, 0, rad, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const pal = GEM_PALETTE[tile.type % GEM_PALETTE.length];
  const grad = ctx.createRadialGradient(-rad * 0.32, -rad * 0.35, rad * 0.12, 0, 0, rad * 1.15);
  grad.addColorStop(0, pal.light);
  grad.addColorStop(0.55, pal.fill);
  grad.addColorStop(1, pal.dark);

  // 底部柔影
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(0, rad * 0.85, rad * 0.7, rad * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = grad;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.5;

  ctx.beginPath();
  if (pal.shape === 'heart') {
    ctx.moveTo(0, rad * 0.88);
    ctx.bezierCurveTo(-rad * 1.25, rad * 0.18, -rad * 0.95, -rad * 0.95, 0, -rad * 0.32);
    ctx.bezierCurveTo(rad * 0.95, -rad * 0.95, rad * 1.25, rad * 0.18, 0, rad * 0.88);
  } else if (pal.shape === 'sun') {
    const spikes = 8;
    for (let i = 0; i < spikes * 2; i++) {
      const r0 = i % 2 === 0 ? rad : rad * 0.74;
      const a = (i * Math.PI) / spikes - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      else ctx.lineTo(Math.cos(a) * r0, Math.sin(a) * r0);
    }
    ctx.closePath();
  } else if (pal.shape === 'leaf') {
    ctx.moveTo(0, -rad * 0.98);
    ctx.quadraticCurveTo(rad * 1.08, -rad * 0.15, 0, rad * 0.98);
    ctx.quadraticCurveTo(-rad * 1.08, -rad * 0.15, 0, -rad * 0.98);
  } else if (pal.shape === 'drop') {
    ctx.moveTo(0, -rad * 1.02);
    ctx.bezierCurveTo(rad * 0.88, -rad * 0.08, rad * 0.95, rad * 0.95, 0, rad * 0.95);
    ctx.bezierCurveTo(-rad * 0.95, rad * 0.95, -rad * 0.88, -rad * 0.08, 0, -rad * 1.02);
  } else if (pal.shape === 'star') {
    for (let i = 0; i < 10; i++) {
      const r0 = i % 2 === 0 ? rad * 1.02 : rad * 0.48;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      else ctx.lineTo(Math.cos(a) * r0, Math.sin(a) * r0);
    }
    ctx.closePath();
  } else {
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
      else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // 顶部镜面高光
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.beginPath();
  ctx.ellipse(-rad * 0.24, -rad * 0.28, rad * 0.3, rad * 0.16, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // 特效标识
  if (tile.special === 'row' || tile.special === 'col') {
    const pulse = 0.65 + 0.35 * Math.sin(now * 0.01);
    ctx.strokeStyle = `rgba(255,255,255,${pulse})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (tile.special === 'row') {
      ctx.moveTo(-rad * 0.85, 0);
      ctx.lineTo(rad * 0.85, 0);
      ctx.moveTo(-rad * 0.55, -rad * 0.28);
      ctx.lineTo(-rad * 0.85, 0);
      ctx.lineTo(-rad * 0.55, rad * 0.28);
      ctx.moveTo(rad * 0.55, -rad * 0.28);
      ctx.lineTo(rad * 0.85, 0);
      ctx.lineTo(rad * 0.55, rad * 0.28);
    } else {
      ctx.moveTo(0, -rad * 0.85);
      ctx.lineTo(0, rad * 0.85);
      ctx.moveTo(-rad * 0.28, -rad * 0.55);
      ctx.lineTo(0, -rad * 0.85);
      ctx.lineTo(rad * 0.28, -rad * 0.55);
      ctx.moveTo(-rad * 0.28, rad * 0.55);
      ctx.lineTo(0, rad * 0.85);
      ctx.lineTo(rad * 0.28, rad * 0.55);
    }
    ctx.stroke();
  } else if (tile.special === 'bomb') {
    const pulse = 0.55 + 0.45 * Math.sin(now * 0.014);
    ctx.strokeStyle = `rgba(254, 240, 138, ${pulse})`;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, rad * 0.64, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fffbeb';
    ctx.beginPath();
    ctx.arc(0, 0, rad * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function Match3Game() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<GameMode>('stage');
  const [stageIdx, setStageIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [movesLeft, setMovesLeft] = useState(STAGES[0].moves);
  const [timeLeft, setTimeLeft] = useState(90);
  const [iceLeft, setIceLeft] = useState(0);
  const [comboText, setComboText] = useState('');
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [best, setBest] = useState<number>(() => {
    try { return Number(localStorage.getItem('libretv:match3-best') || '0'); } catch { return 0; }
  });

  const simRef = useRef({
    mode: 'stage' as GameMode,
    stageIdx: 0,
    grid: createInitialGrid(),
    ice: STAGES[0].ice.map((row) => [...row]),
    phase: 'falling' as 'idle' | 'swapping' | 'revert' | 'clearing' | 'falling',
    phaseTime: 0,
    swapA: null as [number, number] | null,
    swapB: null as [number, number] | null,
    selected: null as [number, number] | null,
    dragStart: null as { r: number; c: number; x: number; y: number } | null,
    combo: 0,
    score: 0,
    movesLeft: STAGES[0].moves,
    status: 'playing' as 'playing' | 'won' | 'lost',
    idleTime: 0,
    hint: null as [[number, number], [number, number]] | null,
    shake: 0,
    particles: [] as Particle[],
    floats: [] as FloatText[],
    beams: [] as Beam[],
    pendingSpawns: [] as { r: number; c: number; type: number; special: Special }[],
    clearSet: new Set<string>(),
  });

  const countIce = (ice: number[][]) => {
    let n = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (ice[r][c] > 0) n++;
    return n;
  };

  const syncHud = useCallback(() => {
    const s = simRef.current;
    setScore(s.score);
    setMovesLeft(s.movesLeft);
    setIceLeft(countIce(s.ice));
    setStatus(s.status);
    setBest((prev) => {
      if (s.score > prev) {
        try { localStorage.setItem('libretv:match3-best', String(s.score)); } catch { /* ignore */ }
        return s.score;
      }
      return prev;
    });
  }, []);

  const initGame = useCallback((nextMode: GameMode, nextStageIdx: number) => {
    const stage = STAGES[nextStageIdx % STAGES.length];
    const s = simRef.current;
    s.mode = nextMode;
    s.stageIdx = nextStageIdx % STAGES.length;
    s.grid = createInitialGrid();
    s.ice = nextMode === 'stage' ? stage.ice.map((row) => [...row]) : Array.from({ length: ROWS }, () => Array(COLS).fill(0));
    s.phase = 'falling';
    s.phaseTime = 0;
    s.swapA = null;
    s.swapB = null;
    s.selected = null;
    s.dragStart = null;
    s.combo = 0;
    s.score = 0;
    s.movesLeft = stage.moves;
    s.status = 'playing';
    s.idleTime = 0;
    s.hint = null;
    s.shake = 0;
    s.particles = [];
    s.floats = [];
    s.beams = [];
    s.pendingSpawns = [];
    s.clearSet.clear();
    setMode(nextMode);
    setStageIdx(s.stageIdx);
    setTimeLeft(90);
    setComboText('');
    syncHud();
  }, [syncHud]);

  useEffect(() => {
    initGame('stage', 0);
  }, [initGame]);

  // 限时模式倒计时
  useEffect(() => {
    if (mode !== 'timed' || status !== 'playing') return;
    const t = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          simRef.current.status = 'won';
          setStatus('won');
          gameSfx.win();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [mode, status]);

  // 核心动画与消除引擎（60fps rAF）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = BOARD_PX * dpr;
    canvas.height = BOARD_PX * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const spawnBurst = (r: number, c: number, color: string, count = 10) => {
      const p = cellCenter(r, c);
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const sp = 1.6 + Math.random() * 3.6;
        simRef.current.particles.push({
          x: p.x,
          y: p.y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 0.8,
          r: 2.5 + Math.random() * 3.5,
          color,
          life: 0,
          maxLife: 0.42 + Math.random() * 0.2,
        });
      }
    };

    const addFloat = (x: number, y: number, text: string, color = '#fef08a', size = 16) => {
      simRef.current.floats.push({ x, y, text, color, life: 0, maxLife: 0.85, size });
    };

    const addBeam = (r1: number, c1: number, r2: number, c2: number, color: string, width = 16) => {
      const p1 = cellCenter(r1, c1);
      const p2 = cellCenter(r2, c2);
      simRef.current.beams.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, color, life: 0, maxLife: 0.28, width });
    };

    /** 展开某个特效格引起的连锁清除 */
    const expandSpecials = (toClear: Set<string>) => {
      const s = simRef.current;
      const queue = [...toClear];
      const triggered = new Set<string>();
      while (queue.length > 0) {
        const key = queue.pop()!;
        if (triggered.has(key)) continue;
        triggered.add(key);
        const [r, c] = key.split(',').map(Number);
        const tile = s.grid[r]?.[c];
        if (!tile || tile.special === 'none') continue;
        const color = tile.type >= 0 ? GEM_PALETTE[tile.type].light : '#fef08a';
        if (tile.special === 'row') {
          addBeam(r, 0, r, COLS - 1, color, 18);
          s.shake = Math.max(s.shake, 5);
          gameSfx.blast();
          for (let cc = 0; cc < COLS; cc++) {
            const k = `${r},${cc}`;
            if (!toClear.has(k)) { toClear.add(k); queue.push(k); }
          }
        } else if (tile.special === 'col') {
          addBeam(0, c, ROWS - 1, c, color, 18);
          s.shake = Math.max(s.shake, 5);
          gameSfx.blast();
          for (let rr = 0; rr < ROWS; rr++) {
            const k = `${rr},${c}`;
            if (!toClear.has(k)) { toClear.add(k); queue.push(k); }
          }
        } else if (tile.special === 'bomb') {
          s.shake = Math.max(s.shake, 8);
          gameSfx.blast();
          spawnBurst(r, c, '#fde047', 18);
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const nr = r + dr;
              const nc = c + dc;
              if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) {
                const k = `${nr},${nc}`;
                if (!toClear.has(k)) { toClear.add(k); queue.push(k); }
              }
            }
          }
        } else if (tile.special === 'rainbow') {
          s.shake = Math.max(s.shake, 9);
          gameSfx.blast();
          const targetType = Math.floor(Math.random() * TYPES);
          for (let rr = 0; rr < ROWS; rr++) {
            for (let cc = 0; cc < COLS; cc++) {
              if (s.grid[rr][cc]?.type === targetType) {
                const k = `${rr},${cc}`;
                addBeam(r, c, rr, cc, GEM_PALETTE[targetType].light, 5);
                if (!toClear.has(k)) { toClear.add(k); queue.push(k); }
              }
            }
          }
        }
      }
    };

    /** 触发一次消除结算（普通匹配或双特效组合） */
    const triggerClear = (toClear: Set<string>, spawns: { r: number; c: number; type: number; special: Special }[]) => {
      const s = simRef.current;
      expandSpecials(toClear);
      s.combo += 1;
      s.clearSet = toClear;
      s.pendingSpawns = spawns;
      s.phase = 'clearing';
      s.phaseTime = 0;

      const gained = toClear.size * 25 * s.combo + spawns.length * 60;
      s.score += gained;
      gameSfx.combo(s.combo);

      // 找出消除中心点飘字
      let sx = 0;
      let sy = 0;
      let cnt = 0;
      for (const k of toClear) {
        const [r, c] = k.split(',').map(Number);
        const tile = s.grid[r]?.[c];
        if (tile) {
          tile.clearing = true;
          const col = tile.type >= 0 ? GEM_PALETTE[tile.type].light : '#fef08a';
          spawnBurst(r, c, col, 7);
        }
        const p = cellCenter(r, c);
        sx += p.x;
        sy += p.y;
        cnt++;
      }
      if (cnt > 0) {
        const label = s.combo >= 2 ? `+${gained}  COMBO ×${s.combo}!` : `+${gained}`;
        addFloat(sx / cnt, sy / cnt, label, s.combo >= 3 ? '#fbbf24' : '#ffffff', s.combo >= 2 ? 19 : 15);
      }
      setComboText(s.combo >= 2 ? `🔥 ${s.combo} 连击！` : '');
      syncHud();
    };

    const resolveMatches = (pivotA?: [number, number] | null, pivotB?: [number, number] | null): boolean => {
      const s = simRef.current;
      const runs = findMatchRuns(s.grid);
      if (runs.length === 0) return false;

      const toClear = new Set<string>();
      const spawns: { r: number; c: number; type: number; special: Special }[] = [];
      const claimedSpawn = new Set<string>();

      // 检测 L/T 交点（同一类型横竖相交 → 炸弹）
      const cellRuns = new Map<string, MatchRun[]>();
      for (const run of runs) {
        for (const [r, c] of run.cells) {
          const k = `${r},${c}`;
          toClear.add(k);
          const arr = cellRuns.get(k) ?? [];
          arr.push(run);
          cellRuns.set(k, arr);
        }
      }

      for (const [k, list] of cellRuns) {
        const hasH = list.some((r) => r.dir === 'h');
        const hasV = list.some((r) => r.dir === 'v');
        if (hasH && hasV && !claimedSpawn.has(k)) {
          const [r, c] = k.split(',').map(Number);
          claimedSpawn.add(k);
          spawns.push({ r, c, type: list[0].type, special: 'bomb' });
        }
      }

      for (const run of runs) {
        if (run.cells.length < 4) continue;
        // 优先把特效生成在玩家刚交换的格子里
        let target = run.cells[Math.floor(run.cells.length / 2)];
        for (const pt of [pivotA, pivotB]) {
          if (pt && run.cells.some(([rr, cc]) => rr === pt[0] && cc === pt[1])) {
            target = pt;
            break;
          }
        }
        const k = `${target[0]},${target[1]}`;
        if (claimedSpawn.has(k)) continue;
        claimedSpawn.add(k);
        if (run.cells.length >= 5) {
          spawns.push({ r: target[0], c: target[1], type: -1, special: 'rainbow' });
        } else {
          spawns.push({ r: target[0], c: target[1], type: run.type, special: run.dir === 'h' ? 'row' : 'col' });
        }
      }

      triggerClear(toClear, spawns);
      return true;
    };

    const trySpecialCombo = (aPos: [number, number], bPos: [number, number]): boolean => {
      const s = simRef.current;
      const a = s.grid[aPos[0]][aPos[1]];
      const b = s.grid[bPos[0]][bPos[1]];
      if (!a || !b) return false;
      const toClear = new Set<string>();

      // 双魔力鸟：全屏清扫
      if (a.special === 'rainbow' && b.special === 'rainbow') {
        s.shake = 14;
        gameSfx.blast();
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) toClear.add(`${r},${c}`);
        addFloat(BOARD_PX / 2, BOARD_PX / 2, '🌈 超级全屏清扫！', '#fde047', 24);
        triggerClear(toClear, []);
        return true;
      }

      // 单魔力鸟 + 普通/特效
      if (a.special === 'rainbow' || b.special === 'rainbow') {
        const birdPos = a.special === 'rainbow' ? aPos : bPos;
        const other = a.special === 'rainbow' ? b : a;
        const targetType = other.type >= 0 ? other.type : Math.floor(Math.random() * TYPES);
        toClear.add(`${birdPos[0]},${birdPos[1]}`);
        s.shake = 10;
        gameSfx.blast();
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const t = s.grid[r][c];
            if (t && t.type === targetType) {
              if (other.special === 'row' || other.special === 'col') {
                t.special = Math.random() < 0.5 ? 'row' : 'col';
              } else if (other.special === 'bomb') {
                t.special = 'bomb';
              }
              addBeam(birdPos[0], birdPos[1], r, c, GEM_PALETTE[targetType].light, 6);
              toClear.add(`${r},${c}`);
            }
          }
        }
        triggerClear(toClear, []);
        return true;
      }

      // 双特效互换
      if (a.special !== 'none' && b.special !== 'none') {
        const [r, c] = bPos;
        toClear.add(`${aPos[0]},${aPos[1]}`);
        toClear.add(`${bPos[0]},${bPos[1]}`);
        s.shake = 11;
        gameSfx.blast();
        if (a.special === 'bomb' && b.special === 'bomb') {
          for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
            const nr = r + dr; const nc = c + dc;
            if (nr >= 0 && nr < ROWS && nc >= 0 && nc < COLS) toClear.add(`${nr},${nc}`);
          }
          addFloat(cellCenter(r, c).x, cellCenter(r, c).y, '💥 5×5 超级核爆！', '#fde047', 21);
        } else if (a.special === 'bomb' || b.special === 'bomb') {
          for (let d = -1; d <= 1; d++) {
            if (r + d >= 0 && r + d < ROWS) {
              addBeam(r + d, 0, r + d, COLS - 1, '#fde047', 16);
              for (let cc = 0; cc < COLS; cc++) toClear.add(`${r + d},${cc}`);
            }
            if (c + d >= 0 && c + d < COLS) {
              addBeam(0, c + d, ROWS - 1, c + d, '#fde047', 16);
              for (let rr = 0; rr < ROWS; rr++) toClear.add(`${rr},${c + d}`);
            }
          }
          addFloat(cellCenter(r, c).x, cellCenter(r, c).y, '⚡ 巨型十字清屏！', '#fde047', 21);
        } else {
          addBeam(r, 0, r, COLS - 1, '#93c5fd', 18);
          addBeam(0, c, ROWS - 1, c, '#93c5fd', 18);
          for (let cc = 0; cc < COLS; cc++) toClear.add(`${r},${cc}`);
          for (let rr = 0; rr < ROWS; rr++) toClear.add(`${rr},${c}`);
        }
        triggerClear(toClear, []);
        return true;
      }
      return false;
    };

    const finishClearing = () => {
      const s = simRef.current;
      // 破冰 + 删除被消除格
      for (const k of s.clearSet) {
        const [r, c] = k.split(',').map(Number);
        if (s.ice[r][c] > 0) {
          s.ice[r][c] -= 1;
          spawnBurst(r, c, '#bae6fd', 8);
        }
        s.grid[r][c] = null;
      }
      // 生成合成的特效块
      for (const sp of s.pendingSpawns) {
        s.grid[sp.r][sp.c] = makeTile(sp.r, sp.c, sp.type, sp.special);
        s.grid[sp.r][sp.c]!.scale = 1.35;
      }
      s.clearSet.clear();
      s.pendingSpawns = [];

      // 重力下落 + 顶部补充新方块
      for (let c = 0; c < COLS; c++) {
        let write = ROWS - 1;
        for (let r = ROWS - 1; r >= 0; r--) {
          const t = s.grid[r][c];
          if (t) {
            s.grid[write][c] = t;
            if (write !== r) s.grid[r][c] = null;
            write--;
          }
        }
        let spawnRow = 1;
        for (let r = write; r >= 0; r--) {
          const nt = makeTile(r, c, Math.floor(Math.random() * TYPES), 'none', -(spawnRow * CELL + 24));
          s.grid[r][c] = nt;
          spawnRow++;
        }
      }
      s.phase = 'falling';
      s.phaseTime = 0;
      syncHud();
    };

    const checkEndOrShuffle = () => {
      const s = simRef.current;
      if (s.status !== 'playing') return;
      if (s.mode === 'stage') {
        const stage = STAGES[s.stageIdx];
        const remainingIce = countIce(s.ice);
        if (remainingIce === 0 && s.score >= stage.targetScore) {
          s.score += s.movesLeft * 120;
          s.status = 'won';
          gameSfx.win();
          addFloat(BOARD_PX / 2, BOARD_PX / 2, '🎉 关卡完成！', '#4ade80', 26);
          syncHud();
          return;
        }
        if (s.movesLeft <= 0) {
          s.status = 'lost';
          gameSfx.lose();
          syncHud();
          return;
        }
      }
      // 死局检测 → 自动洗牌
      if (!findValidHint(s.grid)) {
        const pool: number[] = [];
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
          const t = s.grid[r][c];
          if (t && t.type >= 0) pool.push(t.type);
        }
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        let k = 0;
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
          const t = s.grid[r][c];
          if (t && t.type >= 0) {
            t.type = pool[k++];
            t.scale = 0.4;
          }
        }
        addFloat(BOARD_PX / 2, BOARD_PX / 2, '🔀 自动洗牌', '#93c5fd', 22);
        if (findMatchRuns(s.grid).length > 0) {
          resolveMatches();
        }
      }
    };

    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = simRef.current;

      // 更新粒子、激光与飘字
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.life += dt;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.14;
        if (p.life >= p.maxLife) s.particles.splice(i, 1);
      }
      for (let i = s.floats.length - 1; i >= 0; i--) {
        const f = s.floats[i];
        f.life += dt;
        f.y -= 28 * dt;
        if (f.life >= f.maxLife) s.floats.splice(i, 1);
      }
      for (let i = s.beams.length - 1; i >= 0; i--) {
        s.beams[i].life += dt;
        if (s.beams[i].life >= s.beams[i].maxLife) s.beams.splice(i, 1);
      }
      if (s.shake > 0) s.shake = Math.max(0, s.shake - 26 * dt);

      // 状态机步进
      if (s.phase === 'swapping' || s.phase === 'revert') {
        s.phaseTime += dt;
        const dur = 0.15;
        const t = Math.min(1, s.phaseTime / dur);
        const ease = 1 - (1 - t) * (1 - t);
        if (s.swapA && s.swapB) {
          const [r1, c1] = s.swapA;
          const [r2, c2] = s.swapB;
          const tileA = s.grid[r1][c1];
          const tileB = s.grid[r2][c2];
          const p1 = cellCenter(r1, c1);
          const p2 = cellCenter(r2, c2);
          if (tileA) {
            tileA.x = p2.x + (p1.x - p2.x) * ease;
            tileA.y = p2.y + (p1.y - p2.y) * ease;
          }
          if (tileB) {
            tileB.x = p1.x + (p2.x - p1.x) * ease;
            tileB.y = p1.y + (p2.y - p1.y) * ease;
          }
        }
        if (t >= 1) {
          if (s.phase === 'swapping' && s.swapA && s.swapB) {
            const matched = trySpecialCombo(s.swapA, s.swapB) || resolveMatches(s.swapA, s.swapB);
            if (matched) {
              if (s.mode === 'stage') s.movesLeft = Math.max(0, s.movesLeft - 1);
              syncHud();
            } else {
              // 无效交换：回弹
              const [r1, c1] = s.swapA;
              const [r2, c2] = s.swapB;
              const tmp = s.grid[r1][c1];
              s.grid[r1][c1] = s.grid[r2][c2];
              s.grid[r2][c2] = tmp;
              s.phase = 'revert';
              s.phaseTime = 0;
              gameSfx.bounce();
            }
          } else {
            s.phase = 'idle';
            s.swapA = null;
            s.swapB = null;
          }
        }
      } else if (s.phase === 'clearing') {
        s.phaseTime += dt;
        const t = Math.min(1, s.phaseTime / 0.17);
        for (const k of s.clearSet) {
          const [r, c] = k.split(',').map(Number);
          const tile = s.grid[r]?.[c];
          if (tile) {
            tile.scale = 1 + 0.25 * Math.sin(t * Math.PI) - t * 0.85;
            tile.alpha = Math.max(0, 1 - t);
          }
        }
        if (t >= 1) finishClearing();
      } else if (s.phase === 'falling') {
        let moving = false;
        for (let r = 0; r < ROWS; r++) {
          for (let c = 0; c < COLS; c++) {
            const tile = s.grid[r][c];
            if (!tile) continue;
            const target = cellCenter(r, c);
            tile.x += (target.x - tile.x) * Math.min(1, dt * 18);
            if (Math.abs(target.x - tile.x) < 0.6) tile.x = target.x;
            if (tile.y < target.y - 0.8) {
              tile.vy = Math.min(26, tile.vy + 1.55);
              tile.y = Math.min(target.y, tile.y + tile.vy);
              moving = true;
            } else {
              tile.y = target.y;
              tile.vy = 0;
            }
            if (Math.abs(tile.scale - 1) > 0.02) {
              tile.scale += (1 - tile.scale) * Math.min(1, dt * 14);
            } else {
              tile.scale = 1;
            }
          }
        }
        if (!moving) {
          if (!resolveMatches()) {
            s.phase = 'idle';
            s.combo = 0;
            s.swapA = null;
            s.swapB = null;
            checkEndOrShuffle();
          }
        }
      } else if (s.phase === 'idle' && s.status === 'playing') {
        s.idleTime += dt;
        if (s.idleTime >= 4.5 && !s.hint) {
          s.hint = findValidHint(s.grid);
        }
        for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
          const tile = s.grid[r][c];
          if (tile && Math.abs(tile.scale - 1) > 0.01) {
            tile.scale += (1 - tile.scale) * Math.min(1, dt * 12);
          }
        }
      }

      // —— 绘制 ——
      ctx.save();
      if (s.shake > 0.2) {
        ctx.translate((Math.random() - 0.5) * s.shake, (Math.random() - 0.5) * s.shake);
      }

      // 棋盘底板
      const bg = ctx.createLinearGradient(0, 0, 0, BOARD_PX);
      bg.addColorStop(0, '#131b2b');
      bg.addColorStop(1, '#0c1220');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, BOARD_PX, BOARD_PX);

      // 格子 + 冰块层
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const x = PAD + c * CELL;
          const y = PAD + r * CELL;
          ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.02)';
          ctx.beginPath();
          ctx.roundRect(x + 2, y + 2, CELL - 4, CELL - 4, 9);
          ctx.fill();

          const iceLv = s.ice[r][c];
          if (iceLv > 0) {
            ctx.fillStyle = iceLv === 2 ? 'rgba(125, 211, 252, 0.36)' : 'rgba(186, 230, 253, 0.2)';
            ctx.strokeStyle = iceLv === 2 ? 'rgba(224, 242, 254, 0.85)' : 'rgba(186, 230, 253, 0.45)';
            ctx.lineWidth = iceLv === 2 ? 2.2 : 1.3;
            ctx.beginPath();
            ctx.roundRect(x + 3, y + 3, CELL - 6, CELL - 6, 8);
            ctx.fill();
            ctx.stroke();
          }
        }
      }

      // 选中框 / 智能提示脉冲框
      if (s.selected) {
        const [sr, sc] = s.selected;
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(PAD + sc * CELL + 2, PAD + sr * CELL + 2, CELL - 4, CELL - 4, 10);
        ctx.stroke();
      } else if (s.hint && s.phase === 'idle') {
        const pulse = 0.4 + 0.55 * Math.abs(Math.sin(now * 0.005));
        ctx.strokeStyle = `rgba(96, 165, 250, ${pulse})`;
        ctx.lineWidth = 2.6;
        for (const [hr, hc] of s.hint) {
          ctx.beginPath();
          ctx.roundRect(PAD + hc * CELL + 3, PAD + hr * CELL + 3, CELL - 6, CELL - 6, 10);
          ctx.stroke();
        }
      }

      // 宝石棋子
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const tile = s.grid[r][c];
          if (tile) drawGem(ctx, tile, now);
        }
      }

      // 激光束
      for (const b of s.beams) {
        const a = 1 - b.life / b.maxLife;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = b.width * a;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(b.x1, b.y1);
        ctx.lineTo(b.x2, b.y2);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(2, b.width * a * 0.35);
        ctx.stroke();
        ctx.restore();
      }

      // 粒子
      for (const p of s.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * (1 - p.life / p.maxLife * 0.5), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 飘字
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const f of s.floats) {
        const a = 1 - f.life / f.maxLife;
        ctx.save();
        ctx.globalAlpha = a;
        ctx.font = `700 ${f.size}px system-ui, -apple-system, sans-serif`;
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = 'rgba(0,0,0,0.65)';
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
        ctx.restore();
      }

      ctx.restore();
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [syncHud]);

  const startSwap = (r1: number, c1: number, r2: number, c2: number) => {
    const s = simRef.current;
    if (s.phase !== 'idle' || s.status !== 'playing') return;
    if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return;
    const tmp = s.grid[r1][c1];
    s.grid[r1][c1] = s.grid[r2][c2];
    s.grid[r2][c2] = tmp;
    s.swapA = [r1, c1];
    s.swapB = [r2, c2];
    s.selected = null;
    s.idleTime = 0;
    s.hint = null;
    s.combo = 0;
    s.phase = 'swapping';
    s.phaseTime = 0;
    gameSfx.swap();
  };

  const cellFromPointer = (clientX: number, clientY: number): { r: number; c: number; x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * BOARD_PX;
    const y = ((clientY - rect.top) / rect.height) * BOARD_PX;
    const c = Math.floor((x - PAD) / CELL);
    const r = Math.floor((y - PAD) / CELL);
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
    return { r, c, x, y };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = simRef.current;
    if (s.phase !== 'idle' || s.status !== 'playing') return;
    const hit = cellFromPointer(e.clientX, e.clientY);
    if (!hit) return;
    s.idleTime = 0;
    s.hint = null;
    s.dragStart = hit;
    if (!s.selected) {
      s.selected = [hit.r, hit.c];
      gameSfx.click();
    } else {
      const [sr, sc] = s.selected;
      if (sr === hit.r && sc === hit.c) {
        s.selected = null;
      } else if (Math.abs(sr - hit.r) + Math.abs(sc - hit.c) === 1) {
        startSwap(sr, sc, hit.r, hit.c);
        s.dragStart = null;
      } else {
        s.selected = [hit.r, hit.c];
        gameSfx.click();
      }
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const s = simRef.current;
    if (!s.dragStart || s.phase !== 'idle' || s.status !== 'playing') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * BOARD_PX;
    const y = ((e.clientY - rect.top) / rect.height) * BOARD_PX;
    const dx = x - s.dragStart.x;
    const dy = y - s.dragStart.y;
    if (Math.hypot(dx, dy) < CELL * 0.35) return;
    const { r, c } = s.dragStart;
    s.dragStart = null;
    if (Math.abs(dx) > Math.abs(dy)) {
      const nc = c + (dx > 0 ? 1 : -1);
      if (nc >= 0 && nc < COLS) startSwap(r, c, r, nc);
    } else {
      const nr = r + (dy > 0 ? 1 : -1);
      if (nr >= 0 && nr < ROWS) startSwap(r, c, nr, c);
    }
  };

  const stage = STAGES[stageIdx];

  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-col items-center gap-3">
      {/* 模式切换 + 关卡栏 */}
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-xl border border-line bg-card p-0.5 text-xs">
          <button
            type="button"
            onClick={() => initGame('stage', stageIdx)}
            className={`rounded-lg px-3 py-1 font-medium transition ${mode === 'stage' ? 'bg-accent text-on-accent' : 'text-muted hover:text-content'}`}
          >
            破冰闯关
          </button>
          <button
            type="button"
            onClick={() => initGame('timed', 0)}
            className={`rounded-lg px-3 py-1 font-medium transition ${mode === 'timed' ? 'bg-accent text-on-accent' : 'text-muted hover:text-content'}`}
          >
            90秒竞速
          </button>
        </div>
        {mode === 'stage' && (
          <div className="flex items-center gap-1">
            {STAGES.map((st, idx) => (
              <button
                key={st.level}
                type="button"
                onClick={() => initGame('stage', idx)}
                className={`h-7 w-7 rounded-lg text-xs font-semibold transition ${
                  idx === stageIdx ? 'bg-accent text-on-accent' : 'border border-line bg-card text-muted hover:text-content'
                }`}
                title={`第 ${st.level} 关：${st.name}`}
              >
                {st.level}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => initGame(mode, stageIdx)}
          className="rounded-lg border border-line bg-card px-3 py-1 text-xs text-muted hover:border-accent/50 hover:text-content"
        >
          重开
        </button>
      </div>

      {/* 状态 HUD */}
      <div className="grid w-full grid-cols-3 gap-2 rounded-xl border border-line bg-card px-3 py-2 text-center">
        <div>
          <div className="text-[11px] text-faint">当前得分</div>
          <div className="text-base font-bold tabular-nums text-content">
            {score}
            {mode === 'stage' && <span className="ml-1 text-[11px] font-normal text-faint">/ {stage.targetScore}</span>}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-faint">{mode === 'stage' ? '剩余步数' : '剩余时间'}</div>
          <div className={`text-base font-bold tabular-nums ${(mode === 'stage' ? movesLeft <= 5 : timeLeft <= 15) ? 'text-danger' : 'text-accent'}`}>
            {mode === 'stage' ? `${movesLeft} 步` : `${timeLeft}s`}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-faint">{mode === 'stage' ? '剩余冰块' : '历史最高'}</div>
          <div className="text-base font-bold tabular-nums text-content">
            {mode === 'stage' ? (iceLeft > 0 ? `🧊 ${iceLeft}` : '✨ 已清空') : best}
          </div>
        </div>
      </div>

      {/* Canvas 主棋盘 */}
      <div className="relative w-full overflow-hidden rounded-2xl border border-white/15 bg-[#0c1220] shadow-2xl">
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => { simRef.current.dragStart = null; }}
          onPointerLeave={() => { simRef.current.dragStart = null; }}
          className="block aspect-square w-full touch-none select-none cursor-pointer"
        />

        {status !== 'playing' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/72 p-6 text-center backdrop-blur-sm">
            <div className="text-3xl">{status === 'won' ? '🏆' : '💫'}</div>
            <h3 className="mt-2 text-xl font-bold text-white">
              {mode === 'timed' ? '时间到！' : status === 'won' ? `第 ${stage.level} 关「${stage.name}」通关！` : '步数用尽，差一点点！'}
            </h3>
            <p className="mt-1 text-sm text-white/80">
              本局得分 <strong className="text-amber-300">{score}</strong> · 历史最高 <strong className="text-sky-300">{best}</strong>
            </p>
            <div className="mt-4 flex gap-2">
              {mode === 'stage' && status === 'won' && stageIdx + 1 < STAGES.length && (
                <button
                  type="button"
                  onClick={() => initGame('stage', stageIdx + 1)}
                  className="rounded-xl bg-accent px-5 py-2 text-sm font-semibold text-on-accent shadow"
                >
                  下一关 →
                </button>
              )}
              <button
                type="button"
                onClick={() => initGame(mode, stageIdx)}
                className="rounded-xl border border-white/30 bg-white/15 px-5 py-2 text-sm font-medium text-white hover:bg-white/25"
              >
                再来一局
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 底部提示 */}
      <div className="flex w-full flex-wrap items-center justify-between gap-2 text-[11px] text-faint">
        <span>拖动或点选交换 · 4连条纹 · L/T炸弹 · 5连魔力鸟 · 双特效互换清屏</span>
        {comboText && <span className="font-semibold text-amber-400">{comboText}</span>}
      </div>
    </div>
  );
}
