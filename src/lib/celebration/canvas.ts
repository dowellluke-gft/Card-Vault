import {
  MAX_DEVICE_PIXEL_RATIO,
  MAX_LIVE_PARTICLES,
  type CelebrationTier,
} from './tiers';

export type CelebrateOrigin = { x: number; y: number };

type Particle = {
  kind: 'confetti' | 'spark' | 'shimmer';
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  w: number;
  h: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  drag: number;
};

type Rocket = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  explodeAt: number;
  color: string;
  sparkCount: number;
};

type Session = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  particles: Particle[];
  rockets: Rocket[];
  startedAt: number;
  lastFrame: number;
  durationMs: number;
  tier: CelebrationTier;
  origin: CelebrateOrigin;
  reduced: boolean;
  raf: number;
  dpr: number;
  w: number;
  h: number;
  burstSchedule: { at: number; fired: boolean; x: number; y: number }[];
  onDone: () => void;
};

let active: Session | null = null;

const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function rand(a: number, b: number) {
  return a + Math.random() * (b - a);
}

function pick<T>(arr: readonly T[]): T {
  return arr[(Math.random() * arr.length) | 0];
}

function resolveOrigin(origin: CelebrateOrigin | null | undefined, w: number, h: number): CelebrateOrigin {
  if (origin && Number.isFinite(origin.x) && Number.isFinite(origin.y)) return origin;
  return { x: w / 2, y: h / 2 };
}

function ensureCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  let canvas = document.getElementById('cv-celebrate-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.id = 'cv-celebrate-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      position: 'fixed',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '90',
    } as CSSStyleDeclaration);
    document.body.appendChild(canvas);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2d context unavailable');
  return { canvas, ctx };
}

function sizeCanvas(session: Session) {
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DEVICE_PIXEL_RATIO);
  const w = window.innerWidth;
  const h = window.innerHeight;
  session.dpr = dpr;
  session.w = w;
  session.h = h;
  session.canvas.width = Math.max(1, Math.floor(w * dpr));
  session.canvas.height = Math.max(1, Math.floor(h * dpr));
  session.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function pushParticle(session: Session, p: Particle) {
  if (session.particles.length >= MAX_LIVE_PARTICLES) return;
  session.particles.push(p);
}

function spawnConfettiBurst(
  session: Session,
  count: number,
  ox: number,
  oy: number,
  opts: { spread?: number; speedMin?: number; speedMax?: number; upward?: boolean; side?: 'left' | 'right' | 'center' } = {},
) {
  const {
    spread = Math.PI * 2,
    speedMin = 2,
    speedMax = 9,
    upward = false,
    side = 'center',
  } = opts;
  const base =
    side === 'left' ? -Math.PI / 2 + 0.35 : side === 'right' ? -Math.PI / 2 - 0.35 : upward ? -Math.PI / 2 : rand(0, Math.PI * 2);
  const half = spread / 2;
  for (let i = 0; i < count; i++) {
    const angle = side === 'center' && !upward ? rand(0, Math.PI * 2) : base + rand(-half, half);
    const speed = rand(speedMin, speedMax);
    pushParticle(session, {
      kind: 'confetti',
      x: ox + rand(-6, 6),
      y: oy + rand(-6, 6),
      vx: Math.cos(angle) * speed * (side === 'left' ? 1.15 : side === 'right' ? 1.15 : 1),
      vy: Math.sin(angle) * speed - (upward || side !== 'center' ? rand(2, 6) : 0),
      rot: rand(0, Math.PI * 2),
      vr: rand(-0.25, 0.25),
      w: rand(4, 9),
      h: rand(6, 12),
      color: pick(session.tier.colors),
      life: 0,
      maxLife: session.durationMs * rand(0.55, 1),
      gravity: rand(0.12, 0.22),
      drag: 0.992,
    });
  }
}

