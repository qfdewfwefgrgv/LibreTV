'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { gameSfx } from '@/lib/game-sfx';

/**
 * 保卫萝卜 Pro：
 * - 3 套主题地图（翠绿草地 / 黄金沙漠 / 凛冬雪原），各自独立路径与波次
 * - 灵魂玩法：可点击集火拆除的地图障碍物（树桩 / 巨石 / 钱袋 / 宝箱），打爆爆金币或掉落隐藏炮塔
 * - 5 种矢量手绘炮塔：瓶子炮 / 太阳花(360°光环) / 冰冻星(范围减速) / 风扇(穿透回旋镖) / 追踪导弹
 * - 1x / 2x 变速、暂停布阵、射程预览、升级/出售、萝卜血量表情与 Web Audio 合成音效
 */

const COLS = 12;
const ROWS = 8;
const CELL = 56;
const W = COLS * CELL; // 672
const H = ROWS * CELL; // 448
const MAX_LV = 3;

type TowerKind = 'bottle' | 'sunflower' | 'ice' | 'fan' | 'missile';

interface TowerDef {
  kind: TowerKind;
  name: string;
  short: string;
  cost: number;
  color: string;
  accent: string;
  dmg: number;
  range: number;
  cd: number;
  desc: string;
}

const TOWER_DEFS: Record<TowerKind, TowerDef> = {
  bottle: { kind: 'bottle', name: '瓶子炮', short: '瓶子', cost: 100, color: '#22c55e', accent: '#bbf7d0', dmg: 18, range: 132, cd: 0.42, desc: '单体高频' },
  sunflower: { kind: 'sunflower', name: '太阳花', short: '太阳', cost: 160, color: '#f59e0b', accent: '#fef08a', dmg: 26, range: 112, cd: 1.05, desc: '周围光环' },
  ice: { kind: 'ice', name: '冰冻星', short: '冰星', cost: 150, color: '#38bdf8', accent: '#e0f2fe', dmg: 14, range: 138, cd: 0.95, desc: '范围减速' },
  fan: { kind: 'fan', name: '风扇塔', short: '风扇', cost: 180, color: '#06b6d4', accent: '#cffafe', dmg: 22, range: 155, cd: 0.85, desc: '穿透直线' },
  missile: { kind: 'missile', name: '追踪导弹', short: '导弹', cost: 240, color: '#ef4444', accent: '#fecaca', dmg: 52, range: 220, cd: 1.45, desc: '超远高伤' },
};
const TOWER_ORDER: TowerKind[] = ['bottle', 'sunflower', 'ice', 'fan', 'missile'];

interface MapTheme {
  id: string;
  name: string;
  waves: number;
  startGold: number;
  bgA: string;
  bgB: string;
  roadOuter: string;
  roadInner: string;
  waypoints: [number, number][];
  props: { c: number; r: number; kind: 'bush' | 'rock' | 'bag' | 'chest'; hp: number; gold: number; hiddenTower?: TowerKind }[];
}

const MAPS: MapTheme[] = [
  {
    id: 'meadow',
    name: '翠绿草地',
    waves: 12,
    startGold: 280,
    bgA: '#5da64e',
    bgB: '#539945',
    roadOuter: '#d9be8c',
    roadInner: '#ecd7ac',
    waypoints: [[0, 1], [3, 1], [3, 5], [7, 5], [7, 2], [10, 2], [10, 6]],
    props: [
      { c: 1, r: 3, kind: 'bush', hp: 90, gold: 65 },
      { c: 2, r: 4, kind: 'bag', hp: 140, gold: 120 },
      { c: 5, r: 2, kind: 'chest', hp: 220, gold: 150, hiddenTower: 'sunflower' },
      { c: 5, r: 3, kind: 'bush', hp: 95, gold: 70 },
      { c: 8, r: 4, kind: 'rock', hp: 180, gold: 110 },
      { c: 8, r: 6, kind: 'chest', hp: 240, gold: 160, hiddenTower: 'ice' },
      { c: 1, r: 6, kind: 'rock', hp: 160, gold: 100 },
      { c: 9, r: 0, kind: 'bag', hp: 150, gold: 130 },
    ],
  },
  {
    id: 'desert',
    name: '黄金沙漠',
    waves: 15,
    startGold: 320,
    bgA: '#d99b4e',
    bgB: '#cf9145',
    roadOuter: '#9b6b3a',
    roadInner: '#b9864f',
    waypoints: [[0, 6], [2, 6], [2, 1], [6, 1], [6, 6], [9, 6], [9, 2], [11, 2]],
    props: [
      { c: 4, r: 3, kind: 'chest', hp: 230, gold: 160, hiddenTower: 'fan' },
      { c: 4, r: 4, kind: 'rock', hp: 170, gold: 110 },
      { c: 0, r: 2, kind: 'bag', hp: 140, gold: 125 },
      { c: 7, r: 3, kind: 'chest', hp: 260, gold: 180, hiddenTower: 'missile' },
      { c: 7, r: 4, kind: 'bush', hp: 110, gold: 80 },
      { c: 10, r: 5, kind: 'bag', hp: 160, gold: 140 },
      { c: 3, r: 6, kind: 'rock', hp: 180, gold: 115 },
      { c: 8, r: 0, kind: 'bush', hp: 100, gold: 75 },
    ],
  },
  {
    id: 'snow',
    name: '凛冬雪原',
    waves: 18,
    startGold: 360,
    bgA: '#6ea2c4',
    bgB: '#6497b9',
    roadOuter: '#cbd5e1',
    roadInner: '#e2e8f0',
    waypoints: [[0, 0], [10, 0], [10, 3], [2, 3], [2, 6], [10, 6]],
    props: [
      { c: 5, r: 1, kind: 'chest', hp: 250, gold: 170, hiddenTower: 'sunflower' },
      { c: 7, r: 1, kind: 'bag', hp: 160, gold: 135 },
      { c: 4, r: 4, kind: 'chest', hp: 270, gold: 185, hiddenTower: 'ice' },
      { c: 6, r: 4, kind: 'rock', hp: 190, gold: 120 },
      { c: 8, r: 4, kind: 'chest', hp: 300, gold: 210, hiddenTower: 'missile' },
      { c: 0, r: 4, kind: 'bush', hp: 115, gold: 85 },
      { c: 11, r: 5, kind: 'bag', hp: 170, gold: 145 },
      { c: 1, r: 1, kind: 'rock', hp: 170, gold: 115 },
    ],
  },
];

