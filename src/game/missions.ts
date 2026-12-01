/**
 * Контракты миссий: тип задачи и модификаторы.
 *
 * Контракт определяется номером операции, поэтому экран подготовки
 * показывает условия до начала боя, а игрок может под них подстроиться.
 */

export type MissionType = 'rescue' | 'eliminate' | 'extract' | 'boss';

export type ModifierId = 'reinforced' | 'noMedkits' | 'fragileHostages' | 'rush';

export interface MissionModifier {
  id: ModifierId;
  name: string;
  description: string;
}

export interface MissionContract {
  type: MissionType;
  name: string;
  objective: string;
  /** Дополнительная награда за выполнение контракта. */
  winBonus: number;
  /** Сколько врагов добавить сверх обычного. */
  enemyBonus: number;
  /** Если задано — заменяет случайное число аптечек. */
  medkitCount?: number;
  hostageHp: number;
  timeLimitMs: number;
  modifiers: MissionModifier[];
}

const MISSION_TYPES: MissionType[] = ['rescue', 'eliminate', 'extract'];

const TYPE_DATA: Record<MissionType, { name: string; objective: string; winBonus: number }> = {
  rescue: {
    name: 'СПАСЕНИЕ',
    objective: 'Вывести всех живых заложников в зону эвакуации',
    winBonus: 0,
  },
  eliminate: {
    name: 'ЗАЧИСТКА',
    objective: 'Уничтожить всех противников в здании',
    winBonus: 150,
  },
  extract: {
    name: 'ИЗЪЯТИЕ',
    objective: 'Забрать дело (E) и добраться до зоны эвакуации',
    winBonus: 250,
  },
  boss: {
    name: 'БОСС',
    objective: 'Уничтожить командира охраны',
    winBonus: 500,
  },
};

const MODIFIERS: Record<ModifierId, MissionModifier> = {
  reinforced: {
    id: 'reinforced',
    name: 'Усиление',
    description: '+2 врага',
  },
  noMedkits: {
    id: 'noMedkits',
    name: 'Без аптечек',
    description: 'в здании нет аптечек',
  },
  fragileHostages: {
    id: 'fragileHostages',
    name: 'Хрупкие заложники',
    description: 'заложники умирают с одного попадания',
  },
  rush: {
    id: 'rush',
    name: 'Срочно',
    description: 'на миссию 90 секунд',
  },
};

/** Модификаторы зависят от номера миссии — без случайности, чтобы магазин не врал. */
function pickModifiers(mission: number): MissionModifier[] {
  const modifiers: MissionModifier[] = [];
  if (mission >= 3 && mission % 2 === 1) modifiers.push(MODIFIERS.reinforced);
  if (mission >= 4 && mission % 3 === 0) modifiers.push(MODIFIERS.noMedkits);
  if (mission >= 4 && mission % 4 === 0) modifiers.push(MODIFIERS.fragileHostages);
  if (mission >= 5 && mission % 5 === 0) modifiers.push(MODIFIERS.rush);
  return modifiers;
}

export function getContract(mission: number): MissionContract {
  // Каждая шестая миссия — босс-файт, остальные типы идут по кругу.
  const isBoss = mission > 0 && mission % 6 === 0;
  const type: MissionType = isBoss
    ? 'boss'
    : MISSION_TYPES[(mission - 1) % MISSION_TYPES.length];
  const data = TYPE_DATA[type];
  const modifiers = isBoss ? [] : pickModifiers(mission);
  const ids = new Set(modifiers.map((modifier) => modifier.id));

  return {
    type,
    name: data.name,
    objective: data.objective,
    winBonus: data.winBonus,
    enemyBonus: isBoss ? 0 : ids.has('reinforced') ? 2 : 0,
    medkitCount: isBoss ? 2 : ids.has('noMedkits') ? 0 : undefined,
    hostageHp: ids.has('fragileHostages') ? 20 : 40,
    timeLimitMs: isBoss ? 180_000 : ids.has('rush') ? 90_000 : 120_000,
    modifiers,
  };
}
