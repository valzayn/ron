/**
 * Геометрия уровня (gray-box).
 *
 * Все координаты — в пикселях мира, стены задаются прямоугольниками
 * от верхнего левого угла. Сюда же на следующих этапах лягут позиции
 * врагов и заложников.
 */

export const WORLD_WIDTH = 1920;
export const WORLD_HEIGHT = 1280;

/** Толщина стен здания. */
export const WALL_THICKNESS = 32;

export interface Wall {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface PatrolRoute {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
}

/** Габариты пола здания (под стенами). */
export const BUILDING: Rect = { x: 400, y: 160, width: 1120, height: 960 };

/** Точка спавна игрока — на улице у входа (не в зоне эвакуации). */
export const PLAYER_SPAWN = { x: 800, y: 1240 };

/**
 * Стены здания: внешний контур (с проёмом входа в нижней стене)
 * и внутренние стены, образующие 4 комнаты и прихожую у входа.
 *
 * Проёмы (двери) — промежутки между отрезками стен:
 * - вход с улицы: x 920..1000 в нижней стене;
 * - комната 1 <-> комната 2: y 336..408;
 * - комната 1 <-> комната 3: x 520..592;
 * - комната 2 <-> комната 4: x 1328..1400;
 * - комната 3 <-> прихожая: y 856..928;
 * - комната 4 <-> прихожая: y 856..928.
 */
export const WALLS: Wall[] = [
  // Внешние стены
  { x: 400, y: 128, width: 1120, height: 32 }, // северная
  { x: 400, y: 1120, width: 520, height: 32 }, // юго-западная (проём входа 920..1000)
  { x: 1000, y: 1120, width: 520, height: 32 }, // юго-восточная
  { x: 368, y: 128, width: 32, height: 1024 }, // западная
  { x: 1520, y: 128, width: 32, height: 1024 }, // восточная

  // Горизонтальная стена между верхним рядом (комнаты 1–2) и нижним (комнаты 3–4, прихожая)
  { x: 400, y: 640, width: 120, height: 32 }, // проём 520..592
  { x: 592, y: 640, width: 736, height: 32 }, // проём 1328..1400
  { x: 1400, y: 640, width: 120, height: 32 },

  // Вертикальная стена между комнатами 1 и 2 (верхний ряд)
  { x: 960, y: 160, width: 32, height: 176 }, // проём 336..408
  { x: 960, y: 408, width: 32, height: 232 },

  // Вертикальные стены, отделяющие прихожую в нижнем ряду
  { x: 800, y: 672, width: 32, height: 184 }, // комната 3 | прихожая, проём 856..928
  { x: 800, y: 928, width: 32, height: 192 },
  { x: 1120, y: 672, width: 32, height: 184 }, // прихожая | комната 4, проём 856..928
  { x: 1120, y: 928, width: 32, height: 192 },
];

/**
 * Маршруты патрулирования врагов: каждый ходит по прямой
 * туда-обратно в своей комнате.
 */
export const ENEMY_PATROLS: PatrolRoute[] = [
  { sx: 480, sy: 280, ex: 880, ey: 280 }, // комната 1
  { sx: 1060, sy: 340, ex: 1460, ey: 340 }, // комната 2
  { sx: 460, sy: 850, ex: 740, ey: 950 }, // комната 3
  { sx: 1210, sy: 780, ex: 1470, ey: 780 }, // комната 4
];

/** Стартовые позиции заложников (всего 3). */
export const HOSTAGE_SPAWNS: Point[] = [
  { x: 1370, y: 250 }, // комната 2
  { x: 620, y: 760 }, // комната 3
  { x: 1250, y: 1050 }, // комната 4
];

/** Зона эвакуации на улице у входа. */
export const EVAC_ZONE: Rect = { x: 890, y: 1175, width: 140, height: 70 };

/**
 * Фазы миссии. Переход к следующей фазе происходит, когда спасено
 * не меньше заложников, чем hostagesRequired у следующей фазы.
 * Вход в фазу усиливает врагов и добавляет подкрепление.
 */
export interface Phase {
  name: string;
  hostagesRequired: number;
  enemySpeedMultiplier: number;
  enemyAggroRange: number;
  enemyFireCooldownMs: number;
  reinforcements: number;
}

/**
 * Экономика миссии: награды за действия.
 * Награды намеренно небольшие: за одну миссию хватает на 1–2 апгрейда,
 * а не на полную прокачку.
 */
export const ECONOMY = {
  hostageReward: 80,
  enemyReward: 30,
} as const;

export type DifficultyId = 'recruit' | 'operator' | 'veteran';

export interface Difficulty {
  id: DifficultyId;
  name: string;
  description: string;
  enemyHp: number;
  enemyDamage: number;
  enemySpeed: number;
  rewardMultiplier: number;
  medkitBonus: number;
}

/**
 * Три этапа сложности. Меняются характеристики врагов, награда
 * и число аптечек, поэтому один и тот же контракт ощущается по-разному.
 */
export const DIFFICULTIES: Difficulty[] = [
  {
    id: 'recruit',
    name: 'НОВОБРАНЕЦ',
    description: 'Враги слабее, награда меньше',
    enemyHp: 0.8,
    enemyDamage: 0.7,
    enemySpeed: 0.9,
    rewardMultiplier: 0.85,
    medkitBonus: 1,
  },
  {
    id: 'operator',
    name: 'ОПЕРАТИВНИК',
    description: 'Стандартные правила',
    enemyHp: 1,
    enemyDamage: 1,
    enemySpeed: 1,
    rewardMultiplier: 1,
    medkitBonus: 0,
  },
  {
    id: 'veteran',
    name: 'ВЕТЕРАН',
    description: 'Враги сильнее, награда больше',
    enemyHp: 1.3,
    enemyDamage: 1.25,
    enemySpeed: 1.15,
    rewardMultiplier: 1.3,
    medkitBonus: -1,
  },
];

export type UpgradeId = 'armor' | 'fireRate' | 'damage' | 'speed' | 'magazine';

export interface Upgrade {
  id: UpgradeId;
  name: string;
  icon: string;
  description: string;
  basePrice: number;
  priceStep: number;
  maxLevel: number;
}

/**
 * Ветки прокачки в магазине: 4 карточки по 6 уровней.
 * Уровни сохраняются между миссиями (localStorage), цены растут,
 * поэтому прокачка остаётся долгой целью.
 */
export const UPGRADES: Upgrade[] = [
  {
    id: 'armor',
    name: 'Броня',
    icon: '🛡',
    description: '+15 к максимальному HP',
    basePrice: 320,
    priceStep: 200,
    maxLevel: 6,
  },
  {
    id: 'fireRate',
    name: 'Скорострельность',
    icon: '⚡',
    description: '+8% к темпу огня',
    basePrice: 380,
    priceStep: 240,
    maxLevel: 6,
  },
  {
    id: 'damage',
    name: 'Урон',
    icon: '🎯',
    description: '+4 к урону пули',
    basePrice: 360,
    priceStep: 220,
    maxLevel: 6,
  },
  {
    id: 'speed',
    name: 'Скорость',
    icon: '👟',
    description: '+5% к скорости движения',
    basePrice: 260,
    priceStep: 160,
    maxLevel: 6,
  },
  {
    id: 'magazine',
    name: 'Боекомплект',
    icon: '📦',
    description: '+20% патронов в магазине',
    basePrice: 300,
    priceStep: 190,
    maxLevel: 5,
  },
];

export type WeaponId = 'pistol' | 'shotgun' | 'smg';

export interface Weapon {
  id: WeaponId;
  name: string;
  icon: string;
  description: string;
  price: number;
  damage: number;
  cooldownMs: number;
  pellets: number;
  spreadRad: number;
  bulletSpeed: number;
  /** Патронов в магазине; резерв бесконечный, но перезарядка занимает время. */
  magSize: number;
  reloadMs: number;
}

/**
 * Арсенал: пистолет доступен сразу, дробовик и ПП покупаются один раз
 * и остаются навсегда. Выбранное оружие сохраняется.
 */
export const WEAPONS: Weapon[] = [
  {
    id: 'pistol',
    name: 'Пистолет',
    icon: '🔫',
    description: 'Точный, средний урон',
    price: 0,
    damage: 20,
    cooldownMs: 280,
    pellets: 1,
    spreadRad: 0,
    bulletSpeed: 520,
    magSize: 12,
    reloadMs: 900,
  },
  {
    id: 'shotgun',
    name: 'Дробовик',
    icon: '💥',
    description: '3 дробины веером',
    price: 1600,
    damage: 15,
    cooldownMs: 650,
    pellets: 3,
    spreadRad: 0.22,
    bulletSpeed: 480,
    magSize: 6,
    reloadMs: 1700,
  },
  {
    id: 'smg',
    name: 'ПП',
    icon: '🔥',
    description: 'Быстрый огонь, разброс',
    price: 1400,
    damage: 8,
    cooldownMs: 145,
    pellets: 1,
    spreadRad: 0.12,
    bulletSpeed: 520,
    magSize: 25,
    reloadMs: 1300,
  },
];

export const PHASES: Phase[] = [
  {
    name: 'РАЗВЕДКА',
    hostagesRequired: 0,
    enemySpeedMultiplier: 1,
    enemyAggroRange: 300,
    enemyFireCooldownMs: 900,
    reinforcements: 0,
  },
  {
    name: 'ТРЕВОГА',
    hostagesRequired: 1,
    enemySpeedMultiplier: 1.4,
    enemyAggroRange: 450,
    enemyFireCooldownMs: 600,
    reinforcements: 3,
  },
];