interface Tower {
  id: number;
  c: number;
  r: number;
  kind: TowerKind;
  level: number;
  cd: number;
  angle: number;
  recoil: number;
  spent: number;
}

interface PropObj {
  id: number;
  c: number;
  r: number;
  kind: 'bush' | 'rock' | 'bag' | 'chest';
  hp: number;
  maxHp: number;
  gold: number;
  hiddenTower?: TowerKind;
}

interface Monster {
  id: number;
  kind: 'slime' | 'fast' | 'armor' | 'boss';
  dist: number;
  hp: number;
  maxHp: number;
  speed: number;
  reward: number;
  slowTimer: number;
  hitFlash: number;
  radius: number;
  color: string;
}

interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: TowerKind;
  dmg: number;
  targetMonsterId?: number;
  targetPropId?: number;
  pierceLeft: number;
  hitIds: Set<number>;
  life: number;
}

interface RingFx {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  life: number;
  maxLife: number;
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
}

function buildPathData(waypoints: [number, number][]) {
  const pts = waypoints.map(([c, r]) => ({ x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 }));
  const segs: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    segs.push(Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y));
  }
  const totalLen = segs.reduce((a, b) => a + b, 0);
  const pathCells = new Set<string>();
  for (let i = 0; i < waypoints.length - 1; i++) {
    let [c, r] = waypoints[i];
    const [tc, tr] = waypoints[i + 1];
    const dc = Math.sign(tc - c);
    const dr = Math.sign(tr - r);
    pathCells.add(`${c},${r}`);
    while (c !== tc || r !== tr) {
      c += dc;
      r += dr;
      pathCells.add(`${c},${r}`);
    }
  }
  const pointAt = (dist: number) => {
    let d = Math.max(0, Math.min(dist, totalLen));
    for (let i = 0; i < segs.length; i++) {
      if (d <= segs[i]) {
        const t = segs[i] === 0 ? 0 : d / segs[i];
        return {
          x: pts[i].x + (pts[i + 1].x - pts[i].x) * t,
          y: pts[i].y + (pts[i + 1].y - pts[i].y) * t,
        };
      }
      d -= segs[i];
    }
    return pts[pts.length - 1];
  };
  return { pts, totalLen, pathCells, pointAt };
}

let nextEntityId = 1;

