'use client';

import { useEffect, useRef, useState } from 'react';
import { gameSfx } from '@/lib/game-sfx';

/**
 * 奶龙快跑 Pro：
 * - 多层视差卷轴（晴朗草原 → 落日余晖 → 繁星夜空每 500m 平滑过渡）
 * - 二段跳 + 下蹲滑铲（钻低空飞鸟）+ 宽容碰撞盒
 * - 金币链 + 3 大道具：能量护盾（抵消 1 次撞击）/ 吸金磁铁 / 彩虹冲刺无敌
 * - 手绘动画奶龙主角 + 粒子尘土 + 触屏「滑铲 / 跳跃」双大按钮 + Web Audio 音效
 */

const W = 760;
const H = 300;
const GROUND = 244;

type PowerKind = 'shield' | 'magnet' | 'dash';

interface Obstacle {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: 'cactus' | 'rock' | 'bird';
  wing: number;
}

interface Coin {
  x: number;
  y: number;
  taken?: boolean;
}

interface PowerItem {
  x: number;
  y: number;
  kind: PowerKind;
  taken?: boolean;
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

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function lerpColor(c1: [number, number, number], c2: [number, number, number], t: number): string {
  return `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
}

const BIOMES: {
  name: string;
  skyTop: [number, number, number];
  skyBot: [number, number, number];
  hill: [number, number, number];
  ground: [number, number, number];
}[] = [
  { name: '晴朗草原', skyTop: [56, 189, 248], skyBot: [186, 230, 253], hill: [74, 222, 128], ground: [34, 197, 94] },
  { name: '落日余晖', skyTop: [124, 45, 18], skyBot: [251, 146, 60], hill: [180, 83, 9], ground: [146, 64, 14] },
  { name: '繁星夜空', skyTop: [15, 23, 42], skyBot: [49, 46, 129], hill: [30, 41, 59], ground: [51, 65, 85] },
];

export function RunnerGame() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'idle' | 'running' | 'over'>('idle');
  const [score, setScore] = useState(0);
  const [coins, setCoins] = useState(0);
  const [biomeName, setBiomeName] = useState('晴朗草原');
  const [buffs, setBuffs] = useState<{ shield: boolean; magnet: number; dash: number }>({ shield: false, magnet: 0, dash: 0 });
  const [best, setBest] = useState<number>(() => {
    try { return Number(localStorage.getItem('libretv:runner-best') || '0'); } catch { return 0; }
  });

  const simRef = useRef({
    status: 'idle' as 'idle' | 'running' | 'over',
    y: GROUND - 46,
    vy: 0,
    jumpsLeft: 2,
    ducking: false,
    speed: 330,
    distance: 0,
    coins: 0,
    shield: false,
    magnetTimer: 0,
    dashTimer: 0,
    invulnTimer: 0,
    spawnTimer: 0.9,
    coinTimer: 1.4,
    powerTimer: 7.5,
    scrollHill: 0,
    scrollGround: 0,
    shake: 0,
    obstacles: [] as Obstacle[],
    coinList: [] as Coin[],
    powers: [] as PowerItem[],
    particles: [] as Particle[],
    clouds: Array.from({ length: 5 }, (_, i) => ({ x: i * 170 + 40, y: 34 + (i % 3) * 26, w: 46 + (i % 2) * 22 })),
    stars: Array.from({ length: 28 }, (_, i) => ({ x: (i * 83) % W, y: 16 + ((i * 47) % 130), r: 1 + (i % 2) * 0.9 })),
    lastHudAt: 0,
  });

  const startRun = () => {
    const s = simRef.current;
    s.status = 'running';
    s.y = GROUND - 46;
    s.vy = 0;
    s.jumpsLeft = 2;
    s.ducking = false;
    s.speed = 330;
    s.distance = 0;
    s.coins = 0;
    s.shield = false;
    s.magnetTimer = 0;
    s.dashTimer = 0;
    s.invulnTimer = 0;
    s.spawnTimer = 0.85;
    s.coinTimer = 1.2;
    s.powerTimer = 6.5;
    s.shake = 0;
    s.obstacles = [];
    s.coinList = [];
    s.powers = [];
    s.particles = [];
    setScore(0);
    setCoins(0);
    setBiomeName('晴朗草原');
    setBuffs({ shield: false, magnet: 0, dash: 0 });
    setStatus('running');
    gameSfx.jump(false);
  };

  const triggerJump = () => {
    const s = simRef.current;
    if (s.status !== 'running') {
      startRun();
      return;
    }
    if (s.jumpsLeft > 0) {
      const isSecond = s.jumpsLeft === 1;
      s.vy = isSecond ? -510 : -580;
      s.jumpsLeft -= 1;
      s.ducking = false;
      gameSfx.jump(isSecond);
      for (let i = 0; i < (isSecond ? 10 : 6); i++) {
        s.particles.push({
          x: 94 + (Math.random() - 0.5) * 18,
          y: s.y + 44,
          vx: -40 - Math.random() * 80,
          vy: (Math.random() - 0.5) * 60,
          r: 3 + Math.random() * 3,
          color: isSecond ? '#fef08a' : '#e2e8f0',
          life: 0,
          maxLife: 0.35,
        });
      }
    }
  };

  const setDuck = (down: boolean) => {
    const s = simRef.current;
    if (s.status !== 'running') return;
    if (down && !s.ducking) {
      gameSfx.slide();
      if (s.y < GROUND - 46) s.vy = Math.max(s.vy, 420); // 空中速降
    }
    s.ducking = down;
  };

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
        e.preventDefault();
        triggerJump();
      } else if (e.code === 'ArrowDown' || e.code === 'KeyS') {
        e.preventDefault();
        setDuck(true);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowDown' || e.code === 'KeyS') setDuck(false);
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const s = simRef.current;

      if (s.status === 'running') {
        const dashMul = s.dashTimer > 0 ? 1.65 : 1;
        s.speed = Math.min(640, 330 + s.distance * 0.14);
        const effSpeed = s.speed * dashMul;
        s.distance += effSpeed * dt * 0.06;
        s.scrollHill = (s.scrollHill + effSpeed * dt * 0.22) % W;
        s.scrollGround = (s.scrollGround + effSpeed * dt) % 48;

        if (s.magnetTimer > 0) s.magnetTimer = Math.max(0, s.magnetTimer - dt);
        if (s.dashTimer > 0) s.dashTimer = Math.max(0, s.dashTimer - dt);
        if (s.invulnTimer > 0) s.invulnTimer = Math.max(0, s.invulnTimer - dt);
        if (s.shake > 0) s.shake = Math.max(0, s.shake - dt * 24);

        // 物理跳跃
        const standH = s.ducking ? 28 : 46;
        s.vy += 1550 * dt;
        s.y += s.vy * dt;
        if (s.y >= GROUND - standH) {
          s.y = GROUND - standH;
          s.vy = 0;
          s.jumpsLeft = 2;
        }

        // 彩虹冲刺尾迹
        if (s.dashTimer > 0) {
          const cols = ['#ef4444', '#f59e0b', '#22c55e', '#38bdf8', '#a855f7'];
          s.particles.push({
            x: 78,
            y: s.y + standH * 0.5 + (Math.random() - 0.5) * 20,
            vx: -200,
            vy: (Math.random() - 0.5) * 30,
            r: 4 + Math.random() * 3,
            color: cols[Math.floor(Math.random() * cols.length)],
            life: 0,
            maxLife: 0.28,
          });
        }

        // 生成障碍物
        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          const roll = Math.random();
          if (s.distance > 120 && roll < 0.34) {
            // 低空飞鸟（可滑铲躲或二段跳跨）
            const high = Math.random() < 0.5;
            s.obstacles.push({
              x: W + 30,
              y: high ? GROUND - 66 : GROUND - 42,
              w: 44,
              h: 26,
              kind: 'bird',
              wing: 0,
            });
          } else if (roll < 0.68) {
            const h = 34 + Math.random() * 20;
            s.obstacles.push({ x: W + 30, y: GROUND - h, w: 26, h, kind: 'cactus', wing: 0 });
          } else {
            s.obstacles.push({ x: W + 30, y: GROUND - 34, w: 42, h: 34, kind: 'rock', wing: 0 });
          }
          s.spawnTimer = Math.max(0.68, 1.38 - s.distance * 0.0004) + Math.random() * 0.45;
        }

        // 生成金币弧线
        s.coinTimer -= dt;
        if (s.coinTimer <= 0) {
          const count = 4 + Math.floor(Math.random() * 3);
          const arcY = Math.random() < 0.5 ? GROUND - 30 : GROUND - 88;
          for (let i = 0; i < count; i++) {
            s.coinList.push({ x: W + 40 + i * 32, y: arcY - Math.sin((i / (count - 1)) * Math.PI) * 26 });
          }
          s.coinTimer = 1.9 + Math.random() * 1.4;
        }

        // 生成道具（护盾 / 磁铁 / 彩虹冲刺）
        s.powerTimer -= dt;
        if (s.powerTimer <= 0) {
          const pool: PowerKind[] = ['shield', 'magnet', 'dash'];
          s.powers.push({
            x: W + 40,
            y: GROUND - 86 - Math.random() * 30,
            kind: pool[Math.floor(Math.random() * pool.length)],
          });
          s.powerTimer = 9 + Math.random() * 5;
        }

        // 奶龙碰撞盒（宽容收缩 22%，避免“空气撞死”）
        const px = 86;
        const py = s.y + 5;
        const pw = 32;
        const ph = standH - 8;

        // 障碍物更新与碰撞
        for (let i = s.obstacles.length - 1; i >= 0; i--) {
          const ob = s.obstacles[i];
          ob.x -= effSpeed * dt * (ob.kind === 'bird' ? 1.15 : 1);
          ob.wing += dt * 12;
          if (ob.x + ob.w < -40) {
            s.obstacles.splice(i, 1);
            continue;
          }
          const ox = ob.x + 5;
          const oy = ob.y + 5;
          const ow = ob.w - 10;
          const oh = ob.h - 8;
          if (px < ox + ow && px + pw > ox && py < oy + oh && py + ph > oy) {
            if (s.dashTimer > 0) {
              // 彩虹冲刺直接撞飞障碍物加分！
              s.obstacles.splice(i, 1);
              s.distance += 15;
              s.shake = 5;
              gameSfx.blast();
              for (let k = 0; k < 10; k++) {
                s.particles.push({
                  x: ob.x + ob.w / 2, y: ob.y + ob.h / 2,
                  vx: (Math.random() - 0.3) * 200, vy: -80 - Math.random() * 140,
                  r: 4, color: '#fde047', life: 0, maxLife: 0.45,
                });
              }
            } else if (s.invulnTimer <= 0) {
              if (s.shield) {
                s.shield = false;
                s.invulnTimer = 1.2;
                s.shake = 8;
                s.obstacles.splice(i, 1);
                gameSfx.blast();
              } else {
                s.status = 'over';
                s.shake = 10;
                gameSfx.lose();
                const finalScore = Math.floor(s.distance) + s.coins * 10;
                setScore(finalScore);
                setCoins(s.coins);
                setStatus('over');
                setBest((prev) => {
                  if (finalScore > prev) {
                    try { localStorage.setItem('libretv:runner-best', String(finalScore)); } catch { /* ignore */ }
                    return finalScore;
                  }
                  return prev;
                });
              }
            }
          }
        }

        // 金币更新 & 磁铁吸附
        for (let i = s.coinList.length - 1; i >= 0; i--) {
          const co = s.coinList[i];
          if (s.magnetTimer > 0) {
            const dx = px + pw / 2 - co.x;
            const dy = py + ph / 2 - co.y;
            const d = Math.hypot(dx, dy);
            if (d < 210) {
              co.x += (dx / Math.max(1, d)) * 520 * dt;
              co.y += (dy / Math.max(1, d)) * 520 * dt;
            } else {
              co.x -= effSpeed * dt;
            }
          } else {
            co.x -= effSpeed * dt;
          }
          if (Math.hypot(co.x - (px + pw / 2), co.y - (py + ph / 2)) < 26) {
            s.coins += 1;
            s.coinList.splice(i, 1);
            gameSfx.coin();
            continue;
          }
          if (co.x < -30) s.coinList.splice(i, 1);
        }

        // 道具更新
        for (let i = s.powers.length - 1; i >= 0; i--) {
          const pwItem = s.powers[i];
          pwItem.x -= effSpeed * dt;
          if (Math.hypot(pwItem.x - (px + pw / 2), pwItem.y - (py + ph / 2)) < 30) {
            if (pwItem.kind === 'shield') s.shield = true;
            else if (pwItem.kind === 'magnet') s.magnetTimer = 8;
            else s.dashTimer = 4.5;
            s.powers.splice(i, 1);
            gameSfx.powerup();
            continue;
          }
          if (pwItem.x < -30) s.powers.splice(i, 1);
        }

        // 节流刷新顶部 HUD
        if (now - s.lastHudAt > 120) {
          s.lastHudAt = now;
          const totalScore = Math.floor(s.distance) + s.coins * 10;
          setScore(totalScore);
          setCoins(s.coins);
          setBiomeName(BIOMES[Math.floor(s.distance / 500) % BIOMES.length].name);
          setBuffs({
            shield: s.shield,
            magnet: Math.ceil(s.magnetTimer),
            dash: Math.ceil(s.dashTimer),
          });
        }
      }

      // 云和粒子
      for (const cl of s.clouds) {
        cl.x -= (s.status === 'running' ? 28 : 10) * dt;
        if (cl.x + cl.w < -20) cl.x = W + 40;
      }
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.life >= p.maxLife) s.particles.splice(i, 1);
      }

      // —— 渲染 ——
      ctx.save();
      if (s.shake > 0.2) ctx.translate((Math.random() - 0.5) * s.shake, (Math.random() - 0.5) * s.shake);

      // 生物群落平滑过渡（每 500m 切换一次）
      const phase = (s.distance / 500) % BIOMES.length;
      const b0 = BIOMES[Math.floor(phase) % BIOMES.length];
      const b1 = BIOMES[(Math.floor(phase) + 1) % BIOMES.length];
      const blend = Math.max(0, (phase - Math.floor(phase) - 0.8) / 0.2);

      const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
      sky.addColorStop(0, lerpColor(b0.skyTop, b1.skyTop, blend));
      sky.addColorStop(1, lerpColor(b0.skyBot, b1.skyBot, blend));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, GROUND);

      // 夜间繁星
      const nightAlpha = Math.floor(phase) === 2 ? 1 - blend : Math.floor(phase) === 1 ? blend : 0;
      if (nightAlpha > 0.05) {
        ctx.fillStyle = `rgba(255,255,255,${nightAlpha * 0.85})`;
        for (const st of s.stars) {
          ctx.beginPath();
          ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 云朵
      ctx.fillStyle = `rgba(255,255,255,${0.55 - nightAlpha * 0.35})`;
      for (const cl of s.clouds) {
        ctx.beginPath();
        ctx.roundRect(cl.x, cl.y, cl.w, 16, 8);
        ctx.fill();
      }

      // 远景山丘（视差层）
      ctx.fillStyle = lerpColor(b0.hill, b1.hill, blend);
      for (let k = -1; k <= 2; k++) {
        const baseX = k * 380 - (s.scrollHill % 380);
        ctx.beginPath();
        ctx.moveTo(baseX, GROUND);
        ctx.quadraticCurveTo(baseX + 120, GROUND - 78, baseX + 240, GROUND);
        ctx.quadraticCurveTo(baseX + 310, GROUND - 54, baseX + 380, GROUND);
        ctx.closePath();
        ctx.fill();
      }

      // 地面与滚动条纹
      ctx.fillStyle = lerpColor(b0.ground, b1.ground, blend);
      ctx.fillRect(0, GROUND, W, H - GROUND);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(0, GROUND, W, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      for (let x = -s.scrollGround; x < W; x += 48) {
        ctx.fillRect(x, GROUND + 14, 24, 5);
      }

      // 金币
      for (const co of s.coinList) {
        ctx.save();
        ctx.translate(co.x, co.y);
        ctx.fillStyle = '#fbbf24';
        ctx.beginPath();
        ctx.arc(0, 0, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fef08a';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // 道具
      for (const pwItem of s.powers) {
        const bob = Math.sin(now * 0.008 + pwItem.x) * 4;
        ctx.save();
        ctx.translate(pwItem.x, pwItem.y + bob);
        const col = pwItem.kind === 'shield' ? '#38bdf8' : pwItem.kind === 'magnet' ? '#f43f5e' : '#a855f7';
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(0, 0, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pwItem.kind === 'shield' ? '盾' : pwItem.kind === 'magnet' ? '磁' : '冲', 0, 1);
        ctx.restore();
      }

      // 障碍物
      for (const ob of s.obstacles) {
        ctx.save();
        if (ob.kind === 'cactus') {
          ctx.fillStyle = '#15803d';
          ctx.beginPath();
          ctx.roundRect(ob.x + 7, ob.y, 12, ob.h, 6);
          ctx.roundRect(ob.x, ob.y + 10, 8, 14, 4);
          ctx.roundRect(ob.x + 18, ob.y + 14, 8, 12, 4);
          ctx.fill();
        } else if (ob.kind === 'rock') {
          ctx.fillStyle = '#475569';
          ctx.beginPath();
          ctx.moveTo(ob.x, ob.y + ob.h);
          ctx.lineTo(ob.x + 10, ob.y + 4);
          ctx.lineTo(ob.x + 28, ob.y);
          ctx.lineTo(ob.x + ob.w, ob.y + ob.h);
          ctx.closePath();
          ctx.fill();
        } else {
          // 拍翅飞鸟
          const flap = Math.sin(ob.wing) * 8;
          ctx.fillStyle = '#dc2626';
          ctx.beginPath();
          ctx.ellipse(ob.x + 22, ob.y + 13, 18, 9, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fca5a5';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(ob.x + 18, ob.y + 12);
          ctx.lineTo(ob.x + 28, ob.y + 4 + flap);
          ctx.stroke();
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.moveTo(ob.x + 4, ob.y + 13);
          ctx.lineTo(ob.x - 4, ob.y + 15);
          ctx.lineTo(ob.x + 4, ob.y + 17);
          ctx.fill();
        }
        ctx.restore();
      }

      // 粒子
      for (const p of s.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 手绘奶龙主角
      const standH = s.ducking ? 28 : 46;
      const blink = s.invulnTimer > 0 && Math.floor(now / 80) % 2 === 0;
      if (!blink) {
        ctx.save();
        ctx.translate(102, s.y + standH / 2);
        // 身体
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.roundRect(-20, -standH / 2, 40, standH, 14);
        ctx.fill();
        ctx.strokeStyle = '#ca8a04';
        ctx.lineWidth = 2;
        ctx.stroke();
        // 圆肚皮
        ctx.fillStyle = '#fef9c3';
        ctx.beginPath();
        ctx.ellipse(4, 4, 12, standH * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
        // 小角 & 眼睛
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.moveTo(-6, -standH / 2);
        ctx.lineTo(-10, -standH / 2 - 8);
        ctx.lineTo(0, -standH / 2);
        ctx.fill();
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(10, -standH * 0.18, 3.2, 0, Math.PI * 2);
        ctx.fill();
        // 奔跑小腿
        if (s.status === 'running' && s.y >= GROUND - standH - 1) {
          const stride = Math.sin(now * 0.025) * 6;
          ctx.fillStyle = '#eab308';
          ctx.fillRect(-10 + stride, standH / 2 - 4, 8, 6);
          ctx.fillRect(4 - stride, standH / 2 - 4, 8, 6);
        }
        // 能量护盾光圈
        if (s.shield) {
          ctx.strokeStyle = '#38bdf8';
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.arc(0, 0, 32, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.restore();
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col items-center gap-3">
      <div className="grid w-full grid-cols-4 gap-2 rounded-xl border border-line bg-card px-3 py-2 text-center text-xs">
        <div><span className="text-faint block text-[10px]">得分</span><strong className="text-base tabular-nums text-content">{score}</strong></div>
        <div><span className="text-faint block text-[10px]">金币</span><strong className="text-base tabular-nums text-amber-400">🪙 {coins}</strong></div>
        <div><span className="text-faint block text-[10px]">场景</span><strong className="text-xs text-accent">{biomeName}</strong></div>
        <div><span className="text-faint block text-[10px]">最高分</span><strong className="text-base tabular-nums text-content">{best}</strong></div>
      </div>

      {/* 激活道具状态 */}
      {(buffs.shield || buffs.magnet > 0 || buffs.dash > 0) && (
        <div className="flex flex-wrap gap-2 text-xs">
          {buffs.shield && <span className="rounded-full bg-sky-500/20 px-3 py-0.5 font-medium text-sky-400">🛡 能量护盾生效</span>}
          {buffs.magnet > 0 && <span className="rounded-full bg-rose-500/20 px-3 py-0.5 font-medium text-rose-400">🧲 磁铁 {buffs.magnet}s</span>}
          {buffs.dash > 0 && <span className="rounded-full bg-purple-500/20 px-3 py-0.5 font-medium text-purple-400">⚡ 彩虹冲刺 {buffs.dash}s</span>}
        </div>
      )}

      <div className="relative w-full overflow-hidden rounded-2xl border border-white/15 shadow-2xl">
        <canvas
          ref={canvasRef}
          onPointerDown={() => triggerJump()}
          className="block aspect-[760/300] w-full touch-none select-none cursor-pointer"
        />
        {status !== 'running' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 p-4 text-center backdrop-blur-[2px]">
            <h3 className="text-xl font-bold text-white">
              {status === 'over' ? `本局得分 ${score}` : '🐲 奶龙快跑 Pro'}
            </h3>
            <p className="mt-1 text-xs text-white/80">
              支持二段跳、下蹲滑铲躲飞鸟，拾取护盾 / 磁铁 / 彩虹冲刺！
            </p>
            <button
              type="button"
              onClick={startRun}
              className="mt-3 rounded-xl bg-accent px-6 py-2 text-sm font-semibold text-on-accent shadow-lg"
            >
              {status === 'over' ? '再来一局' : '▶ 开始奔跑'}
            </button>
          </div>
        )}
      </div>

      {/* 手机端/桌面快捷大按钮 */}
      <div className="grid w-full grid-cols-2 gap-3">
        <button
          type="button"
          onPointerDown={(e) => { e.preventDefault(); setDuck(true); }}
          onPointerUp={() => setDuck(false)}
          onPointerLeave={() => setDuck(false)}
          onPointerCancel={() => setDuck(false)}
          className="rounded-xl border border-line bg-card py-3 text-sm font-semibold text-content active:bg-accent/20"
        >
          ⬇ 按住滑铲 / 速降（↓ / S）
        </button>
        <button
          type="button"
          onPointerDown={(e) => { e.preventDefault(); triggerJump(); }}
          className="rounded-xl bg-accent py-3 text-sm font-semibold text-on-accent active:opacity-85"
        >
          ⬆ 跳跃 / 二段跳（空格 / ↑）
        </button>
      </div>
    </div>
  );
}
