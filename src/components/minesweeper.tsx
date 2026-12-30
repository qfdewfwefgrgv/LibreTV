'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { gameSfx } from '@/lib/game-sfx';

/**
 * 扫雷 Pro
 * - 经典立体斜角格触感 + 矢量红旗/地雷图标；
 * - 支持「数字和弦快排（Chording）」：点击已翻开数字，若周围插旗数等于数字，一键自动翻开周边安全格；
 * - 移动端一键切换「挖雷 / 插旗」模式，同时兼容桌面右键与手机 300ms 长按；
 * - 分难度本地最佳用时纪录（localStorage）+ Web Audio 音效反馈。
 */

type Cell = {
  mine: boolean;
  revealed: boolean;
  flagged: boolean;
  adjacent: number;
  blasted?: boolean;
};

type LevelKey = 'easy' | 'mid' | 'hard';
type Level = { key: LevelKey; name: string; rows: number; cols: number; mines: number };
type TapMode = 'dig' | 'flag';

const LEVELS: Level[] = [
  { key: 'easy', name: '简单 9×9', rows: 9, cols: 9, mines: 10 },
  { key: 'mid',  name: '中等 16×16', rows: 16, cols: 16, mines: 40 },
  { key: 'hard', name: '困难 16×30', rows: 16, cols: 30, mines: 99 },
];

const BEST_TIME_KEY = 'libretv:minesweeper:best:v1';

const NUM_COLORS = ['', '#1D4ED8', '#15803D', '#DC2626', '#6D28D9', '#9A3412', '#0F766E', '#1F2937', '#4B5563'];

function createEmpty(rows: number, cols: number): Cell[][] {
  return Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({ mine: false, revealed: false, flagged: false, adjacent: 0 })),
  );
}

function placeMines(grid: Cell[][], mines: number, safeR: number, safeC: number): Cell[][] {
  const rows = grid.length, cols = grid[0].length;
  const safeSet = new Set<string>();
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const r = safeR + dr, c = safeC + dc;
      if (r >= 0 && r < rows && c >= 0 && c < cols) safeSet.add(`${r},${c}`);
    }
  }
  const candidates: [number, number][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!safeSet.has(`${r},${c}`)) candidates.push([r, c]);
    }
  }
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  for (let i = 0; i < Math.min(mines, candidates.length); i++) {
    const [r, c] = candidates[i];
    grid[r][c].mine = true;
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c].mine) continue;
      let n = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && grid[nr][nc].mine) n++;
        }
      }
      grid[r][c].adjacent = n;
    }
  }
  return grid;
}

function floodReveal(grid: Cell[][], r: number, c: number): number {
  const rows = grid.length, cols = grid[0].length;
  const stack: [number, number][] = [[r, c]];
  let opened = 0;
  while (stack.length) {
    const [cr, cc] = stack.pop()!;
    const cell = grid[cr][cc];
    if (cell.revealed || cell.flagged || cell.mine) continue;
    cell.revealed = true;
    opened++;
    if (cell.adjacent === 0) {
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = cr + dr, nc = cc + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && !grid[nr][nc].revealed) {
            stack.push([nr, nc]);
          }
        }
      }
    }
  }
  return opened;
}

function checkWin(g: Cell[][]): boolean {
  for (const row of g) {
    for (const cell of row) {
      if (!cell.mine && !cell.revealed) return false;
    }
  }
  return true;
}

