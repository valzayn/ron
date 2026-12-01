import { BUILDING } from './level';
import type { Point, PatrolRoute, Rect, Wall } from './level';

const WALL_THICKNESS = 32;
const DOOR_WIDTH = 72;
const ENTRANCE_SIZE = 80;
const ROOM_MARGIN = 50;
const MIN_ROOM_SIZE = 220;
const MAX_HOSTAGES = 3;
const BASE_ENEMY_COUNT = 3;
const MAX_ENEMY_COUNT = 10;

export type EntranceSide = 'bottom' | 'left' | 'right';

export interface Entrance {
  side: EntranceSide;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GeneratedLevel {
  walls: Wall[];
  rooms: Rect[];
  enemyPatrols: PatrolRoute[];
  hostageSpawns: Point[];
  medkitSpawns: Point[];
  caseSpawn: Point;
  entrance: Entrance;
  evac: Rect;
  playerSpawn: Point;
  bossRoom?: Rect;
  bossSpawn?: Point;
}

export interface GenerationOptions {
  enemyBonus?: number;
  medkitCount?: number;
  medkitBonus?: number;
  boss?: boolean;
}

function randInt(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function chance(probability: number): boolean {
  return Math.random() < probability;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function rectsOverlap(a: Rect, b: Rect, margin = 0): boolean {
  return (
    a.x - margin < b.x + b.width &&
    a.x + a.width + margin > b.x &&
    a.y - margin < b.y + b.height &&
    a.y + a.height + margin > b.y
  );
}

function pointInWalls(x: number, y: number, walls: Wall[], margin = 0): boolean {
  return walls.some(
    (wall) =>
      x >= wall.x - margin &&
      x <= wall.x + wall.width + margin &&
      y >= wall.y - margin &&
      y <= wall.y + wall.height + margin,
  );
}

function segmentHitsWalls(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  walls: Wall[],
  margin = 0,
): boolean {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(2, Math.ceil(length / 20));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (pointInWalls(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, walls, margin)) return true;
  }
  return false;
}

/** Горизонтальная стена с дверным проёмом. */
function splitHorizontal(x1: number, x2: number, y: number): Wall[] {
  const doorX = randInt(x1 + 50, x2 - 50 - DOOR_WIDTH);
  return [
    { x: x1, y, width: doorX - x1, height: WALL_THICKNESS },
    { x: doorX + DOOR_WIDTH, y, width: x2 - doorX - DOOR_WIDTH, height: WALL_THICKNESS },
  ];
}

/** Вертикальная стена с дверным проёмом. */
function splitVertical(x: number, y1: number, y2: number): Wall[] {
  const doorY = randInt(y1 + 50, y2 - 50 - DOOR_WIDTH);
  return [
    { x, y: y1, width: WALL_THICKNESS, height: doorY - y1 },
    { x, y: doorY + DOOR_WIDTH, width: WALL_THICKNESS, height: y2 - doorY - DOOR_WIDTH },
  ];
}

/** Линии сетки с неровными размерами: комнаты получаются разной формы. */
function makeLines(start: number, end: number, count: number): number[] {
  const span = (end - start) / count;
  const lines = [start];

  for (let i = 1; i < count; i++) {
    const base = start + span * i;
    const jitter = (Math.random() * 2 - 1) * span * 0.18;
    const min = lines[i - 1] + MIN_ROOM_SIZE;
    const max = end - MIN_ROOM_SIZE * (count - i);
    lines.push(Math.round(clamp(base + jitter, min, Math.max(min, max))));
  }

  lines.push(end);
  return lines;
}

function pickEntranceSide(): EntranceSide {
  const roll = Math.random();
  if (roll < 0.6) return 'bottom';
  if (roll < 0.8) return 'left';
  return 'right';
}

interface OuterLayout {
  walls: Wall[];
  entrance: Entrance;
  evac: Rect;
  playerSpawn: Point;
}

/** Внешние стены с проёмом входа на случайной стороне и площадкой эвакуации. */
function makeOuterLayout(
  left: number,
  top: number,
  right: number,
  bottom: number,
  xs: number[],
  ys: number[],
): OuterLayout {
  const side = pickEntranceSide();
  const walls: Wall[] = [];

  // Северная стена всегда сплошная.
  walls.push({ x: left, y: top - WALL_THICKNESS, width: right - left, height: WALL_THICKNESS });

  if (side === 'bottom') {
    walls.push({
      x: left - WALL_THICKNESS,
      y: top - WALL_THICKNESS,
      width: WALL_THICKNESS,
      height: bottom - top + 2 * WALL_THICKNESS,
    });
    walls.push({
      x: right,
      y: top - WALL_THICKNESS,
      width: WALL_THICKNESS,
      height: bottom - top + 2 * WALL_THICKNESS,
    });

    const col = randInt(0, xs.length - 2);
    const doorX = randInt(xs[col] + 60, xs[col + 1] - 60 - ENTRANCE_SIZE);
    walls.push({ x: left, y: bottom, width: doorX - left, height: WALL_THICKNESS });
    walls.push({
      x: doorX + ENTRANCE_SIZE,
      y: bottom,
      width: right - doorX - ENTRANCE_SIZE,
      height: WALL_THICKNESS,
    });

    return {
      walls,
      entrance: { side, x: doorX, y: bottom, width: ENTRANCE_SIZE, height: WALL_THICKNESS },
      evac: { x: doorX - 30, y: bottom + WALL_THICKNESS + 16, width: ENTRANCE_SIZE + 60, height: 70 },
      playerSpawn: { x: doorX + ENTRANCE_SIZE / 2, y: bottom + WALL_THICKNESS + 100 },
    };
  }

  // Для бокового входа нижняя стена сплошная.
  walls.push({ x: left, y: bottom, width: right - left, height: WALL_THICKNESS });

  const row = randInt(0, ys.length - 2);
  const doorY = randInt(ys[row] + 60, ys[row + 1] - 60 - ENTRANCE_SIZE);
  const isLeft = side === 'left';
  const outerX = isLeft ? left - WALL_THICKNESS : right;

  walls.push({
    x: isLeft ? right : left - WALL_THICKNESS,
    y: top - WALL_THICKNESS,
    width: WALL_THICKNESS,
    height: bottom - top + 2 * WALL_THICKNESS,
  });
  walls.push({
    x: outerX,
    y: top - WALL_THICKNESS,
    width: WALL_THICKNESS,
    height: doorY - (top - WALL_THICKNESS),
  });
  walls.push({
    x: outerX,
    y: doorY + ENTRANCE_SIZE,
    width: WALL_THICKNESS,
    height: bottom + WALL_THICKNESS - (doorY + ENTRANCE_SIZE),
  });

  if (isLeft) {
    return {
      walls,
      entrance: { side, x: left - WALL_THICKNESS, y: doorY, width: WALL_THICKNESS, height: ENTRANCE_SIZE },
      evac: { x: left - WALL_THICKNESS - 86, y: doorY - 30, width: 70, height: ENTRANCE_SIZE + 60 },
      playerSpawn: { x: left - WALL_THICKNESS - 120, y: doorY + ENTRANCE_SIZE / 2 },
    };
  }

  return {
    walls,
    entrance: { side, x: right, y: doorY, width: WALL_THICKNESS, height: ENTRANCE_SIZE },
    evac: { x: right + WALL_THICKNESS + 16, y: doorY - 30, width: 70, height: ENTRANCE_SIZE + 60 },
    playerSpawn: { x: right + WALL_THICKNESS + 120, y: doorY + ENTRANCE_SIZE / 2 },
  };
}

interface Cell {
  col: number;
  row: number;
}

function randomPointInCell(
  cell: Cell,
  walls: Wall[],
  margin: number,
  xs: number[],
  ys: number[],
): Point {
  const minX = xs[cell.col] + margin;
  const maxX = xs[cell.col + 1] - margin;
  const minY = ys[cell.row] + margin;
  const maxY = ys[cell.row + 1] - margin;

  for (let attempt = 0; attempt < 24; attempt++) {
    const x = randInt(minX, maxX);
    const y = randInt(minY, maxY);
    if (!pointInWalls(x, y, walls, 30)) return { x, y };
  }

  return { x: Math.round((minX + maxX) / 2), y: Math.round((minY + maxY) / 2) };
}

/**
 * Процедурная генерация планировки здания.
 *
 * Каждая миссия получает:
 * - случайное число комнат (2–4 колонки, 2–3 ряда) с неровными размерами;
 * - случайный вход с улицы: снизу, слева или справа;
 * - двери между комнатами, иногда — открытую планировку без части стен;
 * - 1–3 блока-укрытия внутри комнат (не перекрывают патрули и спавны);
 * - патрули, заложников, аптечки и точку для дела.
 *
 * Все проёмы шире игрока, а внешний вход всегда ведёт в комнату,
 * поэтому здание гарантированно проходимо.
 */
export function generateLevel(mission = 1, options: GenerationOptions = {}): GeneratedLevel {
  const left = BUILDING.x;
  const top = BUILDING.y;
  const right = BUILDING.x + BUILDING.width;
  const bottom = BUILDING.y + BUILDING.height;

  const cols = randInt(2, 4);
  const rows = randInt(2, 3);
  const xs = makeLines(left, right, cols);
  const ys = makeLines(top, bottom, rows);

  const outer = makeOuterLayout(left, top, right, bottom, xs, ys);
  const walls: Wall[] = [...outer.walls];

  // Горизонтальные стены между рядами: иногда оставляем проход во всю комнату.
  for (const y of ys.slice(1, -1)) {
    for (let c = 0; c < cols; c++) {
      if (chance(0.14)) continue;
      walls.push(...splitHorizontal(xs[c], xs[c + 1], y));
    }
  }

  // Вертикальные стены между колоннами в каждом ряду.
  for (let k = 1; k < cols; k++) {
    for (let r = 0; r < rows; r++) {
      if (chance(0.12)) continue;
      walls.push(...splitVertical(xs[k], ys[r], ys[r + 1]));
    }
  }

  // Блоки-укрытия: разнообразят бой, но не мешают патрулям и спавнам.
  const furniture: Wall[] = [];
  const furnitureCount = randInt(1, 3);
  for (let i = 0; i < furnitureCount; i++) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const col = randInt(0, cols - 1);
      const row = randInt(0, rows - 1);
      const width = randInt(60, 140);
      const height = randInt(40, 100);
      const minX = xs[col] + ROOM_MARGIN + 30;
      const maxX = xs[col + 1] - ROOM_MARGIN - 30 - width;
      const minY = ys[row] + ROOM_MARGIN + 30;
      const maxY = ys[row + 1] - ROOM_MARGIN - 30 - height;
      if (maxX < minX || maxY < minY) continue;

      const rect: Wall = { x: randInt(minX, maxX), y: randInt(minY, maxY), width, height };
      if (walls.some((wall) => rectsOverlap(rect, wall, 26))) continue;
      if (furniture.some((item) => rectsOverlap(rect, item, 60))) continue;

      furniture.push(rect);
      break;
    }
  }
  walls.push(...furniture);

