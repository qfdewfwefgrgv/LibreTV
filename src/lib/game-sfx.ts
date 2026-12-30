/**
 * 游戏模块公共 Web Audio 合成音效引擎（零外部音频依赖，低延迟，全端通用）。
 * 支持一键静音并持久化到 localStorage（key: libretv:game-sfx-muted）。
 */

const MUTE_KEY = 'libretv:game-sfx-muted';
const MUTE_EVENT = 'libretv:game-sfx-change';

let audioCtx: AudioContext | null = null;
let cachedMuted: boolean | null = null;
const muteListeners = new Set<(muted: boolean) => void>();

export function isSfxMuted(): boolean {
  if (cachedMuted !== null) return cachedMuted;
  if (typeof window === 'undefined') return false;
  try {
    cachedMuted = window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    cachedMuted = false;
  }
  return cachedMuted;
}

export function setSfxMuted(muted: boolean): boolean {
  cachedMuted = muted;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent(MUTE_EVENT, { detail: { muted } }));
  }
  muteListeners.forEach((cb) => cb(muted));
  return muted;
}

export function toggleSfxMuted(): boolean {
  return setSfxMuted(!isSfxMuted());
}

export function subscribeSfxMuted(cb: (muted: boolean) => void): () => void {
  muteListeners.add(cb);
  return () => {
    muteListeners.delete(cb);
  };
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined' || isSfxMuted()) return null;
  try {
    if (!audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function tone(
  freq: number,
  duration: number,
  type: OscillatorType = 'sine',
  volume = 0.14,
  endFreq?: number,
  delay = 0,
) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq && endFreq > 0) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(volume, now + Math.min(0.012, duration * 0.25));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

function noiseBurst(duration: number, volume = 0.09, highpass = 600, delay = 0) {
  const ctx = getCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(highpass, now);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + duration + 0.02);
}

/** 五声音阶（C5 起）用于消消乐连击递增 */
const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];

export const gameSfx = {
  /** 棋子木质落子声（象棋 / 五子棋） */
  woodClack(heavy = false) {
    tone(heavy ? 185 : 240, 0.065, 'triangle', heavy ? 0.22 : 0.16, heavy ? 78 : 110);
    noiseBurst(0.032, heavy ? 0.12 : 0.08, heavy ? 1100 : 1600);
  },

  /** 将军 / 警告提示 */
  checkAlert() {
    tone(440, 0.16, 'triangle', 0.18, 330);
    tone(660, 0.22, 'triangle', 0.15, 520, 0.09);
  },

  /** 消消乐连击清脆马林巴音阶 */
  combo(step: number) {
    const idx = Math.max(0, Math.min(PENTATONIC.length - 1, step - 1));
    const f = PENTATONIC[idx];
    tone(f, 0.15, 'sine', 0.15, f * 1.03);
    tone(f * 2, 0.09, 'triangle', 0.06, f * 2.02, 0.015);
  },

  /** 消消乐交换 / 轻点 */
  swap() {
    tone(360, 0.06, 'sine', 0.09, 480);
  },

  /** 无效交换回弹 */
  bounce() {
    tone(220, 0.09, 'sine', 0.11, 150);
  },

  /** 特殊炸弹 / 魔力鸟 / 炮弹爆炸 */
  blast() {
    tone(140, 0.24, 'sawtooth', 0.14, 38);
    noiseBurst(0.22, 0.16, 420);
  },

  /** 塔防开火（按炮塔类型区分音色） */
  shoot(kind: 'bottle' | 'sunflower' | 'ice' | 'fan' | 'missile') {
    if (kind === 'bottle') {
      tone(680, 0.055, 'triangle', 0.08, 320);
    } else if (kind === 'sunflower') {
      tone(340, 0.14, 'sine', 0.1, 620);
    } else if (kind === 'ice') {
      tone(1050, 0.12, 'sine', 0.09, 760);
    } else if (kind === 'fan') {
      noiseBurst(0.09, 0.07, 1400);
      tone(420, 0.08, 'triangle', 0.06, 560);
    } else {
      tone(280, 0.16, 'sawtooth', 0.09, 520);
    }
  },

  /** 爆金币 / 吃金币 */
  coin() {
    tone(987.77, 0.08, 'sine', 0.11);
    tone(1318.51, 0.14, 'sine', 0.11, undefined, 0.065);
  },

  /** 跳跃 / 二段跳 */
  jump(second = false) {
    tone(second ? 440 : 300, 0.13, 'triangle', 0.13, second ? 820 : 600);
  },

  /** 滑铲 / 闪避 */
  slide() {
    noiseBurst(0.09, 0.07, 900);
    tone(240, 0.08, 'sine', 0.07, 140);
  },

  /** 拾取护盾/冲刺/磁铁道具 */
  powerup() {
    tone(523.25, 0.09, 'triangle', 0.12);
    tone(659.25, 0.09, 'triangle', 0.12, undefined, 0.07);
    tone(1046.5, 0.16, 'triangle', 0.13, undefined, 0.14);
  },

  /** 扫雷翻开 / 插旗 / 按钮点击 */
  click() {
    tone(520, 0.04, 'sine', 0.07, 420);
  },

  flag() {
    tone(420, 0.06, 'triangle', 0.1, 640);
  },

  /** 胜利号角 */
  win() {
    tone(523.25, 0.12, 'triangle', 0.14, undefined, 0);
    tone(659.25, 0.12, 'triangle', 0.14, undefined, 0.11);
    tone(783.99, 0.12, 'triangle', 0.14, undefined, 0.22);
    tone(1046.5, 0.3, 'triangle', 0.16, undefined, 0.33);
  },

  /** 失败音效 */
  lose() {
    tone(360, 0.16, 'sawtooth', 0.11, 260, 0);
    tone(250, 0.28, 'sawtooth', 0.11, 130, 0.15);
  },
};