export function CarrotGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [mapIdx, setMapIdx] = useState(0);
  const [buildKind, setBuildKind] = useState<TowerKind>('bottle');
  const [gold, setGold] = useState(MAPS[0].startGold);
  const [lives, setLives] = useState(10);
  const [wave, setWave] = useState(1);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [selectedTower, setSelectedTower] = useState<{ id: number; kind: TowerKind; level: number; upgradeCost: number; sellValue: number } | null>(null);

  const buildKindRef = useRef<TowerKind>('bottle');
  buildKindRef.current = buildKind;

  const simRef = useRef({
    mapIdx: 0,
    path: buildPathData(MAPS[0].waypoints),
    gold: MAPS[0].startGold,
    lives: 10,
    wave: 1,
    speed: 1 as 1 | 2,
    paused: false,
    status: 'playing' as 'playing' | 'won' | 'lost',
    towers: [] as Tower[],
    props: [] as PropObj[],
    monsters: [] as Monster[],
    projectiles: [] as Projectile[],
    rings: [] as RingFx[],
    particles: [] as Particle[],
    floats: [] as FloatText[],
    selectedTowerId: null as number | null,
    targetPropId: null as number | null,
    hoverCell: null as [number, number] | null,
    spawnQueue: [] as Monster['kind'][],
    spawnTimer: 1.2,
    waveBreak: 1.8,
    carrotHurt: 0,
  });

  const syncHud = useCallback(() => {
    const s = simRef.current;
    setGold(s.gold);
    setLives(s.lives);
    setWave(s.wave);
    setStatus(s.status);
    const t = s.towers.find((x) => x.id === s.selectedTowerId);
    if (t) {
      const def = TOWER_DEFS[t.kind];
      setSelectedTower({
        id: t.id,
        kind: t.kind,
        level: t.level,
        upgradeCost: Math.round(def.cost * (t.level === 1 ? 0.9 : 1.45)),
        sellValue: Math.round(t.spent * 0.75),
      });
    } else {
      setSelectedTower(null);
    }
  }, []);

  const buildWaveQueue = (w: number, totalWaves: number): Monster['kind'][] => {
    const q: Monster['kind'][] = [];
    const count = 6 + Math.floor(w * 1.4);
    for (let i = 0; i < count; i++) {
      if (w >= 4 && i % 4 === 3) q.push('armor');
      else if (w >= 2 && i % 3 === 1) q.push('fast');
      else q.push('slime');
    }
    if (w % 5 === 0 || w === totalWaves) q.push('boss');
    return q;
  };

  const resetMap = useCallback((idx: number) => {
    const m = MAPS[idx % MAPS.length];
    const s = simRef.current;
    s.mapIdx = idx % MAPS.length;
    s.path = buildPathData(m.waypoints);
    s.gold = m.startGold;
    s.lives = 10;
    s.wave = 1;
    s.paused = false;
    s.status = 'playing';
    s.towers = [];
    s.props = m.props.map((p) => ({
      id: nextEntityId++,
      c: p.c,
      r: p.r,
      kind: p.kind,
      hp: p.hp,
      maxHp: p.hp,
      gold: p.gold,
      hiddenTower: p.hiddenTower,
    }));
    s.monsters = [];
    s.projectiles = [];
    s.rings = [];
    s.particles = [];
    s.floats = [];
    s.selectedTowerId = null;
    s.targetPropId = null;
    s.spawnQueue = buildWaveQueue(1, m.waves);
    s.spawnTimer = 1.6;
    s.waveBreak = 0;
    s.carrotHurt = 0;
    setMapIdx(s.mapIdx);
    setPaused(false);
    syncHud();
  }, [syncHud]);

  useEffect(() => {
    resetMap(0);
  }, [resetMap]);

  const towerStats = (t: Tower) => {
    const def = TOWER_DEFS[t.kind];
    const dmgMul = t.level === 1 ? 1 : t.level === 2 ? 1.65 : 2.55;
    const rangeMul = t.level === 1 ? 1 : t.level === 2 ? 1.12 : 1.24;
    const cdMul = t.level === 1 ? 1 : t.level === 2 ? 0.88 : 0.76;
    return { dmg: def.dmg * dmgMul, range: def.range * rangeMul, cd: def.cd * cdMul };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const addParticles = (x: number, y: number, color: string, count = 8) => {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 1 + Math.random() * 2.8;
        simRef.current.particles.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          r: 2 + Math.random() * 2.8, color, life: 0, maxLife: 0.35 + Math.random() * 0.2,
        });
      }
    };

    const addFloat = (x: number, y: number, text: string, color = '#fde047') => {
      simRef.current.floats.push({ x, y, text, color, life: 0, maxLife: 0.9 });
    };

    const spawnMonster = (kind: Monster['kind']) => {
      const s = simRef.current;
      const scale = 1 + (s.wave - 1) * 0.28 + s.mapIdx * 0.18;
      const cfg =
        kind === 'boss'
          ? { hp: 360 * scale, speed: 34, reward: 95, radius: 20, color: '#dc2626' }
          : kind === 'armor'
            ? { hp: 120 * scale, speed: 42, reward: 30, radius: 15, color: '#6366f1' }
            : kind === 'fast'
              ? { hp: 52 * scale, speed: 82, reward: 22, radius: 12, color: '#f97316' }
              : { hp: 72 * scale, speed: 56, reward: 20, radius: 13, color: '#ec4899' };
      s.monsters.push({
        id: nextEntityId++,
        kind,
        dist: 0,
        hp: cfg.hp,
        maxHp: cfg.hp,
        speed: cfg.speed,
        reward: cfg.reward,
        slowTimer: 0,
        hitFlash: 0,
        radius: cfg.radius,
        color: cfg.color,
      });
    };

    const damageProp = (prop: PropObj, dmg: number) => {
      const s = simRef.current;
      prop.hp -= dmg;
      if (prop.hp <= 0) {
        const idx = s.props.findIndex((p) => p.id === prop.id);
        if (idx >= 0) s.props.splice(idx, 1);
        if (s.targetPropId === prop.id) s.targetPropId = null;
        const px = prop.c * CELL + CELL / 2;
        const py = prop.r * CELL + CELL / 2;
        s.gold += prop.gold;
        gameSfx.coin();
        addParticles(px, py, '#fde047', 14);
        addFloat(px, py - 10, `+${prop.gold}G`, '#fde047');
        if (prop.hiddenTower) {
          s.towers.push({
            id: nextEntityId++,
            c: prop.c,
            r: prop.r,
            kind: prop.hiddenTower,
            level: 1,
            cd: 0.2,
            angle: 0,
            recoil: 0,
            spent: TOWER_DEFS[prop.hiddenTower].cost,
          });
          gameSfx.powerup();
          addFloat(px, py - 28, `🎁 隐藏${TOWER_DEFS[prop.hiddenTower].short}！`, '#4ade80');
        }
        syncHud();
      }
    };

    const damageMonster = (m: Monster, dmg: number, slow = 0) => {
      const s = simRef.current;
      m.hp -= dmg;
      m.hitFlash = 0.12;
      if (slow > 0) m.slowTimer = Math.max(m.slowTimer, slow);
      if (m.hp <= 0) {
        const idx = s.monsters.findIndex((x) => x.id === m.id);
        if (idx >= 0) s.monsters.splice(idx, 1);
        const pos = s.path.pointAt(m.dist);
        s.gold += m.reward;
        addParticles(pos.x, pos.y, m.color, m.kind === 'boss' ? 22 : 10);
        addFloat(pos.x, pos.y - 8, `+${m.reward}`, '#fde047');
        if (m.kind === 'boss') gameSfx.blast();
        syncHud();
      }
    };

    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const rawDt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = simRef.current;
      const dt = s.paused || s.status !== 'playing' ? 0 : rawDt * s.speed;
      const mapDef = MAPS[s.mapIdx];

      if (dt > 0) {
        if (s.carrotHurt > 0) s.carrotHurt = Math.max(0, s.carrotHurt - dt);

        // 刷怪 / 波次推进
        if (s.spawnQueue.length > 0) {
          s.spawnTimer -= dt;
          if (s.spawnTimer <= 0) {
            const nextKind = s.spawnQueue.shift()!;
            spawnMonster(nextKind);
            s.spawnTimer = nextKind === 'fast' ? 0.55 : nextKind === 'boss' ? 1.4 : 0.85;
          }
        } else if (s.monsters.length === 0) {
          if (s.wave >= mapDef.waves) {
            s.status = 'won';
            gameSfx.win();
            syncHud();
          } else {
            s.waveBreak += dt;
            if (s.waveBreak >= 2.2) {
              s.wave += 1;
              s.gold += 35 + s.wave * 5;
              s.waveBreak = 0;
              s.spawnQueue = buildWaveQueue(s.wave, mapDef.waves);
              s.spawnTimer = 0.6;
              syncHud();
            }
          }
        }

        // 怪物移动
        for (let i = s.monsters.length - 1; i >= 0; i--) {
          const m = s.monsters[i];
          if (m.slowTimer > 0) m.slowTimer = Math.max(0, m.slowTimer - dt);
          if (m.hitFlash > 0) m.hitFlash = Math.max(0, m.hitFlash - dt);
          const spd = m.speed * (m.slowTimer > 0 ? 0.5 : 1);
          m.dist += spd * dt;
          if (m.dist >= s.path.totalLen) {
            s.monsters.splice(i, 1);
            s.lives = Math.max(0, s.lives - (m.kind === 'boss' ? 3 : 1));
            s.carrotHurt = 0.6;
            gameSfx.bounce();
            if (s.lives <= 0) {
              s.status = 'lost';
              gameSfx.lose();
            }
            syncHud();
          }
        }

        // 炮塔开火
        for (const t of s.towers) {
          if (t.recoil > 0) t.recoil = Math.max(0, t.recoil - dt * 5);
          t.cd -= dt;
          if (t.cd > 0) continue;
          const tx = t.c * CELL + CELL / 2;
          const ty = t.r * CELL + CELL / 2;
          const stats = towerStats(t);

          // 优先攻击玩家点选集火的障碍物（若在射程内）
          const focusProp = s.targetPropId ? s.props.find((p) => p.id === s.targetPropId) : undefined;
          let targetProp: PropObj | undefined;
          if (focusProp) {
            const px = focusProp.c * CELL + CELL / 2;
            const py = focusProp.r * CELL + CELL / 2;
            if (Math.hypot(px - tx, py - ty) <= stats.range + 16) {
              targetProp = focusProp;
            }
          }

          // 否则找射程内最靠前的怪物
          let targetMonster: Monster | undefined;
          if (!targetProp) {
            for (const m of s.monsters) {
              const pos = s.path.pointAt(m.dist);
              if (Math.hypot(pos.x - tx, pos.y - ty) <= stats.range) {
                if (!targetMonster || m.dist > targetMonster.dist) targetMonster = m;
              }
            }
          }

          // 射程内没怪时，自动打最近的障碍物赚钱
          if (!targetProp && !targetMonster && s.props.length > 0) {
            let bestDist = Infinity;
            for (const p of s.props) {
              const px = p.c * CELL + CELL / 2;
              const py = p.r * CELL + CELL / 2;
              const d = Math.hypot(px - tx, py - ty);
              if (d <= stats.range && d < bestDist) {
                bestDist = d;
                targetProp = p;
              }
            }
          }

          if (!targetMonster && !targetProp) continue;

          t.cd = stats.cd;
          t.recoil = 1;
          gameSfx.shoot(t.kind);

          // 太阳花 & 冰冻星：直接 360° 环形范围生效
          if (t.kind === 'sunflower' || t.kind === 'ice') {
            s.rings.push({
              x: tx, y: ty, r: 16, maxR: stats.range,
              color: t.kind === 'sunflower' ? '#fbbf24' : '#38bdf8',
              life: 0, maxLife: 0.3,
            });
            for (const m of [...s.monsters]) {
              const pos = s.path.pointAt(m.dist);
              if (Math.hypot(pos.x - tx, pos.y - ty) <= stats.range) {
                damageMonster(m, stats.dmg, t.kind === 'ice' ? 2.4 : 0);
              }
            }
            for (const p of [...s.props]) {
              const px = p.c * CELL + CELL / 2;
              const py = p.r * CELL + CELL / 2;
              if (Math.hypot(px - tx, py - ty) <= stats.range + 10) {
                damageProp(p, stats.dmg * 0.85);
              }
            }
          } else {
            const aim = targetMonster
              ? s.path.pointAt(targetMonster.dist)
              : { x: targetProp!.c * CELL + CELL / 2, y: targetProp!.r * CELL + CELL / 2 };
            const ang = Math.atan2(aim.y - ty, aim.x - tx);
            t.angle = ang;
            const projSpeed = t.kind === 'missile' ? 320 : t.kind === 'fan' ? 360 : 440;
            s.projectiles.push({
              x: tx + Math.cos(ang) * 16,
              y: ty + Math.sin(ang) * 16,
              vx: Math.cos(ang) * projSpeed,
              vy: Math.sin(ang) * projSpeed,
              kind: t.kind,
              dmg: stats.dmg,
              targetMonsterId: targetMonster?.id,
              targetPropId: targetProp?.id,
              pierceLeft: t.kind === 'fan' ? 4 : 1,
              hitIds: new Set<number>(),
              life: 0,
            });
          }
        }

        // 子弹更新
        for (let i = s.projectiles.length - 1; i >= 0; i--) {
          const pr = s.projectiles[i];
          pr.life += dt;
          if (pr.life > 2.2 || pr.x < -30 || pr.x > W + 30 || pr.y < -30 || pr.y > H + 30) {
            s.projectiles.splice(i, 1);
            continue;
          }

          // 追踪导弹转向追踪目标
          if (pr.kind === 'missile' && pr.targetMonsterId) {
            const tm = s.monsters.find((m) => m.id === pr.targetMonsterId);
            if (tm) {
              const pos = s.path.pointAt(tm.dist);
              const ang = Math.atan2(pos.y - pr.y, pos.x - pr.x);
              pr.vx = Math.cos(ang) * 340;
              pr.vy = Math.sin(ang) * 340;
            }
          }
          pr.x += pr.vx * dt;
          pr.y += pr.vy * dt;

          // 命中障碍物（仅针对锁定或穿透飞镖）
          if (pr.targetPropId) {
            const tp = s.props.find((p) => p.id === pr.targetPropId);
            if (tp) {
              const px = tp.c * CELL + CELL / 2;
              const py = tp.r * CELL + CELL / 2;
              if (Math.hypot(pr.x - px, pr.y - py) < 22) {
                damageProp(tp, pr.dmg);
                addParticles(pr.x, pr.y, TOWER_DEFS[pr.kind].accent, 5);
                s.projectiles.splice(i, 1);
                continue;
              }
            }
          }

          // 命中怪物
          let removed = false;
          for (const m of [...s.monsters]) {
            if (pr.hitIds.has(m.id)) continue;
            const pos = s.path.pointAt(m.dist);
            if (Math.hypot(pr.x - pos.x, pr.y - pos.y) <= m.radius + 10) {
              pr.hitIds.add(m.id);
              damageMonster(m, pr.dmg, 0);
              if (pr.kind === 'missile') {
                s.rings.push({ x: pr.x, y: pr.y, r: 8, maxR: 44, color: '#ef4444', life: 0, maxLife: 0.25 });
                for (const splash of [...s.monsters]) {
                  if (splash.id === m.id) continue;
                  const spPos = s.path.pointAt(splash.dist);
                  if (Math.hypot(spPos.x - pr.x, spPos.y - pr.y) <= 44) {
                    damageMonster(splash, pr.dmg * 0.45, 0);
                  }
                }
              }
              addParticles(pr.x, pr.y, TOWER_DEFS[pr.kind].accent, 5);
              pr.pierceLeft -= 1;
              if (pr.pierceLeft <= 0) {
                s.projectiles.splice(i, 1);
                removed = true;
                break;
              }
            }
          }
          if (removed) continue;
        }
      }

      // 视觉粒子始终更新
      for (let i = s.rings.length - 1; i >= 0; i--) {
        s.rings[i].life += rawDt;
        if (s.rings[i].life >= s.rings[i].maxLife) s.rings.splice(i, 1);
      }
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.life += rawDt;
        p.x += p.vx;
        p.y += p.vy;
        if (p.life >= p.maxLife) s.particles.splice(i, 1);
      }
      for (let i = s.floats.length - 1; i >= 0; i--) {
        const f = s.floats[i];
        f.life += rawDt;
        f.y -= 24 * rawDt;
        if (f.life >= f.maxLife) s.floats.splice(i, 1);
      }

      // —— 渲染 ——
      // 棋盘草地/沙地/雪地
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? mapDef.bgA : mapDef.bgB;
          ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
        }
      }

      // 路径
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      s.path.pts.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.strokeStyle = mapDef.roadOuter;
      ctx.lineWidth = CELL * 0.78;
      ctx.stroke();
      ctx.strokeStyle = mapDef.roadInner;
      ctx.lineWidth = CELL * 0.62;
      ctx.stroke();
      // 路心虚线引导
      ctx.setLineDash([8, 10]);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();

      // 起点怪物传送门
      const startPt = s.path.pts[0];
      ctx.save();
      ctx.fillStyle = '#1e1b4b';
      ctx.beginPath();
      ctx.arc(startPt.x, startPt.y, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();

      // 终点胡萝卜（带血量表情与晃动）
      const endPt = s.path.pts[s.path.pts.length - 1];
      ctx.save();
      const wobble = s.carrotHurt > 0 ? Math.sin(now * 0.06) * 0.25 : Math.sin(now * 0.004) * 0.06;
      ctx.translate(endPt.x, endPt.y);
      ctx.rotate(wobble);
      // 叶子
      ctx.fillStyle = '#16a34a';
      ctx.beginPath();
      ctx.ellipse(-6, -18, 5, 10, -0.4, 0, Math.PI * 2);
      ctx.ellipse(6, -18, 5, 10, 0.4, 0, Math.PI * 2);
      ctx.fill();
      // 萝卜体
      ctx.fillStyle = s.carrotHurt > 0 ? '#ef4444' : '#f97316';
      ctx.beginPath();
      ctx.moveTo(0, 20);
      ctx.quadraticCurveTo(17, -4, 10, -14);
      ctx.quadraticCurveTo(0, -18, -10, -14);
      ctx.quadraticCurveTo(-17, -4, 0, 20);
      ctx.fill();
      // 眼睛与表情
      ctx.fillStyle = '#1f2937';
      ctx.beginPath();
      ctx.arc(-5, -3, 2.2, 0, Math.PI * 2);
      ctx.arc(5, -3, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (s.lives >= 7) ctx.arc(0, 1, 4.5, 0.1 * Math.PI, 0.9 * Math.PI);
      else if (s.lives >= 4) { ctx.moveTo(-4, 4); ctx.lineTo(4, 4); }
      else ctx.arc(0, 7, 4, 1.15 * Math.PI, 1.85 * Math.PI);
      ctx.stroke();
      ctx.restore();

      // 悬停格子建造预览
      if (s.hoverCell) {
        const [hc, hr] = s.hoverCell;
        const occupied =
          s.path.pathCells.has(`${hc},${hr}`) ||
          s.towers.some((t) => t.c === hc && t.r === hr) ||
          s.props.some((p) => p.c === hc && p.r === hr);
        if (!occupied) {
          const def = TOWER_DEFS[buildKindRef.current];
          const hx = hc * CELL + CELL / 2;
          const hy = hr * CELL + CELL / 2;
          ctx.save();
          ctx.fillStyle = s.gold >= def.cost ? 'rgba(255,255,255,0.16)' : 'rgba(239,68,68,0.18)';
          ctx.strokeStyle = s.gold >= def.cost ? 'rgba(255,255,255,0.6)' : 'rgba(239,68,68,0.7)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.roundRect(hc * CELL + 4, hr * CELL + 4, CELL - 8, CELL - 8, 8);
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.arc(hx, hy, def.range, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // 可拆除障碍物
      for (const p of s.props) {
        const px = p.c * CELL + CELL / 2;
        const py = p.r * CELL + CELL / 2;
        ctx.save();
        ctx.translate(px, py);
        if (p.kind === 'chest') {
          ctx.fillStyle = '#b45309';
          ctx.beginPath();
          ctx.roundRect(-16, -12, 32, 24, 5);
          ctx.fill();
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(-16, -2, 32, 5);
          ctx.fillRect(-4, -5, 8, 10);
        } else if (p.kind === 'bag') {
          ctx.fillStyle = '#ca8a04';
          ctx.beginPath();
          ctx.arc(0, 3, 14, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fef08a';
          ctx.font = 'bold 13px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('¥', 0, 4);
        } else if (p.kind === 'rock') {
          ctx.fillStyle = '#64748b';
          ctx.beginPath();
          ctx.moveTo(-16, 12);
          ctx.lineTo(-12, -10);
          ctx.lineTo(4, -14);
          ctx.lineTo(17, -2);
          ctx.lineTo(14, 12);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#94a3b8';
          ctx.beginPath();
          ctx.moveTo(-10, -8);
          ctx.lineTo(3, -12);
          ctx.lineTo(8, -2);
          ctx.lineTo(-6, 0);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = '#15803d';
          ctx.beginPath();
          ctx.arc(-7, 4, 11, 0, Math.PI * 2);
          ctx.arc(7, 4, 11, 0, Math.PI * 2);
          ctx.arc(0, -6, 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#4ade80';
          ctx.beginPath();
          ctx.arc(-4, -8, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        // 障碍物血条
        if (p.hp < p.maxHp) {
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(-16, -22, 32, 4);
          ctx.fillStyle = '#facc15';
          ctx.fillRect(-16, -22, 32 * Math.max(0, p.hp / p.maxHp), 4);
        }
        // 集火准星
        if (s.targetPropId === p.id) {
          const pulse = 1 + 0.12 * Math.sin(now * 0.012);
          ctx.scale(pulse, pulse);
          ctx.strokeStyle = '#ef4444';
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(0, 0, 21, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 选中炮塔射程圈
      if (s.selectedTowerId) {
        const st = s.towers.find((t) => t.id === s.selectedTowerId);
        if (st) {
          const stats = towerStats(st);
          ctx.save();
          ctx.fillStyle = 'rgba(255,255,255,0.12)';
          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(st.c * CELL + CELL / 2, st.r * CELL + CELL / 2, stats.range, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // 炮塔矢量绘制
      for (const t of s.towers) {
        const tx = t.c * CELL + CELL / 2;
        const ty = t.r * CELL + CELL / 2;
        const def = TOWER_DEFS[t.kind];
        ctx.save();
        ctx.translate(tx, ty);
        // 底座
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.roundRect(-20, -20, 40, 40, 10);
        ctx.fill();
        ctx.strokeStyle = def.color;
        ctx.lineWidth = 2;
        ctx.stroke();

        // 炮塔主体
        if (t.kind === 'bottle') {
          ctx.rotate(t.angle);
          const kick = -t.recoil * 4;
          ctx.fillStyle = def.color;
          ctx.beginPath();
          ctx.arc(0, 0, 13, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = def.accent;
          ctx.fillRect(4 + kick, -5, 16, 10);
        } else if (t.kind === 'sunflower') {
          ctx.fillStyle = '#fbbf24';
          for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4 + now * 0.001;
            ctx.beginPath();
            ctx.arc(Math.cos(a) * 12, Math.sin(a) * 12, 5.5, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = '#b45309';
          ctx.beginPath();
          ctx.arc(0, 0, 9, 0, Math.PI * 2);
          ctx.fill();
        } else if (t.kind === 'ice') {
          ctx.rotate(now * 0.0015);
          ctx.fillStyle = '#38bdf8';
          ctx.beginPath();
          for (let i = 0; i < 10; i++) {
            const r0 = i % 2 === 0 ? 16 : 7;
            const a = (i * Math.PI) / 5;
            if (i === 0) ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
            else ctx.lineTo(Math.cos(a) * r0, Math.sin(a) * r0);
          }
          ctx.closePath();
          ctx.fill();
        } else if (t.kind === 'fan') {
          ctx.rotate(now * 0.008);
          ctx.fillStyle = '#22d3ee';
          for (let i = 0; i < 3; i++) {
            ctx.rotate((Math.PI * 2) / 3);
            ctx.beginPath();
            ctx.ellipse(9, 0, 9, 4.5, 0, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.rotate(t.angle);
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.moveTo(18, 0);
          ctx.lineTo(-12, -10);
          ctx.lineTo(-8, 0);
          ctx.lineTo(-12, 10);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(2, 0, 4, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        // 等级星星
        ctx.fillStyle = '#fde047';
        for (let lv = 0; lv < t.level; lv++) {
          ctx.beginPath();
          ctx.arc(tx - (t.level - 1) * 5 + lv * 10, ty + 16, 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 光环特效
      for (const ring of s.rings) {
        const p = ring.life / ring.maxLife;
        ctx.save();
        ctx.globalAlpha = 1 - p;
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = 4 * (1 - p);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, ring.r + (ring.maxR - ring.r) * p, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 怪物
      for (const m of s.monsters) {
        const pos = s.path.pointAt(m.dist);
        const hop = Math.abs(Math.sin(now * 0.009 + m.id)) * 3.5;
        ctx.save();
        ctx.translate(pos.x, pos.y - hop);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.beginPath();
        ctx.ellipse(0, m.radius + hop - 2, m.radius * 0.8, 4, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = m.hitFlash > 0 ? '#ffffff' : m.slowTimer > 0 ? '#38bdf8' : m.color;
        ctx.beginPath();
        ctx.arc(0, 0, m.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = m.kind === 'boss' ? '#fef08a' : 'rgba(255,255,255,0.45)';
        ctx.lineWidth = m.kind === 'boss' ? 2.8 : 1.4;
        ctx.stroke();

        // 眼睛
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(-m.radius * 0.34, -2, m.radius * 0.25, 0, Math.PI * 2);
        ctx.arc(m.radius * 0.34, -2, m.radius * 0.25, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(-m.radius * 0.3, -2, m.radius * 0.12, 0, Math.PI * 2);
        ctx.arc(m.radius * 0.38, -2, m.radius * 0.12, 0, Math.PI * 2);
        ctx.fill();

        // 血条
        const bw = m.radius * 2.2;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(-bw / 2, -m.radius - 9, bw, 4.5);
        ctx.fillStyle = m.hp / m.maxHp > 0.4 ? '#4ade80' : '#ef4444';
        ctx.fillRect(-bw / 2, -m.radius - 9, bw * Math.max(0, m.hp / m.maxHp), 4.5);
        ctx.restore();
      }

      // 子弹
      for (const pr of s.projectiles) {
        ctx.save();
        ctx.translate(pr.x, pr.y);
        if (pr.kind === 'fan') {
          ctx.rotate(now * 0.025);
          ctx.fillStyle = '#67e8f9';
          ctx.fillRect(-7, -2.5, 14, 5);
          ctx.fillRect(-2.5, -7, 5, 14);
        } else if (pr.kind === 'missile') {
          ctx.rotate(Math.atan2(pr.vy, pr.vx));
          ctx.fillStyle = '#ef4444';
          ctx.beginPath();
          ctx.moveTo(9, 0);
          ctx.lineTo(-6, -4.5);
          ctx.lineTo(-6, 4.5);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.fillStyle = TOWER_DEFS[pr.kind].accent;
          ctx.beginPath();
          ctx.arc(0, 0, 5, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // 粒子与飘字
      for (const p of s.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 13px system-ui, sans-serif';
      for (const f of s.floats) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - f.life / f.maxLife);
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.lineWidth = 3;
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y);
        ctx.restore();
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [syncHud]);

  const cellFromEvent = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const c = Math.floor((((e.clientX - rect.left) / rect.width) * W) / CELL);
    const r = Math.floor((((e.clientY - rect.top) / rect.height) * H) / CELL);
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return null;
    return [c, r];
  };

  const onCanvasClick = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cell = cellFromEvent(e);
    if (!cell) return;
    const [c, r] = cell;
    const s = simRef.current;
    if (s.status !== 'playing') return;

    // 1. 点中已有炮塔 → 选中升级/出售
    const tower = s.towers.find((t) => t.c === c && t.r === r);
    if (tower) {
      s.selectedTowerId = s.selectedTowerId === tower.id ? null : tower.id;
      gameSfx.click();
      syncHud();
      return;
    }

    // 2. 点中地图障碍物 → 标记/取消集火拆除
    const prop = s.props.find((p) => p.c === c && p.r === r);
    if (prop) {
      s.selectedTowerId = null;
      s.targetPropId = s.targetPropId === prop.id ? null : prop.id;
      gameSfx.click();
      syncHud();
      return;
    }

    // 3. 点中空地 → 建造当前选中炮塔
    s.selectedTowerId = null;
    if (s.path.pathCells.has(`${c},${r}`)) {
      syncHud();
      return;
    }
    const def = TOWER_DEFS[buildKindRef.current];
    if (s.gold < def.cost) {
      gameSfx.bounce();
      syncHud();
      return;
    }
    s.gold -= def.cost;
    const created: Tower = {
      id: nextEntityId++,
      c,
      r,
      kind: def.kind,
      level: 1,
      cd: 0.1,
      angle: 0,
      recoil: 0,
      spent: def.cost,
    };
    s.towers.push(created);
    s.selectedTowerId = created.id;
    gameSfx.woodClack(true);
    syncHud();
  };

  const upgradeSelected = () => {
    const s = simRef.current;
    const t = s.towers.find((x) => x.id === s.selectedTowerId);
    if (!t || t.level >= MAX_LV) return;
    const def = TOWER_DEFS[t.kind];
    const cost = Math.round(def.cost * (t.level === 1 ? 0.9 : 1.45));
    if (s.gold < cost) {
      gameSfx.bounce();
      return;
    }
    s.gold -= cost;
    t.spent += cost;
    t.level += 1;
    gameSfx.powerup();
    syncHud();
  };

  const sellSelected = () => {
    const s = simRef.current;
    const idx = s.towers.findIndex((x) => x.id === s.selectedTowerId);
    if (idx < 0) return;
    const [t] = s.towers.splice(idx, 1);
    s.gold += Math.round(t.spent * 0.75);
    s.selectedTowerId = null;
    gameSfx.coin();
    syncHud();
  };

  const mapDef = MAPS[mapIdx];

  return (
    <div className="mx-auto flex w-full max-w-[700px] flex-col items-center gap-3">
      {/* 关卡切换 + 变速/暂停 */}
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <div className="flex rounded-xl border border-line bg-card p-0.5 text-xs">
          {MAPS.map((m, idx) => (
            <button
              key={m.id}
              type="button"
              onClick={() => resetMap(idx)}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${idx === mapIdx ? 'bg-accent text-on-accent' : 'text-muted hover:text-content'}`}
            >
              {m.name}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => {
              const next: 1 | 2 = speed === 1 ? 2 : 1;
              simRef.current.speed = next;
              setSpeed(next);
            }}
            className={`rounded-lg border px-2.5 py-1 font-semibold ${speed === 2 ? 'border-amber-500 bg-amber-500/20 text-amber-400' : 'border-line bg-card text-muted'}`}
          >
            {speed}x 速度
          </button>
          <button
            type="button"
            onClick={() => {
              const next = !paused;
              simRef.current.paused = next;
              setPaused(next);
            }}
            className="rounded-lg border border-line bg-card px-2.5 py-1 text-muted hover:text-content"
          >
            {paused ? '▶ 继续' : '⏸ 暂停布阵'}
          </button>
          <button
            type="button"
            onClick={() => resetMap(mapIdx)}
            className="rounded-lg border border-line bg-card px-2.5 py-1 text-muted hover:text-content"
          >
            重开
          </button>
        </div>
      </div>

      {/* 顶栏 HUD */}
      <div className="grid w-full grid-cols-3 gap-2 rounded-xl border border-line bg-card px-3 py-2 text-center text-xs">
        <div><span className="text-faint">💰 金币 </span><strong className="text-base text-amber-400 tabular-nums">{gold}</strong></div>
        <div><span className="text-faint">🌊 波次 </span><strong className="text-base text-content tabular-nums">{wave} / {mapDef.waves}</strong></div>
        <div><span className="text-faint">🥕 萝卜生命 </span><strong className={`text-base tabular-nums ${lives <= 3 ? 'text-danger' : 'text-emerald-400'}`}>{lives}</strong></div>
      </div>

      {/* 炮塔选择条 */}
      <div className="grid w-full grid-cols-5 gap-1.5">
        {TOWER_ORDER.map((kind) => {
          const def = TOWER_DEFS[kind];
          const active = buildKind === kind;
          const afford = gold >= def.cost;
          return (
            <button
              key={kind}
              type="button"
              onClick={() => setBuildKind(kind)}
              className={`rounded-xl border px-2 py-1.5 text-left transition ${
                active
                  ? 'border-accent bg-accent/15 shadow-sm'
                  : 'border-line bg-card hover:border-accent/40'
              } ${!afford ? 'opacity-55' : ''}`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: def.color }} />
                <span className="text-[11px] font-bold text-amber-400 tabular-nums">{def.cost}</span>
              </div>
              <div className="mt-0.5 truncate text-xs font-semibold text-content">{def.name}</div>
              <div className="truncate text-[10px] text-faint">{def.desc}</div>
            </button>
          );
        })}
      </div>

      {/* 选中炮塔快捷操作栏 */}
      {selectedTower && (
        <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2 text-xs">
          <span className="font-semibold text-content">
            {TOWER_DEFS[selectedTower.kind].name} Lv.{selectedTower.level}
          </span>
          <div className="flex items-center gap-2">
            {selectedTower.level < MAX_LV ? (
              <button
                type="button"
                onClick={upgradeSelected}
                disabled={gold < selectedTower.upgradeCost}
                className="rounded-lg bg-accent px-3 py-1 font-semibold text-on-accent disabled:opacity-45"
              >
                升级 Lv.{selectedTower.level + 1}（{selectedTower.upgradeCost}G）
              </button>
            ) : (
              <span className="rounded-lg bg-amber-500/20 px-2.5 py-1 font-semibold text-amber-400">已满级</span>
            )}
            <button
              type="button"
              onClick={sellSelected}
              className="rounded-lg border border-line bg-card px-2.5 py-1 text-muted hover:text-danger"
            >
              出售 +{selectedTower.sellValue}G
            </button>
          </div>
        </div>
      )}

      {/* 主地图 Canvas */}
      <div className="relative w-full overflow-hidden rounded-2xl border border-white/15 shadow-2xl">
        <canvas
          ref={canvasRef}
          onPointerDown={onCanvasClick}
          onPointerMove={(e) => { simRef.current.hoverCell = cellFromEvent(e); }}
          onPointerLeave={() => { simRef.current.hoverCell = null; }}
          className="block aspect-[3/2] w-full touch-none select-none cursor-pointer"
        />

        {status !== 'playing' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/72 p-6 text-center backdrop-blur-sm">
            <div className="text-4xl">{status === 'won' ? '🥕🏆' : '😭'}</div>
            <h3 className="mt-2 text-xl font-bold text-white">
              {status === 'won' ? `金萝卜达成！「${mapDef.name}」守卫成功！` : '萝卜被啃光了…'}
            </h3>
            <p className="mt-1 text-sm text-white/80">
              波次 {wave}/{mapDef.waves} · 剩余生命 {lives}
            </p>
            <div className="mt-4 flex gap-2">
              {status === 'won' && mapIdx + 1 < MAPS.length && (
                <button
                  type="button"
                  onClick={() => resetMap(mapIdx + 1)}
                  className="rounded-xl bg-accent px-5 py-2 text-sm font-semibold text-on-accent"
                >
                  下一张地图 →
                </button>
              )}
              <button
                type="button"
                onClick={() => resetMap(mapIdx)}
                className="rounded-xl border border-white/30 bg-white/15 px-5 py-2 text-sm text-white hover:bg-white/25"
              >
                再守一次
              </button>
            </div>
          </div>
        )}
      </div>

      <p className="w-full text-[11px] text-faint">
        玩法提示：点空地建塔；点宝箱/树桩/石块可锁定集火拆除，爆大量金币并解锁隐藏炮塔；暂停时也可从容布阵升级。
      </p>
    </div>
  );
}