function FlagIcon() {
  return (
    <svg viewBox="0 0 20 20" className="w-3.5 h-3.5 sm:w-4 sm:h-4">
      <path d="M5 17V3.5" stroke="#374151" strokeWidth="2" strokeLinecap="round" />
      <path d="M5.5 3.5L15.5 6.8L5.5 10.5Z" fill="#DC2626" />
      <path d="M3 17H9" stroke="#374151" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function MineIcon({ blasted }: { blasted?: boolean }) {
  return (
    <svg viewBox="0 0 20 20" className="w-3.5 h-3.5 sm:w-4 sm:h-4">
      <g stroke={blasted ? '#FEF2F2' : '#111827'} strokeWidth="1.8" strokeLinecap="round">
        <line x1="10" y1="2" x2="10" y2="18" />
        <line x1="2" y1="10" x2="18" y2="10" />
        <line x1="4.4" y1="4.4" x2="15.6" y2="15.6" />
        <line x1="15.6" y1="4.4" x2="4.4" y2="15.6" />
      </g>
      <circle cx="10" cy="10" r="5" fill={blasted ? '#7F1D1D' : '#111827'} />
      <circle cx="8.3" cy="8.3" r="1.4" fill="#FFFFFF" fillOpacity="0.85" />
    </svg>
  );
}

export function MinesweeperGame() {
  const [level, setLevel] = useState<Level>(LEVELS[0]);
  const [grid, setGrid] = useState<Cell[][]>(() => createEmpty(LEVELS[0].rows, LEVELS[0].cols));
  const [firstClick, setFirstClick] = useState(true);
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [tapMode, setTapMode] = useState<TapMode>('dig');
  const [flags, setFlags] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [bestTimes, setBestTimes] = useState<Partial<Record<LevelKey, number>>>({});
  const [newRecord, setNewRecord] = useState(false);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(BEST_TIME_KEY);
      if (raw) setBestTimes(JSON.parse(raw));
    } catch { /* ignore */ }
  }, []);

  const recordWin = useCallback((lvlKey: LevelKey, timeSec: number) => {
    setBestTimes((prev) => {
      const old = prev[lvlKey];
      if (old !== undefined && old <= timeSec) return prev;
      setNewRecord(true);
      const next = { ...prev, [lvlKey]: timeSec };
      try { window.localStorage.setItem(BEST_TIME_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const reset = useCallback((lvl: Level = level) => {
    setGrid(createEmpty(lvl.rows, lvl.cols));
    setFirstClick(true);
    setStatus('playing');
    setFlags(0);
    setElapsed(0);
    setNewRecord(false);
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  }, [level]);

  useEffect(() => { reset(level); }, [level, reset]);

  useEffect(() => {
    if (status !== 'playing' || firstClick) return;
    timerRef.current = setInterval(() => setElapsed((e) => Math.min(e + 1, 999)), 1000);
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [status, firstClick]);

  const triggerLoss = (g: Cell[][], r: number, c: number) => {
    g[r][c].blasted = true;
    for (const row of g) {
      for (const cell of row) {
        if (cell.mine && !cell.flagged) cell.revealed = true;
      }
    }
    setStatus('lost');
    gameSfx.blast();
  };

  const triggerWin = useCallback((g: Cell[][]) => {
    let flagTotal = 0;
    for (const row of g) {
      for (const cell of row) {
        if (cell.mine) { cell.flagged = true; flagTotal++; }
      }
    }
    setFlags(flagTotal);
    setStatus('won');
    gameSfx.win();
    recordWin(level.key, Math.max(1, elapsed));
  }, [elapsed, level.key, recordWin]);

  const revealAt = (r: number, c: number) => {
    if (status !== 'playing') return;
    const target = grid[r][c];

    // 和弦快排（Chording）：点击已翻开的数字格，如果周围插旗数 === 数字，自动翻开剩余周边格
    if (target.revealed) {
      if (target.adjacent <= 0) return;
      const rows = grid.length, cols = grid[0].length;
      let adjFlags = 0;
      const hiddenNeighbors: [number, number][] = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (!dr && !dc) continue;
          const nr = r + dr, nc = c + dc;
          if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
          if (grid[nr][nc].flagged) adjFlags++;
          else if (!grid[nr][nc].revealed) hiddenNeighbors.push([nr, nc]);
        }
      }
      if (adjFlags !== target.adjacent || hiddenNeighbors.length === 0) return;

      const g = grid.map((row) => row.map((cell) => ({ ...cell })));
      for (const [nr, nc] of hiddenNeighbors) {
        if (g[nr][nc].mine) {
          triggerLoss(g, nr, nc);
          setGrid(g);
          return;
        }
        floodReveal(g, nr, nc);
      }
      if (checkWin(g)) triggerWin(g);
      else gameSfx.click();
      setGrid(g);
      return;
    }

    if (target.flagged) return;

    const g = grid.map((row) => row.map((cell) => ({ ...cell })));
    if (firstClick) {
      placeMines(g, level.mines, r, c);
      setFirstClick(false);
    }
    if (g[r][c].mine) {
      triggerLoss(g, r, c);
      setGrid(g);
      return;
    }
    floodReveal(g, r, c);
    if (checkWin(g)) triggerWin(g);
    else gameSfx.click();
    setGrid(g);
  };

  const toggleFlag = (r: number, c: number) => {
    if (status !== 'playing') return;
    if (grid[r][c].revealed) return;
    const g = grid.map((row) => row.map((cell) => ({ ...cell })));
    g[r][c].flagged = !g[r][c].flagged;
    setFlags((f) => f + (g[r][c].flagged ? 1 : -1));
    setGrid(g);
    gameSfx.flag();
  };

  const LONG_PRESS_MS = 300;
  const longPress = (r: number, c: number) => {
    if (pressTimerRef.current) clearTimeout(pressTimerRef.current);
    pressTimerRef.current = setTimeout(() => {
      pressTimerRef.current = null;
      suppressClickRef.current = true;
      toggleFlag(r, c);
    }, LONG_PRESS_MS);
  };

  const cancelLongPress = () => {
    if (pressTimerRef.current) { clearTimeout(pressTimerRef.current); pressTimerRef.current = null; }
  };

  const handleCellClick = (r: number, c: number) => {
    cancelLongPress();
    if (suppressClickRef.current) { suppressClickRef.current = false; return; }
    // 已翻开的数字格在任何模式下都支持和弦快排
    if (grid[r][c].revealed) {
      revealAt(r, c);
      return;
    }
    if (tapMode === 'flag') toggleFlag(r, c);
    else revealAt(r, c);
  };

  const cells = useMemo(() => {
    const out: { r: number; c: number; cell: Cell }[] = [];
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[0].length; c++) {
        out.push({ r, c, cell: grid[r][c] });
      }
    }
    return out;
  }, [grid]);

  const bestForLevel = bestTimes[level.key];

  return (
    <div className="flex flex-col gap-3 w-full max-w-[760px] mx-auto select-none">
      {/* 难度与操作模式 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-line bg-card p-0.5">
          {LEVELS.map((l) => (
            <button
              key={l.key}
              type="button"
              onClick={() => setLevel(l)}
              className={`text-xs px-2.5 py-1 rounded-md transition-colors ${
                level.key === l.key
                  ? 'bg-[#DC2626] text-white font-medium'
                  : 'text-muted hover:text-content'
              }`}
            >
              {l.name}
            </button>
          ))}
        </div>

        {/* 移动端友好：一键切换 挖雷 / 插旗 */}
        <div className="inline-flex rounded-lg border border-line bg-card p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setTapMode('dig')}
            className={`px-2.5 py-1 rounded-md transition-colors ${
              tapMode === 'dig' ? 'bg-accent/15 text-accent font-medium' : 'text-muted hover:text-content'
            }`}
          >
            ⛏️ 挖雷
          </button>
          <button
            type="button"
            onClick={() => setTapMode('flag')}
            className={`px-2.5 py-1 rounded-md transition-colors ${
              tapMode === 'flag' ? 'bg-red-500/15 text-red-500 font-medium' : 'text-muted hover:text-content'
            }`}
          >
            🚩 插旗
          </button>
        </div>

        <button
          type="button"
          onClick={() => reset()}
          className="ml-auto text-xs px-3 py-1.5 rounded-lg border border-line bg-card text-content hover:border-accent/50 transition-colors"
        >
          {status === 'won' ? '🎉 再来一局' : status === 'lost' ? '💥 重开' : '⟳ 重置'}
        </button>
      </div>

      {/* 仪表盘状态栏 */}
      <div className="flex items-center justify-between rounded-xl border border-line bg-card px-3.5 py-2 text-xs shadow-sm">
        <div className="flex items-center gap-2 font-mono">
          <span className="rounded bg-[#111827] px-2 py-0.5 text-[#EF4444] font-bold tracking-wider">
            {String(Math.max(-99, level.mines - flags)).padStart(3, '0')}
          </span>
          <span className="text-faint hidden sm:inline">剩余雷数</span>
        </div>

        <div className="flex items-center gap-2">
          <span className={`font-semibold ${status === 'won' ? 'text-emerald-500' : status === 'lost' ? 'text-red-500' : 'text-content'}`}>
            {status === 'won' ? (newRecord ? '🏆 刷新最佳纪录！' : '🎉 排雷成功！') : status === 'lost' ? '💥 踩到地雷了' : '首击安全 · 排雷中'}
          </span>
          {bestForLevel !== undefined && (
            <span className="rounded-full bg-surface-raised border border-line px-2 py-0.5 text-[10px] text-muted">
              最佳 {bestForLevel}s
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 font-mono">
          <span className="text-faint hidden sm:inline">用时</span>
          <span className="rounded bg-[#111827] px-2 py-0.5 text-[#F59E0B] font-bold tracking-wider">
            {String(elapsed).padStart(3, '0')}
          </span>
        </div>
      </div>

      {/* 立体雷区棋盘 */}
      <div className="overflow-x-auto pb-1 flex justify-center">
        <div
          className="inline-grid gap-[2px] rounded-xl border-2 border-[#64748B]/40 bg-[#94A3B8]/35 p-2 shadow-inner select-none touch-pan-x"
          style={{ gridTemplateColumns: `repeat(${level.cols}, minmax(0, 1fr))` }}
          onContextMenu={(e) => e.preventDefault()}
        >
          {cells.map(({ r, c, cell }) => {
            const wrongFlag = status === 'lost' && cell.flagged && !cell.mine;
            return (
              <button
                key={`${r}-${c}`}
                type="button"
                onClick={() => handleCellClick(r, c)}
                onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); cancelLongPress(); toggleFlag(r, c); }}
                onTouchStart={() => longPress(r, c)}
                onTouchEnd={cancelLongPress}
                onTouchCancel={cancelLongPress}
                onTouchMove={cancelLongPress}
                className={`w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center text-xs sm:text-sm font-extrabold rounded-[3px] transition-transform active:scale-95 ${
                  cell.revealed
                    ? cell.blasted
                      ? 'bg-[#EF4444] shadow-inner'
                      : cell.mine
                        ? 'bg-[#FCA5A5]/60'
                        : 'bg-[#E2E8F0] dark:bg-[#1E293B] border border-[#CBD5E1]/60 dark:border-white/5'
                    : wrongFlag
                      ? 'bg-[#FEE2E2] border border-red-400'
                      : 'bg-gradient-to-b from-[#F8FAFC] to-[#CBD5E1] dark:from-[#475569] dark:to-[#334155] shadow-[inset_1px_1px_0_rgba(255,255,255,0.8),inset_-1px_-1px_0_rgba(15,23,42,0.28)] hover:brightness-105'
                }`}
                style={{ color: cell.revealed && cell.adjacent > 0 ? NUM_COLORS[cell.adjacent] : undefined }}
              >
                {cell.revealed ? (
                  cell.mine ? (
                    <MineIcon blasted={cell.blasted} />
                  ) : cell.adjacent > 0 ? (
                    cell.adjacent
                  ) : null
                ) : wrongFlag ? (
                  <span className="text-red-600 text-xs font-bold">✕</span>
                ) : cell.flagged ? (
                  <FlagIcon />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-[11px] text-faint text-center leading-relaxed">
        左键 / 点按翻开 · 右键 / 长按或切「🚩 插旗」标雷 · <strong>点击已翻开数字</strong>可一键快排周边安全格
      </p>
    </div>
  );
}
