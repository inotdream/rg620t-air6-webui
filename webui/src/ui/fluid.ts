/**
 * Apple Fluid Interfaces 物理与手势核心引擎（零依赖，专为路由器端 WebUI 精简）。
 *
 * 参考 WWDC *Designing Fluid Interfaces*：
 * - 弹簧参数使用 designer-friendly 的 dampingRatio + response（而非裸 stiffness/damping）
 * - 随时可打断：始终从当前 presentation value 出发并继承实时速度
 * - 速度接力（velocity handoff）与动量投影（project）
 * - 软边界橡皮筋阻尼（rubberband）
 * - 自动尊重系统 prefers-reduced-motion 偏好
 */

export interface SpringConfig {
  /** 阻尼比：1.0 = 临界阻尼无过冲；< 1.0 = 带轻微弹跳（仅用于手势动量） */
  damping: number;
  /** 响应时间（秒），不是固定时长；值越小越跟手 */
  response: number;
  /** 收敛阈值（位移） */
  precision?: number;
}

/** 默认 UI 弹簧：临界阻尼，无过冲，用于控件状态切换与指示器 */
export const SPRING_DEFAULT: SpringConfig = {
  damping: 1.0,
  response: 0.34,
  precision: 0.01,
};

/** 轻快弹簧：用于小型滑块、微交互归位 */
export const SPRING_SNAPPY: SpringConfig = {
  damping: 1.0,
  response: 0.26,
  precision: 0.01,
};

/** 手势抽屉/浮层弹簧：带轻微动量弹性，适合拖拽松手接力 */
export const SPRING_SHEET: SpringConfig = {
  damping: 0.86,
  response: 0.32,
  precision: 0.05,
};

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Apple 官方动量投影函数（指数衰减，非物理教科书 v²/2a）：
 * 根据松手瞬时速度（px/s）预测惯性停止位置。
 * decelerationRate ≈ 0.998 为标准滚动手感，0.99 更干脆。
 */
export function project(initialVelocity: number, decelerationRate = 0.998): number {
  return ((initialVelocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Apple 软边界橡皮筋阻尼：
 * 拖出边界越远，阻力越大，避免生硬的“卡死感”。
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/**
 * 短窗口指针速度追踪器：记录最近 ~100ms 的位置样本，避免单帧噪声。
 */
export class VelocityTracker {
  private samples: Array<{ pos: number; time: number }> = [];

  reset(pos: number, time = performance.now()): void {
    this.samples = [{ pos, time }];
  }

  add(pos: number, time = performance.now()): void {
    this.samples.push({ pos, time });
    const cutoff = time - 110;
    while (this.samples.length > 2 && this.samples[0].time < cutoff) {
      this.samples.shift();
    }
  }

  /** 返回估算瞬时速度（px/s） */
  velocity(now = performance.now()): number {
    if (this.samples.length < 2) return 0;
    const latest = this.samples[this.samples.length - 1];
    // 若手指松开前已停顿超过 90ms，视为速度归零
    if (now - latest.time > 90) return 0;
    const first = this.samples[0];
    const dt = (latest.time - first.time) / 1000;
    if (dt <= 0.001) return 0;
    return (latest.pos - first.pos) / dt;
  }
}

/**
 * 可随时打断、支持速度接力的单轴物理弹簧。
 * 使用半隐式欧拉子步积分保证任意刷新率（60/120Hz）下稳定收敛。
 */
export class SpringValue {
  value: number;
  velocity = 0;
  target: number;
  private rafId: number | null = null;
  private lastTime = 0;
  private config: SpringConfig;
  private onUpdate: (value: number) => void;
  private onRest?: (value: number) => void;

  constructor(initial: number, onUpdate: (value: number) => void, config: SpringConfig = SPRING_DEFAULT) {
    this.value = initial;
    this.target = initial;
    this.config = config;
    this.onUpdate = onUpdate;
  }

  /** 立即跳转到指定值（用于 1:1 拖拽追踪或初始化） */
  jump(value: number): void {
    this.stop();
    this.value = value;
    this.target = value;
    this.velocity = 0;
    this.onUpdate(value);
  }

  /** 设定新目标；可选传入外部松手速度以实现无缝 velocity handoff */
  animateTo(
    target: number,
    options?: { velocity?: number; config?: SpringConfig; onRest?: (value: number) => void },
  ): void {
    this.target = target;
    if (options?.config) this.config = options.config;
    if (typeof options?.velocity === 'number' && Number.isFinite(options.velocity)) {
      this.velocity = options.velocity;
    }
    this.onRest = options?.onRest;

    if (prefersReducedMotion()) {
      this.jump(target);
      this.onRest?.(target);
      return;
    }

    if (this.rafId === null) {
      this.lastTime = performance.now();
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private tick = (now: number): void => {
    const rawDt = Math.min(0.064, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    const { damping, response, precision = 0.01 } = this.config;
    const omega = (2 * Math.PI) / Math.max(0.05, response);
    const stiffness = omega * omega;
    const dampingCoeff = 2 * damping * omega;

    // 按 <= 4ms 子步积分，保证 60Hz/120Hz 物理一致性
    const steps = Math.max(1, Math.ceil(rawDt / 0.004));
    const dt = rawDt / steps;

    for (let i = 0; i < steps; i++) {
      const displacement = this.value - this.target;
      const accel = -stiffness * displacement - dampingCoeff * this.velocity;
      this.velocity += accel * dt;
      this.value += this.velocity * dt;
    }

    const done =
      Math.abs(this.value - this.target) <= precision && Math.abs(this.velocity) <= precision * 10;

    if (done) {
      this.value = this.target;
      this.velocity = 0;
      this.rafId = null;
      this.onUpdate(this.value);
      this.onRest?.(this.value);
      return;
    }

    this.onUpdate(this.value);
    this.rafId = requestAnimationFrame(this.tick);
  };
}
