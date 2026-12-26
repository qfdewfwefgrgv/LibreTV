'use client';

import { useEffect, useRef, useState } from 'react';

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform float uYaw;      // 弧度
uniform float uPitch;    // 弧度
uniform float uFov;      // 弧度（垂直视角）
uniform float uAspect;

const float PI = 3.141592653589793;

void main() {
  float cy = cos(uYaw), sy = sin(uYaw);
  float cp = cos(uPitch), sp = sin(uPitch);
  vec3 forward = vec3(sy * cp, sp, cy * cp);
  vec3 right = vec3(cy, 0.0, -sy);
  // cross(forward, right) 才朝上；写成 cross(right, forward) 会把实景上下颠倒
  vec3 up = cross(forward, right);
  float t = tan(uFov * 0.5);
  vec3 dir = normalize(forward + right * (vUv.x * t * uAspect) + up * (vUv.y * t));
  float lon = atan(dir.x, dir.z);
  float lat = asin(clamp(dir.y, -1.0, 1.0));
  // 全景图中心 u=0.5 对应正前方
  float u = fract(lon / (2.0 * PI) + 0.5);
  float v = 0.5 + lat / PI;
  gl_FragColor = texture2D(uTex, vec2(u, v));
}`;

export type PanoLink = { id: string; lat: number; lng: number; yaw: number };

type Props = {
  panoid: string;
  initialYaw?: number;
  /** 每次点击快捷方向按钮递增，确保拖偏后再点同一方向也能立即回正 */
  yawResetKey?: number;
  quality?: 'sd' | 'hd';
  links?: PanoLink[];
  onNavigate?: (link: PanoLink) => void;
  onYawChange?: (yaw: number) => void;
};

/**  module 级缓存：切换周围点位再切回来时无需重复拉取全景 */
const imageCache = new Map<string, HTMLImageElement>();

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null;
  return sh;
}

/** 归一化到 [-180, 180) 的角度差 */
function angleDiff(target: number, current: number) {
  return (((target - current + 540) % 360) + 360) % 360 - 180;
}

export default function PanoViewer({
  panoid,
  initialYaw = 0,
  yawResetKey = 0,
  quality = 'sd',
  links = [],
  onNavigate,
  onYawChange,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const yawRef = useRef(initialYaw);
  const pitchRef = useRef(0);
  const fovRef = useRef(68);
  const dragRef = useRef<{ x: number; y: number } | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [zoom, setZoom] = useState(68);
  const [yaw, setYaw] = useState(initialYaw);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    yawRef.current = initialYaw;
    pitchRef.current = 0;
    setYaw(initialYaw);
    onYawChange?.(initialYaw);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panoid]);

  useEffect(() => {
    yawRef.current = initialYaw;
    pitchRef.current = 0;
    setYaw(initialYaw);
    onYawChange?.(initialYaw);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialYaw, yawResetKey]);

  useEffect(() => {
    let cancelled = false;
    let raf = 0;
    let gl: WebGLRenderingContext | null = null;
    let texture: WebGLTexture | null = null;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const cacheKey = `${panoid}:${quality}`;
    let sourceImg: HTMLImageElement | null = imageCache.get(cacheKey) || null;
    const start = () => {
      if (cancelled || !sourceImg) return;
      gl = canvas.getContext('webgl', { antialias: false, preserveDrawingBuffer: false });
      if (!gl) {
        setStatus('error');
        return;
      }
      const vs = compile(gl, gl.VERTEX_SHADER, VERT);
      const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
      if (!vs || !fs) {
        setStatus('error');
        return;
      }
      const prog = gl.createProgram();
      if (!prog) {
        setStatus('error');
        return;
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        setStatus('error');
        return;
      }
      gl.useProgram(prog);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const aPos = gl.getAttribLocation(prog, 'aPos');
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

      texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      // 水平 360° 首尾相接必须用 REPEAT，否则接缝处会出现明显竖线；垂直保持 CLAMP_TO_EDGE 防极点串色
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, sourceImg);

      const uYaw = gl.getUniformLocation(prog, 'uYaw');
      const uPitch = gl.getUniformLocation(prog, 'uPitch');
      const uFov = gl.getUniformLocation(prog, 'uFov');
      const uAspect = gl.getUniformLocation(prog, 'uAspect');
      setStatus('ready');

      const draw = () => {
        if (cancelled || !gl) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
        const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        gl.viewport(0, 0, w, h);
        gl.uniform1f(uYaw, (yawRef.current * Math.PI) / 180);
        gl.uniform1f(uPitch, (pitchRef.current * Math.PI) / 180);
        gl.uniform1f(uFov, (fovRef.current * Math.PI) / 180);
        gl.uniform1f(uAspect, w / h);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        raf = requestAnimationFrame(draw);
      };
      raf = requestAnimationFrame(draw);
    };

    if (sourceImg && sourceImg.complete && sourceImg.naturalWidth > 0) {
      start();
    } else {
      setStatus('loading');
      const next = sourceImg || new Image();
      sourceImg = next;
      next.crossOrigin = 'anonymous';
      next.onload = () => {
        imageCache.set(cacheKey, next);
        start();
      };
      next.onerror = () => {
        if (!cancelled) setStatus('error');
      };
      if (!next.src) {
        next.src = `/api/map/streetview-photo?panoid=${encodeURIComponent(panoid)}&mode=pano${quality === 'hd' ? '&quality=hd' : ''}`;
      }
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      if (gl && texture) gl.deleteTexture(texture);
    };
  }, [panoid, quality, reloadKey]);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const last = dragRef.current;
    if (!last) return;
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    dragRef.current = { x: e.clientX, y: e.clientY };
    // 自然抓拖方向：向右拖景物右移（视线左转），向下拖景物下移（视线抬头）
    yawRef.current -= dx * 0.22;
    pitchRef.current = Math.max(-89, Math.min(89, pitchRef.current + dy * 0.18));
    setYaw(yawRef.current);
    onYawChange?.(yawRef.current);
  };
  const onPointerUp = () => {
    dragRef.current = null;
  };
  const stepZoom = (delta: number) => {
    fovRef.current = Math.max(35, Math.min(100, fovRef.current + delta));
    setZoom(Math.round(fovRef.current));
  };

  // 非 passive 滚轮监听，避免缩放全景时触发外层滚动或浏览器 passive 告警
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      fovRef.current = Math.max(35, Math.min(100, fovRef.current + e.deltaY * 0.035));
      setZoom(Math.round(fovRef.current));
    };
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      const key = e.key.toLowerCase();
      const look = key === 'arrowleft' || key === 'a' ? -4
        : key === 'arrowright' || key === 'd' ? 4
        : 0;
      const tilt = key === 'arrowup' || key === 'w' ? 3
        : key === 'arrowdown' || key === 's' ? -3
        : 0;
      if (!look && !tilt && key !== '+' && key !== '=' && key !== '-' && key !== '_') return;
      e.preventDefault();
      if (look) {
        yawRef.current += look;
        setYaw(yawRef.current);
        onYawChange?.(yawRef.current);
      }
      if (tilt) pitchRef.current = Math.max(-89, Math.min(89, pitchRef.current + tilt));
      if (key === '+' || key === '=') stepZoom(-8);
      if (key === '-' || key === '_') stepZoom(8);
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [onYawChange]);

  /** 视野内可见的相邻街景点：像 Google 街景一样把「前进箭头」贴在路面上 */
  const visibleLinks = links
    .map((l) => ({ link: l, diff: angleDiff(l.yaw, yaw) }))
    .filter((v) => Math.abs(v.diff) <= 58)
    .sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff))
    .slice(0, 5);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg bg-black">
      <canvas
        ref={canvasRef}
        className={`h-full w-full touch-none ${status === 'ready' ? 'cursor-grab active:cursor-grabbing' : 'opacity-0'}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      />
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center text-xs text-white/80">
          ⏳ 正在加载{quality === 'hd' ? '高清' : ''} 360° 街景全景…
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-white/80">
          <span>360° 全景加载失败，可看下方方向照片</span>
          <button className="rounded border border-white/30 px-2 py-1 hover:bg-white/10" onClick={() => setReloadKey((k) => k + 1)}>
            ↻ 重试
          </button>
        </div>
      )}
      {status === 'ready' && visibleLinks.length > 0 && (
        <div className="pointer-events-none absolute inset-0">
          {visibleLinks.map(({ link, diff }) => (
            <button
              key={link.id}
              className="pointer-events-auto absolute bottom-[22%] flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-full border border-white/70 bg-black/55 text-lg text-white shadow-lg backdrop-blur transition-transform hover:scale-125 hover:bg-black/80"
              style={{ left: `${Math.max(8, Math.min(92, 50 + diff * 0.75))}%`, transform: `translateX(-50%) rotate(${diff}deg)` }}
              title="沿道路前进到下一街景点"
              onClick={() => onNavigate?.(link)}
            >
              ▲
            </button>
          ))}
        </div>
      )}
      {status === 'ready' && (
        <>
          <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/55 px-2 py-1 text-[10px] text-white/90">
            拖动或方向键 / WASD 环视 360° · 滚轮缩放{quality === 'hd' ? ' · 高清' : ''} · © Google
          </div>
          <div className="absolute bottom-2 right-2 flex gap-1">
            <button className="rounded bg-black/60 px-2 py-1 text-[11px] text-white hover:bg-black/80" onClick={() => stepZoom(-10)} title="放大">
              ＋
            </button>
            <button className="rounded bg-black/60 px-2 py-1 text-[11px] text-white hover:bg-black/80" onClick={() => stepZoom(10)} title="缩小">
              －
            </button>
            <button
              className="rounded bg-black/60 px-2 py-1 text-[11px] text-white hover:bg-black/80"
              onClick={() => {
                yawRef.current = initialYaw;
                pitchRef.current = 0;
                setYaw(initialYaw);
                onYawChange?.(initialYaw);
              }}
              title="回正"
            >
              ⟲ {zoom}°
            </button>
          </div>
        </>
      )}
    </div>
  );
}
