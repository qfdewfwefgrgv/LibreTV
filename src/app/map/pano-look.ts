/** 把屏幕坐标换算成全景图采样位置。屏幕上方必须对应天空，不能上下颠倒。 */
export function panoSampleUv(input: {
  yawDeg: number;
  pitchDeg: number;
  fovDeg: number;
  aspect: number;
  ndcX: number;
  ndcY: number;
}): { u: number; v: number } {
  const yaw = (input.yawDeg * Math.PI) / 180;
  const pitch = (input.pitchDeg * Math.PI) / 180;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const forward = [sy * cp, sp, cy * cp] as const;
  const right = [cy, 0, -sy] as const;
  // cross(forward, right) 才是朝上；反过来会把天空和地面颠倒
  const up = [
    forward[1] * right[2] - forward[2] * right[1],
    forward[2] * right[0] - forward[0] * right[2],
    forward[0] * right[1] - forward[1] * right[0],
  ] as const;
  const t = Math.tan(((input.fovDeg * Math.PI) / 180) * 0.5);
  const dir = [
    forward[0] + right[0] * (input.ndcX * t * input.aspect) + up[0] * (input.ndcY * t),
    forward[1] + right[1] * (input.ndcX * t * input.aspect) + up[1] * (input.ndcY * t),
    forward[2] + right[2] * (input.ndcX * t * input.aspect) + up[2] * (input.ndcY * t),
  ];
  const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const lon = Math.atan2(dir[0] / len, dir[2] / len);
  const lat = Math.asin(Math.max(-1, Math.min(1, dir[1] / len)));
  const u = ((lon / (2 * Math.PI) + 0.5) % 1 + 1) % 1;
  const v = 0.5 + lat / Math.PI;
  return { u, v };
}
