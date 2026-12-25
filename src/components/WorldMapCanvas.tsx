import { useEffect, useRef, useState } from 'react';
import { CONTINENTS } from '../data/continents.ts';
import { COUNTRIES, getCountryById } from '../data/countries.ts';
import { formatCount, formatDuration, type RankedCountry } from '../utils/gameLogic.ts';

interface FlightTrail {
  fromId: string;
  toId: string;
  startedAt: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface Snowflake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
}

export interface WorldMapCanvasProps {
  rankedCountries: RankedCountry[];
  leaderId: string | null;
  selectedId: string;
  flightEvent: { fromId: string; toId: string; nonce: number } | null;
  ambientMode?: boolean;
  onSelectCountry?: (countryId: string) => void;
  onTapSelected?: () => void;
}

interface Point {
  x: number;
  y: number;
}

function evalQuadBezier(p1: Point, p2: Point, t: number): { x: number; y: number; dx: number; dy: number } {
  const mx = (p1.x + p2.x) * 0.5;
  const my = (p1.y + p2.y) * 0.5;
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const cx = mx;
  const cy = my - Math.min(115, dist * 0.3);
  const u = 1 - t;
  return {
    x: u * u * p1.x + 2 * u * t * cx + t * t * p2.x,
    y: u * u * p1.y + 2 * u * t * cy + t * t * p2.y,
    dx: 2 * u * (cx - p1.x) + 2 * t * (p2.x - cx),
    dy: 2 * u * (cy - p1.y) + 2 * t * (p2.y - cy),
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawSantaSleigh(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  timeSec: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 26);
  glow.addColorStop(0, 'rgba(255, 225, 146, 0.72)');
  glow.addColorStop(0.45, 'rgba(244, 193, 82, 0.25)');
  glow.addColorStop(1, 'rgba(244, 193, 82, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.fill();

  // Golden rein
  ctx.strokeStyle = 'rgba(255, 225, 146, 0.78)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(4, -1);
  ctx.lineTo(18, 0);
  ctx.stroke();

  // Runners
  ctx.strokeStyle = '#f4c152';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-13, 6);
  ctx.lineTo(4, 6);
  ctx.quadraticCurveTo(9, 6, 9, 2);
  ctx.stroke();

  // Sleigh body
  ctx.fillStyle = '#e04848';
  ctx.strokeStyle = '#ffe192';
  ctx.lineWidth = 1;
  drawRoundedRect(ctx, -12, -2, 16, 6.5, 3);
  ctx.fill();
  ctx.stroke();

  // Santa silhouette
  ctx.fillStyle = '#e04848';
  ctx.beginPath();
  ctx.arc(-5, -4, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-9, -6, 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffd7bd';
  ctx.beginPath();
  ctx.arc(-2.5, -4, 2.2, 0, Math.PI * 2);
  ctx.fill();

  // Reindeer
  const bob = Math.sin(timeSec * 14) * 1.6;
  ctx.fillStyle = '#c88c4b';
  ctx.beginPath();
  ctx.ellipse(19, bob, 4.5, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(23.5, bob - 2.5, 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#f4d9b5';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(23.5, bob - 4.2);
  ctx.lineTo(22.5, bob - 7.5);
  ctx.moveTo(24.2, bob - 4.2);
  ctx.lineTo(26, bob - 7.2);
  ctx.stroke();

  // Rudolph nose
  ctx.fillStyle = '#ff5252';
  ctx.beginPath();
  ctx.arc(25.8, bob - 2.2, 1.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function WorldMapCanvas({
  rankedCountries,
  leaderId,
  selectedId,
  flightEvent,
  ambientMode = false,
  onSelectCountry,
  onTapSelected,
}: WorldMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hovered, setHovered] = useState<{ country: RankedCountry; x: number; y: number } | null>(
    null,
  );

  // Store latest props in refs so the animation loop never restarts unnecessarily
  const propsRef = useRef({ rankedCountries, leaderId, selectedId, ambientMode });
  propsRef.current = { rankedCountries, leaderId, selectedId, ambientMode };

  const activeFlightRef = useRef<{
    fromId: string;
    toId: string;
    startedAt: number;
    duration: number;
  } | null>(null);
  const historyRef = useRef<FlightTrail[]>([]);
  const sparksRef = useRef<Spark[]>([]);
  const snowRef = useRef<Snowflake[]>([]);
  const lastNonceRef = useRef<number>(-1);
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 800, h: 420 });

  useEffect(() => {
    if (!flightEvent || flightEvent.nonce === lastNonceRef.current) return;
    lastNonceRef.current = flightEvent.nonce;
    const now = performance.now();
    activeFlightRef.current = {
      fromId: flightEvent.fromId,
      toId: flightEvent.toId,
      startedAt: now,
      duration: 1850,
    };
    historyRef.current.push({
      fromId: flightEvent.fromId,
      toId: flightEvent.toId,
      startedAt: now,
    });
    if (historyRef.current.length > 8) {
      historyRef.current = historyRef.current.slice(-8);
    }
  }, [flightEvent]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Seed snowflakes
    if (snowRef.current.length === 0) {
      snowRef.current = Array.from({ length: 42 }, () => ({
        x: Math.random(),
        y: Math.random(),
        r: 0.7 + Math.random() * 1.4,
        vy: 0.014 + Math.random() * 0.025,
        vx: -0.008 + Math.random() * 0.016,
        alpha: 0.14 + Math.random() * 0.28,
      }));
    }

    let viewW = 800;
    let viewH = 420;
    const resize = () => {
      const rect = container.getBoundingClientRect();
      viewW = Math.max(260, rect.width);
      viewH = Math.max(220, rect.height);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(viewW * dpr);
      canvas.height = Math.round(viewH * dpr);
      canvas.style.width = `${viewW}px`;
      canvas.style.height = `${viewH}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      lastSizeRef.current = { w: viewW, h: viewH };
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const project = (lon: number, lat: number): Point => {
      const padX = Math.max(20, viewW * 0.04);
      const padY = Math.max(24, viewH * 0.06);
      const usableW = viewW - padX * 2;
      const usableH = viewH - padY * 2;
      const x = padX + ((lon + 180) / 360) * usableW;
      const clampedLat = Math.max(-56, Math.min(82, lat));
      const y = padY + ((82 - clampedLat) / (82 - -56)) * usableH;
      return { x, y };
    };

    let rafId = 0;
    let prevTime = performance.now();
    const ambientRoute = ['DE', 'US', 'JP', 'BR', 'AU', 'FR', 'IS', 'ZA'];
    let ambientIdx = 0;
    let ambientSwitchAt = performance.now() + 3600;

    const frame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const timeSec = now / 1000;
      const {
        rankedCountries: ranked,
        leaderId: curLeaderId,
        selectedId: curSelectedId,
        ambientMode: isAmbient,
      } = propsRef.current;

      ctx.clearRect(0, 0, viewW, viewH);

      // Ambient landing flights when no user interaction
      if (isAmbient && now > ambientSwitchAt) {
        const fromId = ambientRoute[ambientIdx % ambientRoute.length];
        ambientIdx += 1;
        const toId = ambientRoute[ambientIdx % ambientRoute.length];
        activeFlightRef.current = { fromId, toId, startedAt: now, duration: 2800 };
        historyRef.current.push({ fromId, toId, startedAt: now });
        if (historyRef.current.length > 5) historyRef.current.shift();
        ambientSwitchAt = now + 4800;
      }

      // Graticule
      ctx.strokeStyle = 'rgba(158, 179, 200, 0.08)';
      ctx.lineWidth = 1;
      for (let lon = -150; lon <= 150; lon += 30) {
        const p1 = project(lon, 82);
        const p2 = project(lon, -56);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }
      for (let lat = -40; lat <= 70; lat += 25) {
        const p1 = project(-180, lat);
        const p2 = project(180, lat);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      }

      // Continents
      for (const poly of CONTINENTS) {
        if (poly.length < 3) continue;
        ctx.beginPath();
        poly.forEach(([lon, lat], idx) => {
          const p = project(lon, lat);
          if (idx === 0) ctx.moveTo(p.x, p.y);
          else ctx.lineTo(p.x, p.y);
        });
        ctx.closePath();
        ctx.fillStyle = 'rgba(30, 56, 84, 0.68)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(116, 152, 186, 0.25)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Fading history flight trails
      historyRef.current = historyRef.current.filter((tr) => now - tr.startedAt < 18_000);
      for (const tr of historyRef.current) {
        const age = (now - tr.startedAt) / 18_000;
        const alpha = Math.max(0, (1 - age) * 0.42);
        const from = getCountryById(tr.fromId);
        const to = getCountryById(tr.toId);
        const p1 = project(from.lon, from.lat);
        const p2 = project(to.lon, to.lat);
        ctx.strokeStyle = `rgba(244, 193, 82, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        for (let i = 0; i <= 24; i++) {
          const pt = evalQuadBezier(p1, p2, i / 24);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Build quick stats lookup
      const statsMap = new Map<string, RankedCountry>();
      for (const r of ranked) statsMap.set(r.id, r);

      // Pass 1: all 199 country dots (inactive subtle, active warm, selected teal, leader gold)
      const pendingLabels: Array<{
        text: string;
        x: number;
        y: number;
        isLeader: boolean;
        isSelected: boolean;
        placeBelow: boolean;
      }> = [];

      const activeLeaderId = isAmbient
        ? activeFlightRef.current?.toId ?? ambientRoute[ambientIdx % ambientRoute.length]
        : curLeaderId;

      for (const c of COUNTRIES) {
        const st = statsMap.get(c.id);
        const votes = st?.votes ?? 0;
        const isLeader = !isAmbient && c.id === activeLeaderId;
        const isSelected = !isAmbient && c.id === curSelectedId;
        const p = project(c.lon, c.lat);

        if (isLeader) {
          const pulse = 1 + Math.sin(timeSec * 4.2) * 0.35;
          ctx.strokeStyle = 'rgba(244, 193, 82, 0.55)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 11 * pulse, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = 'rgba(244, 193, 82, 0.22)';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 17, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#ffe192';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 6.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#07111d';
          ctx.lineWidth = 1.5;
          ctx.stroke();

          pendingLabels.push({
            text: `${c.flag} ${c.name} (${formatCount(votes)})`,
            x: p.x,
            y: p.y + 13,
            isLeader: true,
            isSelected,
            placeBelow: true,
          });
        } else if (isSelected) {
          const pulse = 1 + Math.sin(timeSec * 3.4) * 0.25;
          ctx.strokeStyle = 'rgba(63, 181, 147, 0.72)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 8.5 * pulse, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = '#3fb593';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 4.8, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#07111d';
          ctx.lineWidth = 1.2;
          ctx.stroke();

          pendingLabels.push({
            text: `${c.flag} ${c.name}`,
            x: p.x,
            y: p.y - 11,
            isLeader: false,
            isSelected: true,
            placeBelow: p.y < 36,
          });
        } else if (votes > 0) {
          const r = Math.min(4.6, 2.8 + Math.log10(votes + 1) * 0.85);
          ctx.fillStyle = 'rgba(244, 193, 82, 0.72)';
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = 'rgba(146, 171, 196, 0.42)';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 1.9, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Active Santa flight arc & sleigh position
      let santaPt: Point | null = null;
      let santaAngle = 0;

      if (activeFlightRef.current) {
        const fl = activeFlightRef.current;
        const tRaw = (now - fl.startedAt) / fl.duration;
        if (tRaw >= 1) {
          activeFlightRef.current = null;
        } else {
          const t = tRaw < 0.5 ? 2 * tRaw * tRaw : 1 - Math.pow(-2 * tRaw + 2, 2) / 2;
          const from = getCountryById(fl.fromId);
          const to = getCountryById(fl.toId);
          const p1 = project(from.lon, from.lat);
          const p2 = project(to.lon, to.lat);
          const cur = evalQuadBezier(p1, p2, t);
          santaPt = { x: cur.x, y: cur.y };
          santaAngle = Math.atan2(cur.dy, cur.dx);

          // Glowing path drawn up to t
          ctx.strokeStyle = 'rgba(255, 225, 146, 0.9)';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          const steps = Math.max(4, Math.floor(t * 28));
          for (let i = 0; i <= steps; i++) {
            const pt = evalQuadBezier(p1, p2, (i / steps) * t);
            if (i === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
          ctx.stroke();

          // Spawn golden sparks
          if (Math.random() < 0.85) {
            sparksRef.current.push({
              x: cur.x + (Math.random() - 0.5) * 4,
              y: cur.y + (Math.random() - 0.5) * 4,
              vx: -cur.dx * 0.04 + (Math.random() - 0.5) * 28,
              vy: -cur.dy * 0.04 + (Math.random() - 0.5) * 28,
              life: 0,
              maxLife: 0.45 + Math.random() * 0.45,
              color: Math.random() < 0.5 ? '#ffe192' : '#f4c152',
              size: 1.5 + Math.random() * 2,
            });
          }
        }
      }

      if (!santaPt) {
        const targetId = activeLeaderId || curSelectedId || 'DE';
        const targetCountry = getCountryById(targetId);
        const lp = project(targetCountry.lon, targetCountry.lat);
        const orbitX = Math.cos(timeSec * 1.45) * 18;
        const orbitY = Math.sin(timeSec * 2.9) * 4.5 - 24;
        santaPt = { x: lp.x + orbitX, y: Math.max(22, lp.y + orbitY) };
        santaAngle = Math.sin(timeSec * 1.45) >= 0 ? 0.06 : -0.06;
      }

      // Sparks
      const nextSparks: Spark[] = [];
      for (const s of sparksRef.current) {
        s.life += dt;
        if (s.life >= s.maxLife) continue;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        const a = 1 - s.life / s.maxLife;
        ctx.fillStyle = s.color;
        ctx.globalAlpha = a;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * a, 0, Math.PI * 2);
        ctx.fill();
        nextSparks.push(s);
      }
      ctx.globalAlpha = 1;
      sparksRef.current = nextSparks;

      // Snowfall
      for (const f of snowRef.current) {
        f.y += f.vy * dt;
        f.x += f.vx * dt;
        if (f.y > 1.02) {
          f.y = -0.02;
          f.x = Math.random();
        }
        if (f.x < -0.02) f.x = 1.02;
        if (f.x > 1.02) f.x = -0.02;
        ctx.fillStyle = `rgba(237, 244, 252, ${f.alpha})`;
        ctx.beginPath();
        ctx.arc(f.x * viewW, f.y * viewH, f.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw Santa above pins
      drawSantaSleigh(ctx, santaPt.x, santaPt.y, santaAngle, timeSec);

      // Pass 2: label pills rendered above ALL pins & sleigh glow
      if (!isAmbient) {
        ctx.font = '600 11px Inter, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Leader label drawn last so it always wins visually
        pendingLabels.sort((a, b) => Number(a.isLeader) - Number(b.isLeader));
        for (const lbl of pendingLabels) {
          const metrics = ctx.measureText(lbl.text);
          const padX = 7;
          const pillW = metrics.width + padX * 2;
          const pillH = 20;
          const clampedX = Math.max(pillW / 2 + 6, Math.min(viewW - pillW / 2 - 6, lbl.x));
          const pillY = lbl.placeBelow ? lbl.y : lbl.y - pillH;
          const clampedY = Math.max(6, Math.min(viewH - pillH - 6, pillY));

          drawRoundedRect(ctx, clampedX - pillW / 2, clampedY, pillW, pillH, 999);
          ctx.fillStyle = lbl.isLeader ? 'rgba(13, 29, 48, 0.94)' : 'rgba(10, 22, 36, 0.9)';
          ctx.fill();
          ctx.strokeStyle = lbl.isLeader ? 'rgba(244, 193, 82, 0.85)' : 'rgba(63, 181, 147, 0.75)';
          ctx.lineWidth = 1.1;
          ctx.stroke();

          ctx.fillStyle = lbl.isLeader ? '#ffe192' : '#d6f5eb';
          ctx.fillText(lbl.text, clampedX, clampedY + pillH / 2 + 0.5);
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const findNearestCountry = (clientX: number, clientY: number): { country: RankedCountry; x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const viewW = rect.width;
    const viewH = rect.height;
    const padX = Math.max(20, viewW * 0.04);
    const padY = Math.max(24, viewH * 0.06);
    const usableW = viewW - padX * 2;
    const usableH = viewH - padY * 2;

    let best: RankedCountry | null = null;
    let bestDist = 18;
    let bestPt = { x: mx, y: my };

    for (const c of rankedCountries) {
      const px = padX + ((c.lon + 180) / 360) * usableW;
      const clampedLat = Math.max(-56, Math.min(82, c.lat));
      const py = padY + ((82 - clampedLat) / (82 - -56)) * usableH;
      const d = Math.hypot(mx - px, my - py);
      if (d < bestDist) {
        bestDist = d;
        best = c;
        bestPt = { x: px, y: py };
      }
    }
    return best ? { country: best, x: bestPt.x, y: bestPt.y } : null;
  };

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden select-none"
      onPointerMove={(e) => {
        if (ambientMode) return;
        setHovered(findNearestCountry(e.clientX, e.clientY));
      }}
      onPointerLeave={() => setHovered(null)}
      onClick={(e) => {
        if (ambientMode) return;
        const hit = findNearestCountry(e.clientX, e.clientY);
        if (!hit) return;
        if (hit.country.id === selectedId) {
          onTapSelected?.();
        } else {
          onSelectCountry?.(hit.country.id);
        }
      }}
    >
      <canvas
        ref={canvasRef}
        className={`block h-full w-full ${ambientMode ? '' : 'cursor-pointer'}`}
      />
      {!ambientMode && hovered && (
        <div
          className="pointer-events-none absolute z-10 rounded-lg border border-white/15 bg-[#0a1624]/95 px-2.5 py-1.5 text-xs shadow-xl backdrop-blur"
          style={{
            left: Math.min(Math.max(12, hovered.x + 12), lastSizeRef.current.w - 175),
            top: Math.max(10, hovered.y - 54),
          }}
        >
          <div className="font-semibold text-[#edf4fc]">
            {hovered.country.flag} {hovered.country.name}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[#92abc4] tabular-nums">
            <span>{formatCount(hovered.country.votes)} votes</span>
            <span>·</span>
            <span>{formatDuration(hovered.country.holdSec)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
