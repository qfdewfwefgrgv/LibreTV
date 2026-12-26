'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gameSfx } from '@/lib/game-sfx';
import { recordMemory } from '@/lib/user-memory';

/**
 * 星火突围（轻肉鸽动作生存）
 * - 60fps Canvas 暗夜古院石阶场景 + 浮动火光微粒；
 * - WASD / 方向键移动，触屏任意位置拖拽自动呼出虚拟摇杆；
 * - 5 种自动攻击武学（流火符 / 御剑阵 / 引雷诀 / 寒霜锥 / 赤焰环）+ 4 种被动法宝；
 * - 击杀敌群爆经验晶石自动磁吸，升级弹出 3 选 1 肉鸽技能卡；
 * - 每 45 秒降临赤焰统领 Boss，撑满 3 分钟通关并可继续无尽挑战；
 * - 支持 Web Audio 音效与本地最高纪录持久化。
 */

const W = 640;
const H = 420;
const BEST_KEY = 'libretv:survivor:best:v1';
const WIN_TIME = 180; // 3 分钟通关

type SkillId =
  | 'firebolt'
  | 'swords'
  | 'lightning'
  | 'frost'
  | 'nova'
  | 'boots'
  | 'magnet'
  | 'armor'
  | 'haste';

interface SkillMeta {
  id: SkillId;
  name: string;
  kind: 'weapon' | 'passive';
  color: string;
  maxLv: number;
  desc: (nextLv: number) => string;
}

const SKILLS: Record<SkillId, SkillMeta> = {
  firebolt: {
    id: 'firebolt', name: '流火符', kind: 'weapon', color: '#F97316', maxLv: 5,
    desc: (lv) => lv === 1 ? '自动向最近敌人发射追踪火弹' : `火弹连发 +1，单发伤害大幅提升 (Lv.${lv})`,
  },
  swords: {
    id: 'swords', name: '御剑阵', kind: 'weapon', color: '#34D399', maxLv: 5,
    desc: (lv) => lv === 1 ? '召唤 2 柄青冥飞剑环身斩敌' : `飞剑数量 +1，转速与剑气伤害提升 (Lv.${lv})`,
  },
  lightning: {
    id: 'lightning', name: '引雷诀', kind: 'weapon', color: '#FBBF24', maxLv: 5,
    desc: (lv) => lv === 1 ? '周期引落天雷连环弹射 3 名敌人' : `弹射目标 +1，天雷威力显著提升 (Lv.${lv})`,
  },
  frost: {
    id: 'frost', name: '寒霜锥', kind: 'weapon', color: '#38BDF8', maxLv: 5,
    desc: (lv) => lv === 1 ? '扇形散射寒冰锥，命中减速 45%' : `冰锥数量 +2，穿透与减速效果增强 (Lv.${lv})`,
  },
  nova: {
    id: 'nova', name: '赤焰环', kind: 'weapon', color: '#EF4444', maxLv: 5,
    desc: (lv) => lv === 1 ? '周期扩散烈焰冲击波，击退近身敌群' : `冲击波半径与灼烧伤害提升 (Lv.${lv})`,
  },
  boots: {
    id: 'boots', name: '疾行靴', kind: 'passive', color: '#A3E635', maxLv: 4,
    desc: (lv) => `移动速度 +14%，身法更加轻灵 (Lv.${lv})`,
  },
  magnet: {
    id: 'magnet', name: '聚灵佩', kind: 'passive', color: '#C084FC', maxLv: 4,
    desc: (lv) => `经验晶石吸取范围 +38% (Lv.${lv})`,
  },
  armor: {
    id: 'armor', name: '金刚甲', kind: 'passive', color: '#FB7185', maxLv: 4,
    desc: (lv) => `生命上限 +28，并立即恢复 40 生命 (Lv.${lv})`,
  },
  haste: {
    id: 'haste', name: '狂风诀', kind: 'passive', color: '#FDE047', maxLv: 4,
    desc: (lv) => `全部武学冷却缩减 12% (Lv.${lv})`,
  },
};

const ALL_SKILL_IDS = Object.keys(SKILLS) as SkillId[];

interface Enemy {
  id: number;
  x: number;
  y: number;
  r: number;
  hp: number;
  maxHp: number;
  speed: number;
  dmg: number;
  kind: 'imp' | 'wolf' | 'brute' | 'boss';
  slowUntil: number;
  flashUntil: number;
  xp: number;
}

interface Bullet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  dmg: number;
  pierce: number;
  kind: 'fire' | 'frost';
  life: number;
  hitIds: Set<number>;
}

interface Gem {
  x: number;
  y: number;
  val: number;
  kind: 'xp' | 'bigxp' | 'heal' | 'magnet';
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

interface LightningArc {
  pts: [number, number][];
  life: number;
}

interface NovaWave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
}

interface FloatNum {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
}

interface BestRecord {
  bestKills: number;
  bestSec: number;
}

interface HudState {
  phase: 'ready' | 'playing' | 'levelup' | 'victory' | 'gameover';
  hp: number;
  maxHp: number;
  xp: number;
  xpNeed: number;
  level: number;
  kills: number;
  elapsed: number;
  bossHp: number;
  bossMaxHp: number;
  endless: boolean;
  skills: Partial<Record<SkillId, number>>;
  choices: SkillId[];
}

function readBest(): BestRecord {
  if (typeof window === 'undefined') return { bestKills: 0, bestSec: 0 };
  try {
    const raw = window.localStorage.getItem(BEST_KEY);
    if (!raw) return { bestKills: 0, bestSec: 0 };
    const p = JSON.parse(raw) as Partial<BestRecord>;
    return {
      bestKills: typeof p.bestKills === 'number' ? p.bestKills : 0,
      bestSec: typeof p.bestSec === 'number' ? p.bestSec : 0,
    };
  } catch {
    return { bestKills: 0, bestSec: 0 };
  }
}

