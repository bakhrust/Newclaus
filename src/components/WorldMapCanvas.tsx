import { Minus, Plus, RotateCcw } from 'lucide-react';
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

interface PulseRing {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  color: string;
  maxRadius: number;
}

interface Snowflake {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
}

export interface ActiveGift {
  id: number;
  countryId: string;
  expiresAt: number;
}

export interface WorldMapCanvasProps {
  rankedCountries: RankedCountry[];
  leaderId: string | null;
  selectedId: string;
  flightEvent: { fromId: string; toId: string; nonce: number } | null;
  tapPulseNonce?: number;
  isTurbo?: boolean;
  gift?: ActiveGift | null;
  ambientMode?: boolean;
  onSelectCountry?: (countryId: string) => void;
  onTapSelected?: () => void;
  onClaimGift?: (giftId: number, countryId: string) => void;
}

interface Point {
  x: number;
  y: number;
}

interface ViewTransform {
  zoom: number;
  panX: number;
  panY: number;
}

const WORLD_ASPECT = 2.05;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3.8;

function clampPan(transform: ViewTransform, viewW: number, viewH: number): ViewTransform {
  const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, transform.zoom));
  if (z <= 1.001) return { zoom: 1, panX: 0, panY: 0 };
  const maxPanX = ((z - 1) * viewW) / 2;
  const maxPanY = ((z - 1) * viewH) / 2;
  return {
    zoom: z,
    panX: Math.max(-maxPanX, Math.min(maxPanX, transform.panX)),
    panY: Math.max(-maxPanY, Math.min(maxPanY, transform.panY)),
  };
}

