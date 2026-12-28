import { useEffect, useRef } from 'react';
import type { SeasonId } from '../data/seasons';

interface SeasonalEffectsCanvasProps {
  season: SeasonId;
}

interface Flake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  rot: number;
  vrot: number;
  phase: number;
  alpha: number;
  variant: number;
  color: string;
}

interface BokehOrb {
  xFrac: number;
  yFrac: number;
  r: number;
  phase: number;
  speed: number;
  hue: 'gold' | 'berry';
}

const AUTUMN_COLORS = ['#C85A28', '#A64322', '#D49234', '#8F2D2A', '#B8692C'];
const SPRING_COLORS = ['#F4C6D2', '#F9DCE3', '#FFF5F7', '#EBB1C1'];

function drawSnowflake(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const cx = Math.cos(a) * r;
    const cy = Math.sin(a) * r;
    ctx.moveTo(0, 0);
    ctx.lineTo(cx, cy);
    // Tiny crystalline side branches
    const bx = Math.cos(a) * (r * 0.58);
    const by = Math.sin(a) * (r * 0.58);
    const bl = r * 0.34;
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a + 0.72) * bl, by + Math.sin(a + 0.72) * bl);
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(a - 0.72) * bl, by + Math.sin(a - 0.72) * bl);
  }
  ctx.stroke();
}

function drawPetal(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.bezierCurveTo(r * 0.9, -r * 0.55, r * 0.85, r * 0.75, 0, r);
  ctx.bezierCurveTo(-r * 0.85, r * 0.75, -r * 0.9, -r * 0.55, 0, -r);
  ctx.fill();
}

function drawMapleLeaf(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.15);
  ctx.lineTo(r * 0.28, -r * 0.38);
  ctx.lineTo(r * 0.98, -r * 0.52);
  ctx.lineTo(r * 0.58, -r * 0.05);
  ctx.lineTo(r * 1.02, r * 0.22);
  ctx.lineTo(r * 0.36, r * 0.36);
  ctx.lineTo(r * 0.44, r * 0.82);
  ctx.lineTo(0, r * 0.56);
  ctx.lineTo(-r * 0.44, r * 0.82);
  ctx.lineTo(-r * 0.36, r * 0.36);
  ctx.lineTo(-r * 1.02, r * 0.22);
  ctx.lineTo(-r * 0.58, -r * 0.05);
  ctx.lineTo(-r * 0.98, -r * 0.52);
  ctx.lineTo(-r * 0.28, -r * 0.38);
  ctx.closePath();
  ctx.fill();
  // Delicate stem
  ctx.lineWidth = Math.max(0.8, r * 0.1);
  ctx.beginPath();
  ctx.moveTo(0, r * 0.45);
  ctx.lineTo(0, r * 1.1);
  ctx.stroke();
}

function drawOakLeaf(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.1);
  ctx.bezierCurveTo(r * 0.8, -r * 0.8, r * 0.95, -r * 0.15, r * 0.45, r * 0.35);
  ctx.bezierCurveTo(r * 0.3, r * 0.65, r * 0.15, r * 0.8, 0, r * 0.95);
  ctx.bezierCurveTo(-r * 0.15, r * 0.8, -r * 0.3, r * 0.65, -r * 0.45, r * 0.35);
  ctx.bezierCurveTo(-r * 0.95, -r * 0.15, -r * 0.8, -r * 0.8, 0, -r * 1.1);
  ctx.fill();
  ctx.lineWidth = Math.max(0.7, r * 0.08);
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.75);
  ctx.lineTo(0, r * 1.1);
  ctx.stroke();
}