function saveBest(kills: number, sec: number): BestRecord {
  const prev = readBest();
  const next: BestRecord = {
    bestKills: Math.max(prev.bestKills, kills),
    bestSec: Math.max(prev.bestSec, Math.floor(sec)),
  };
  try {
    window.localStorage.setItem(BEST_KEY, JSON.stringify(next));
  } catch { /* ignore */ }
  recordMemory({
    id: 'game:survivor',
    kind: 'game',
    title: '星火突围',
    detail: `最高击杀 ${next.bestKills} · 最长存活 ${fmtClock(next.bestSec)}`,
    tag: '肉鸽动作',
    href: '/game?play=survivor',
    incrementCount: false,
  });
  return next;
}

function fmtClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function SurvivorGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [best, setBest] = useState<BestRecord>(() => readBest());
  const [hud, setHud] = useState<HudState>({
    phase: 'ready',
    hp: 100,
    maxHp: 100,
    xp: 0,
    xpNeed: 18,
    level: 1,
    kills: 0,
    elapsed: 0,
    bossHp: 0,
    bossMaxHp: 0,
    endless: false,
    skills: { firebolt: 1 },
    choices: [],
  });

  // 高频游戏状态存在 ref 中，保证 60fps 零卡顿
  const gRef = useRef({
    phase: 'ready' as HudState['phase'],
    endless: false,
    px: 0,
    py: 0,
    faceX: 1,
    walkT: 0,
    hp: 100,
    maxHp: 100,
    invulnUntil: 0,
    xp: 0,
    xpNeed: 18,
    level: 1,
    kills: 0,
    elapsed: 0,
    shake: 0,
    nextEnemyId: 1,
    nextSpawnAt: 0.4,
    nextBossAt: 45,
    skills: { firebolt: 1 } as Partial<Record<SkillId, number>>,
    cd: { firebolt: 0, lightning: 0, frost: 0, nova: 0 },
    swordAngle: 0,
    swordHitMap: new Map<number, number>(),
    enemies: [] as Enemy[],
    bullets: [] as Bullet[],
    gems: [] as Gem[],
    particles: [] as Particle[],
    arcs: [] as LightningArc[],
    novas: [] as NovaWave[],
    floats: [] as FloatNum[],
    keys: new Set<string>(),
    joy: { active: false, id: -1, ox: 0, oy: 0, dx: 0, dy: 0 },
    lastHudSync: 0,
  });

  const rollChoices = useCallback((skills: Partial<Record<SkillId, number>>): SkillId[] => {
    const pool = ALL_SKILL_IDS.filter((id) => (skills[id] ?? 0) < SKILLS[id].maxLv);
    if (pool.length === 0) return ['armor'];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, 3);
  }, []);

  const syncHudNow = useCallback((overrideChoices?: SkillId[]) => {
    const g = gRef.current;
    const boss = g.enemies.find((e) => e.kind === 'boss');
    setHud((prev) => ({
      phase: g.phase,
      hp: Math.ceil(g.hp),
      maxHp: g.maxHp,
      xp: g.xp,
      xpNeed: g.xpNeed,
      level: g.level,
      kills: g.kills,
      elapsed: g.elapsed,
      bossHp: boss ? Math.max(0, Math.ceil(boss.hp)) : 0,
      bossMaxHp: boss ? boss.maxHp : 0,
      endless: g.endless,
      skills: { ...g.skills },
      choices: overrideChoices ?? prev.choices,
    }));
  }, []);

  const startNewRun = useCallback(() => {
    const g = gRef.current;
    g.phase = 'playing';
    g.endless = false;
    g.px = 0;
    g.py = 0;
    g.faceX = 1;
    g.walkT = 0;
    g.hp = 100;
    g.maxHp = 100;
    g.invulnUntil = 0;
    g.xp = 0;
    g.xpNeed = 18;
    g.level = 1;
    g.kills = 0;
    g.elapsed = 0;
    g.shake = 0;
    g.nextEnemyId = 1;
    g.nextSpawnAt = 0.25;
    g.nextBossAt = 45;
    g.skills = { firebolt: 1 };
    g.cd = { firebolt: 0.2, lightning: 1.5, frost: 1.2, nova: 2.0 };
    g.swordAngle = 0;
    g.swordHitMap.clear();
    g.enemies = [];
    g.bullets = [];
    g.gems = [];
    g.particles = [];
    g.arcs = [];
    g.novas = [];
    g.floats = [];
    g.joy.active = false;
    gameSfx.powerup();
    syncHudNow([]);
  }, [syncHudNow]);

  const chooseSkill = useCallback((id: SkillId) => {
    const g = gRef.current;
    if (g.phase !== 'levelup') return;
    const nextLv = Math.min(SKILLS[id].maxLv, (g.skills[id] ?? 0) + 1);
    g.skills[id] = nextLv;
    if (id === 'armor') {
      g.maxHp += 28;
      g.hp = Math.min(g.maxHp, g.hp + 40);
    }
    g.phase = 'playing';
    gameSfx.powerup();
    syncHudNow([]);
  }, [syncHudNow]);

  const continueEndless = useCallback(() => {
    const g = gRef.current;
    g.endless = true;
    g.hp = Math.min(g.maxHp, g.hp + 50);
    g.phase = 'playing';
    gameSfx.powerup();
    syncHudNow([]);
  }, [syncHudNow]);

  // 键盘事件
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        if (gRef.current.phase === 'playing') e.preventDefault();
        gRef.current.keys.add(k);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      gRef.current.keys.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  // 主循环
  useEffect(() => {
    let raf = 0;
    let lastTs = performance.now();

    const spawnParticles = (x: number, y: number, color: string, n: number) => {
      const g = gRef.current;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = 30 + Math.random() * 110;
        g.particles.push({
          x, y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          r: 2 + Math.random() * 2.5,
          color,
          life: 0.32 + Math.random() * 0.22,
          maxLife: 0.54,
        });
      }
      if (g.particles.length > 220) g.particles.splice(0, g.particles.length - 220);
    };

    const damageEnemy = (e: Enemy, dmg: number, color: string) => {
      const g = gRef.current;
      e.hp -= dmg;
      e.flashUntil = g.elapsed + 0.1;
      g.floats.push({
        x: e.x + (Math.random() - 0.5) * 14,
        y: e.y - e.r,
        text: String(Math.round(dmg)),
        color,
        life: 0.48,
      });
      if (g.floats.length > 40) g.floats.shift();
      if (e.hp <= 0) {
        g.kills++;
        spawnParticles(e.x, e.y, e.kind === 'boss' ? '#FBBF24' : color, e.kind === 'boss' ? 22 : 7);
        if (e.kind === 'boss') {
          g.gems.push({ x: e.x - 14, y: e.y, val: 25, kind: 'magnet' });
          g.gems.push({ x: e.x + 14, y: e.y, val: 35, kind: 'heal' });
          g.gems.push({ x: e.x, y: e.y - 12, val: e.xp, kind: 'bigxp' });
          g.shake = Math.max(g.shake, 9);
          gameSfx.blast();
        } else {
          const roll = Math.random();
          if (roll < 0.03) g.gems.push({ x: e.x, y: e.y, val: 25, kind: 'heal' });
          else if (roll < 0.042) g.gems.push({ x: e.x, y: e.y, val: 0, kind: 'magnet' });
          else g.gems.push({ x: e.x, y: e.y, val: e.xp, kind: e.xp >= 8 ? 'bigxp' : 'xp' });
        }
      }
    };

    const spawnEnemy = (forceBoss = false) => {
      const g = gRef.current;
      const angle = Math.random() * Math.PI * 2;
      const dist = Math.hypot(W * 0.55, H * 0.55) + 28;
      const x = g.px + Math.cos(angle) * dist;
      const y = g.py + Math.sin(angle) * dist;
      const scale = 1 + g.elapsed / 70;

      if (forceBoss) {
        const hp = Math.round(420 * scale);
        g.enemies.push({
          id: g.nextEnemyId++, x, y, r: 24, hp, maxHp: hp,
          speed: 58 + Math.min(28, g.elapsed * 0.12), dmg: 22,
          kind: 'boss', slowUntil: 0, flashUntil: 0, xp: 45,
        });
        gameSfx.checkAlert();
        return;
      }

      const r = Math.random();
      let kind: Enemy['kind'] = 'imp';
      if (g.elapsed > 35 && r < 0.25) kind = 'brute';
      else if (g.elapsed > 15 && r < 0.55) kind = 'wolf';

      const base =
        kind === 'brute'
          ? { rad: 15, hp: 56 * scale, spd: 46, dmg: 16, xp: 10 }
          : kind === 'wolf'
            ? { rad: 11, hp: 22 * scale, spd: 92, dmg: 10, xp: 5 }
            : { rad: 12, hp: 28 * scale, spd: 64, dmg: 8, xp: 4 };

      g.enemies.push({
        id: g.nextEnemyId++, x, y, r: base.rad, hp: base.hp, maxHp: base.hp,
        speed: base.spd, dmg: base.dmg, kind, slowUntil: 0, flashUntil: 0, xp: base.xp,
      });
    };

    const update = (dt: number) => {
      const g = gRef.current;
      if (g.phase !== 'playing') return;

      g.elapsed += dt;
      if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 28);

      // 3 分钟通关触发（非无尽）
      if (!g.endless && g.elapsed >= WIN_TIME) {
        g.phase = 'victory';
        setBest(saveBest(g.kills, g.elapsed));
        gameSfx.win();
        syncHudNow([]);
        return;
      }

      // 1. 角色移动（键盘 + 虚拟摇杆）
      let mx = 0, my = 0;
      if (g.keys.has('w') || g.keys.has('arrowup')) my -= 1;
      if (g.keys.has('s') || g.keys.has('arrowdown')) my += 1;
      if (g.keys.has('a') || g.keys.has('arrowleft')) mx -= 1;
      if (g.keys.has('d') || g.keys.has('arrowright')) mx += 1;
      if (g.joy.active) {
        mx += g.joy.dx;
        my += g.joy.dy;
      }
      const mlen = Math.hypot(mx, my);
      const speed = 152 * (1 + (g.skills.boots ?? 0) * 0.14);
      if (mlen > 0.05) {
        const nx = mx / Math.max(1, mlen);
        const ny = my / Math.max(1, mlen);
        g.px += nx * speed * dt;
        g.py += ny * speed * dt;
        if (Math.abs(nx) > 0.1) g.faceX = nx > 0 ? 1 : -1;
        g.walkT += dt * 11;
      }

      // 2. 刷怪与 Boss
      if (g.elapsed >= g.nextBossAt) {
        g.nextBossAt += 45;
        spawnEnemy(true);
      }
      if (g.elapsed >= g.nextSpawnAt && g.enemies.length < 75) {
        const batch = g.elapsed > 90 ? 3 : g.elapsed > 35 ? 2 : 1;
        for (let i = 0; i < batch; i++) spawnEnemy(false);
        const interval = Math.max(0.28, 1.05 - g.elapsed * 0.0042);
        g.nextSpawnAt = g.elapsed + interval;
      }

      // 冷却倍率
      const cdMul = Math.pow(0.88, g.skills.haste ?? 0);

      // 3. 武学触发
      // 3a. 流火符（追踪最近敌人）
      const fireLv = g.skills.firebolt ?? 0;
      if (fireLv > 0) {
        g.cd.firebolt -= dt;
        if (g.cd.firebolt <= 0 && g.enemies.length > 0) {
          g.cd.firebolt = Math.max(0.26, (0.78 - fireLv * 0.06) * cdMul);
          const sorted = g.enemies
            .map((e) => ({ e, d: Math.hypot(e.x - g.px, e.y - g.py) }))
            .filter((x) => x.d < 380)
            .sort((a, b) => a.d - b.d);
          const count = Math.min(fireLv, Math.max(1, sorted.length));
          if (sorted.length > 0) {
            for (let i = 0; i < count; i++) {
              const target = sorted[i % sorted.length].e;
              const ang = Math.atan2(target.y - g.py, target.x - g.px) + (i > 0 ? (Math.random() - 0.5) * 0.18 : 0);
              const spd = 340;
              g.bullets.push({
                x: g.px, y: g.py,
                vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
                r: 5.5, dmg: 18 + fireLv * 8, pierce: fireLv >= 4 ? 2 : 1,
                kind: 'fire', life: 1.5, hitIds: new Set(),
              });
            }
            gameSfx.shoot('bottle');
          }
        }
      }

      // 3b. 寒霜锥（扇形散射 + 减速）
      const frostLv = g.skills.frost ?? 0;
      if (frostLv > 0) {
        g.cd.frost -= dt;
        if (g.cd.frost <= 0 && g.enemies.length > 0) {
          g.cd.frost = Math.max(0.55, (1.45 - frostLv * 0.1) * cdMul);
          let nearest = g.enemies[0];
          let minD = Infinity;
          for (const e of g.enemies) {
            const d = Math.hypot(e.x - g.px, e.y - g.py);
            if (d < minD) { minD = d; nearest = e; }
          }
          if (minD < 360) {
            const baseAng = Math.atan2(nearest.y - g.py, nearest.x - g.px);
            const shots = 1 + frostLv * 2;
            const spread = 0.22;
            for (let i = 0; i < shots; i++) {
              const a = baseAng + (i - (shots - 1) / 2) * spread;
              g.bullets.push({
                x: g.px, y: g.py,
                vx: Math.cos(a) * 290, vy: Math.sin(a) * 290,
                r: 5, dmg: 14 + frostLv * 5, pierce: 2 + Math.floor(frostLv / 2),
                kind: 'frost', life: 1.2, hitIds: new Set(),
              });
            }
            gameSfx.shoot('ice');
          }
        }
      }

      // 3c. 引雷诀（连环闪电）
      const lightLv = g.skills.lightning ?? 0;
      if (lightLv > 0) {
        g.cd.lightning -= dt;
        if (g.cd.lightning <= 0 && g.enemies.length > 0) {
          g.cd.lightning = Math.max(0.65, (1.85 - lightLv * 0.14) * cdMul);
          const inRange = g.enemies.filter((e) => Math.hypot(e.x - g.px, e.y - g.py) < 300);
          if (inRange.length > 0) {
            const jumps = 2 + lightLv;
            const pts: [number, number][] = [[g.px, g.py]];
            const used = new Set<number>();
            let cx = g.px, cy = g.py;
            for (let j = 0; j < jumps; j++) {
              let bestE: Enemy | null = null;
              let bestD = 220;
              for (const e of inRange) {
                if (used.has(e.id) || e.hp <= 0) continue;
                const d = Math.hypot(e.x - cx, e.y - cy);
                if (d < bestD) { bestD = d; bestE = e; }
              }
              if (!bestE) break;
              used.add(bestE.id);
              pts.push([bestE.x, bestE.y]);
              damageEnemy(bestE, 24 + lightLv * 11, '#FDE047');
              cx = bestE.x; cy = bestE.y;
            }
            if (pts.length > 1) {
              g.arcs.push({ pts, life: 0.22 });
              gameSfx.shoot('sunflower');
            }
          }
        }
      }

      // 3d. 赤焰环（周期清场冲击波）
      const novaLv = g.skills.nova ?? 0;
      if (novaLv > 0) {
        g.cd.nova -= dt;
        if (g.cd.nova <= 0) {
          g.cd.nova = Math.max(1.3, (3.1 - novaLv * 0.25) * cdMul);
          const maxR = 95 + novaLv * 24;
          g.novas.push({ x: g.px, y: g.py, r: 16, maxR, life: 0.36 });
          for (const e of g.enemies) {
            const d = Math.hypot(e.x - g.px, e.y - g.py);
            if (d <= maxR + e.r) {
              damageEnemy(e, 26 + novaLv * 12, '#FB7185');
              if (e.kind !== 'boss' && d > 1) {
                e.x += ((e.x - g.px) / d) * 32;
                e.y += ((e.y - g.py) / d) * 32;
              }
            }
          }
          gameSfx.blast();
        }
      }

      // 3e. 御剑阵（环绕青冥飞剑）
      const swordLv = g.skills.swords ?? 0;
      if (swordLv > 0) {
        const count = 1 + swordLv;
        const orbitR = 64 + swordLv * 6;
        g.swordAngle += dt * (2.6 + swordLv * 0.35);
        for (let i = 0; i < count; i++) {
          const a = g.swordAngle + (i * Math.PI * 2) / count;
          const sx = g.px + Math.cos(a) * orbitR;
          const sy = g.py + Math.sin(a) * orbitR;
          for (const e of g.enemies) {
            if (e.hp <= 0) continue;
            const lastHit = g.swordHitMap.get(e.id) ?? -1;
            if (g.elapsed - lastHit < 0.28) continue;
            if (Math.hypot(e.x - sx, e.y - sy) < e.r + 14) {
              g.swordHitMap.set(e.id, g.elapsed);
              damageEnemy(e, 16 + swordLv * 7, '#34D399');
              gameSfx.shoot('fan');
            }
          }
        }
      }

      // 4. 更新弹幕
      for (let i = g.bullets.length - 1; i >= 0; i--) {
        const b = g.bullets[i];
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.life -= dt;
        let dead = b.life <= 0;
        if (!dead) {
          for (const e of g.enemies) {
            if (e.hp <= 0 || b.hitIds.has(e.id)) continue;
            if (Math.hypot(e.x - b.x, e.y - b.y) <= e.r + b.r) {
              b.hitIds.add(e.id);
              damageEnemy(e, b.dmg, b.kind === 'frost' ? '#38BDF8' : '#FB923C');
              if (b.kind === 'frost') e.slowUntil = g.elapsed + 2.2;
              b.pierce--;
              if (b.pierce <= 0) { dead = true; break; }
            }
          }
        }
        if (dead) g.bullets.splice(i, 1);
      }

      // 5. 更新敌人移动 & 碰撞伤害
      for (let i = g.enemies.length - 1; i >= 0; i--) {
        const e = g.enemies[i];
        if (e.hp <= 0) {
          g.enemies.splice(i, 1);
          continue;
        }
        const dx = g.px - e.x;
        const dy = g.py - e.y;
        const d = Math.hypot(dx, dy) || 1;
        const slow = g.elapsed < e.slowUntil ? 0.55 : 1;
        e.x += (dx / d) * e.speed * slow * dt;
        e.y += (dy / d) * e.speed * slow * dt;

        if (d < e.r + 13 && g.elapsed >= g.invulnUntil) {
          g.hp -= e.dmg;
          g.invulnUntil = g.elapsed + 0.55;
          g.shake = 7;
          spawnParticles(g.px, g.py, '#EF4444', 10);
          gameSfx.bounce();
          if (g.hp <= 0) {
            g.hp = 0;
            g.phase = 'gameover';
            setBest(saveBest(g.kills, g.elapsed));
            gameSfx.lose();
            syncHudNow([]);
            return;
          }
        }
      }

      // 6. 晶石磁吸与拾取
      const magnetR = 72 * (1 + (g.skills.magnet ?? 0) * 0.38);
      for (let i = g.gems.length - 1; i >= 0; i--) {
        const gem = g.gems[i];
        const dx = g.px - gem.x;
        const dy = g.py - gem.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < magnetR) {
          const pull = 280 + (1 - d / magnetR) * 260;
          gem.x += (dx / d) * pull * dt;
          gem.y += (dy / d) * pull * dt;
        }
        if (d < 18) {
          g.gems.splice(i, 1);
          if (gem.kind === 'heal') {
            g.hp = Math.min(g.maxHp, g.hp + gem.val);
            g.floats.push({ x: g.px, y: g.py - 18, text: `+${gem.val} 生命`, color: '#4ADE80', life: 0.7 });
            gameSfx.powerup();
          } else if (gem.kind === 'magnet') {
            // 全图吸取所有经验石
            for (const other of g.gems) {
              if (other.kind === 'xp' || other.kind === 'bigxp') {
                other.x = g.px + (other.x - g.px) * 0.12;
                other.y = g.py + (other.y - g.py) * 0.12;
              }
            }
            g.floats.push({ x: g.px, y: g.py - 20, text: '全图聚灵！', color: '#C084FC', life: 0.8 });
            gameSfx.powerup();
          } else {
            g.xp += gem.val;
            gameSfx.coin();
            if (g.xp >= g.xpNeed) {
              g.xp -= g.xpNeed;
              g.level++;
              g.xpNeed = Math.round(18 + g.level * 12 + g.level * g.level * 1.4);
              const picks = rollChoices(g.skills);
              g.phase = 'levelup';
              gameSfx.win();
              syncHudNow(picks);
              return;
            }
          }
        }
      }

      // 7. 特效衰减
      for (let i = g.particles.length - 1; i >= 0; i--) {
        const p = g.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
        p.life -= dt;
        if (p.life <= 0) g.particles.splice(i, 1);
      }
      for (let i = g.arcs.length - 1; i >= 0; i--) {
        g.arcs[i].life -= dt;
        if (g.arcs[i].life <= 0) g.arcs.splice(i, 1);
      }
      for (let i = g.novas.length - 1; i >= 0; i--) {
        const n = g.novas[i];
        n.life -= dt;
        n.r = n.maxR * (1 - n.life / 0.36);
        if (n.life <= 0) g.novas.splice(i, 1);
      }
      for (let i = g.floats.length - 1; i >= 0; i--) {
        g.floats[i].y -= 28 * dt;
        g.floats[i].life -= dt;
        if (g.floats[i].life <= 0) g.floats.splice(i, 1);
      }

      if (g.elapsed - g.lastHudSync >= 0.14) {
        g.lastHudSync = g.elapsed;
        syncHudNow();
      }
    };

    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const g = gRef.current;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
        canvas.width = W * dpr;
        canvas.height = H * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 暗夜石板底色
      ctx.fillStyle = '#141118';
      ctx.fillRect(0, 0, W, H);

      const sx = g.shake > 0 ? (Math.random() - 0.5) * g.shake : 0;
      const sy = g.shake > 0 ? (Math.random() - 0.5) * g.shake : 0;
      const camX = g.px - W / 2 + sx;
      const camY = g.py - H / 2 + sy;

      // 无限古院石砖网格
      const tile = 48;
      const startX = Math.floor(camX / tile) * tile;
      const startY = Math.floor(camY / tile) * tile;
      ctx.strokeStyle = 'rgba(214, 180, 128, 0.065)';
      ctx.lineWidth = 1;
      for (let x = startX; x < camX + W + tile; x += tile) {
        ctx.beginPath();
        ctx.moveTo(x - camX, 0);
        ctx.lineTo(x - camX, H);
        ctx.stroke();
      }
      for (let y = startY; y < camY + H + tile; y += tile) {
        ctx.beginPath();
        ctx.moveTo(0, y - camY);
        ctx.lineTo(W, y - camY);
        ctx.stroke();
      }

      // 主角暖色灯笼光晕
      const lantern = ctx.createRadialGradient(W / 2, H / 2, 16, W / 2, H / 2, 230);
      lantern.addColorStop(0, 'rgba(255, 168, 68, 0.16)');
      lantern.addColorStop(0.55, 'rgba(220, 90, 40, 0.05)');
      lantern.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lantern;
      ctx.fillRect(0, 0, W, H);

      ctx.save();
      ctx.translate(-camX, -camY);

      // 赤焰冲击波
      for (const n of g.novas) {
        ctx.strokeStyle = `rgba(249, 115, 22, ${Math.max(0, n.life / 0.36)})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 晶石与补给
      for (const gem of g.gems) {
        if (Math.abs(gem.x - g.px) > W * 0.65 || Math.abs(gem.y - g.py) > H * 0.65) continue;
        ctx.save();
        ctx.translate(gem.x, gem.y);
        if (gem.kind === 'heal') {
          ctx.fillStyle = '#22C55E';
          ctx.beginPath(); ctx.arc(0, 0, 6.5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(-3.5, -1.2, 7, 2.4);
          ctx.fillRect(-1.2, -3.5, 2.4, 7);
        } else if (gem.kind === 'magnet') {
          ctx.fillStyle = '#A855F7';
          ctx.beginPath(); ctx.arc(0, 0, 7, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#F3E8FF';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(0, 0, 3.5, 0, Math.PI); ctx.stroke();
        } else {
          ctx.fillStyle = gem.kind === 'bigxp' ? '#FBBF24' : '#38BDF8';
          const sz = gem.kind === 'bigxp' ? 5.5 : 4;
          ctx.beginPath();
          ctx.moveTo(0, -sz);
          ctx.lineTo(sz * 0.78, 0);
          ctx.lineTo(0, sz);
          ctx.lineTo(-sz * 0.78, 0);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // 敌群
      for (const e of g.enemies) {
        if (Math.abs(e.x - g.px) > W * 0.68 || Math.abs(e.y - g.py) > H * 0.68) continue;
        const hit = g.elapsed < e.flashUntil;
        const slowed = g.elapsed < e.slowUntil;
        ctx.save();
        ctx.translate(e.x, e.y);

        // 脚底阴影
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        ctx.beginPath();
        ctx.ellipse(0, e.r * 0.78, e.r * 0.82, e.r * 0.34, 0, 0, Math.PI * 2);
        ctx.fill();

        const bodyColor = hit
          ? '#FFFFFF'
          : slowed
            ? '#60A5FA'
            : e.kind === 'boss'
              ? '#DC2626'
              : e.kind === 'brute'
                ? '#7C3AED'
                : e.kind === 'wolf'
                  ? '#D97706'
                  : '#64748B';

        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.arc(0, 0, e.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = e.kind === 'boss' ? '#FDE047' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = e.kind === 'boss' ? 2.5 : 1.2;
        ctx.stroke();

        // 凶眼
        ctx.fillStyle = e.kind === 'boss' ? '#FEF08A' : '#1E1B24';
        ctx.beginPath();
        ctx.arc(-e.r * 0.3, -e.r * 0.14, Math.max(1.8, e.r * 0.16), 0, Math.PI * 2);
        ctx.arc(e.r * 0.3, -e.r * 0.14, Math.max(1.8, e.r * 0.16), 0, Math.PI * 2);
        ctx.fill();

        // 精英/重甲血条
        if (e.hp < e.maxHp && e.kind !== 'boss') {
          const bw = e.r * 2;
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(-bw / 2, -e.r - 7, bw, 3);
          ctx.fillStyle = '#EF4444';
          ctx.fillRect(-bw / 2, -e.r - 7, bw * (e.hp / e.maxHp), 3);
        }
        ctx.restore();
      }

      // 弹幕
      for (const b of g.bullets) {
        ctx.save();
        ctx.translate(b.x, b.y);
        if (b.kind === 'fire') {
          const gr = ctx.createRadialGradient(0, 0, 1, 0, 0, b.r * 1.8);
          gr.addColorStop(0, '#FEF08A');
          gr.addColorStop(0.5, '#F97316');
          gr.addColorStop(1, 'rgba(239,68,68,0)');
          ctx.fillStyle = gr;
          ctx.beginPath(); ctx.arc(0, 0, b.r * 1.8, 0, Math.PI * 2); ctx.fill();
        } else {
          const ang = Math.atan2(b.vy, b.vx);
          ctx.rotate(ang);
          ctx.fillStyle = '#7DD3FC';
          ctx.beginPath();
          ctx.moveTo(8, 0);
          ctx.lineTo(-6, -4);
          ctx.lineTo(-3, 0);
          ctx.lineTo(-6, 4);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // 环绕青冥飞剑
      const swordLv = g.skills.swords ?? 0;
      if (swordLv > 0) {
        const count = 1 + swordLv;
        const orbitR = 64 + swordLv * 6;
        for (let i = 0; i < count; i++) {
          const a = g.swordAngle + (i * Math.PI * 2) / count;
          const sx2 = g.px + Math.cos(a) * orbitR;
          const sy2 = g.py + Math.sin(a) * orbitR;
          ctx.save();
          ctx.translate(sx2, sy2);
          ctx.rotate(a + Math.PI / 2);
          ctx.fillStyle = '#34D399';
          ctx.beginPath();
          ctx.moveTo(0, -13);
          ctx.lineTo(4.5, 4);
          ctx.lineTo(0, 8);
          ctx.lineTo(-4.5, 4);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#ECFDF5';
          ctx.fillRect(-1, -10, 2, 13);
          ctx.restore();
        }
      }

      // 引雷闪电链
      for (const arc of g.arcs) {
        ctx.strokeStyle = `rgba(254, 240, 138, ${Math.min(1, arc.life * 5)})`;
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        arc.pts.forEach(([x, y], idx2) => {
          if (idx2 === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x + (Math.random() - 0.5) * 6, y + (Math.random() - 0.5) * 6);
        });
        ctx.stroke();
      }

      // 主角（提灯游侠）
      const blink = g.elapsed < g.invulnUntil && Math.floor(g.elapsed * 20) % 2 === 0;
      if (!blink) {
        const bob = Math.sin(g.walkT) * 2.2;
        ctx.save();
        ctx.translate(g.px, g.py + bob);
        // 阴影
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath(); ctx.ellipse(0, 13 - bob, 11, 4.5, 0, 0, Math.PI * 2); ctx.fill();
        // 绯红斗篷
        ctx.fillStyle = '#B91C1C';
        ctx.beginPath();
        ctx.moveTo(-10, 11);
        ctx.quadraticCurveTo(0, -4, 10, 11);
        ctx.closePath();
        ctx.fill();
        // 头部与斗笠
        ctx.fillStyle = '#FEF3C7';
        ctx.beginPath(); ctx.arc(0, -4, 7.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#451A03';
        ctx.beginPath();
        ctx.moveTo(-14, -7);
        ctx.lineTo(0, -15);
        ctx.lineTo(14, -7);
        ctx.closePath();
        ctx.fill();
        // 手中星火灯笼
        ctx.fillStyle = '#FBBF24';
        ctx.beginPath();
        ctx.arc(g.faceX * 11, 2, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 粒子
      for (const p of g.particles) {
        ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 伤害跳字
      ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      for (const f of g.floats) {
        ctx.globalAlpha = Math.min(1, f.life * 2.2);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
      }
      ctx.globalAlpha = 1;
      ctx.restore();

      // 触屏虚拟摇杆
      if (g.joy.active) {
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(g.joy.ox, g.joy.oy, 38, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(251,191,36,0.55)';
        ctx.beginPath();
        ctx.arc(g.joy.ox + g.joy.dx * 30, g.joy.oy + g.joy.dy * 30, 15, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const loop = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      update(dt);
      render();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [rollChoices, syncHudNow]);

  // 触屏虚拟摇杆事件
  const pointerCoords = (clientX: number, clientY: number): [number, number] => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return [
      ((clientX - rect.left) / (rect.width || W)) * W,
      ((clientY - rect.top) / (rect.height || H)) * H,
    ];
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (gRef.current.phase !== 'playing') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [x, y] = pointerCoords(e.clientX, e.clientY);
    gRef.current.joy = { active: true, id: e.pointerId, ox: x, oy: y, dx: 0, dy: 0 };
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const joy = gRef.current.joy;
    if (!joy.active || joy.id !== e.pointerId) return;
    const [x, y] = pointerCoords(e.clientX, e.clientY);
    const dx = x - joy.ox;
    const dy = y - joy.oy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, 36);
    joy.dx = dist > 2 ? (dx / dist) * (clamped / 36) : 0;
    joy.dy = dist > 2 ? (dy / dist) * (clamped / 36) : 0;
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (gRef.current.joy.id === e.pointerId) {
      gRef.current.joy.active = false;
      gRef.current.joy.dx = 0;
      gRef.current.joy.dy = 0;
    }
  };

  const activeSkills = (Object.entries(hud.skills) as [SkillId, number][]).filter(([, lv]) => lv > 0);

  return (
    <div className="w-full max-w-[680px] mx-auto select-none">
      {/* 顶部状态仪表栏 */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-card px-3 py-2 text-xs">
        <div className="flex items-center gap-3">
          <span className="font-mono font-bold text-[#F59E0B]">⏱ {fmtClock(hud.elapsed)}{!hud.endless && ' / 03:00'}</span>
          <span className="font-mono text-content">Lv.{hud.level}</span>
          <span className="font-mono text-muted">击杀 {hud.kills}</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-faint">
          <span>最高 {best.bestKills} 杀 · {fmtClock(best.bestSec)}</span>
          {hud.phase === 'playing' && (
            <button
              type="button"
              onClick={startNewRun}
              className="rounded border border-line px-2 py-0.5 text-muted hover:text-content"
            >
              重开
            </button>
          )}
        </div>
      </div>

      {/* 血量 & 经验条 */}
      <div className="mb-2 grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-line bg-card px-2.5 py-1.5">
          <div className="flex justify-between text-[10px] text-muted mb-1">
            <span>生命值</span>
            <span className="font-mono">{hud.hp} / {hud.maxHp}</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-chip overflow-hidden">
            <div className="h-full rounded-full bg-[#EF4444] transition-all" style={{ width: `${Math.max(0, (hud.hp / hud.maxHp) * 100)}%` }} />
          </div>
        </div>
        <div className="rounded-lg border border-line bg-card px-2.5 py-1.5">
          <div className="flex justify-between text-[10px] text-muted mb-1">
            <span>灵力经验</span>
            <span className="font-mono">{hud.xp} / {hud.xpNeed}</span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-chip overflow-hidden">
            <div className="h-full rounded-full bg-[#38BDF8] transition-all" style={{ width: `${Math.min(100, (hud.xp / hud.xpNeed) * 100)}%` }} />
          </div>
        </div>
      </div>

      {/* Canvas 主画面 */}
      <div className="relative overflow-hidden rounded-xl border border-[#78350F]/60 bg-[#141118] shadow-xl">
        {/* Boss 血条 */}
        {hud.bossMaxHp > 0 && hud.phase === 'playing' && (
          <div className="absolute left-4 right-4 top-2.5 z-10 pointer-events-none">
            <div className="flex items-center justify-between text-[11px] font-bold text-[#FDE047] drop-shadow mb-0.5">
              <span>🔥 赤焰统领降临</span>
              <span className="font-mono">{hud.bossHp} / {hud.bossMaxHp}</span>
            </div>
            <div className="h-2 w-full rounded-full bg-black/70 border border-[#FDE047]/40 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-[#DC2626] to-[#F59E0B]" style={{ width: `${(hud.bossHp / hud.bossMaxHp) * 100}%` }} />
            </div>
          </div>
        )}

        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className="block w-full aspect-[640/420] touch-none cursor-crosshair"
        />

        {/* 开局封面 */}
        {hud.phase === 'ready' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/72 p-5 text-center backdrop-blur-[2px]">
            <span className="rounded-full bg-[#EA580C]/20 border border-[#EA580C]/50 px-3 py-0.5 text-[11px] font-semibold text-[#FDBA74]">
              暗夜古院 · 轻肉鸽动作生存
            </span>
            <h3 className="mt-2 text-2xl font-bold text-white tracking-wide">星火突围</h3>
            <p className="mt-2 max-w-sm text-xs leading-relaxed text-white/75">
              WASD / 方向键移动（手机任意处按住拖动摇杆）。角色自动施放武学，拾取灵石升级三选一技能，抵御潮水妖魔与赤焰统领 3 分钟！
            </p>
            <button
              type="button"
              onClick={startNewRun}
              className="mt-4 rounded-full bg-gradient-to-r from-[#F97316] to-[#DC2626] px-7 py-2.5 text-sm font-bold text-white shadow-lg transition-transform hover:scale-105"
            >
              ▶ 提灯入阵
            </button>
          </div>
        )}

        {/* 升级 3 选 1 肉鸽技能卡 */}
        {hud.phase === 'levelup' && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/78 p-4 backdrop-blur-xs">
            <p className="text-sm font-bold text-[#FDE047] mb-3">✨ 境界突破 Lv.{hud.level} · 选择一项新能力</p>
            <div className="grid w-full max-w-lg grid-cols-1 sm:grid-cols-3 gap-2.5">
              {hud.choices.map((id) => {
                const meta = SKILLS[id];
                const nextLv = (hud.skills[id] ?? 0) + 1;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => chooseSkill(id)}
                    className="flex flex-col items-start rounded-xl border border-white/15 bg-[#1F1A24]/95 p-3 text-left transition-all hover:-translate-y-0.5 hover:border-[#F59E0B]"
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="text-sm font-bold" style={{ color: meta.color }}>{meta.name}</span>
                      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/80">
                        {nextLv === 1 ? '新习得' : `Lv.${nextLv}`}
                      </span>
                    </div>
                    <span className="mt-1 text-[10px] text-white/45">{meta.kind === 'weapon' ? '主动武学' : '被动法宝'}</span>
                    <p className="mt-2 text-[11px] leading-relaxed text-white/80">{meta.desc(nextLv)}</p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 通关 / 战败 */}
        {(hud.phase === 'victory' || hud.phase === 'gameover') && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 p-5 text-center backdrop-blur-xs">
            <h3 className={`text-2xl font-bold ${hud.phase === 'victory' ? 'text-[#FDE047]' : 'text-[#F87171]'}`}>
              {hud.phase === 'victory' ? '🏆 星火破晓 · 突围成功！' : '💥 孤灯燃尽'}
            </h3>
            <p className="mt-2 text-xs text-white/80">
              存活 {fmtClock(hud.elapsed)} · 击杀 {hud.kills} 只妖魔 · 达到 Lv.{hud.level}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              {hud.phase === 'victory' && (
                <button
                  type="button"
                  onClick={continueEndless}
                  className="rounded-full bg-[#D97706] px-5 py-2 text-xs font-bold text-white hover:bg-[#B45309]"
                >
                  继续无尽挑战
                </button>
              )}
              <button
                type="button"
                onClick={startNewRun}
                className="rounded-full bg-gradient-to-r from-[#F97316] to-[#DC2626] px-6 py-2 text-xs font-bold text-white"
              >
                ⟳ 再战一局
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 已习得武学栏 */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {activeSkills.map(([id, lv]) => (
            <span
              key={id}
              className="rounded-md border border-line bg-card px-2 py-0.5 font-medium"
              style={{ color: SKILLS[id].color }}
            >
              {SKILLS[id].name} Lv.{lv}
            </span>
          ))}
        </div>
        <span className="text-faint">WASD / 方向键 或 屏幕拖拽走位</span>
      </div>
    </div>
  );
}
