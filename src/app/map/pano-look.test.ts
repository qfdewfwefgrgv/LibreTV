import { describe, expect, it } from 'vitest';
import { panoSampleUv } from './pano-look';

describe('street-view panorama orientation', () => {
  it('屏幕上方看到天空，屏幕下方看到地面，不能上下颠倒', () => {
    const up = panoSampleUv({ yawDeg: 0, pitchDeg: 0, fovDeg: 68, aspect: 1.6, ndcX: 0, ndcY: 0.8 });
    const down = panoSampleUv({ yawDeg: 0, pitchDeg: 0, fovDeg: 68, aspect: 1.6, ndcX: 0, ndcY: -0.8 });
    expect(up.v).toBeGreaterThan(0.55);
    expect(down.v).toBeLessThan(0.45);
  });

  it('向右转头后，原来正前方的景物移到画面左侧', () => {
    const center = panoSampleUv({ yawDeg: 0, pitchDeg: 0, fovDeg: 68, aspect: 1.6, ndcX: 0, ndcY: 0 });
    const turned = panoSampleUv({ yawDeg: 40, pitchDeg: 0, fovDeg: 68, aspect: 1.6, ndcX: 0, ndcY: 0 });
    expect(center.u).toBeCloseTo(0.5, 2);
    expect(turned.u).toBeGreaterThan(center.u);
  });
});
