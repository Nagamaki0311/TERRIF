import type { Training } from './economy.ts';

type AuraLevel = 2 | 3 | 4 | 5;
type AuraStyle = { level: AuraLevel; pattern: number };
const colors = {
  2: ['#5ce0ff', '#347cc7', '#244b89'],
  3: ['#fff399', '#fbb753', '#d66e32'],
  4: ['#ffe09e', '#ff7856', '#c2364f'],
  5: ['#fff6da', '#bda1ff', '#775ade'],
} as const;

export function auraStyle(training: Training | undefined): AuraStyle | undefined {
  if (!training) return;
  const level = training.level;
  if (level !== 2 && level !== 3 && level !== 4 && level !== 5) return;
  // Each branch remains distinguishable at the same power level.
  const traits = training.traits;
  const forward = (traits.temper ?? 0) + (traits.competitive ?? 0);
  const outward = (traits.influence ?? 0) + (traits.nuisance ?? 0);
  const inward = (traits.stubborn ?? 0) + (traits.thickSkin ?? 0);
  const pattern = forward >= outward && forward >= inward ? 0 : outward >= inward ? 1 : 2;
  return { level, pattern };
}

type Point = readonly [number, number];
function polygon(ctx: CanvasRenderingContext2D, points: readonly Point[], color: string): void {
  ctx.beginPath();
  for (const [index, [x, y]] of points.entries()) index ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

const atlas = new Map<string, HTMLCanvasElement>();
const widths = { 2: 15, 3: 21, 4: 26, 5: 31 };
const heights = { 2: 44, 3: 57, 4: 65, 5: 76 };
const pulses = [0, 2, 4, 2, 0, -2, -3, -2] as const;

/** Authored native-pixel silhouettes. Their baseline is always the rider's foot. */
function raster(style: AuraStyle, frame: number, calm: boolean): HTMLCanvasElement {
  const { level, pattern } = style;
  const key = `${level}:${pattern}:${frame}:${Number(calm)}`;
  const cached = atlas.get(key);
  if (cached) return cached;
  const cell = document.createElement('canvas');
  cell.width = 104; cell.height = 98;
  const ctx = cell.getContext('2d');
  if (!ctx) return cell;
  ctx.translate(52, 86);
  const [edge, strong, shade] = colors[level];
  const pulse = pulses[frame];
  const w = widths[level] + (pattern === 1 ? 3 : 0);
  const h = heights[level] + (pattern === 0 ? 2 : 0) + pulse;
  if (calm) {
    const size = [0,0,11,14,17,20][level];
    polygon(ctx, [[-size,0],[0,-8],[size,0],[0,8]], shade);
    polygon(ctx, [[-size + 4,0],[0,-5],[size - 4,0],[0,5]], strong);
    ctx.fillStyle = edge;
    ctx.fillRect(-3, -1, 6, 2);
  } else if (level === 2) {
    for (const s of [-1, 1]) {
      polygon(ctx, [[s*6,2],[s*(w-2),-7],[s*(w+2),-25],[s*(w-2),-h],[s*(w-5),-21],[s*8,-8]], shade);
      polygon(ctx, [[s*7,2],[s*(w-1),-12],[s*(w-1),-30],[s*(w-4),-19],[s*9,-7]], strong);
    }
  } else {
    // Profile differs by rank: tall flames, pointed shock fins, then radiant jagged wings.
    for (const s of [-1, 1]) {
      const lean = (pattern === 2 ? -s : s) * pulse;
      const tip = level === 5 ? w + 8 : level === 4 ? w + 6 : w - 2;
      polygon(ctx, [[s*4,3],[s*(w-9),4],[s*(w+1),-7],[s*tip,-25],[s*(w-4),-22],
        [s*(w+2+lean),-h+13],[s*(w-13),-h+22],[s*(w-12+lean),-h],
        [s*(w-19),-h+20],[s*5,-h+31],[s*3,-7]], shade);
      polygon(ctx, [[s*5,3],[s*(w-8),0],[s*(w-3),-16],[s*(w-3+lean),-h+12],
        [s*(w-12),-h+24],[s*(w-14+lean),-h+6],[s*(w-18),-h+31],[s*3,-8]], strong);
      polygon(ctx, [[s*5,3],[s*(w-12),-3],[s*(w-8),-17],[s*(w-9),-h+20],
        [s*(w-16),-h+31],[s*4,-11]], edge);
      if (level >= 4) {
        const n = (frame + (s > 0 ? 2 : 0)) % 4;
        polygon(ctx, [[s*(w-5),-52+n],[s*(w+6),-50+n],[s*(w+1),-41+n],
          [s*(w+10),-42+n],[s*(w-1),-29+n],[s*(w+2),-38+n],[s*(w-5),-36+n]], edge);
      }
      if (level === 5) {
        polygon(ctx, [[s*10,-57],[s*21,-80],[s*23,-70],[s*37,-87],[s*28,-65],[s*26,-73]], edge);
        polygon(ctx, [[s*(w+1),-20],[s*48,-27],[s*43,-24],[s*(w-2),-13]], strong);
      }
    }
  }
  if (!calm) {
    ctx.fillStyle = edge;
    const count = level + (pattern === 1 ? 2 : 0);
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? -1 : 1;
      const y = -((i * 19 + frame * (level + 2)) % (h - 6)) - 5;
      const x = side * (w + (i * 5 % 12) - Math.floor(-y / 16));
      ctx.fillRect(x, y, level >= 4 ? 3 : 2, level >= 3 ? 3 : 2);
    }
  }
  atlas.set(key, cell);
  return cell;
}

export function drawAura(
  ctx: CanvasRenderingContext2D, style: AuraStyle, elapsed: number,
  seated: boolean, intense: boolean, awakened: boolean, reduced: boolean,
): void {
  const frame = reduced ? 0 : Math.floor(elapsed * 12) % 8;
  const source = raster(style, frame, reduced);
  const xScale = !reduced && intense ? 1.13 : 1;
  const yScale = (seated ? .78 : 1) * (!reduced && intense ? 1.08 : 1);
  ctx.save();
  ctx.globalAlpha = reduced ? .86 : intense ? .84 : style.level === 2 ? .72 : .77;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(source, Math.round(-52*xScale), Math.round(-86*yScale), Math.round(104*xScale), Math.round(98*yScale));
  if (awakened) {
    // The drink uses a separate, cyan diamond orbit, even on power levels with warm flames.
    ctx.globalAlpha = .9;
    const shift = reduced ? 0 : pulses[frame];
    for (const s of [-1,1]) {
      const x = s * (widths[style.level] - 2 + shift), y = -13 + shift*s;
      polygon(ctx, [[x-4,y],[x,y-5],[x+4,y],[x,y+5]], '#234b65');
      polygon(ctx, [[x-3,y],[x,y-3],[x+3,y],[x,y+3]], '#82fff2');
    }
  }
  ctx.restore();
}
