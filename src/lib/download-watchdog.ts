/**
 * 下载链路的三个鲁棒性原语。单独成模块是为了能在不发真实请求的前提下测准——
 * 之前线上出现过「界面一直显示下载中 13%、实际 33 分钟零网络活动」的静默停摆，
 * 根因是分片签名地址过期后一片也取不到，而调用链既不报错也不重取地址。
 *
 * 边界说明（诚实起见）：若整张标签页被浏览器冻结（后台 tab freeze），
 * 这里的 setInterval 同样不会执行，客户端无法自救——那种情况只能靠
 * 服务端下载器。本模块解决的是「标签页仍活着但地址失效 / 连接挂死」。
 */

/** 判定「地址失效」类错误：4xx / 源站缺失 / 防盗链，而不是网络抖动 */
export function isExpiredAddressError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /源站缺失|防盗链|HTTP 4\d\d|\b40[0-9]\b|not found|forbidden/i.test(msg);
}

export interface StallWatchdogOptions {
  /** 连续多久没有新分片完成即判定停滞，默认 60s */
  stallMs?: number;
  /** 检查间隔，默认 5s */
  intervalMs?: number;
  /** 注入时钟，便于单测 */
  now?: () => number;
}

/**
 * 停滞看门狗：判据是「完全没有字节流动」而不是「分片没下完」——
 * 慢源一块下 90 秒属于正常，只有所有连接都不再吐数据才算死。
 * 计时起点由调用方在「收到字节 / 分片完成 / 命中缓存」时 touch，
 * 不能用「请求发出」打点，否则并发排队会被误判成停滞。
 */
export class StallWatchdog {
  readonly stallMs: number;
  private readonly intervalMs: number;
  private readonly now: () => number;
  private lastAt: number;
  private timer: ReturnType<typeof setInterval> | undefined;
  private fired = false;

  constructor(opts: StallWatchdogOptions = {}) {
    this.stallMs = opts.stallMs ?? 60_000;
    this.intervalMs = opts.intervalMs ?? 5_000;
    this.now = opts.now ?? (() => Date.now());
    this.lastAt = this.now();
  }

  /** 有新分片落盘就重置；同时解除已触发标记，允许后续再次告警 */
  touch(): void {
    this.lastAt = this.now();
    this.fired = false;
  }

  idleMs(): number {
    return Math.max(0, this.now() - this.lastAt);
  }

  isStalled(): boolean {
    return this.idleMs() >= this.stallMs;
  }

  /**
   * 开始巡检。同一段停滞只回调一次（避免反复 abort / 刷屏），
   * 调用 touch() 后重新武装。
   */
  start(onStall: (idleMs: number) => void): void {
    this.stop();
    this.timer = setInterval(() => {
      if (this.fired || !this.isStalled()) return;
      this.fired = true;
      onStall(this.idleMs());
    }, this.intervalMs);
  }

  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }
}

export interface FailureBurstOptions {
  /** 统计窗口，默认 20s */
  windowMs?: number;
  /** 窗口内达到该次数即认为地址批量失效，默认 4 */
  threshold?: number;
  now?: () => number;
}

/**
 * 地址失效风暴计数：窗口内连续多次「确定性 4xx」才判定签名过期，
 * 避免偶发单个边缘节点 404 就触发整表重取。
 */
export class FailureBurst {
  private readonly windowMs: number;
  private readonly threshold: number;
  private readonly now: () => number;
  private hits: number[] = [];

  constructor(opts: FailureBurstOptions = {}) {
    this.windowMs = opts.windowMs ?? 20_000;
    this.threshold = opts.threshold ?? 4;
    this.now = opts.now ?? (() => Date.now());
  }

  record(at?: number): void {
    this.hits.push(at ?? this.now());
    this.trim();
  }

  private trim(): void {
    const floor = (at?: number) => (at ?? this.now()) - this.windowMs;
    const limit = floor();
    this.hits = this.hits.filter((t) => t >= limit);
  }

  count(): number {
    this.trim();
    return this.hits.length;
  }

  looksExpired(): boolean {
    return this.count() >= this.threshold;
  }

  reset(): void {
    this.hits = [];
  }
}

/**
 * 动态并发闸门。worker 数量固定（重建 worker 池代价大），用闸门限制
 * 真正在途的请求数——检测到地址失效风暴时把并发压到 4，避免 16 路
 * 同时撞死；不做「重开 worker」这种会丢在途请求的动作。
 */
export class DynamicGate {
  private capacity: number;
  private active = 0;
  private waiters: Array<() => void> = [];

  constructor(capacity: number) {
    this.capacity = Math.max(1, Math.floor(capacity) || 1);
  }

  get limit(): number {
    return this.capacity;
  }

  get inFlight(): number {
    return this.active;
  }

  get queued(): number {
    return this.waiters.length;
  }

  setCapacity(n: number): void {
    const next = Math.max(1, Math.floor(n));
    this.capacity = Number.isFinite(next) ? next : 1;
    this.drain();
  }

  private drain(): void {
    while (this.active < this.capacity && this.waiters.length > 0) {
      const wake = this.waiters.shift();
      if (!wake) break;
      this.active += 1;
      wake();
    }
  }

  acquire(): Promise<void> {
    if (this.active < this.capacity) {
      this.active += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  release(): void {
    this.active = Math.max(0, this.active - 1);
    this.drain();
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }
}