function projectPoint(
  lon: number,
  lat: number,
  viewW: number,
  viewH: number,
  ambientMode: boolean,
  vt?: ViewTransform,
): Point {
  const padX = Math.max(12, viewW * 0.025);
  const padY = Math.max(18, viewH * 0.05);
  const availW = Math.max(120, viewW - padX * 2);
  const availH = Math.max(100, viewH - padY * 2);

  let usableW = availW;
  let usableH = availH;
  if (!ambientMode) {
    if (availW / availH > WORLD_ASPECT) {
      usableW = availH * WORLD_ASPECT;
    } else {
      usableH = availW / WORLD_ASPECT;
    }
  } else if (availW / availH < WORLD_ASPECT) {
    usableW = availH * WORLD_ASPECT;
  }

  const offsetX = (viewW - usableW) * 0.5;
  const offsetY = (viewH - usableH) * 0.5;
  let x = offsetX + ((lon + 180) / 360) * usableW;
  const clampedLat = Math.max(-56, Math.min(82, lat));
  let y = offsetY + ((82 - clampedLat) / (82 - -56)) * usableH;

  if (vt && vt.zoom > 1.001) {
    const cx = viewW * 0.5;
    const cy = viewH * 0.5;
    x = cx + (x - cx) * vt.zoom + vt.panX;
    y = cy + (y - cy) * vt.zoom + vt.panY;
  }
  return { x, y };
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

function drawGoldenGift(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timeSec: number,
): void {
  const bob = Math.sin(timeSec * 4.5) * 4.5;
  const scale = 1 + Math.sin(timeSec * 6.5) * 0.08;
  ctx.save();
  ctx.translate(x, y + bob - 6);
  ctx.scale(scale, scale);

  // Outer pulsing aura
  const glow = ctx.createRadialGradient(0, 0, 3, 0, 0, 28);
  glow.addColorStop(0, 'rgba(255, 226, 110, 0.85)');
  glow.addColorStop(0.5, 'rgba(255, 168, 45, 0.35)');
  glow.addColorStop(1, 'rgba(255, 168, 45, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, 28, 0, Math.PI * 2);
  ctx.fill();

  // Box body
  ctx.fillStyle = '#ffca45';
  ctx.strokeStyle = '#081829';
  ctx.lineWidth = 2.4;
  drawRoundedRect(ctx, -11, -7, 22, 18, 4);
  ctx.fill();
  ctx.stroke();

  // Ribbon vertical
  ctx.fillStyle = '#e53935';
  ctx.fillRect(-3, -7, 6, 18);
  // Ribbon horizontal
  ctx.fillRect(-11, -1, 22, 5);

  // Lid
  ctx.fillStyle = '#ffe07a';
  drawRoundedRect(ctx, -12.5, -12, 25, 6.5, 3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e53935';
  ctx.fillRect(-3, -12, 6, 6.5);

  // Bow loops
  ctx.strokeStyle = '#081829';
  ctx.lineWidth = 2;
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.ellipse(-4.5, -14.5, 5, 3, -0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(4.5, -14.5, 5, 3, 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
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
  tapPulseNonce = 0,
  isTurbo = false,
  gift = null,
  ambientMode = false,
  onSelectCountry,
  onTapSelected,
  onClaimGift,
}: WorldMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hovered, setHovered] = useState<{ country: RankedCountry; x: number; y: number } | null>(
    null,
  );
  const [zoomDisplay, setZoomDisplay] = useState(1);

  const propsRef = useRef({ rankedCountries, leaderId, selectedId, ambientMode, isTurbo, gift });
  propsRef.current = { rankedCountries, leaderId, selectedId, ambientMode, isTurbo, gift };

  const viewTransformRef = useRef<ViewTransform>({ zoom: 1, panX: 0, panY: 0 });
  const dragRef = useRef<{
    active: boolean;
    moved: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  }>({
    active: false,
    moved: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    origPanX: 0,
    origPanY: 0,
  });
  const touchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);

  const activeFlightRef = useRef<{
    fromId: string;
    toId: string;
    startedAt: number;
    duration: number;
  } | null>(null);
  const historyRef = useRef<FlightTrail[]>([]);
  const sparksRef = useRef<Spark[]>([]);
  const ringsRef = useRef<PulseRing[]>([]);
  const snowRef = useRef<Snowflake[]>([]);
  const lastNonceRef = useRef<number>(-1);
  const lastTapPulseRef = useRef<number>(tapPulseNonce);
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 800, h: 420 });

  const applyTransform = (next: ViewTransform) => {
    const clamped = clampPan(next, lastSizeRef.current.w, lastSizeRef.current.h);
    viewTransformRef.current = clamped;
    setZoomDisplay(Number(clamped.zoom.toFixed(1)));
  };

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

  // Trigger snow/gold pulse ring + burst sparks on every tap
  useEffect(() => {
    if (ambientMode || tapPulseNonce <= lastTapPulseRef.current) return;
    lastTapPulseRef.current = tapPulseNonce;
    const country = getCountryById(selectedId);
    const { w, h } = lastSizeRef.current;
    const p = projectPoint(country.lon, country.lat, w, h, false, viewTransformRef.current);
    ringsRef.current.push({
      x: p.x,
      y: p.y,
      life: 0,
      maxLife: isTurbo ? 0.55 : 0.45,
      color: isTurbo ? '#ffe066' : '#63ebb8',
      maxRadius: isTurbo ? 46 : 32,
    });
    const sparkCount = isTurbo ? 8 : 5;
    for (let i = 0; i < sparkCount; i += 1) {
      const a = (Math.PI * 2 * i) / sparkCount + Math.random() * 0.5;
      const spd = (isTurbo ? 48 : 30) + Math.random() * 34;
      sparksRef.current.push({
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.25,
        color: isTurbo ? '#ffe066' : i % 2 === 0 ? '#ffffff' : '#63ebb8',
        size: isTurbo ? 2.8 : 2.1,
      });
    }
  }, [tapPulseNonce, selectedId, isTurbo, ambientMode]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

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
    let rafId = 0;
    let prevTime = performance.now();
    const ambientRoute = ['DE', 'US', 'JP', 'BR', 'AU', 'FR', 'IS', 'ZA'];
    let ambientIdx = 0;
    let ambientSwitchAt = performance.now() + 3600;
    let renderFrame: ((now: number) => void) | null = null;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      viewW = Math.max(260, Math.round(rect.width));
      viewH = Math.max(220, Math.round(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const nextW = Math.round(viewW * dpr);
      const nextH = Math.round(viewH * dpr);
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (renderFrame) renderFrame(performance.now());
      } else {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      lastSizeRef.current = { w: viewW, h: viewH };
      viewTransformRef.current = clampPan(viewTransformRef.current, viewW, viewH);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const project = (lon: number, lat: number): Point =>
      projectPoint(
        lon,
        lat,
        viewW,
        viewH,
        propsRef.current.ambientMode,
        propsRef.current.ambientMode ? undefined : viewTransformRef.current,
      );

    const drawScene = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const timeSec = now / 1000;
      const {
        rankedCountries: ranked,
        leaderId: curLeaderId,
        selectedId: curSelectedId,
        ambientMode: isAmbient,
        isTurbo: curTurbo,
        gift: curGift,
      } = propsRef.current;

      ctx.clearRect(0, 0, viewW, viewH);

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
        ctx.fillStyle = curTurbo ? 'rgba(42, 92, 92, 0.84)' : 'rgba(34, 82, 88, 0.78)';
        ctx.fill();
        ctx.strokeStyle = curTurbo
          ? 'rgba(255, 224, 102, 0.5)'
          : 'rgba(130, 214, 196, 0.38)';
        ctx.lineWidth = 1.5;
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
          ctx.strokeStyle = curTurbo ? 'rgba(255, 224, 102, 0.85)' : 'rgba(63, 181, 147, 0.72)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 8.5 * pulse, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = curTurbo ? '#ffe066' : '#3fb593';
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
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

      // Tap pulse rings
      const nextRings: PulseRing[] = [];
      for (const ring of ringsRef.current) {
        ring.life += dt;
        if (ring.life >= ring.maxLife) continue;
        const progress = ring.life / ring.maxLife;
        const ease = 1 - Math.pow(1 - progress, 2);
        const radius = 6 + ring.maxRadius * ease;
        ctx.save();
        ctx.strokeStyle = ring.color;
        ctx.globalAlpha = (1 - progress) * 0.85;
        ctx.lineWidth = Math.max(1, 3 * (1 - progress));
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        nextRings.push(ring);
      }
      ringsRef.current = nextRings;

      // Golden Gift box overlay on canvas
      if (!isAmbient && curGift && Date.now() < curGift.expiresAt) {
        const gc = getCountryById(curGift.countryId);
        const gp = project(gc.lon, gc.lat);
        drawGoldenGift(ctx, gp.x, gp.y, timeSec);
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
        f.y += f.vy * dt * (curTurbo ? 1.8 : 1);
        f.x += f.vx * dt;
        if (f.y > 1.02) {
          f.y = -0.02;
          f.x = Math.random();
        }
        if (f.x < -0.02) f.x = 1.02;
        if (f.x > 1.02) f.x = -0.02;
        const snowAlpha = isAmbient ? Math.min(0.68, f.alpha * 1.65) : f.alpha;
        const snowRadius = isAmbient ? f.r * 1.35 : f.r;
        ctx.fillStyle = curTurbo
          ? `rgba(255, 232, 141, ${Math.min(0.8, snowAlpha * 1.4).toFixed(2)})`
          : `rgba(255, 250, 240, ${snowAlpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(f.x * viewW, f.y * viewH, snowRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      drawSantaSleigh(ctx, santaPt.x, santaPt.y, santaAngle, timeSec);

      // Label pills
      if (!isAmbient) {
        ctx.font = '700 11px Nunito, -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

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
    };

    renderFrame = drawScene;
    const frame = (now: number) => {
      drawScene(now);
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      renderFrame = null;
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const findGiftHit = (clientX: number, clientY: number): ActiveGift | null => {
    if (!gift || Date.now() >= gift.expiresAt) return null;
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const gc = getCountryById(gift.countryId);
    const gp = projectPoint(
      gc.lon,
      gc.lat,
      rect.width,
      rect.height,
      ambientMode,
      ambientMode ? undefined : viewTransformRef.current,
    );
    return Math.hypot(mx - gp.x, my - (gp.y - 6)) <= 30 ? gift : null;
  };

  const findNearestCountry = (
    clientX: number,
    clientY: number,
  ): { country: RankedCountry; x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const viewW = rect.width;
    const viewH = rect.height;
    const vt = ambientMode ? undefined : viewTransformRef.current;

    let best: RankedCountry | null = null;
    let bestDist = 18;
    let bestPt = { x: mx, y: my };

    for (const c of rankedCountries) {
      const p = projectPoint(c.lon, c.lat, viewW, viewH, ambientMode, vt);
      const d = Math.hypot(mx - p.x, my - p.y);
      if (d < bestDist) {
        bestDist = d;
        best = c;
        bestPt = p;
      }
    }
    return best ? { country: best, x: bestPt.x, y: bestPt.y } : null;
  };

  const zoomBy = (delta: number) => {
    const vt = viewTransformRef.current;
    applyTransform({ ...vt, zoom: vt.zoom + delta });
  };

  const resetZoom = () => {
    applyTransform({ zoom: 1, panX: 0, panY: 0 });
  };

  return (
    <div
      ref={containerRef}
      className={`relative h-full w-full overflow-hidden select-none ${
        !ambientMode && isTurbo ? 'map-turbo-glow' : ''
      }`}
      onWheel={(e) => {
        if (ambientMode) return;
        e.preventDefault();
        const factor = e.deltaY < 0 ? 0.25 : -0.25;
        zoomBy(factor);
      }}
      onPointerDown={(e) => {
        if (ambientMode) return;
        touchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touchPointersRef.current.size === 2) {
          const pts = Array.from(touchPointersRef.current.values());
          pinchRef.current = {
            dist: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
            startZoom: viewTransformRef.current.zoom,
          };
          dragRef.current.active = false;
          return;
        }
        dragRef.current = {
          active: true,
          moved: false,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          origPanX: viewTransformRef.current.panX,
          origPanY: viewTransformRef.current.panY,
        };
      }}
      onPointerMove={(e) => {
        if (ambientMode) return;
        if (touchPointersRef.current.has(e.pointerId)) {
          touchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }
        if (touchPointersRef.current.size === 2 && pinchRef.current) {
          const pts = Array.from(touchPointersRef.current.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const ratio = dist / Math.max(10, pinchRef.current.dist);
          applyTransform({
            ...viewTransformRef.current,
            zoom: pinchRef.current.startZoom * ratio,
          });
          setHovered(null);
          return;
        }
        if (dragRef.current.active && dragRef.current.pointerId === e.pointerId) {
          const dx = e.clientX - dragRef.current.startX;
          const dy = e.clientY - dragRef.current.startY;
          if (Math.hypot(dx, dy) > 6 && viewTransformRef.current.zoom > 1.01) {
            dragRef.current.moved = true;
            applyTransform({
              ...viewTransformRef.current,
              panX: dragRef.current.origPanX + dx,
              panY: dragRef.current.origPanY + dy,
            });
            setHovered(null);
            return;
          }
        }
        setHovered(findNearestCountry(e.clientX, e.clientY));
      }}
      onPointerUp={(e) => {
        touchPointersRef.current.delete(e.pointerId);
        if (touchPointersRef.current.size < 2) {
          pinchRef.current = null;
        }
        if (dragRef.current.pointerId === e.pointerId) {
          dragRef.current.active = false;
        }
      }}
      onPointerCancel={(e) => {
        touchPointersRef.current.delete(e.pointerId);
        pinchRef.current = null;
        dragRef.current.active = false;
      }}
      onPointerLeave={() => {
        setHovered(null);
        dragRef.current.active = false;
      }}
      onClick={(e) => {
        if (ambientMode) return;
        if (dragRef.current.moved) {
          dragRef.current.moved = false;
          return;
        }
        const giftHit = findGiftHit(e.clientX, e.clientY);
        if (giftHit) {
          const gc = getCountryById(giftHit.countryId);
          const { w, h } = lastSizeRef.current;
          const gp = projectPoint(gc.lon, gc.lat, w, h, false, viewTransformRef.current);
          ringsRef.current.push({
            x: gp.x,
            y: gp.y,
            life: 0,
            maxLife: 0.65,
            color: '#ffe066',
            maxRadius: 58,
          });
          for (let i = 0; i < 16; i += 1) {
            const a = (Math.PI * 2 * i) / 16 + Math.random() * 0.3;
            const spd = 40 + Math.random() * 68;
            sparksRef.current.push({
              x: gp.x,
              y: gp.y,
              vx: Math.cos(a) * spd,
              vy: Math.sin(a) * spd,
              life: 0,
              maxLife: 0.55 + Math.random() * 0.3,
              color: i % 2 === 0 ? '#ffe066' : '#ff5f49',
              size: 3.2,
            });
          }
          onClaimGift?.(giftHit.id, giftHit.countryId);
          return;
        }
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
        className={`block h-full w-full ${
          ambientMode ? '' : zoomDisplay > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
        }`}
        style={{ touchAction: ambientMode ? 'auto' : 'none' }}
      />

      {!ambientMode && (
        <div
          className="absolute right-3 bottom-3 z-10 flex items-center gap-1 rounded-2xl border-2 border-[#ffe192]/25 bg-[#081829]/90 p-1 shadow-lg"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => zoomBy(-0.5)}
            disabled={zoomDisplay <= MIN_ZOOM}
            aria-label="Zoom out"
            className="flex h-7 w-7 items-center justify-center rounded-xl text-[#fffaf0] transition hover:bg-white/10 disabled:opacity-35"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="font-display min-w-[36px] text-center text-[11px] font-bold text-[#ffe88d] tabular-nums">
            {zoomDisplay.toFixed(1)}×
          </span>
          <button
            type="button"
            onClick={() => zoomBy(0.5)}
            disabled={zoomDisplay >= MAX_ZOOM}
            aria-label="Zoom in"
            className="flex h-7 w-7 items-center justify-center rounded-xl text-[#fffaf0] transition hover:bg-white/10 disabled:opacity-35"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          {zoomDisplay > 1 && (
            <button
              type="button"
              onClick={resetZoom}
              aria-label="Reset zoom"
              className="flex h-7 w-7 items-center justify-center rounded-xl text-[#2ec492] transition hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {!ambientMode && hovered && (
        <div
          className="pointer-events-none absolute z-10 rounded-2xl border-2 border-[#ffe192]/45 bg-[#081829]/95 px-3 py-2 text-xs shadow-xl"
          style={{
            left: Math.min(Math.max(12, hovered.x + 12), lastSizeRef.current.w - 185),
            top: Math.max(10, hovered.y - 58),
          }}
        >
          <div className="font-display font-bold text-[#fffaf0]">
            {hovered.country.flag} {hovered.country.name}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-[11px] font-semibold text-[#a6c1db] tabular-nums">
            <span>{formatCount(hovered.country.votes)} votes</span>
            <span>·</span>
            <span>hold {formatDuration(hovered.country.holdSec)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