function spawnFireworkSparks(session: Session, x: number, y: number, count: number) {
  // Bright flash at detonation so fireworks read clearly on light backgrounds.
  pushParticle(session, {
    kind: 'spark',
    x,
    y,
    vx: 0,
    vy: 0,
    rot: 0,
    vr: 0,
    w: 18,
    h: 18,
    color: '#fff8e7',
    life: 0,
    maxLife: 220,
    gravity: 0,
    drag: 1,
  });
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + rand(-0.08, 0.08);
    const speed = rand(3.2, 9);
    pushParticle(session, {
      kind: 'spark',
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      rot: 0,
      vr: 0,
      w: rand(2.5, 4.5),
      h: rand(2.5, 4.5),
      color: pick(session.tier.colors),
      life: 0,
      maxLife: rand(900, 1700),
      gravity: 0.05,
      drag: 0.988,
    });
  }
}

function spawnShimmer(session: Session, count: number) {
  for (let i = 0; i < count; i++) {
    pushParticle(session, {
      kind: 'shimmer',
      x: rand(0, session.w),
      y: rand(0, session.h * 0.7),
      vx: rand(-0.15, 0.15),
      vy: rand(-0.2, 0.05),
      rot: 0,
      vr: 0,
      w: rand(1.5, 3),
      h: rand(1.5, 3),
      color: pick(session.tier.colors),
      life: 0,
      maxLife: session.durationMs * rand(0.4, 1),
      gravity: 0,
      drag: 1,
    });
  }
}

function launchRocket(session: Session, x: number, targetY: number, sparkCount: number) {
  session.rockets.push({
    x,
    y: session.h + 8,
    vx: rand(-0.6, 0.6),
    vy: -rand(9, 13),
    explodeAt: targetY,
    color: pick(session.tier.colors),
    sparkCount,
  });
}

function seedSession(session: Session) {
  const { tier, origin, reduced, w, h } = session;
  if (reduced) {
    // Very brief, subtle pulse — a handful of soft particles, no fireworks.
    spawnConfettiBurst(session, Math.min(12, tier.particleCount), origin.x, origin.y, {
      spread: Math.PI,
      speedMin: 1,
      speedMax: 3.5,
      upward: true,
    });
    session.durationMs = Math.min(400, tier.durationMs);
    return;
  }

  const n = Math.min(tier.particleCount, MAX_LIVE_PARTICLES);

  if (tier.kind === 'confetti') {
    spawnConfettiBurst(session, n, origin.x, origin.y, {
      spread: Math.PI * 1.6,
      speedMin: tier.id === 'tiny' ? 1.5 : 2.5,
      speedMax: tier.id === 'tiny' ? 6 : 9,
      upward: true,
    });
    return;
  }

  if (tier.kind === 'cannons') {
    const left = Math.floor(n / 2);
    const right = n - left;
    spawnConfettiBurst(session, left, 0, h * 0.72, { side: 'left', spread: Math.PI * 0.55, speedMin: 8, speedMax: 16 });
    spawnConfettiBurst(session, right, w, h * 0.72, { side: 'right', spread: Math.PI * 0.55, speedMin: 8, speedMax: 16 });
    return;
  }

  // fireworks / grand: initial confetti from origin + scheduled bursts
  const confettiN = Math.floor(n * (tier.kind === 'grand' ? 0.45 : 0.55));
  spawnConfettiBurst(session, confettiN, origin.x, origin.y, {
    spread: Math.PI * 1.8,
    speedMin: 3,
    speedMax: 11,
    upward: true,
  });
  if (tier.sparkle) spawnShimmer(session, Math.min(40, Math.floor(n * 0.15)));

  const bursts = tier.fireworkBursts;
  for (let i = 0; i < bursts; i++) {
    const at = tier.kind === 'grand' ? 280 + i * 620 : 200 + i * 750;
    const x = rand(w * 0.18, w * 0.82);
    const y = rand(h * 0.18, h * 0.48);
    session.burstSchedule.push({ at, fired: false, x, y });
  }
}

