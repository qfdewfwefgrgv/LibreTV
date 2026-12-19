import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DynamicGate,
  FailureBurst,
  StallWatchdog,
  isExpiredAddressError,
} from './download-watchdog';

describe('isExpiredAddressError', () => {
  it('把「地址失效」类失败和网络抖动区分开', () => {
    expect(isExpiredAddressError(new Error('分片 12 源站缺失（HTTP 404），该来源无法完整下载，建议更换来源'))).toBe(true);
    expect(isExpiredAddressError(new Error('m3u8 拉取失败：HTTP 403'))).toBe(true);
    expect(isExpiredAddressError(new Error('源站返回了网页（text/html）而不是视频，可能被防盗链拦截'))).toBe(true);
    expect(isExpiredAddressError(new Error('读取超时（45s 无数据）'))).toBe(false);
    expect(isExpiredAddressError(new Error('响应头超时（30s 无响应）'))).toBe(false);
    expect(isExpiredAddressError(new Error('Failed to fetch'))).toBe(false);
    expect(isExpiredAddressError(undefined)).toBe(false);
    expect(isExpiredAddressError('分片 3 源站缺失')).toBe(true);
  });

  it('不能把 5xx 误判成地址过期（那是服务器抖动，重取列表没用）', () => {
    expect(isExpiredAddressError(new Error('m3u8 拉取失败：HTTP 502'))).toBe(false);
    expect(isExpiredAddressError(new Error('分片 8 下载失败（已重试 3 次：HTTP 503）'))).toBe(false);
  });
});

describe('StallWatchdog', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('按「无新分片完成」计时，未到阈值不算停滞', () => {
    let now = 1_000;
    const wd = new StallWatchdog({ stallMs: 60_000, now: () => now });
    now = 1_000 + 59_000;
    expect(wd.isStalled()).toBe(false);
    expect(wd.idleMs()).toBe(59_000);
    now = 1_000 + 60_000;
    expect(wd.isStalled()).toBe(true);
  });

  it('touch 重置计时——慢但持续的下载不会被误杀', () => {
    let now = 0;
    const wd = new StallWatchdog({ stallMs: 60_000, intervalMs: 5_000, now: () => now });
    const onStall = vi.fn();
    wd.start(onStall);
    // 每 30s 完成一片，累计 5 分钟：一直不该告警
    for (let i = 0; i < 10; i++) {
      now += 30_000;
      vi.advanceTimersByTime(30_000);
      wd.touch();
    }
    expect(onStall).not.toHaveBeenCalled();
    wd.stop();
  });

  it('真正停摆时只回调一次，恢复后重新武装', () => {
    let now = 0;
    const wd = new StallWatchdog({ stallMs: 60_000, intervalMs: 5_000, now: () => now });
    const onStall = vi.fn();
    wd.start(onStall);
    now = 61_000;
    vi.advanceTimersByTime(5_000);
    expect(onStall).toHaveBeenCalledTimes(1);
    expect(onStall.mock.calls[0][0]).toBe(61_000);
    // 继续停着不再重复告警
    now = 120_000;
    vi.advanceTimersByTime(60_000);
    expect(onStall).toHaveBeenCalledTimes(1);
    // 有产出了，重新武装后可再次告警
    wd.touch();
    now = 181_000;
    vi.advanceTimersByTime(61_000);
    expect(onStall).toHaveBeenCalledTimes(2);
    wd.stop();
  });

  it('stop 之后不再巡检', () => {
    let now = 0;
    const wd = new StallWatchdog({ stallMs: 60_000, intervalMs: 5_000, now: () => now });
    const onStall = vi.fn();
    wd.start(onStall);
    wd.stop();
    now = 200_000;
    vi.advanceTimersByTime(200_000);
    expect(onStall).not.toHaveBeenCalled();
  });
});

describe('FailureBurst', () => {
  it('窗口内达到阈值才判定地址批量失效', () => {
    const now = 0;
    const b = new FailureBurst({ windowMs: 20_000, threshold: 4, now: () => now });
    b.record();
    b.record();
    b.record();
    expect(b.count()).toBe(3);
    expect(b.looksExpired()).toBe(false);
    b.record();
    expect(b.looksExpired()).toBe(true);
  });

  it('超出窗口的旧失败要滑掉，不能无限累加', () => {
    let now = 0;
    const b = new FailureBurst({ windowMs: 20_000, threshold: 4, now: () => now });
    b.record();
    b.record();
    b.record();
    now = 25_000;
    b.record();
    expect(b.count()).toBe(1);
    expect(b.looksExpired()).toBe(false);
  });

  it('reset 清空（重取到播放列表后不该继续背着旧账）', () => {
    const b = new FailureBurst({ windowMs: 20_000, threshold: 2, now: () => 0 });
    b.record();
    b.record();
    expect(b.looksExpired()).toBe(true);
    b.reset();
    expect(b.count()).toBe(0);
    expect(b.looksExpired()).toBe(false);
  });
});

describe('DynamicGate', () => {
  it('限制同时在途数量，释放后队列继续放行', async () => {
    const gate = new DynamicGate(2);
    let active = 0;
    let peak = 0;
    const job = () =>
      gate.run(async () => {
        active += 1;
        peak = Math.max(peak, active);
        await Promise.resolve();
        await Promise.resolve();
        active -= 1;
        return 'ok';
      });
    const rs = await Promise.all([job(), job(), job(), job(), job()]);
    expect(peak).toBe(2);
    expect(rs).toEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    expect(gate.inFlight).toBe(0);
    expect(gate.queued).toBe(0);
  });

  it('run 抛错也必须释放额度，否则闸门会越缩越死', async () => {
    const gate = new DynamicGate(1);
    await expect(gate.run(async () => { throw new Error('boom'); })).rejects.toThrow('boom');
    expect(gate.inFlight).toBe(0);
    await expect(gate.run(async () => 7)).resolves.toBe(7);
  });

  it('下调容量不掐已在途的请求，只挡住新的', async () => {
    const gate = new DynamicGate(4);
    let released = 0;
    const holds = [1, 2, 3].map(() =>
      gate.run(async () => {
        await new Promise((r) => setTimeout(r, 5));
        released += 1;
        return released;
      })
    );
    await Promise.resolve();
    gate.setCapacity(1);
    expect(gate.inFlight).toBe(3); // 在途保留，不强杀
    expect(gate.limit).toBe(1);
    await Promise.all(holds);
    expect(gate.inFlight).toBe(0);
    // 现在只剩 1 个额度，新任务会排队
    let second = false;
    const a = gate.run(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return 'a';
    });
    const b = gate.run(async () => {
      second = true;
      return 'b';
    });
    expect(second).toBe(false);
    await Promise.all([a, b]);
    expect(second).toBe(true);
  });

  it('非法容量兜底为 1，不能设成 0 把自己锁死', async () => {
    const gate = new DynamicGate(0);
    expect(gate.limit).toBe(1);
    gate.setCapacity(-3);
    expect(gate.limit).toBe(1);
    gate.setCapacity(Number.NaN);
    expect(gate.limit).toBe(1);
    await expect(gate.run(async () => 'still-runs')).resolves.toBe('still-runs');
  });
});