  // Комнаты в случайном порядке.
  const cells: Cell[] = [];
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      cells.push({ col: c, row: r });
    }
  }
  for (let i = cells.length - 1; i > 0; i--) {
    const j = randInt(0, i);
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }

  // Патрули: маршрут подбирается так, чтобы не проходить сквозь мебель.
  // На босс-миссии часть врагов заменяется командиром и его охраной.
  const enemyCount = Math.max(
    1,
    Math.min(
      BASE_ENEMY_COUNT + mission + (options.enemyBonus ?? 0) - (options.boss ? 2 : 0),
      MAX_ENEMY_COUNT,
    ),
  );
  const enemyPatrols: PatrolRoute[] = [];
  for (let i = 0; i < enemyCount; i++) {
    const cell = cells[i % cells.length];
    const x1 = xs[cell.col] + ROOM_MARGIN;
    const x2 = xs[cell.col + 1] - ROOM_MARGIN;
    const y1 = ys[cell.row] + ROOM_MARGIN;
    const y2 = ys[cell.row + 1] - ROOM_MARGIN;

    let route: PatrolRoute | null = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      if (chance(0.5)) {
        const y = randInt(y1, y2);
        if (!segmentHitsWalls(x1, y, x2, y, walls, 28)) {
          route = { sx: x1, sy: y, ex: x2, ey: y };
          break;
        }
      } else {
        const x = randInt(x1, x2);
        if (!segmentHitsWalls(x, y1, x, y2, walls, 28)) {
          route = { sx: x, sy: y1, ex: x, ey: y2 };
          break;
        }
      }
    }

    if (!route) {
      // Центр комнаты может быть занят мебелью — ищем свободную точку,
      // иначе враг появляется прямо внутри блока.
      const free = randomPointInCell(cell, walls, ROOM_MARGIN, xs, ys);
      route = { sx: free.x, sy: free.y, ex: free.x, ey: free.y };
    }

    enemyPatrols.push(route);
  }

  const hostageCount = mission <= 1 ? randInt(1, MAX_HOSTAGES) : randInt(2, MAX_HOSTAGES);
  const hostageSpawns: Point[] = [];
  for (let i = 0; i < hostageCount; i++) {
    const cell = cells[(enemyCount + i) % cells.length];
    hostageSpawns.push(randomPointInCell(cell, walls, 70, xs, ys));
  }

  const baseMedkitCount = options.medkitCount ?? (mission >= 4 ? 1 : randInt(1, 2));
  const medkitCount = Math.max(0, baseMedkitCount + (options.medkitBonus ?? 0));
  const medkitSpawns: Point[] = [];
  for (let i = 0; i < medkitCount; i++) {
    const cell = cells[(enemyCount + hostageCount + i) % cells.length];
    medkitSpawns.push(randomPointInCell(cell, walls, 60, xs, ys));
  }

  const caseCell = cells[(enemyCount + hostageCount + medkitCount) % cells.length];
  const caseSpawn = randomPointInCell(caseCell, walls, 70, xs, ys);

  const rooms: Rect[] = cells.map((cell) => ({
    x: xs[cell.col],
    y: ys[cell.row],
    width: xs[cell.col + 1] - xs[cell.col],
    height: ys[cell.row + 1] - ys[cell.row],
  }));

  let bossRoom: Rect | undefined;
  let bossSpawn: Point | undefined;
  if (options.boss) {
    const roomOf = (cell: Cell): Rect => ({
      x: xs[cell.col],
      y: ys[cell.row],
      width: xs[cell.col + 1] - xs[cell.col],
      height: ys[cell.row + 1] - ys[cell.row],
    });
    // Для босса выбираем комнату без мебели, чтобы он не застрял в блоке.
    const bossCell =
      cells.find((cell) => !furniture.some((item) => rectsOverlap(roomOf(cell), item, 30))) ??
      cells[0];
    bossRoom = roomOf(bossCell);
    bossSpawn = randomPointInCell(bossCell, walls, 90, xs, ys);
  }

  return {
    walls,
    rooms,
    enemyPatrols,
    hostageSpawns,
    medkitSpawns,
    caseSpawn,
    entrance: outer.entrance,
    evac: outer.evac,
    playerSpawn: outer.playerSpawn,
    bossRoom,
    bossSpawn,
  };
}