function tick(now: number) {
  const session = active;
  if (!session) return;

  const elapsed = now - session.startedAt;
  const dt = Math.min(32, Math.max(8, now - session.lastFrame)) / 16.67; // ~1 at 60fps
  session.lastFrame = now;
  const { ctx, w, h, particles, rockets } = session;

  for (const b of session.burstSchedule) {
    if (!b.fired && elapsed >= b.at) {
      b.fired = true;
      const sparks = session.tier.kind === 'grand' ? 36 : 28;
      launchRocket(session, b.x, b.y, sparks);
    }
  }

  ctx.clearRect(0, 0, w, h);

  for (let i = rockets.length - 1; i >= 0; i--) {
    const r = rockets[i];
    r.x += r.vx * dt;
    r.y += r.vy * dt;
    r.vy += 0.08 * dt;
    ctx.beginPath();
    ctx.fillStyle = r.color;
    ctx.globalAlpha = 0.9;
    ctx.arc(r.x, r.y, 2.5, 0, Math.PI * 2);
    ctx.fill();
    // trail
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(r.x - r.vx * 2, r.y - r.vy * 2, 1.5, 0, Math.PI * 2);
    ctx.fill();
    if (r.y <= r.explodeAt || r.vy >= 0) {
      spawnFireworkSparks(session, r.x, r.y, r.sparkCount);
      rockets.splice(i, 1);
    }
  }

  ctx.globalAlpha = 1;
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += 16.67 * dt;
    p.vy += p.gravity * dt;
    p.vx *= Math.pow(p.drag, dt);
    p.vy *= Math.pow(p.drag, dt);
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;

    const t = p.life / p.maxLife;
    if (t >= 1 || p.y > h + 40 || p.x < -40 || p.x > w + 40) {
      particles.splice(i, 1);
      continue;
    }

    const alpha = p.kind === 'shimmer' ? 0.25 + 0.55 * Math.abs(Math.sin(elapsed / 180 + p.x)) * (1 - t) : 1 - t * t;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.fillStyle = p.color;
    if (p.kind === 'confetti') {
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  const done =
    elapsed >= session.durationMs && particles.length === 0 && rockets.length === 0 && session.burstSchedule.every((b) => b.fired);
  const timedOut = elapsed >= session.durationMs + 800;

  if (done || timedOut) {
    cleanup();
    return;
  }

  session.raf = requestAnimationFrame(tick);
}

function cleanup() {
  if (!active) return;
  cancelAnimationFrame(active.raf);
  const { canvas, onDone } = active;
  active = null;
  const ctx = canvas.getContext('2d');
  if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  canvas.remove();
  onDone();
}

/** Stop any in-flight celebration immediately. */
export function stopCelebration() {
  if (active) cleanup();
}

/**
 * Run a celebration for the given tier. Replaces any prior overlay.
 * Returns a promise that resolves when the overlay is removed.
 */
export function runCelebration(
  tier: CelebrationTier,
  origin?: CelebrateOrigin | null,
): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();

  stopCelebration();

  return new Promise((resolve) => {
    const { canvas, ctx } = ensureCanvas();
    const reduced = prefersReducedMotion();
    const now = performance.now();
    const session: Session = {
      canvas,
      ctx,
      particles: [],
      rockets: [],
      startedAt: now,
      lastFrame: now,
      durationMs: tier.durationMs,
      tier,
      origin: { x: 0, y: 0 },
      reduced,
      raf: 0,
      dpr: 1,
      w: 0,
      h: 0,
      burstSchedule: [],
      onDone: resolve,
    };
    sizeCanvas(session);
    session.origin = resolveOrigin(origin, session.w, session.h);
    seedSession(session);

    const onResize = () => {
      if (active === session) sizeCanvas(session);
    };
    window.addEventListener('resize', onResize, { passive: true });
    const prevDone = session.onDone;
    session.onDone = () => {
      window.removeEventListener('resize', onResize);
      prevDone();
    };

    active = session;
    session.raf = requestAnimationFrame(tick);
  });
}

/** Best-effort origin from a UI event or element. */
export function originFromEvent(e: { clientX?: number; clientY?: number; currentTarget?: EventTarget | null } | null | undefined): CelebrateOrigin | null {
  if (!e) return null;
  if (typeof e.clientX === 'number' && typeof e.clientY === 'number' && Number.isFinite(e.clientX)) {
    return { x: e.clientX, y: e.clientY };
  }
  const el = e.currentTarget;
  if (el && el instanceof Element) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  return null;
}

export function originFromElement(el: Element | null | undefined): CelebrateOrigin | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