export function SeasonalEffectsCanvas({ season }: SeasonalEffectsCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let w = window.innerWidth;
    let h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const count =
      season === 'winter' ? 68 : season === 'spring' ? 48 : season === 'summer' ? 44 : 42;

    const items: Flake[] = Array.from({ length: count }, (_, i) => {
      if (season === 'winter') {
        const isStar = i % 3 === 0;
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          r: isStar ? 5 + Math.random() * 6 : 2 + Math.random() * 3.2,
          vy: 18 + Math.random() * 28,
          vx: -8 + Math.random() * 16,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.65,
          phase: Math.random() * Math.PI * 2,
          alpha: isStar ? 0.68 + Math.random() * 0.25 : 0.72 + Math.random() * 0.25,
          variant: isStar ? 1 : 0,
          color: '#FFFFFF',
        };
      }
      if (season === 'spring') {
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          r: 5 + Math.random() * 6.5,
          vy: 22 + Math.random() * 26,
          vx: 14 + Math.random() * 22,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 1.4,
          phase: Math.random() * Math.PI * 2,
          alpha: 0.72 + Math.random() * 0.24,
          variant: 0,
          color: SPRING_COLORS[i % SPRING_COLORS.length],
        };
      }
      if (season === 'summer') {
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          r: 2 + Math.random() * 4.5,
          vy: -(8 + Math.random() * 14), // drifting warmly upward
          vx: (Math.random() - 0.5) * 10,
          rot: 0,
          vrot: 0,
          phase: Math.random() * Math.PI * 2,
          alpha: 0.38 + Math.random() * 0.42,
          variant: i % 2,
          color: '#F5C469',
        };
      }
      // Autumn falling maple & oak leaves
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        r: 8 + Math.random() * 10,
        vy: 30 + Math.random() * 34,
        vx: -12 + Math.random() * 28,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 1.9,
        phase: Math.random() * Math.PI * 2,
        alpha: 0.8 + Math.random() * 0.18,
        variant: i % 2,
        color: AUTUMN_COLORS[i % AUTUMN_COLORS.length],
      };
    });

    // Warm golden Christmas fairy-light bokeh orbs framing top & corners in Winter
    const orbs: BokehOrb[] =
      season === 'winter'
        ? Array.from({ length: 20 }, (_, i) => ({
            xFrac: i < 10 ? 0.04 + (i % 10) * 0.1 + (Math.random() - 0.5) * 0.04 : i < 15 ? 0.02 + Math.random() * 0.14 : 0.84 + Math.random() * 0.14,
            yFrac: i < 10 ? 0.06 + Math.random() * 0.14 : 0.2 + Math.random() * 0.65,
            r: 10 + Math.random() * 18,
            phase: Math.random() * Math.PI * 2,
            speed: 1.2 + Math.random() * 1.5,
            hue: i % 6 === 0 ? 'berry' : 'gold',
          }))
        : [];

    let rafId = 0;
    let last = performance.now();
    let elapsed = 0;

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      elapsed += dt;

      ctx.clearRect(0, 0, w, h);

      // Summer animated diagonal golden sunbeams from top-right
      if (season === 'summer') {
        ctx.save();
        const breath = 0.85 + Math.sin(elapsed * 0.65) * 0.15;
        const sunGrad = ctx.createRadialGradient(w * 0.92, -h * 0.05, 10, w * 0.88, h * 0.04, Math.max(w, h) * 0.72);
        sunGrad.addColorStop(0, `rgba(255, 224, 150, ${0.34 * breath})`);
        sunGrad.addColorStop(0.35, `rgba(255, 214, 132, ${0.14 * breath})`);
        sunGrad.addColorStop(1, 'rgba(255, 214, 132, 0)');
        ctx.fillStyle = sunGrad;
        ctx.fillRect(0, 0, w, h);

        // Soft rotating light shafts
        const shafts = [
          { angle: 0.56, width: 150, opacity: 0.09 },
          { angle: 0.72, width: 110, opacity: 0.07 },
          { angle: 0.88, width: 185, opacity: 0.065 },
        ];
        ctx.translate(w * 0.95, -40);
        for (let i = 0; i < shafts.length; i++) {
          const sh = shafts[i];
          const sway = Math.sin(elapsed * 0.4 + i * 1.4) * 0.03;
          ctx.save();
          ctx.rotate(sh.angle + sway);
          const sg = ctx.createLinearGradient(0, 0, 0, Math.max(w, h) * 1.2);
          sg.addColorStop(0, `rgba(255, 232, 168, ${sh.opacity * breath})`);
          sg.addColorStop(0.7, `rgba(255, 232, 168, ${sh.opacity * 0.25})`);
          sg.addColorStop(1, 'rgba(255, 232, 168, 0)');
          ctx.fillStyle = sg;
          ctx.fillRect(-sh.width / 2, 0, sh.width, Math.max(w, h) * 1.2);
          ctx.restore();
        }
        ctx.restore();
      }

      // Winter warm golden Christmas fairy-light bokeh twinkle
      if (season === 'winter') {
        for (const orb of orbs) {
          const pulse = 0.45 + 0.55 * (Math.sin(elapsed * orb.speed + orb.phase) * 0.5 + 0.5);
          const ox = orb.xFrac * w;
          const oy = orb.yFrac * h;
          const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, orb.r);
          if (orb.hue === 'berry') {
            g.addColorStop(0, `rgba(220, 92, 102, ${0.32 * pulse})`);
            g.addColorStop(0.6, `rgba(184, 74, 88, ${0.1 * pulse})`);
            g.addColorStop(1, 'rgba(184, 74, 88, 0)');
          } else {
            g.addColorStop(0, `rgba(255, 234, 170, ${0.58 * pulse})`);
            g.addColorStop(0.45, `rgba(255, 212, 128, ${0.22 * pulse})`);
            g.addColorStop(1, 'rgba(255, 212, 128, 0)');
          }
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(ox, oy, orb.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Falling / floating particles
      for (const p of items) {
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin(elapsed * 0.9 + p.phase) * (season === 'autumn' ? 28 : 16)) * dt;
        p.rot += p.vrot * dt;

        if (p.vy > 0 && p.y > h + 28) {
          p.y = -24;
          p.x = Math.random() * w;
        } else if (p.vy < 0 && p.y < -20) {
          p.y = h + 16;
          p.x = Math.random() * w;
        }
        if (p.x > w + 28) p.x = -24;
        if (p.x < -28) p.x = w + 24;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = p.alpha;

        if (season === 'winter') {
          if (p.variant === 1) {
            ctx.rotate(p.rot);
            // Faint frosty ice-blue halo stroke so snowflakes pop cleanly over bright winter ivory
            ctx.strokeStyle = 'rgba(130, 165, 198, 0.52)';
            ctx.lineWidth = 2.0;
            ctx.lineCap = 'round';
            drawSnowflake(ctx, p.r);
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
            ctx.lineWidth = 1.1;
            drawSnowflake(ctx, p.r);
          } else {
            ctx.fillStyle = 'rgba(160, 188, 214, 0.35)';
            ctx.beginPath();
            ctx.arc(0, 0, p.r + 0.9, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
            ctx.beginPath();
            ctx.arc(0, 0, p.r, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (season === 'spring') {
          ctx.rotate(p.rot);
          const flutter = 0.55 + 0.45 * Math.abs(Math.sin(elapsed * 1.8 + p.phase));
          ctx.scale(flutter, 1);
          ctx.fillStyle = p.color;
          drawPetal(ctx, p.r);
        } else if (season === 'summer') {
          const twinkle = 0.55 + 0.45 * Math.sin(elapsed * 2.4 + p.phase);
          ctx.globalAlpha = p.alpha * twinkle;
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 2.2);
          g.addColorStop(0, 'rgba(255, 240, 190, 0.95)');
          g.addColorStop(0.5, 'rgba(235, 185, 88, 0.4)');
          g.addColorStop(1, 'rgba(235, 185, 88, 0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, p.r * 2.2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Autumn tumbling maple & oak leaves
          ctx.rotate(p.rot);
          const tumble = 0.45 + 0.55 * Math.abs(Math.cos(elapsed * 1.6 + p.phase));
          ctx.scale(tumble, 1);
          ctx.fillStyle = p.color;
          ctx.strokeStyle = 'rgba(92, 42, 22, 0.45)';
          if (p.variant === 0) {
            drawMapleLeaf(ctx, p.r);
          } else {
            drawOakLeaf(ctx, p.r);
          }
        }

        ctx.restore();
      }
    };

    tick();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [season]);

  return <canvas ref={canvasRef} className="seasonal-fx-canvas no-print" aria-hidden="true" />;
}
