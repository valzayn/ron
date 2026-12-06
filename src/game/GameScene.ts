import Phaser from 'phaser';
import {
  BUILDING,
  DIFFICULTIES,
  ECONOMY,
  PHASES,
  UPGRADES,
  WEAPONS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
} from './level';
import type {
  Difficulty,
  DifficultyId,
  Phase,
  UpgradeId,
  Wall,
  Weapon,
  WeaponId,
} from './level';
import { generateLevel } from './generator';
import type { GeneratedLevel } from './generator';
import { getContract } from './missions';
import type { MissionContract } from './missions';
import {
  playHit,
  playHostageDown,
  playKill,
  playLose,
  playPickup,
  playShot,
  playUi,
  playWin,
} from './sfx';
import { createMissionId, setMissionId, track, trackSessionStartOnce } from './analytics';

// ---- Игрок ----
const PLAYER_SPEED = 260;
const PLAYER_SIZE = 36;
const PLAYER_COLOR = 0x38bdf8;
const PLAYER_MAX_HP = 100;
const PLAYER_INVULN_MS = 600;

// ---- Прокачка (сохраняется между миссиями) ----
const ARMOR_PER_LEVEL = 15;
const FIRE_RATE_PER_LEVEL = 0.08;
const DAMAGE_PER_LEVEL = 4;
const SPEED_PER_LEVEL = 0.05;

// ---- Враги ----
// Базовый урон; конкретный враг передаёт свой урон вместе с пулей.
const ENEMY_DAMAGE = 20;
const BOSS_REWARD = 500;

type EnemyKind = 'scout' | 'soldier' | 'heavy' | 'boss';

interface EnemyStats {
  kind: EnemyKind;
  size: number;
  color: number;
  hp: number;
  speed: number;
  damage: number;
  fireCooldownMultiplier: number;
  bulletSpeed: number;
  pellets: number;
  spreadRad: number;
  bulletColor: number;
}

/**
 * Архетипы оружия:
 * - разведчик — быстрый пистолетный одиночный огонь;
 * - солдат — винтовка, один точный выстрел;
 * - тяжёлый — дробовик, три дробины веером;
 * - босс — тяжёлая картечь, пять снарядов веером.
 */
const ENEMY_KINDS: Record<EnemyKind, EnemyStats> = {
  scout: {
    kind: 'scout',
    size: 26,
    color: 0xf59e0b,
    hp: 20,
    speed: 90,
    damage: 8,
    fireCooldownMultiplier: 0.9,
    bulletSpeed: 300,
    pellets: 1,
    spreadRad: 0,
    bulletColor: 0xfbbf24,
  },
  soldier: {
    kind: 'soldier',
    size: 32,
    color: 0xef4444,
    hp: 30,
    speed: 60,
    damage: ENEMY_DAMAGE,
    fireCooldownMultiplier: 1,
    bulletSpeed: 320,
    pellets: 1,
    spreadRad: 0,
    bulletColor: 0xf87171,
  },
  heavy: {
    kind: 'heavy',
    size: 42,
    color: 0xb91c1c,
    hp: 60,
    speed: 40,
    damage: 20,
    fireCooldownMultiplier: 1.5,
    bulletSpeed: 280,
    pellets: 3,
    spreadRad: 0.2,
    bulletColor: 0xdc2626,
  },
  boss: {
    kind: 'boss',
    size: 64,
    color: 0x7c3aed,
    hp: 700,
    speed: 52,
    damage: 35,
    fireCooldownMultiplier: 1.1,
    bulletSpeed: 300,
    pellets: 5,
    spreadRad: 0.28,
    bulletColor: 0xc084fc,
  },
};

// ---- Заложники ----
const HOSTAGE_SIZE = 26;
const HOSTAGE_COLOR = 0x4ade80;
const HOSTAGE_FOLLOW_SPEED = 340;
const HOSTAGE_FOLLOW_DISTANCE = 70;
const HOSTAGE_SPACING = 38;
const HOSTAGE_PICKUP_RADIUS = 60;
const HOSTAGE_DEATH_FINE = 75;

// ---- След игрока для escort-а ----
const TRAIL_STEP = 12;
const TRAIL_MAX_POINTS = 260;

// ---- Аптечки ----
const MEDKIT_HEAL = 30;
const MEDKIT_RADIUS = 14;
const MEDKIT_PICKUP_RADIUS = 30;

// ---- Пули ----
const BULLET_RADIUS = 4;
const PLAYER_BULLET_COLOR = 0xfacc15;
const ENEMY_BULLET_COLOR = 0xf87171;
const BULLET_TRACER_W = 14;
const BULLET_TRACER_H = 3;

// ---- Прицел и автонаводка ----
const AIM_LENGTH = 70;
const AIM_COLOR = 0xfacc15;
const AIM_LOCK_COLOR = 0xf87171;
const AUTO_AIM_RANGE = 520;

// ---- Сенсорное управление ----
const JOYSTICK_RADIUS = 70;
const JOYSTICK_KNOB_RADIUS = 30;
const TOUCH_FIRE_RADIUS = 58;
const TOUCH_WEAPON_RADIUS = 40;
const TOUCH_ACTION_RADIUS = 40;
const TOUCH_PAUSE_RADIUS = 22;

// ---- Фазы ----
const PHASE_BANNER_MS = 2500;

// ---- Оформление ----
const WALL_COLOR = 0x64748b;
const FLOOR_COLOR = 0x1e293b;
const ROOM_FLOOR_COLORS = [0x1b2637, 0x24344a];
const WALL_STROKE_COLOR = 0x94a3b8;
const EVAC_COLOR = 0x22c55e;

// ---- Магазин ----
const SHOP_PANEL_COLOR = 0x0b1220;
const CARD_COLOR = 0x1e293b;
const CARD_STROKE = 0x475569;
const CARD_W = 360;
const CARD_H = 92;
const WEAPON_BUTTON_W = 220;
const WEAPON_BUTTON_H = 60;

// ---- Сохранения ----
const WALLET_KEY = 'ron.wallet';
const BEST_RUN_KEY = 'ron.bestRun';
const WEAPONS_OWNED_KEY = 'ron.weapons';
const WEAPON_SELECTED_KEY = 'ron.weapon';
const AUTO_AIM_KEY = 'ron.autoAim';
const UPGRADE_KEYS: Record<UpgradeId, string> = {
  armor: 'ron.up.armor',
  fireRate: 'ron.up.fireRate',
  damage: 'ron.up.damage',
  speed: 'ron.up.speed',
  magazine: 'ron.up.magazine',
};

// ---- Серия миссий, звёзды, комбо, таймер ----
const MISSION_KEY = 'ron.mission';
const TOTAL_STARS_KEY = 'ron.stars';
const STATS_KEY = 'ron.stats';
const DIFFICULTY_KEY = 'ron.difficulty';
const LAST_RESULT_KEY = 'ron.lastResult';
const LAST_END_AT_KEY = 'ron.lastEndAt';
const BOSS_TIER_KEY = 'ron.bossKills';
const MAX_MISSION = 12;
const SPEED_BONUS_PER_SECOND = 3;
const COMBO_WINDOW_MS = 4000;
const COMBO_MAX_STEPS = 4;
const STAR_HP_RATIO = 0.6;
const GOAL_POINTER_MARGIN = 46;

interface Bullet {
  sprite: Phaser.GameObjects.Rectangle;
  vx: number;
  vy: number;
  fromPlayer: boolean;
  damage: number;
}

interface Hostage {
  sprite: Phaser.GameObjects.Arc;
  rescued: boolean;
  hp: number;
  visual: Phaser.GameObjects.Image;
}

interface Medkit {
  sprite: Phaser.GameObjects.Arc;
  label: Phaser.GameObjects.Text;
}

interface ShopCard {
  upgradeId: UpgradeId;
  background: Phaser.GameObjects.Rectangle;
  pips: Phaser.GameObjects.Text;
  price: Phaser.GameObjects.Text;
}

interface ShopWeaponButton {
  weaponId: WeaponId;
  background: Phaser.GameObjects.Rectangle;
  status: Phaser.GameObjects.Text;
}

/**
 * Вертикальный срез: магазин с карточками, прокачка с сохранением,
 * арсенал, автонаводка, аптечки и пауза.
 *
 * Управление: WASD — движение, стрелки или курсор — прицел,
 * T — автонаводка, пробел — выстрел, Q — сменить оружие,
 * E — забрать заложника, P — пауза, R — рестарт.
 */
export class GameScene extends Phaser.Scene {
  private player!: Phaser.GameObjects.Rectangle;
  private playerBody!: Phaser.Physics.Arcade.Body;
  private playerVisual!: Phaser.GameObjects.Image;

  private walls!: Phaser.Physics.Arcade.StaticGroup;
  private enemyGroup!: Phaser.Physics.Arcade.Group;
  private hostageGroup!: Phaser.Physics.Arcade.Group;
  private hostages: Hostage[] = [];
  private medkits: Medkit[] = [];
  private bullets: Bullet[] = [];
  private levelWalls: Wall[] = [];
  private generated!: GeneratedLevel;

  private wasd!: Record<'up' | 'down' | 'left' | 'right', Phaser.Input.Keyboard.Key>;
  private aimKeys!: Record<'up' | 'down' | 'left' | 'right', Phaser.Input.Keyboard.Key>;
  private fireKey!: Phaser.Input.Keyboard.Key;
  private rescueKey!: Phaser.Input.Keyboard.Key;
  private restartKey!: Phaser.Input.Keyboard.Key;
  private pauseKey!: Phaser.Input.Keyboard.Key;
  private pauseEscKey!: Phaser.Input.Keyboard.Key;
  private cycleKey!: Phaser.Input.Keyboard.Key;
  private autoAimKey!: Phaser.Input.Keyboard.Key;
  private shopKeys: Phaser.Input.Keyboard.Key[] = [];

  private hudText!: Phaser.GameObjects.Text;
  private hudPanel!: Phaser.GameObjects.Rectangle;
  private pickupHint!: Phaser.GameObjects.Text;
  private phaseBanner!: Phaser.GameObjects.Text;
  private toastText!: Phaser.GameObjects.Text;
  private toastTimer?: Phaser.Time.TimerEvent;
  private aimLine!: Phaser.GameObjects.Line;
  private evacRect!: Phaser.Geom.Rectangle;

  private shopContainer!: Phaser.GameObjects.Container;
  private shopWalletText!: Phaser.GameObjects.Text;
  private shopMessageText!: Phaser.GameObjects.Text;
  private shopAutoAimText!: Phaser.GameObjects.Text;
  private shopCards: ShopCard[] = [];
  private shopWeaponButtons: ShopWeaponButton[] = [];
  private pauseContainer!: Phaser.GameObjects.Container;

  private hp = PLAYER_MAX_HP;
  private maxHp = PLAYER_MAX_HP;
  private wallet = 0;
  private moneyEarned = 0;
  private bestRun = 0;
  private upgradeLevels: Record<UpgradeId, number> = {
    armor: 0,
    fireRate: 0,
    damage: 0,
    speed: 0,
    magazine: 0,
  };
  private ownedWeapons: WeaponId[] = ['pistol'];
  private selectedWeaponId: WeaponId = 'pistol';
  private autoAim = true;
  private shopOpen = true;
  private shopMessage = '';
  private paused = false;
  private lastPlayerShot = 0;
  // Патроны: магазин конечный, резерв бесконечный — ограничивает спам стрельбы.
  private ammo = 0;
  private reloadUntil = 0;
  private invulnUntil = 0;
  private enemiesKilled = 0;
  private enemiesTotal = 0;
  private hostagesEvacuated = 0;
  private gameOver = false;
  private resultWasWin = true;
  private phaseIndex = 0;
  private aimAngle = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;

  private missionIndex = 1;
  private totalStars = 0;
  private combo = 0;
  private comboExpiresAt = 0;
  private missionStartedAt = 0;
  private hostageDeaths = 0;
  private contract!: MissionContract;
  private trail: Array<{ x: number; y: number }> = [];
  private caseSprite?: Phaser.GameObjects.Rectangle;
  private caseLabel?: Phaser.GameObjects.Text;
  private caseCarrier?: Phaser.GameObjects.Text;
  private casePicked = false;
  private stats: { runs: number; playMs: number } = { runs: 0, playMs: 0 };
  private shopKey!: Phaser.Input.Keyboard.Key;
  private goalPointer!: Phaser.GameObjects.Text;
  private resetText!: Phaser.GameObjects.Text;
  private resetArmed = false;
  private resetTimer?: Phaser.Time.TimerEvent;

  private difficultyId: DifficultyId = 'operator';
  private difficultyKey!: Phaser.Input.Keyboard.Key;
  private shopDifficultyText!: Phaser.GameObjects.Text;

  private boss?: Phaser.GameObjects.Rectangle;
  private bossHp = 0;
  private bossMaxHp = 0;
  private bossKills = 0;
  private bossDefeated = false;
  private bossHpFill?: Phaser.GameObjects.Rectangle;
  private bossHpLabel?: Phaser.GameObjects.Text;
  private bossHud: Phaser.GameObjects.GameObject[] = [];

  private isTouch = false;
  private touchMove = { x: 0, y: 0 };
  private touchFire = false;
  private touchInteract = false;
  private joystickPointerId: number | null = null;
  private touchControls?: Phaser.GameObjects.Container;
  private touchZone?: Phaser.GameObjects.Zone;
  private touchButtons: Phaser.GameObjects.Arc[] = [];
  private joystickBase?: Phaser.GameObjects.Arc;
  private joystickKnob?: Phaser.GameObjects.Arc;
  private joystickHint?: Phaser.GameObjects.Container;
  private joystickBaseX = 0;
  private joystickBaseY = 0;
  private touchWeaponIcon?: Phaser.GameObjects.Text;
  private touchWeaponLabel?: Phaser.GameObjects.Text;
  private lastLayoutWidth = 0;
  private lastLayoutHeight = 0;

  constructor() {
    super('GameScene');
  }

  private get phase(): Phase {
    return PHASES[this.phaseIndex];
  }

  private currentWeapon(): Weapon {
    return WEAPONS.find((weapon) => weapon.id === this.selectedWeaponId) ?? WEAPONS[0];
  }

  private get difficulty(): Difficulty {
    return DIFFICULTIES.find((item) => item.id === this.difficultyId) ?? DIFFICULTIES[1];
  }

  create(): void {
    // Поворот экрана на телефоне: canvas уже RESIZE, а HUD и кнопки
    // нужно перестроить под новые размеры.
    this.scale.on(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.scale.off(Phaser.Scale.Events.RESIZE, this.handleResize, this);
    });

    // Важно: сцена переиспользуется при рестарте, поля класса
    // нужно сбрасывать здесь, иначе игра «зависает» после R.
    setMissionId(null);
    this.lastPlayerShot = 0;
    this.ammo = 0;
    this.reloadUntil = 0;
    this.resultWasWin = true;
    this.invulnUntil = 0;
    this.enemiesKilled = 0;
    this.enemiesTotal = 0;
    this.hostagesEvacuated = 0;
    this.hostageDeaths = 0;
    this.gameOver = false;
    this.paused = false;
    this.phaseIndex = 0;
    this.aimAngle = 0;
    this.bullets = [];
    this.hostages = [];
    this.medkits = [];
    this.trail = [];
    this.casePicked = false;
    this.caseSprite = undefined;
    this.caseLabel = undefined;
    this.caseCarrier = undefined;
    this.boss = undefined;
    this.bossHp = 0;
    this.bossMaxHp = 0;
    this.bossDefeated = false;
    this.bossHpFill = undefined;
    this.bossHpLabel = undefined;
    this.bossHud = [];
    this.touchMove = { x: 0, y: 0 };
    this.touchFire = false;
    this.touchInteract = false;
    this.joystickPointerId = null;
    this.touchControls = undefined;
    this.touchZone = undefined;
    this.joystickBase = undefined;
    this.joystickKnob = undefined;
    this.joystickHint = undefined;
    this.touchWeaponIcon = undefined;
    this.touchWeaponLabel = undefined;
    this.lastLayoutWidth = 0;
    this.lastLayoutHeight = 0;
    this.shopCards = [];
    this.shopWeaponButtons = [];
    this.moneyEarned = 0;
    this.combo = 0;
    this.comboExpiresAt = 0;
    this.missionStartedAt = 0;

    // Флаг «сразу в бой» выставляет R/M; registry переживает scene.restart()
    const skipShop = this.registry.get('ron.skipShop') === true;
    this.registry.set('ron.skipShop', false);
    this.shopOpen = !skipShop;
    this.shopMessage = '';
    this.resetArmed = false;

    // Постоянный прогресс: кошелёк, рекорд, прокачка, арсенал, автонаводка
    this.wallet = this.readNumber(WALLET_KEY, 0);
    this.bestRun = this.readNumber(BEST_RUN_KEY, 0);
    this.missionIndex = Phaser.Math.Clamp(this.readNumber(MISSION_KEY, 1), 1, MAX_MISSION);
    this.totalStars = this.readNumber(TOTAL_STARS_KEY, 0);
    this.bossKills = this.readNumber(BOSS_TIER_KEY, 0);
    this.stats = this.readStats();
    this.upgradeLevels = {
      armor: this.readUpgradeLevel('armor'),
      fireRate: this.readUpgradeLevel('fireRate'),
      damage: this.readUpgradeLevel('damage'),
      speed: this.readUpgradeLevel('speed'),
      magazine: this.readUpgradeLevel('magazine'),
    };
    this.ownedWeapons = this.readOwnedWeapons();
    const savedWeapon = this.readString(WEAPON_SELECTED_KEY, 'pistol');
    this.selectedWeaponId = this.ownedWeapons.includes(savedWeapon as WeaponId)
      ? (savedWeapon as WeaponId)
      : 'pistol';
    this.autoAim = this.readNumber(AUTO_AIM_KEY, 1) === 1;

    const savedDifficulty = this.readString(DIFFICULTY_KEY, 'operator') as DifficultyId;
    this.difficultyId = DIFFICULTIES.some((item) => item.id === savedDifficulty)
      ? savedDifficulty
      : 'operator';

    // На телефоне автонаводка обязательна: без мыши целиться иначе нечем.
    this.isTouch =
      this.sys.game.device.input.touch ||
      new URLSearchParams(window.location.search).get('touch') === '1';
    if (this.isTouch) this.autoAim = true;

    this.applyStats();

    // Один раз за загрузку страницы: отличаем новых игроков от вернувшихся.
    const hasProgress =
      this.wallet > 0 ||
      this.ownedWeapons.length > 1 ||
      Object.values(this.upgradeLevels).some((level) => level > 0);
    trackSessionStartOnce({
      returning: hasProgress,
      wallet: this.wallet,
      best_run: this.bestRun,
      owned_weapons: this.ownedWeapons.join(','),
      auto_aim: this.autoAim,
    });

    this.physics.resume();
    this.physics.world.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Контракт определяет цель миссии и модификаторы, планировка — случайная
    this.contract = getContract(this.missionIndex);
    this.generated = generateLevel(this.missionIndex, {
      enemyBonus: this.contract.enemyBonus,
      medkitCount: this.contract.medkitCount,
      medkitBonus: this.difficulty.medkitBonus,
      boss: this.contract.type === 'boss',
    });
    this.levelWalls = this.generated.walls;

    // Пол здания (рисуется под стенами)
    this.add
      .rectangle(BUILDING.x, BUILDING.y, BUILDING.width, BUILDING.height, FLOOR_COLOR)
      .setOrigin(0);

    // Лёгкая разница оттенков помогает читать комнаты, а не видеть один пустой пол
    this.generated.rooms.forEach((room, index) => {
      this.add
        .rectangle(
          room.x,
          room.y,
          room.width,
          room.height,
          ROOM_FLOOR_COLORS[index % ROOM_FLOOR_COLORS.length],
          1,
        )
        .setOrigin(0)
        .setStrokeStyle(1, 0x334155, 0.35);
    });

    // Комната командира визуально выделена
    if (this.generated.bossRoom) {
      const bossRoom = this.generated.bossRoom;
      this.add
        .rectangle(bossRoom.x, bossRoom.y, bossRoom.width, bossRoom.height, 0x3b0a1a, 0.35)
        .setOrigin(0)
        .setStrokeStyle(2, 0x7c3aed, 0.7);
      this.add
        .text(bossRoom.x + bossRoom.width / 2, bossRoom.y + 8, 'КОМАНДИР', {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '12px',
          color: '#d8b4fe',
        })
        .setOrigin(0.5, 0);
    }

    // Стены как статические тела
    this.walls = this.physics.add.staticGroup();
    for (const wall of this.levelWalls) {
      const rect = this.add
        .rectangle(wall.x, wall.y, wall.width, wall.height, WALL_COLOR)
        .setOrigin(0)
        .setStrokeStyle(1, WALL_STROKE_COLOR, 0.3);
      this.walls.add(rect);
    }

    // Пиксель-арт текстуры генерируются кодом, внешние файлы не нужны
    this.ensureUnitTextures();

    // Игрок — динамическое физическое тело, спавн у входа с улицы
    const spawn = this.generated.playerSpawn;
    this.player = this.add.rectangle(
      spawn.x,
      spawn.y,
      PLAYER_SIZE,
      PLAYER_SIZE,
      PLAYER_COLOR,
    );
    this.physics.add.existing(this.player);
    this.playerBody = this.player.body as Phaser.Physics.Arcade.Body;
    this.playerBody.setSize(PLAYER_SIZE - 6, PLAYER_SIZE - 6);
    this.playerBody.setCollideWorldBounds(true);
    this.physics.add.collider(this.player, this.walls);

    // Физическое тело невидимо: рисуем оперативника из простых фигур.
    this.player.setVisible(false);
    this.playerVisual = this.createOperativeVisual(spawn.x, spawn.y);

    // Враги: прямоугольники с динамическим телом и маршрутом патруля
    this.enemyGroup = this.physics.add.group();
    for (const patrol of this.generated.enemyPatrols) {
      this.createEnemy(patrol);
    }
    if (this.contract.type === 'boss' && this.generated.bossSpawn) {
      this.createBoss(this.generated.bossSpawn);
    }
    this.physics.add.collider(this.enemyGroup, this.walls);
    this.physics.add.collider(this.player, this.enemyGroup);

    // Заложники: невидимое тело + фигурка человечка
    this.hostageGroup = this.physics.add.group();
    for (const spawn of this.generated.hostageSpawns) {
      const sprite = this.add
        .circle(spawn.x, spawn.y, HOSTAGE_SIZE, HOSTAGE_COLOR)
        .setVisible(false);
      this.hostageGroup.add(sprite);
      const visual = this.createHostageVisual(spawn.x, spawn.y);
      this.hostages.push({
        sprite,
        rescued: false,
        hp: this.contract.hostageHp,
        visual,
      });
    }
    this.physics.add.collider(this.hostageGroup, this.walls);
    this.physics.add.collider(this.hostageGroup, this.enemyGroup);

    // Аптечки: статичные подбираемые объекты
    for (const spawn of this.generated.medkitSpawns) {
      const sprite = this.add
        .circle(spawn.x, spawn.y, MEDKIT_RADIUS, 0x16a34a)
        .setStrokeStyle(2, 0x86efac);
      const label = this.add
        .text(spawn.x, spawn.y, '+', {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '18px',
          fontStyle: 'bold',
          color: '#ffffff',
        })
        .setOrigin(0.5);
      this.medkits.push({ sprite, label });
    }

    // Зона эвакуации на улице у входа (сторона входа случайная)
    const evac = this.generated.evac;
    this.evacRect = new Phaser.Geom.Rectangle(evac.x, evac.y, evac.width, evac.height);
    this.add
      .rectangle(evac.x, evac.y, evac.width, evac.height, EVAC_COLOR, 0.12)
      .setOrigin(0)
      .setStrokeStyle(2, EVAC_COLOR, 0.9);
    this.add
      .text(evac.x + evac.width / 2, evac.y + 4, 'ЭВАКУАЦИЯ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '12px',
        color: '#bbf7d0',
      })
      .setOrigin(0.5, 0);

    // Дело для миссии «Изъятие»
    if (this.contract.type === 'extract') {
      const caseSpawn = this.generated.caseSpawn;
      this.caseSprite = this.add
        .rectangle(caseSpawn.x, caseSpawn.y, 22, 22, 0xfbbf24)
        .setStrokeStyle(2, 0xfde68a);
      this.caseLabel = this.add
        .text(caseSpawn.x, caseSpawn.y - 26, 'ДЕЛО', {
          fontFamily: 'system-ui, sans-serif',
          fontSize: '12px',
          color: '#fde68a',
        })
        .setOrigin(0.5);
      this.caseCarrier = this.add
        .text(0, 0, '💼', { fontFamily: 'system-ui, sans-serif', fontSize: '18px' })
        .setOrigin(0.5)
        .setDepth(8)
        .setVisible(false);
    }

    // Управление: WASD — движение, стрелки — прицел
    if (!this.input.keyboard) {
      throw new Error('Keyboard input is unavailable.');
    }
    this.wasd = this.input.keyboard.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.W,
      down: Phaser.Input.Keyboard.KeyCodes.S,
      left: Phaser.Input.Keyboard.KeyCodes.A,
      right: Phaser.Input.Keyboard.KeyCodes.D,
    }) as Record<'up' | 'down' | 'left' | 'right', Phaser.Input.Keyboard.Key>;
    this.aimKeys = this.input.keyboard.addKeys({
      up: Phaser.Input.Keyboard.KeyCodes.UP,
      down: Phaser.Input.Keyboard.KeyCodes.DOWN,
      left: Phaser.Input.Keyboard.KeyCodes.LEFT,
      right: Phaser.Input.Keyboard.KeyCodes.RIGHT,
    }) as Record<'up' | 'down' | 'left' | 'right', Phaser.Input.Keyboard.Key>;
    this.fireKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
    this.rescueKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.E);
    this.restartKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R);
    this.pauseKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.P);
    this.pauseEscKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ESC);
    this.cycleKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.Q);
    this.autoAimKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.T);
    this.shopKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.M);
    this.difficultyKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.F);
    this.shopKeys = [
      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ONE),
      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.TWO),
      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.THREE),
      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.FOUR),
      this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.FIVE),
    ];

    // Камера следует за игроком по всему миру
    this.cameras.main.setBounds(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    this.cameras.main.startFollow(this.player, true, 0.08, 0.08);

    // Прицел: линия от игрока в направлении стрельбы
    this.aimLine = this.add.line(0, 0, 0, 0, AIM_LENGTH, 0, AIM_COLOR, 0.55).setOrigin(0, 0);

    // HUD: компактная панель вместо простыни текста
    this.hudPanel = this.add
      .rectangle(16, 12, this.hudPanelWidth(), this.hudPanelHeight(), 0x0b1220, 0.5)
      .setOrigin(0)
      .setStrokeStyle(1, 0x334155, 0.6)
      .setScrollFactor(0)
      .setDepth(9);
    this.hudText = this.add
      .text(30, 22, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: this.hudFontSize(),
        color: '#ffffff',
        lineSpacing: this.isTouch ? 4 : 6,
        wordWrap: { width: this.hudTextWrapWidth() },
      })
      .setScrollFactor(0)
      .setDepth(10);
    this.pickupHint = this.add
      .text(0, 0, 'E — забрать заложника', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        color: '#a3e635',
      })
      .setOrigin(0.5, 1)
      .setDepth(9)
      .setVisible(false);

    // Объявление о входе в новую фазу
    this.phaseBanner = this.add
      .text(this.scale.width / 2, this.scale.height / 3, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '40px',
        color: '#f87171',
        backgroundColor: '#111827',
        padding: { x: 16, y: 8 },
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(15)
      .setVisible(false);

    // Всплывающее сообщение (переключение автонаводки и оружия)
    this.toastText = this.add
      .text(this.scale.width / 2, this.toastY(), '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: this.isTouch ? '16px' : '18px',
        color: '#ffffff',
        backgroundColor: '#111827',
        padding: { x: 12, y: 6 },
        align: 'center',
        wordWrap: { width: this.toastWrapWidth() },
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(16);

    // Указатель на цель (заложник или зона эвакуации) у края экрана
    this.goalPointer = this.add
      .text(0, 0, '➤', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '30px',
        color: '#facc15',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(9)
      .setVisible(false);

    this.createShop();
    // Магазин показан только при обычном входе, не при «сразу в бой» (R/M).
    if (this.shopOpen) {
      track('shop_shown', {
        previous_result: this.readString(LAST_RESULT_KEY, 'none'),
        wallet: this.wallet,
        best_run: this.bestRun,
      });
    }
    this.createPauseOverlay();
    if (this.isTouch) this.createTouchControls();
    this.hudText.setVisible(!this.shopOpen);
    this.hudPanel.setVisible(!this.shopOpen);
    if (!this.shopOpen) {
      this.shopContainer.setVisible(false);
      this.beginMission();
    }
    this.lastLayoutWidth = this.scale.width;
    this.lastLayoutHeight = this.scale.height;
    this.updateHud();
  }

  // ---------------------------------------------------------------------------
  // Визуал: пиксель-арт текстуры, сгенерированные кодом
  // ---------------------------------------------------------------------------

  /**
   * Текстуры персонажей рисуются программно (32×32, вид сверху, смотрят вправо).
   * Так игра не зависит от внешних ассетов и лицензий.
   */
  private ensureUnitTextures(): void {
    if (this.textures.exists('unit-operative')) return;

    this.makeUnitTexture('unit-operative', [
      [3, 7, 9, 8, 0x1e40af],
      [3, 19, 9, 8, 0x1e40af],
      [8, 4, 16, 24, 0x2563eb],
      [11, 8, 10, 16, 0x0f172a],
      [13, 11, 7, 7, 0x7dd3fc],
      [23, 14, 9, 4, 0x0f172a],
      [5, 14, 4, 4, 0x0f172a],
    ]);

    this.makeUnitTexture('unit-scout', [
      [4, 7, 8, 8, 0xc2410c],
      [4, 19, 8, 8, 0xc2410c],
      [9, 5, 14, 22, 0xf97316],
      [13, 11, 7, 7, 0xfed7aa],
      [22, 14, 9, 4, 0x1f2937],
    ]);

    this.makeUnitTexture('unit-soldier', [
      [3, 7, 9, 8, 0x991b1b],
      [3, 19, 9, 8, 0x991b1b],
      [8, 4, 16, 24, 0xdc2626],
      [11, 8, 10, 16, 0x450a0a],
      [13, 11, 7, 7, 0xfca5a5],
      [23, 14, 9, 4, 0x1f2937],
    ]);

    this.makeUnitTexture('unit-heavy', [
      [2, 6, 10, 9, 0x7f1d1d],
      [2, 19, 10, 9, 0x7f1d1d],
      [8, 3, 17, 26, 0xb91c1c],
      [11, 7, 11, 18, 0x450a0a],
      [14, 12, 7, 7, 0xf87171],
      [24, 14, 8, 5, 0x111827],
    ]);

    this.makeUnitTexture('unit-boss', [
      [2, 5, 11, 10, 0x4c1d95],
      [2, 19, 11, 10, 0x4c1d95],
      [7, 2, 19, 28, 0x6d28d9],
      [11, 7, 12, 18, 0x2e1065],
      [14, 12, 8, 8, 0xd8b4fe],
      [25, 14, 7, 5, 0x0b1220],
    ]);

    this.makeUnitTexture('unit-hostage', [
      [4, 8, 6, 16, 0x16a34a],
      [4, 16, 6, 10, 0x16a34a],
      [9, 4, 14, 24, 0x22c55e],
      [13, 10, 7, 7, 0xbbf7d0],
    ]);

    this.makeUnitTexture('unit-hostage-rescued', [
      [4, 8, 6, 16, 0x4d7c0f],
      [4, 16, 6, 10, 0x4d7c0f],
      [9, 4, 14, 24, 0x84cc16],
      [13, 10, 7, 7, 0xecfccb],
    ]);
  }

  private makeUnitTexture(
    key: string,
    rects: Array<[number, number, number, number, number]>,
  ): void {
    const graphics = this.make.graphics({ x: 0, y: 0 }, false);
    for (const [x, y, width, height, color] of rects) {
      graphics.fillStyle(color, 1);
      graphics.fillRect(x, y, width, height);
    }
    graphics.generateTexture(key, 32, 32);
    graphics.destroy();
  }

  private createOperativeVisual(x: number, y: number): Phaser.GameObjects.Image {
    return this.add
      .image(x, y, 'unit-operative')
      .setDisplaySize(38, 38)
      .setDepth(6);
  }

  private createHostageVisual(x: number, y: number): Phaser.GameObjects.Image {
    return this.add
      .image(x, y, 'unit-hostage')
      .setDisplaySize(38, 38)
      .setDepth(5);
  }

  private paintHostage(hostage: Hostage, rescued: boolean): void {
    hostage.visual.setTexture(rescued ? 'unit-hostage-rescued' : 'unit-hostage');
  }

  update(time: number, delta: number): void {
    const seconds = delta / 1000;

    if (this.gameOver) {
      if (Phaser.Input.Keyboard.JustDown(this.restartKey)) {
        this.restartMission();
      } else if (Phaser.Input.Keyboard.JustDown(this.fireKey)) {
        // После поражения нельзя «идти дальше»: только повторить миссию.
        if (this.resultWasWin) this.advanceMission();
        else this.restartMission();
      } else if (Phaser.Input.Keyboard.JustDown(this.shopKey)) {
        this.openShop();
      }
      return;
    }

    if (this.shopOpen) {
      this.updateShop();
      return;
    }

    if (this.paused) {
      if (
        Phaser.Input.Keyboard.JustDown(this.pauseKey) ||
        Phaser.Input.Keyboard.JustDown(this.pauseEscKey)
      ) {
        this.resumeGame();
      } else if (Phaser.Input.Keyboard.JustDown(this.restartKey)) {
        this.restartMission();
      } else if (Phaser.Input.Keyboard.JustDown(this.shopKey)) {
        this.openShop();
      }
      return;
    }

    if (
      Phaser.Input.Keyboard.JustDown(this.pauseKey) ||
      Phaser.Input.Keyboard.JustDown(this.pauseEscKey)
    ) {
      this.pauseGame();
      return;
    }

    if (Phaser.Input.Keyboard.JustDown(this.restartKey)) {
      this.restartMission();
      return;
    }

    if (Phaser.Input.Keyboard.JustDown(this.shopKey)) {
      this.openShop();
      return;
    }

    if (Phaser.Input.Keyboard.JustDown(this.autoAimKey)) {
      this.toggleAutoAim();
    }
    if (Phaser.Input.Keyboard.JustDown(this.cycleKey)) {
      this.cycleWeapon();
    }

    this.movePlayer(time);
    this.updateTrail();
    this.updateAim();
    this.updatePhase();
    this.updateEnemies(time);
    this.updateHostages();
    this.updateMedkits();
    this.updatePickupHint();
    this.updateCase();
    this.updateBullets(seconds);
    this.checkEvacuation();
    this.checkMissionObjective();
    this.updateGoalPointer();
    this.updateHud();
  }

  // ---------------------------------------------------------------------------
  // Адаптивная раскладка
  // ---------------------------------------------------------------------------

  private hudPanelWidth(): number {
    return Math.min(360, this.scale.width - 24);
  }

  private hudPanelHeight(): number {
    return this.isTouch ? 100 : 84;
  }

  private hudFontSize(): string {
    return this.isTouch ? '13px' : '15px';
  }

  private hudTextWrapWidth(): number {
    return this.hudPanelWidth() - 24;
  }

  private toastWrapWidth(): number {
    return Math.min(700, this.scale.width - 32);
  }

  private toastY(): number {
    return this.isTouch ? Math.round(this.scale.height * 0.3) : 590;
  }

  /** Поворот телефона или изменение окна: перестраиваем только UI. */
  private handleResize(gameSize: Phaser.Structs.Size): void {
    const width = Math.round(gameSize.width);
    const height = Math.round(gameSize.height);
    if (width === this.lastLayoutWidth && height === this.lastLayoutHeight) return;

    this.lastLayoutWidth = width;
    this.lastLayoutHeight = height;
    this.cameras.main.setSize(width, height);

    this.hudPanel?.setDisplaySize(this.hudPanelWidth(), this.hudPanelHeight());
    this.hudText?.setFontSize(this.hudFontSize()).setWordWrapWidth(this.hudTextWrapWidth());
    this.phaseBanner?.setPosition(width / 2, height / 3);
    this.toastText
      ?.setPosition(width / 2, this.toastY())
      .setWordWrapWidth(this.toastWrapWidth());

    if (this.shopContainer) {
      this.shopContainer.destroy(true);
      this.shopCards = [];
      this.shopWeaponButtons = [];
      this.createShop();
      this.shopContainer.setVisible(this.shopOpen);
    }

    if (this.pauseContainer) {
      this.pauseContainer.destroy(true);
      this.createPauseOverlay();
      this.pauseContainer.setVisible(this.paused);
    }

    if (this.isTouch) {
      this.destroyTouchControls();
      this.createTouchControls();
      this.setTouchControlsVisible(this.missionInputActive());
    }
  }

  // ---------------------------------------------------------------------------
  // Магазин
  // ---------------------------------------------------------------------------

  private createShop(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const cx = width / 2;
    const compact = width < 900 || height < 640;
    const short = compact && height < 480;
    const panelW = compact ? Math.max(300, width - 16) : 800;
    const panelH = compact ? Math.max(260, height - 16) : 620;
    const panelY = height / 2;
    const panelTop = panelY - panelH / 2;
    const innerW = panelW - 24;
    const container = this.add.container(0, 0).setScrollFactor(0).setDepth(30);

    // Затемняем мир под магазином, чтобы не просвечивали стены
    const backdrop = this.add.rectangle(cx, panelY, width, height, 0x0f172a, 0.985);

    const panel = this.add
      .rectangle(cx, panelY, panelW, panelH, SHOP_PANEL_COLOR, 0.97)
      .setStrokeStyle(2, 0x334155);
    const title = this.add
      .text(cx, compact ? panelTop + (short ? 14 : 20) : 32, `ОПЕРАЦИЯ №${this.missionIndex} — ${this.contract.name}`, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '18px' : '24px',
        fontStyle: 'bold',
        color: '#ffffff',
        align: 'center',
        wordWrap: { width: panelW - 32 },
      })
      .setOrigin(0.5);

    // Сброс прогресса: два клика подряд, чтобы не нажать случайно
    this.resetText = this.add
      .text(
        compact ? cx : cx + panelW / 2 - 20,
        compact ? height - 10 : 32,
        'СБРОСИТЬ ПРОГРЕСС',
        {
          fontFamily: 'system-ui, sans-serif',
          fontSize: compact ? '10px' : '11px',
          color: '#f87171',
        },
      )
      .setOrigin(compact ? 0.5 : 1, compact ? 1 : 0.5)
      .setInteractive({ useHandCursor: true });
    this.resetText.on('pointerdown', () => {
      if (this.shopOpen) this.requestReset();
    });

    this.shopWalletText = this.add
      .text(cx, compact ? panelTop + (short ? 32 : 42) : 62, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '13px' : '16px',
        color: '#cbd5e1',
      })
      .setOrigin(0.5);

    container.add([backdrop, panel, title, this.resetText, this.shopWalletText]);

    // Карточки апгрейдов: на телефоне сетка подстраивается под ширину.
    const cardGap = 6;
    const cardH = compact ? (short ? 64 : 86) : CARD_H;
    const cols = compact ? (innerW >= 580 ? 5 : innerW >= 430 ? 3 : 2) : 5;
    const cardW = compact ? (innerW - cardGap * (cols - 1)) / cols : CARD_W;
    const cardsTop = compact ? panelTop + (short ? 48 : 62) : 0;
    const cardCenters: Array<{ x: number; y: number }> = [];

    if (compact) {
      for (let i = 0; i < UPGRADES.length; i += 1) {
        const row = Math.floor(i / cols);
        const col = i % cols;
        const rowCount = Math.min(cols, UPGRADES.length - row * cols);
        const rowWidth = rowCount * cardW + (rowCount - 1) * cardGap;
        cardCenters.push({
          x: cx - rowWidth / 2 + cardW / 2 + col * (cardW + cardGap),
          y: cardsTop + cardH / 2 + row * (cardH + cardGap),
        });
      }
    } else {
      cardCenters.push(
        { x: cx - 185, y: 140 },
        { x: cx + 185, y: 140 },
        { x: cx - 185, y: 238 },
        { x: cx + 185, y: 238 },
        { x: cx - 185, y: 336 },
      );
    }

    UPGRADES.forEach((upgrade, index) => {
      const pos = cardCenters[index];
      const left = pos.x - cardW / 2;
      const iconX = compact ? left + Math.min(22, cardW * 0.16) : pos.x - 135;
      const textX = compact ? left + Math.min(46, cardW * 0.32) : pos.x - 95;
      const nameSize = compact ? (cardW < 150 ? 10 : 12) : 17;
      const descSize = compact ? 10 : 12;
      const showDescription = !compact || cardW >= 200;

      const background = this.add
        .rectangle(pos.x, pos.y, cardW, cardH, CARD_COLOR, 1)
        .setStrokeStyle(2, CARD_STROKE)
        .setInteractive({ useHandCursor: true });
      background.on('pointerdown', () => {
        if (this.shopOpen) this.tryBuy(upgrade.id);
      });
      background.on('pointerover', () => background.setStrokeStyle(2, 0xfacc15));
      background.on('pointerout', () => this.renderShop());

      const icon = this.add
        .text(iconX, pos.y - (compact ? 2 : 4), upgrade.icon, {
          fontFamily: 'system-ui, sans-serif',
          fontSize: compact ? (short ? '18px' : '24px') : '34px',
        })
        .setOrigin(0.5);

      const name = this.add.text(textX, pos.y - (compact ? cardH / 2 - 10 : 38), upgrade.name, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: `${nameSize}px`,
        fontStyle: 'bold',
        color: '#ffffff',
      });

      const description = this.add.text(
        textX,
        pos.y - (compact ? 12 : 16),
        showDescription ? upgrade.description : '',
        {
          fontFamily: 'system-ui, sans-serif',
          fontSize: `${descSize}px`,
          color: '#94a3b8',
        },
      );

      const pips = this.add.text(textX, pos.y + (compact ? (short ? -2 : 8) : 6), '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '10px' : '13px',
        color: '#facc15',
      });

      const price = this.add.text(textX, pos.y + (compact ? (short ? 16 : cardH / 2 - 20) : 26), '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '11px' : '15px',
        color: '#4ade80',
      });

      container.add([background, icon, name, description, pips, price]);
      this.shopCards.push({ upgradeId: upgrade.id, background, pips, price });
    });

    // Арсенал: 3 кнопки оружия
    const cardsBottom = compact
      ? cardCenters[cardCenters.length - 1].y + cardH / 2
      : 382;
    const weaponsLabelY = compact ? cardsBottom + (short ? 10 : 14) : 404;
    const weaponH = compact ? (short ? 36 : 44) : WEAPON_BUTTON_H;
    const weaponY = compact ? weaponsLabelY + 22 : 440;
    const weaponGap = compact ? 6 : 20;
    const weaponW = compact
      ? Math.min(260, (innerW - 2 * weaponGap) / 3)
      : WEAPON_BUTTON_W;

    const weaponsLabel = this.add
      .text(cx, weaponsLabelY, 'ОРУЖИЕ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '11px' : '14px',
        color: '#cbd5e1',
      })
      .setOrigin(0.5);
    container.add(weaponsLabel);

    WEAPONS.forEach((weapon, index) => {
      const x = cx + (index - 1) * (weaponW + weaponGap);
      const y = weaponY;
      const left = x - weaponW / 2;
      const background = this.add
        .rectangle(x, y, weaponW, weaponH, CARD_COLOR, 1)
        .setStrokeStyle(2, CARD_STROKE)
        .setInteractive({ useHandCursor: true });
      background.on('pointerdown', () => {
        if (this.shopOpen) this.tryBuyWeapon(weapon.id);
      });
      background.on('pointerover', () => background.setStrokeStyle(2, 0xfacc15));
      background.on('pointerout', () => this.renderShop());

      const icon = this.add
        .text(compact ? left + 24 : x - 85, y, weapon.icon, {
          fontFamily: 'system-ui, sans-serif',
          fontSize: compact ? '18px' : '24px',
        })
        .setOrigin(0.5);

      const name = this.add.text(compact ? left + 44 : x - 55, y - (compact ? 14 : 24), weapon.name, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '12px' : '14px',
        fontStyle: 'bold',
        color: '#ffffff',
      });

      const status = this.add.text(compact ? left + 44 : x - 55, y + (compact ? 6 : 1), '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '10px' : '12px',
        color: '#4ade80',
      });

      container.add([background, icon, name, status]);
      this.shopWeaponButtons.push({ weaponId: weapon.id, background, status });
    });

    const stackedSettings = compact && innerW < 430;
    const splitSettings = compact && !stackedSettings && innerW < 700;
    const settingsY = compact ? weaponY + weaponH / 2 + (short ? 30 : 36) : 530;
    const settingsPanelW = compact ? Math.min(innerW, 720) : 720;
    const difficultyW = splitSettings
      ? (innerW - 8) / 2
      : compact
        ? Math.min(300, innerW - 12)
        : 300;
    const autoAimW = splitSettings
      ? (innerW - 8) / 2
      : compact
        ? Math.min(250, innerW - 12)
        : 250;
    const difficultyX = stackedSettings ? cx : cx - (compact ? innerW / 4 : 145);
    const autoAimX = stackedSettings ? cx : cx + (compact ? innerW / 4 : 170);
    const difficultyY = settingsY;
    const autoAimY = stackedSettings ? settingsY + 40 : settingsY;
    const settingsBottom = stackedSettings ? autoAimY + 17 : settingsY + 25;
    const messageY = compact ? settingsBottom + (short ? 12 : 16) : 490;
    const startY = compact ? height - (short ? 46 : 48) : 585;
    const startW = compact ? Math.min(400, panelW - 40) : 400;
    const startH = compact ? 42 : 44;

    this.shopMessageText = this.add
      .text(cx, messageY, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '13px' : '15px',
        color: '#fca5a5',
        align: 'center',
        wordWrap: { width: panelW - 32 },
      })
      .setOrigin(0.5);
    container.add(this.shopMessageText);

    const startButton = this.add
      .rectangle(cx, startY, startW, startH, 0x22c55e, 1)
      .setStrokeStyle(2, 0x16a34a)
      .setInteractive({ useHandCursor: true });
    startButton.on('pointerdown', () => {
      if (this.shopOpen) this.startMission();
    });
    startButton.on('pointerover', () => startButton.setFillStyle(0x4ade80));
    startButton.on('pointerout', () => startButton.setFillStyle(0x22c55e));
    const startLabel = this.add
      .text(cx, startY, 'НАЧАТЬ ОПЕРАЦИЮ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '15px' : '17px',
        fontStyle: 'bold',
        color: '#052e16',
      })
      .setOrigin(0.5);

    // Настройки, меняющие геймплей, — отдельная заметная панель
    const settingsPanel = this.add
      .rectangle(
        cx,
        stackedSettings ? settingsY + 20 : settingsY,
        settingsPanelW,
        stackedSettings ? 76 : 50,
        CARD_COLOR,
        1,
      )
      .setStrokeStyle(2, 0x334155);

    const difficultyBg = this.add
      .rectangle(difficultyX, difficultyY, difficultyW, 34, 0x1e3a8a, 1)
      .setStrokeStyle(2, 0x60a5fa)
      .setInteractive({ useHandCursor: true });
    difficultyBg.on('pointerover', () => difficultyBg.setFillStyle(0x1d4ed8, 1));
    difficultyBg.on('pointerout', () => difficultyBg.setFillStyle(0x1e3a8a, 1));
    difficultyBg.on('pointerdown', () => {
      if (this.shopOpen) this.cycleDifficulty();
    });

    this.shopDifficultyText = this.add
      .text(difficultyX, difficultyY, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '13px' : '15px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    this.shopDifficultyText.on('pointerdown', () => {
      if (this.shopOpen) this.cycleDifficulty();
    });

    const autoAimBg = this.add
      .rectangle(autoAimX, autoAimY, autoAimW, 34, 0x3b2f0a, 1)
      .setStrokeStyle(2, 0xfacc15)
      .setInteractive({ useHandCursor: true });
    autoAimBg.on('pointerover', () => autoAimBg.setFillStyle(0x524010, 1));
    autoAimBg.on('pointerout', () => autoAimBg.setFillStyle(0x3b2f0a, 1));
    autoAimBg.on('pointerdown', () => {
      if (this.shopOpen) this.toggleAutoAim();
    });

    this.shopAutoAimText = this.add
      .text(autoAimX, autoAimY, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '13px' : '15px',
        fontStyle: 'bold',
        color: '#facc15',
      })
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true });
    this.shopAutoAimText.on('pointerdown', () => {
      if (this.shopOpen) this.toggleAutoAim();
    });

    container.add([
      startButton,
      startLabel,
      settingsPanel,
      difficultyBg,
      this.shopDifficultyText,
      autoAimBg,
      this.shopAutoAimText,
    ]);

    // Важно для кликов мышью: у каждого дочернего объекта контейнера
    // должен быть scrollFactor 0, иначе Phaser проверяет попадание
    // по мировым координатам камеры и клики уходят мимо.
    container.each((child: Phaser.GameObjects.GameObject) => {
      (child as unknown as Phaser.GameObjects.Components.ScrollFactor).setScrollFactor(0);
    });

    this.shopContainer = container;
    this.renderShop();
  }

  private updateShop(): void {
    this.shopKeys.forEach((key, index) => {
      if (Phaser.Input.Keyboard.JustDown(key)) {
        this.tryBuy(UPGRADES[index].id);
      }
    });

    if (Phaser.Input.Keyboard.JustDown(this.autoAimKey)) {
      this.toggleAutoAim();
    }

    if (Phaser.Input.Keyboard.JustDown(this.difficultyKey)) {
      this.cycleDifficulty();
    }

    this.renderShop();

    if (Phaser.Input.Keyboard.JustDown(this.fireKey)) {
      this.startMission();
    }
  }

  private startMission(): void {
    this.shopMessage = '';
    this.shopContainer.setVisible(false);
    this.applyStats();
    this.beginMission();
  }

  /** Два клика по кнопке сбрасывают весь сохранённый прогресс. */
  private requestReset(): void {
    if (!this.resetArmed) {
      this.resetArmed = true;
      this.resetText.setText('ТОЧНО СБРОСИТЬ? ЕЩЁ РАЗ');
      this.resetTimer?.remove();
      this.resetTimer = this.time.delayedCall(3000, () => {
        this.resetArmed = false;
        this.resetText.setText('СБРОСИТЬ ПРОГРЕСС');
      });
      return;
    }

    this.resetTimer?.remove();
    this.resetArmed = false;
    this.clearProgress();
  }

  /** Удаляет только ключи игры, не трогая остальной localStorage. */
  private clearProgress(): void {
    try {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const key = window.localStorage.key(i);
        if (key?.startsWith('ron.')) window.localStorage.removeItem(key);
      }
    } catch {
      // localStorage недоступен — сбрасывать нечего
    }

    this.registry.set('ron.skipShop', false);
    this.scene.restart();
  }

  /** Общий вход в бой: и из магазина, и при мгновенном рестарте. */
  private beginMission(): void {
    this.shopOpen = false;
    this.missionStartedAt = this.time.now;
    this.ammo = this.magazineSize();
    this.reloadUntil = 0;
    this.setTouchControlsVisible(this.isTouch);
    // Секунда-полторы защиты на входе: враги не успевают расстрелять
    // игрока через дверной проём сразу после спавна.
    this.invulnUntil = this.time.now + 1500;
    this.combo = 0;
    this.comboExpiresAt = 0;
    this.trail = [{ x: this.player.x, y: this.player.y }];
    this.goalPointer.setVisible(false);
    this.hudText.setVisible(true);
    this.hudPanel.setVisible(true);
    this.stats.runs += 1;
    this.writeStats();

    const lastResult = this.readString(LAST_RESULT_KEY, 'none');
    const lastEndAt = this.readNumber(LAST_END_AT_KEY, 0);
    setMissionId(createMissionId());
    track('mission_start', {
      after_defeat: lastResult === 'defeat',
      time_since_last_end_sec:
        lastEndAt > 0 ? Math.round((Date.now() - lastEndAt) / 1000) : -1,
      hostage_total: this.generated.hostageSpawns.length,
      enemy_total: this.enemiesTotal,
      medkit_total: this.medkits.length,
      wallet: this.wallet,
      upgrades: this.upgradesLine(),
      weapon: this.selectedWeaponId,
      auto_aim: this.autoAim,
      mission_index: this.missionIndex,
      difficulty: this.difficultyId,
    });
    // Следующий старт не должен считаться «после поражения».
    this.writeString(LAST_RESULT_KEY, 'none');

    this.showToast(`${this.contract.name}: ${this.contract.objective}`);

    // Через пару секунд — короткая подсказка, чтобы было понятно, как стрелять.
    this.time.delayedCall(1800, () => {
      if (this.gameOver || this.shopOpen) return;
      this.showToast(
        this.isTouch
          ? 'Стик — идти · ОГОНЬ — стрелять · 🔫 — оружие'
          : 'ПРОБЕЛ или клик — огонь · E — забрать заложника',
      );
    });
  }

  /** Учитывает время недоигранной миссии в метриках. */
  private stopMissionClock(): void {
    if (this.missionStartedAt <= 0) return;
    this.stats.playMs += this.missionElapsedMs();
    this.missionStartedAt = 0;
    this.writeStats();
  }

  /** R — заново эту же миссию, без экрана подготовки. */
  private restartMission(): void {
    this.stopMissionClock();
    this.registry.set('ron.skipShop', true);
    this.scene.restart();
  }

  /** M — вернуться в магазин, прогресс и кошелёк сохраняются. */
  private openShop(): void {
    this.stopMissionClock();
    this.registry.set('ron.skipShop', false);
    this.scene.restart();
  }

  /** Победа: следующая миссия и снова магазин для подготовки. */
  private advanceMission(): void {
    this.stopMissionClock();
    // После последней миссии серия начинается заново. Иначе номер застревает
    // на MAX_MISSION, а так как 12 % 6 === 0, босс включался бы всегда.
    this.missionIndex = this.missionIndex < MAX_MISSION ? this.missionIndex + 1 : 1;
    this.writeNumber(MISSION_KEY, this.missionIndex);
    this.registry.set('ron.skipShop', false);
    this.scene.restart();
  }

  private currentPrice(upgradeId: UpgradeId): number {
    const upgrade = UPGRADES.find((item) => item.id === upgradeId);
    if (!upgrade) return 0;
    return upgrade.basePrice + upgrade.priceStep * this.upgradeLevels[upgradeId];
  }

  private tryBuy(upgradeId: UpgradeId): void {
    const upgrade = UPGRADES.find((item) => item.id === upgradeId);
    if (!upgrade) return;

    const level = this.upgradeLevels[upgradeId];
    if (level >= upgrade.maxLevel) {
      this.shopMessage = `${upgrade.name}: максимальный уровень`;
      return;
    }

    const price = this.currentPrice(upgradeId);
    if (this.wallet < price) {
      this.shopMessage = 'Недостаточно денег';
      return;
    }

    this.wallet -= price;
    this.writeNumber(WALLET_KEY, this.wallet);
    this.upgradeLevels[upgradeId] = level + 1;
    this.writeNumber(UPGRADE_KEYS[upgradeId], level + 1);
    this.applyStats();
    playUi();
    track('upgrade_buy', {
      upgrade_id: upgradeId,
      level: level + 1,
      price,
      wallet_after: this.wallet,
      phase: this.phaseIndex + 1,
    });
    this.shopMessage = `${upgrade.name}: уровень ${level + 1} (сохранится)`;
    this.renderShop();
  }

  private tryBuyWeapon(weaponId: WeaponId): void {
    const weapon = WEAPONS.find((item) => item.id === weaponId);
    if (!weapon) return;

    if (this.ownedWeapons.includes(weaponId)) {
      this.selectWeapon(weaponId);
      return;
    }

    if (this.wallet < weapon.price) {
      this.shopMessage = 'Недостаточно денег';
      return;
    }

    this.wallet -= weapon.price;
    this.writeNumber(WALLET_KEY, this.wallet);
    this.ownedWeapons = [...this.ownedWeapons, weaponId];
    this.writeString(WEAPONS_OWNED_KEY, JSON.stringify(this.ownedWeapons));
    playUi();
    track('weapon_buy', {
      weapon_id: weaponId,
      price: weapon.price,
      wallet_after: this.wallet,
    });
    this.selectWeapon(weaponId);
    this.shopMessage = `Куплено навсегда: ${weapon.name}`;
  }

  private selectWeapon(weaponId: WeaponId): void {
    this.selectedWeaponId = weaponId;
    this.ammo = this.magazineSize();
    this.reloadUntil = 0;
    this.writeString(WEAPON_SELECTED_KEY, weaponId);
    track('weapon_select', {
      weapon_id: weaponId,
      source: 'shop',
      owned_weapons: this.ownedWeapons.join(','),
      phase: this.phaseIndex + 1,
    });
    this.shopMessage = `Выбрано: ${this.currentWeapon().name}`;
    this.renderShop();
  }

  private renderShop(): void {
    this.shopWalletText.setText(`Кошелёк: ${this.wallet}₽`);
    this.shopMessageText.setText(this.shopMessage);
    this.shopAutoAimText.setText(`Автонаводка: ${this.autoAim ? 'ВКЛ' : 'ВЫКЛ'}`);
    this.shopDifficultyText.setText(`Сложность: ${this.difficulty.name.toUpperCase()}`);

    for (const card of this.shopCards) {
      const upgrade = UPGRADES.find((item) => item.id === card.upgradeId);
      if (!upgrade) continue;

      const level = this.upgradeLevels[card.upgradeId];
      const maxed = level >= upgrade.maxLevel;
      const price = this.currentPrice(card.upgradeId);
      const affordable = this.wallet >= price;

      card.pips.setText('●'.repeat(level) + '○'.repeat(upgrade.maxLevel - level));
      card.price.setText(maxed ? 'MAX' : `${price}₽`);
      card.price.setColor(maxed ? '#94a3b8' : affordable ? '#4ade80' : '#f87171');
      card.background.setStrokeStyle(2, maxed ? 0x22c55e : CARD_STROKE);
    }

    for (const button of this.shopWeaponButtons) {
      const weapon = WEAPONS.find((item) => item.id === button.weaponId);
      if (!weapon) continue;

      const owned = this.ownedWeapons.includes(weapon.id);
      const selected = this.selectedWeaponId === weapon.id;

      if (selected) {
        button.status.setText('ВЫБРАНО').setColor('#4ade80');
        button.background.setStrokeStyle(2, 0x22c55e);
      } else if (owned) {
        button.status.setText('ВЫБРАТЬ').setColor('#cbd5e1');
        button.background.setStrokeStyle(2, CARD_STROKE);
      } else {
        button.status
          .setText(`${weapon.price}₽`)
          .setColor(this.wallet >= weapon.price ? '#4ade80' : '#f87171');
        button.background.setStrokeStyle(2, CARD_STROKE);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Пауза и уведомления
  // ---------------------------------------------------------------------------

  private createPauseOverlay(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const cx = width / 2;
    const cy = height / 2;
    const compact = width < 560 || height < 500;
    const container = this.add.container(0, 0).setScrollFactor(0).setDepth(25);
    const dim = this.add.rectangle(cx, cy, width, height, 0x000000, 0.65);
    const title = this.add
      .text(cx, cy + (compact ? -78 : -40), 'ПАУЗА', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '36px' : '52px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);
    const hint = this.add
      .text(cx, cy + (compact ? -34 : 30), this.isTouch ? '' : 'P или Esc — продолжить', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: compact ? '14px' : '18px',
        color: '#cbd5e1',
      })
      .setOrigin(0.5);

    container.add([dim, title, hint]);

    const firstY = cy + (compact ? 18 : 90);
    const step = compact ? 50 : 54;
    const buttonW = this.overlayButtonWidth();
    const buttonFont = this.overlayButtonFont();
    this.addOverlayButton(container, cx, firstY, 'ПРОДОЛЖИТЬ', () => {
      if (this.paused) this.resumeGame();
    }, buttonW, buttonFont);
    this.addOverlayButton(container, cx, firstY + step, 'ЗАНОВО', () => {
      if (this.paused) this.restartMission();
    }, buttonW, buttonFont);
    this.addOverlayButton(container, cx, firstY + step * 2, 'В МАГАЗИН', () => {
      if (this.paused) this.openShop();
    }, buttonW, buttonFont);

    container.setVisible(false);
    this.pauseContainer = container;
  }

  private overlayButtonWidth(): number {
    return this.scale.width < 560 ? 200 : 210;
  }

  private overlayButtonFont(): number {
    return this.scale.width < 560 ? 13 : 17;
  }

  /**
   * Кнопка для оверлеев паузы и результата. Нужна в первую очередь
   * на телефоне, где клавиш P/R/M/ПРОБЕЛ физически нет.
   */
  private addOverlayButton(
    container: Phaser.GameObjects.Container,
    x: number,
    y: number,
    label: string,
    onClick: () => void,
    width = 210,
    fontSize = 17,
  ): void {
    // scrollFactor(0) обязателен каждому ребёнку: Phaser считает попадание
    // по scrollFactor самого объекта, а не контейнера, иначе клики «уезжают».
    const bg = this.add
      .rectangle(x, y, width, 44, 0x1f2937, 0.95)
      .setStrokeStyle(1, 0x64748b, 0.9)
      .setScrollFactor(0)
      .setInteractive({ useHandCursor: true });
    const text = this.add
      .text(x, y, label, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: `${fontSize}px`,
        fontStyle: 'bold',
        color: '#e2e8f0',
      })
      .setOrigin(0.5)
      .setScrollFactor(0);

    bg.on('pointerover', () => bg.setFillStyle(0x334155, 1));
    bg.on('pointerout', () => bg.setFillStyle(0x1f2937, 0.95));
    bg.on('pointerdown', () => onClick());
    container.add([bg, text]);
  }

  private pauseGame(): void {
    this.paused = true;
    this.physics.pause();
    this.setTouchControlsVisible(false);
    this.pauseContainer.setVisible(true);
  }

  private resumeGame(): void {
    this.paused = false;
    this.physics.resume();
    this.pauseContainer.setVisible(false);
    this.setTouchControlsVisible(this.isTouch);
  }

  private showToast(message: string): void {
    this.toastText.setText(message).setVisible(true);
    this.toastTimer?.remove();
    this.toastTimer = this.time.delayedCall(1400, () => this.toastText.setVisible(false));
  }

  private toggleAutoAim(): void {
    this.autoAim = !this.autoAim;
    this.writeNumber(AUTO_AIM_KEY, this.autoAim ? 1 : 0);
    track('auto_aim_toggle', {
      enabled: this.autoAim,
      source: this.shopOpen ? 'shop' : 'key',
      difficulty: this.difficultyId,
      mission_index: this.missionIndex,
    });
    this.showToast(`Автонаводка: ${this.autoAim ? 'ВКЛ' : 'ВЫКЛ'}`);
    this.updateHud();
    this.renderShop();
  }

  private cycleDifficulty(): void {
    const index = DIFFICULTIES.findIndex((item) => item.id === this.difficultyId);
    const next = DIFFICULTIES[(index + 1) % DIFFICULTIES.length];
    this.difficultyId = next.id;
    this.writeString(DIFFICULTY_KEY, next.id);
    track('difficulty_change', {
      difficulty: next.id,
      difficulty_name: next.name,
      source: this.shopOpen ? 'shop' : 'key',
      mission_index: this.missionIndex,
      wallet: this.wallet,
    });
    this.shopMessage = `Сложность: ${next.name} — ${next.description}`;
    this.renderShop();
  }

  // ---------------------------------------------------------------------------
  // Сенсорное управление
  // ---------------------------------------------------------------------------

  private createTouchControls(): void {
    const width = this.scale.width;
    const height = this.scale.height;
    const container = this.add.container(0, 0).setScrollFactor(0).setDepth(14);

    // Джойстик «плавающий»: база появляется под пальцем в левой части
    // экрана, поэтому не зависит от размера ладони и положения руки.
    const hintX = 78;
    const hintY = height - 78;
    const hintCircle = this.add
      .circle(0, 0, JOYSTICK_RADIUS * 0.5, 0x1e293b, 0.35)
      .setStrokeStyle(2, 0x94a3b8, 0.35);
    const hintLabel = this.add
      .text(0, 0, 'СТИК', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '10px',
        color: '#cbd5e1',
      })
      .setOrigin(0.5);
    this.joystickHint = this.add.container(hintX, hintY, [hintCircle, hintLabel]);

    this.joystickBase = this.add
      .circle(0, 0, JOYSTICK_RADIUS, 0x1e293b, 0.55)
      .setStrokeStyle(2, 0x94a3b8, 0.4)
      .setVisible(false);
    this.joystickKnob = this.add
      .circle(0, 0, JOYSTICK_KNOB_RADIUS, 0x38bdf8, 0.8)
      .setVisible(false);

    const fireX = width - 86;
    const fireY = height - 86;
    const fire = this.add
      .circle(fireX, fireY, TOUCH_FIRE_RADIUS, 0xef4444, 0.34)
      .setStrokeStyle(2, 0xef4444, 0.8);
    const fireLabel = this.add
      .text(fireX, fireY, 'ОГОНЬ', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '15px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    const weaponX = width - 196;
    const weaponY = height - 78;
    const weapon = this.add
      .circle(weaponX, weaponY, TOUCH_WEAPON_RADIUS, 0x1d4ed8, 0.34)
      .setStrokeStyle(2, 0x60a5fa, 0.85);
    this.touchWeaponIcon = this.add
      .text(weaponX, weaponY - 7, this.currentWeapon().icon, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '21px',
      })
      .setOrigin(0.5);
    this.touchWeaponLabel = this.add
      .text(weaponX, weaponY + 20, this.currentWeapon().name, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '9px',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    const actionX = width - 86;
    const actionY = height - 206;
    const interact = this.add
      .circle(actionX, actionY, TOUCH_ACTION_RADIUS, 0x22c55e, 0.3)
      .setStrokeStyle(2, 0x22c55e, 0.8);
    const interactLabel = this.add
      .text(actionX, actionY, 'E', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '18px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    const pauseX = width - 34;
    // На узком экране HUD занимает почти всю ширину — пауза уходит под него.
    const pauseOverlapsHud = pauseX - TOUCH_PAUSE_RADIUS < 16 + this.hudPanelWidth();
    const pauseY = pauseOverlapsHud ? this.hudPanelHeight() + 12 + TOUCH_PAUSE_RADIUS : 34;
    const pause = this.add
      .circle(pauseX, pauseY, TOUCH_PAUSE_RADIUS, 0x0b1220, 0.75)
      .setStrokeStyle(1, 0x94a3b8, 0.8);
    const pauseLabel = this.add
      .text(pauseX, pauseY, 'II', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5);

    this.touchButtons = [fire, interact, weapon, pause];

    fire.on('pointerdown', () => {
      if (this.missionInputActive()) this.touchFire = true;
    });
    fire.on('pointerup', () => {
      this.touchFire = false;
    });
    fire.on('pointerout', () => {
      this.touchFire = false;
    });

    interact.on('pointerdown', () => {
      if (this.missionInputActive()) this.touchInteract = true;
    });

    weapon.on('pointerdown', () => {
      if (this.missionInputActive()) this.cycleWeapon();
    });

    pause.on('pointerdown', () => {
      if (this.shopOpen || this.gameOver) return;
      if (this.paused) this.resumeGame();
      else this.pauseGame();
    });

    // Левая часть экрана — зона стика. Правая занята кнопками.
    this.touchZone = this.add
      .zone(0, 0, width * 0.62, height)
      .setOrigin(0)
      .setScrollFactor(0);
    this.touchZone.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.missionInputActive()) return;
      this.joystickPointerId = pointer.id;
      this.placeJoystick(pointer.x, pointer.y);
      this.updateJoystick(pointer);
    });
    this.touchZone.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      if (pointer.id === this.joystickPointerId) this.updateJoystick(pointer);
    });
    const release = (pointer: Phaser.Input.Pointer) => {
      if (pointer.id === this.joystickPointerId) this.resetJoystick();
    };
    this.touchZone.on('pointerup', release);
    this.touchZone.on('pointerupoutside', release);

    container.add([
      this.joystickHint,
      this.joystickBase,
      this.joystickKnob,
      fire,
      fireLabel,
      weapon,
      this.touchWeaponIcon,
      this.touchWeaponLabel,
      interact,
      interactLabel,
      pause,
      pauseLabel,
    ]);

    // Тот же приём, что и в магазине: без этого hit-area считается
    // в мировых координатах и кнопки не нажимаются при сдвинутой камере.
    container.each((child: Phaser.GameObjects.GameObject) => {
      (child as unknown as Phaser.GameObjects.Components.ScrollFactor).setScrollFactor(0);
    });

    this.touchControls = container;
    this.setTouchControlsVisible(false);
  }

  private destroyTouchControls(): void {
    this.touchControls?.destroy(true);
    this.touchZone?.destroy();
    this.touchControls = undefined;
    this.touchZone = undefined;
    this.joystickBase = undefined;
    this.joystickKnob = undefined;
    this.joystickHint = undefined;
    this.touchWeaponIcon = undefined;
    this.touchWeaponLabel = undefined;
    this.touchButtons = [];
    this.joystickPointerId = null;
    this.touchMove = { x: 0, y: 0 };
    this.touchFire = false;
    this.touchInteract = false;
  }

  private placeJoystick(x: number, y: number): void {
    const radius = JOYSTICK_RADIUS;
    const maxX = Math.min(this.scale.width * 0.62, this.scale.width) - radius;
    this.joystickBaseX = Phaser.Math.Clamp(x, radius, Math.max(radius, maxX));
    this.joystickBaseY = Phaser.Math.Clamp(y, radius, this.scale.height - radius);
    this.joystickBase?.setPosition(this.joystickBaseX, this.joystickBaseY).setVisible(true);
    this.joystickKnob?.setPosition(this.joystickBaseX, this.joystickBaseY).setVisible(true);
    this.joystickHint?.setVisible(false);
  }

  private missionInputActive(): boolean {
    return !this.shopOpen && !this.gameOver && !this.paused && this.missionStartedAt > 0;
  }

  private setTouchControlsVisible(visible: boolean): void {
    this.touchControls?.setVisible(visible);

    for (const button of this.touchButtons) {
      if (visible) button.setInteractive({ useHandCursor: true });
      else button.disableInteractive();
    }

    if (this.touchZone) {
      if (visible) this.touchZone.setInteractive();
      else this.touchZone.disableInteractive();
    }

    if (!visible) {
      this.touchFire = false;
      this.touchInteract = false;
      this.resetJoystick();
    }
  }

  private updateJoystick(pointer: Phaser.Input.Pointer): void {
    const dx = pointer.x - this.joystickBaseX;
    const dy = pointer.y - this.joystickBaseY;
    const max = JOYSTICK_RADIUS;
    const distance = Math.hypot(dx, dy);
    const scale = distance > max ? max / distance : 1;

    this.touchMove = {
      x: (dx * scale) / max,
      y: (dy * scale) / max,
    };
    this.joystickKnob?.setPosition(
      this.joystickBaseX + dx * scale,
      this.joystickBaseY + dy * scale,
    );
  }

  private resetJoystick(): void {
    this.joystickPointerId = null;
    this.touchMove = { x: 0, y: 0 };
    this.joystickBase?.setVisible(false);
    this.joystickKnob?.setVisible(false);
    this.joystickHint?.setVisible(true);
  }

  private interactPressed(): boolean {
    const keyboard = Phaser.Input.Keyboard.JustDown(this.rescueKey);
    const touch = this.touchInteract;
    this.touchInteract = false;
    return keyboard || touch;
  }

  private cycleWeapon(): void {
    const owned = this.ownedWeapons;
    if (owned.length <= 1) {
      this.showToast('Купите второе оружие в магазине');
      return;
    }

    const index = owned.indexOf(this.selectedWeaponId);
    this.selectedWeaponId = owned[(index + 1) % owned.length];
    this.ammo = this.magazineSize();
    this.reloadUntil = 0;
    this.writeString(WEAPON_SELECTED_KEY, this.selectedWeaponId);
    track('weapon_select', {
      weapon_id: this.selectedWeaponId,
      source: 'cycle',
      owned_weapons: owned.join(','),
      phase: this.phaseIndex + 1,
    });
    this.touchWeaponIcon?.setText(this.currentWeapon().icon);
    this.touchWeaponLabel?.setText(this.currentWeapon().name);
    this.showToast(`Оружие: ${this.currentWeapon().name}`);
    this.updateHud();
  }

  // ---------------------------------------------------------------------------
  // Игровой цикл
  // ---------------------------------------------------------------------------

  private applyStats(): void {
    this.maxHp = PLAYER_MAX_HP + this.upgradeLevels.armor * ARMOR_PER_LEVEL;
    this.hp = this.maxHp;
  }

  private playerDamage(): number {
    return this.currentWeapon().damage + this.upgradeLevels.damage * DAMAGE_PER_LEVEL;
  }

  private playerFireCooldownMs(): number {
    // Нижний предел не даёт скорострельности превратить ПП в лазер
    return Math.max(
      85,
      this.currentWeapon().cooldownMs *
        (1 - this.upgradeLevels.fireRate * FIRE_RATE_PER_LEVEL),
    );
  }

  private playerSpeed(): number {
    return PLAYER_SPEED * (1 + this.upgradeLevels.speed * SPEED_PER_LEVEL);
  }

  /** Патронов в магазине: база оружия + прокачка «Боекомплект». */
  private magazineSize(): number {
    return Math.max(
      1,
      Math.round(this.currentWeapon().magSize * (1 + this.upgradeLevels.magazine * 0.2)),
    );
  }

  private startReload(time: number): void {
    this.reloadUntil = time + this.currentWeapon().reloadMs;
  }

  private movePlayer(time: number): void {
    // Джойстик имеет приоритет: его вектор уже нормализован по радиусу.
    let dx = this.touchMove.x;
    let dy = this.touchMove.y;

    if (dx === 0 && dy === 0) {
      if (this.wasd.left.isDown) dx -= 1;
      if (this.wasd.right.isDown) dx += 1;
      if (this.wasd.up.isDown) dy -= 1;
      if (this.wasd.down.isDown) dy += 1;
    }

    if (dx !== 0 || dy !== 0) {
      const length = Math.hypot(dx, dy);
      // На аналоговом стике длина < 1 — это медленное движение.
      const speed = this.playerSpeed() * Math.min(1, length);
      this.playerBody.setVelocity((dx / length) * speed, (dy / length) * speed);
    } else {
      this.playerBody.setVelocity(0, 0);
    }

    // Перезарядка завершилась — магазин снова полон.
    if (this.reloadUntil > 0 && time >= this.reloadUntil) {
      this.ammo = this.magazineSize();
      this.reloadUntil = 0;
    }

    // Выстрел: удержание пробела (автоогонь), сенсорная кнопка или клик мышью
    const firePressed =
      this.fireKey.isDown ||
      this.touchFire ||
      (!this.isTouch && this.input.activePointer.isDown);
    if (
      this.reloadUntil === 0 &&
      firePressed &&
      time - this.lastPlayerShot >= this.playerFireCooldownMs()
    ) {
      if (this.ammo <= 0) {
        this.startReload(time);
      } else {
        this.shoot();
        this.lastPlayerShot = time;
        this.ammo -= 1;
        if (this.ammo <= 0) this.startReload(time);
      }
    }
  }

  private shoot(): void {
    const weapon = this.currentWeapon();
    for (let i = 0; i < weapon.pellets; i++) {
      const offset = (i - (weapon.pellets - 1) / 2) * weapon.spreadRad;
      this.spawnBullet(
        this.player.x,
        this.player.y,
        this.aimAngle + offset,
        weapon.bulletSpeed,
        true,
      );
    }
    playShot(weapon.id);
    this.cameras.main.shake(50, 0.0015);
    this.spawnMuzzleFlash();
  }

  private spawnMuzzleFlash(): void {
    const flash = this.add
      .circle(
        this.player.x + Math.cos(this.aimAngle) * 22,
        this.player.y + Math.sin(this.aimAngle) * 22,
        9,
        0xfff176,
        0.9,
      )
      .setDepth(8);

    this.tweens.add({
      targets: flash,
      alpha: 0,
      scale: 0.4,
      duration: 90,
      onComplete: () => flash.destroy(),
    });
  }

  private spawnBullet(
    x: number,
    y: number,
    angle: number,
    speed: number,
    fromPlayer: boolean,
    damage = ENEMY_DAMAGE,
    color?: number,
  ): void {
    const bulletColor = color ?? (fromPlayer ? PLAYER_BULLET_COLOR : ENEMY_BULLET_COLOR);
    const sprite = this.add
      .rectangle(x, y, BULLET_TRACER_W, BULLET_TRACER_H, bulletColor)
      .setRotation(angle);

    this.bullets.push({
      sprite,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      fromPlayer,
      damage,
    });
  }

  /**
   * Прицел: стрелки задают направление вручную; если автонаводка включена
   * и виден враг — линия сама наводится на него (красная); иначе — курсор.
   */
  private updateAim(): void {
    const pointer = this.input.activePointer;
    let ax = 0;
    let ay = 0;

    if (this.aimKeys.left.isDown) ax -= 1;
    if (this.aimKeys.right.isDown) ax += 1;
    if (this.aimKeys.up.isDown) ay -= 1;
    if (this.aimKeys.down.isDown) ay += 1;

    let autoTarget: Phaser.GameObjects.Rectangle | null = null;

    if (ax !== 0 || ay !== 0) {
      this.aimAngle = Math.atan2(ay, ax);
    } else {
      if (this.autoAim) {
        autoTarget = this.findAutoAimTarget();
      }
      if (autoTarget) {
        this.aimAngle = Math.atan2(
          autoTarget.y - this.player.y,
          autoTarget.x - this.player.x,
        );
      } else if (this.isTouch) {
        // На телефоне курсора нет: без цели стреляем по направлению джойстика.
        if (this.touchMove.x !== 0 || this.touchMove.y !== 0) {
          this.aimAngle = Math.atan2(this.touchMove.y, this.touchMove.x);
        }
      } else if (
        pointer.worldX !== this.lastPointerX ||
        pointer.worldY !== this.lastPointerY
      ) {
        this.aimAngle = Math.atan2(pointer.worldY - this.player.y, pointer.worldX - this.player.x);
      }
    }
    this.lastPointerX = pointer.worldX;
    this.lastPointerY = pointer.worldY;

    this.aimLine.setTo(
      0,
      0,
      Math.cos(this.aimAngle) * AIM_LENGTH,
      Math.sin(this.aimAngle) * AIM_LENGTH,
    );
    this.aimLine.setPosition(this.player.x, this.player.y);
    this.aimLine.setStrokeStyle(
      2,
      autoTarget ? AIM_LOCK_COLOR : AIM_COLOR,
      autoTarget ? 0.9 : 0.55,
    );

    this.playerVisual.setPosition(this.player.x, this.player.y);
    this.playerVisual.setRotation(this.aimAngle);
  }

  private findAutoAimTarget(): Phaser.GameObjects.Rectangle | null {
    let best: Phaser.GameObjects.Rectangle | null = null;
    let bestDist = AUTO_AIM_RANGE;

    for (const enemy of this.enemyGroup.getChildren() as Phaser.GameObjects.Rectangle[]) {
      const dist = Phaser.Math.Distance.Between(
        this.player.x,
        this.player.y,
        enemy.x,
        enemy.y,
      );
      if (dist < bestDist && this.canSee(this.player.x, this.player.y, enemy.x, enemy.y)) {
        best = enemy;
        bestDist = dist;
      }
    }

    return best;
  }

  /** Переход к следующей фазе. У «Зачистки» фаза зависит от убитых врагов. */
  private updatePhase(): void {
    const next = PHASES[this.phaseIndex + 1];
    if (!next) return;

    const isEliminate = this.contract.type === 'eliminate';
    const required = isEliminate
      ? Math.ceil(this.generated.enemyPatrols.length / 2)
      : next.hostagesRequired;
    const progress = isEliminate ? this.enemiesKilled : this.hostagesEvacuated;
    if (progress < required) return;

    this.phaseIndex += 1;
    const phase = this.phase;

    if (phase.reinforcements > 0 && this.contract.type === 'rescue') {
      this.spawnReinforcements(phase.reinforcements);
    }

    this.phaseBanner.setText(`⚠ ФАЗА ${this.phaseIndex + 1}: ${phase.name} — враги усилены!`);
    this.phaseBanner.setVisible(true);
    this.time.delayedCall(PHASE_BANNER_MS, () => this.phaseBanner.setVisible(false));

    track('phase_change', {
      phase: this.phaseIndex + 1,
      phase_name: phase.name,
      elapsed_sec: this.missionElapsedSec(),
      hostages_evacuated: this.hostagesEvacuated,
      enemies_killed: this.enemiesKilled,
      hp: this.hp,
      hp_max: this.maxHp,
    });
  }

  private spawnReinforcements(count: number): void {
    for (let i = 0; i < count; i++) {
      const route = Phaser.Utils.Array.GetRandom(this.generated.enemyPatrols);
      this.createEnemy(route);
    }
  }

  private createEnemy(
    patrol: { sx: number; sy: number; ex: number; ey: number },
    forcedKind?: EnemyKind,
  ): void {
    const base = forcedKind ? ENEMY_KINDS[forcedKind] : this.pickEnemyStats();
    const stats = this.scaleEnemyStats(base);
    const enemy = this.add
      .rectangle(patrol.sx, patrol.sy, stats.size, stats.size, stats.color)
      .setVisible(false);
    const sprite = this.add
      .image(patrol.sx, patrol.sy, `unit-${stats.kind}`)
      .setDisplaySize(stats.size, stats.size)
      .setDepth(3);
    enemy.setData('sprite', sprite);
    enemy.setData('route', patrol);
    enemy.setData('target', { x: patrol.ex, y: patrol.ey });
    enemy.setData('lastShot', 0);
    enemy.setData('hp', stats.hp);
    enemy.setData('speed', stats.speed);
    enemy.setData('damage', stats.damage);
    enemy.setData('fireCooldownMultiplier', stats.fireCooldownMultiplier);
    enemy.setData('bulletSpeed', stats.bulletSpeed);
    enemy.setData('pellets', stats.pellets);
    enemy.setData('spreadRad', stats.spreadRad);
    enemy.setData('bulletColor', stats.bulletColor);
    enemy.setData('baseColor', stats.color);
    this.enemyGroup.add(enemy);
    this.enemiesTotal += 1;
  }

  /** Сложность масштабирует HP, урон и скорость, но не тип оружия. */
  private scaleEnemyStats(stats: EnemyStats): EnemyStats {
    const diff = this.difficulty;
    return {
      ...stats,
      hp: Math.max(1, Math.round(stats.hp * diff.enemyHp)),
      damage: Math.max(1, Math.round(stats.damage * diff.enemyDamage)),
      speed: stats.speed * diff.enemySpeed,
    };
  }

  /** Чем дальше миссия, тем чаще встречаются тяжёлые противники. */
  private pickEnemyStats(): EnemyStats {
    const roll = Math.random();
    const heavyChance = this.missionIndex >= 3
      ? Math.min(0.08 + this.missionIndex * 0.03, 0.35)
      : 0;

    if (roll < heavyChance) return ENEMY_KINDS.heavy;
    if (roll < heavyChance + 0.35) return ENEMY_KINDS.scout;
    return ENEMY_KINDS.soldier;
  }

  private createBoss(spawn: { x: number; y: number }): void {
    const stats = this.scaleEnemyStats(ENEMY_KINDS.boss);
    // Каждое следующее появление командира заметно жирнее и злее
    const tier = 1 + this.bossKills * 0.35;
    stats.hp = Math.round(stats.hp * tier);
    stats.damage = Math.round(stats.damage * (1 + this.bossKills * 0.1));
    const enemy = this.add
      .rectangle(spawn.x, spawn.y, stats.size, stats.size, stats.color)
      .setVisible(false);
    const sprite = this.add
      .image(spawn.x, spawn.y, 'unit-boss')
      .setDisplaySize(stats.size, stats.size)
      .setDepth(3);
    enemy.setData('sprite', sprite);
    enemy.setData('route', { sx: spawn.x, sy: spawn.y, ex: spawn.x, ey: spawn.y });
    enemy.setData('target', { x: spawn.x, y: spawn.y });
    enemy.setData('lastShot', 0);
    enemy.setData('hp', stats.hp);
    enemy.setData('speed', stats.speed);
    enemy.setData('damage', stats.damage);
    enemy.setData('fireCooldownMultiplier', stats.fireCooldownMultiplier);
    enemy.setData('bulletSpeed', stats.bulletSpeed);
    enemy.setData('pellets', stats.pellets);
    enemy.setData('spreadRad', stats.spreadRad);
    enemy.setData('bulletColor', stats.bulletColor);
    enemy.setData('baseColor', stats.color);
    enemy.setData('isBoss', true);
    enemy.setData('summoned', false);
    this.enemyGroup.add(enemy);
    this.enemiesTotal += 1;

    this.boss = enemy;
    this.bossMaxHp = stats.hp;
    this.bossHp = stats.hp;
    this.bossDefeated = false;
    this.createBossHud();
  }

  private createBossHud(): void {
    const cx = this.scale.width / 2;
    const background = this.add
      .rectangle(cx, 42, 440, 24, 0x0b1220, 0.92)
      .setStrokeStyle(1, 0x7c3aed)
      .setScrollFactor(0)
      .setDepth(18);
    this.bossHpFill = this.add
      .rectangle(cx - 210, 42, 420, 14, 0xef4444)
      .setOrigin(0, 0.5)
      .setScrollFactor(0)
      .setDepth(19);
    this.bossHpLabel = this.add
      .text(cx, 42, '', {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '13px',
        fontStyle: 'bold',
        color: '#ffffff',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(20);

    this.bossHud = [background, this.bossHpFill, this.bossHpLabel];
    this.updateBossHud();
  }

  private updateBossHud(): void {
    if (!this.bossHpFill || !this.bossHpLabel) return;
    const ratio = this.bossMaxHp > 0
      ? Phaser.Math.Clamp(this.bossHp / this.bossMaxHp, 0, 1)
      : 0;
    this.bossHpFill.setScale(ratio, 1);
    this.bossHpLabel.setText(
      `КОМАНДИР  ${Math.max(0, this.bossHp)} / ${this.bossMaxHp}`,
    );
  }

  private hideBossHud(): void {
    this.bossHud.forEach((object) => object.destroy());
    this.bossHud = [];
    this.bossHpFill = undefined;
    this.bossHpLabel = undefined;
  }

  /** На половине HP командир вызывает двух разведчиков. */
  private summonBossGuards(boss: Phaser.GameObjects.Rectangle): void {
    for (let i = 0; i < 2; i++) {
      const angle = Math.random() * Math.PI * 2;
      let x = boss.x + Math.cos(angle) * 60;
      let y = boss.y + Math.sin(angle) * 60;
      if (this.pointInWall(x, y)) {
        x = boss.x;
        y = boss.y;
      }
      this.createEnemy({ sx: x, sy: y, ex: x, ey: y }, 'scout');
    }

    this.showToast('Командир вызвал подкрепление!');
    this.cameras.main.shake(220, 0.006);
  }

  private updateEnemies(time: number): void {
    const phase = this.phase;

    for (const enemy of this.enemyGroup.getChildren() as Phaser.GameObjects.Rectangle[]) {
      const body = enemy.body as Phaser.Physics.Arcade.Body;
      const route = enemy.getData('route') as { sx: number; sy: number; ex: number; ey: number };
      const target = enemy.getData('target') as { x: number; y: number };
      const isBoss = enemy.getData('isBoss') === true;
      const distToPlayer = Phaser.Math.Distance.Between(
        enemy.x,
        enemy.y,
        this.player.x,
        this.player.y,
      );
      const bossSeesPlayer =
        isBoss && distToPlayer < 700 && this.canSee(enemy.x, enemy.y, this.player.x, this.player.y);

      // Босс преследует игрока, остальные патрулируют по прямой
      if (bossSeesPlayer) {
        const angle = Math.atan2(this.player.y - enemy.y, this.player.x - enemy.x);
        const speed = (enemy.getData('speed') as number) * phase.enemySpeedMultiplier;
        body.setVelocity(Math.cos(angle) * speed, Math.sin(angle) * speed);
      } else {
        const distToTarget = Phaser.Math.Distance.Between(enemy.x, enemy.y, target.x, target.y);
        if (distToTarget < 10) {
          const goingToEnd = target.x === route.ex && target.y === route.ey;
          enemy.setData(
            'target',
            goingToEnd ? { x: route.sx, y: route.sy } : { x: route.ex, y: route.ey },
          );
          body.setVelocity(0, 0);
        } else {
          const angle = Math.atan2(target.y - enemy.y, target.x - enemy.x);
          const speed = (enemy.getData('speed') as number) * phase.enemySpeedMultiplier;
          body.setVelocity(Math.cos(angle) * speed, Math.sin(angle) * speed);
        }
      }

      // Спрайт врага следует за телом и разворачивается по движению
      const sprite = enemy.getData('sprite') as Phaser.GameObjects.Image | undefined;
      if (sprite) {
        sprite.setPosition(enemy.x, enemy.y);
        const vx = body.velocity.x;
        const vy = body.velocity.y;
        if (vx !== 0 || vy !== 0) sprite.setRotation(Math.atan2(vy, vx));
      }

      // Стрельба по ближайшей видимой цели: игрок или заложник
      const cooldown =
        phase.enemyFireCooldownMs *
        (enemy.getData('fireCooldownMultiplier') as number);
      if (time - (enemy.getData('lastShot') as number) >= cooldown) {
        const shotTarget = this.pickEnemyTarget(enemy, phase);
        if (shotTarget) {
          const angle = Math.atan2(shotTarget.y - enemy.y, shotTarget.x - enemy.x);
          const pellets = enemy.getData('pellets') as number;
          const spread = enemy.getData('spreadRad') as number;
          const bulletSpeed = enemy.getData('bulletSpeed') as number;
          const damage = enemy.getData('damage') as number;
          const bulletColor = enemy.getData('bulletColor') as number;

          for (let i = 0; i < pellets; i++) {
            const offset = (i - (pellets - 1) / 2) * spread;
            this.spawnBullet(
              enemy.x,
              enemy.y,
              angle + offset,
              bulletSpeed,
              false,
              damage,
              bulletColor,
            );
          }
          enemy.setData('lastShot', time);
        }
      }
    }
  }

  /**
   * Враги стреляют в игрока или в заложников. Спасённые заложники
   * под угрозой всегда, остальные — после перехода в фазу тревоги.
   */
  private pickEnemyTarget(
    enemy: Phaser.GameObjects.Rectangle,
    phase: Phase,
  ): { x: number; y: number } | null {
    const candidates: Array<{ x: number; y: number; weight: number }> = [
      { x: this.player.x, y: this.player.y, weight: 1 },
    ];

    for (const hostage of this.hostages) {
      if (!hostage.rescued && this.phaseIndex === 0) continue;
      candidates.push({ x: hostage.sprite.x, y: hostage.sprite.y, weight: 1.15 });
    }

    let best: { x: number; y: number } | null = null;
    let bestScore = Infinity;

    const aggroRange = enemy.getData('isBoss') === true
      ? Math.max(phase.enemyAggroRange, 700)
      : phase.enemyAggroRange;

    for (const candidate of candidates) {
      const dist = Phaser.Math.Distance.Between(enemy.x, enemy.y, candidate.x, candidate.y);
      if (dist > aggroRange) continue;
      if (!this.canSee(enemy.x, enemy.y, candidate.x, candidate.y)) continue;

      const score = dist * candidate.weight;
      if (score < bestScore) {
        bestScore = score;
        best = { x: candidate.x, y: candidate.y };
      }
    }

    return best;
  }

  /** Запоминаем путь игрока: заложники идут по нему, а не сквозь стены. */
  private updateTrail(): void {
    const last = this.trail[this.trail.length - 1];
    if (
      last &&
      Phaser.Math.Distance.Between(last.x, last.y, this.player.x, this.player.y) < TRAIL_STEP
    ) {
      return;
    }

    this.trail.push({ x: this.player.x, y: this.player.y });
    if (this.trail.length > TRAIL_MAX_POINTS) this.trail.shift();
  }

  /** Точка на следе игрока на заданном расстоянии позади него. */
  private trailPointAtDistance(distance: number): { x: number; y: number } | null {
    if (this.trail.length === 0) return null;

    let remaining = distance;
    for (let i = this.trail.length - 1; i > 0; i--) {
      const current = this.trail[i];
      const previous = this.trail[i - 1];
      const segment = Phaser.Math.Distance.Between(
        current.x,
        current.y,
        previous.x,
        previous.y,
      );
      if (segment < 0.001) continue;

      if (remaining <= segment) {
        const t = remaining / segment;
        return {
          x: current.x + (previous.x - current.x) * t,
          y: current.y + (previous.y - current.y) * t,
        };
      }
      remaining -= segment;
    }

    return this.trail[0];
  }

  /**
   * Спасённые заложники идут цепочкой по следу игрока. Поэтому они
   * проходят те же двери и не трутся о стены, даже если игрок убежал.
   */
  private updateHostages(): void {
    let followerIndex = 0;

    for (const hostage of this.hostages) {
      hostage.visual.setPosition(hostage.sprite.x, hostage.sprite.y);
      if (!hostage.rescued) continue;

      const body = hostage.sprite.body as Phaser.Physics.Arcade.Body;
      const followDistance = HOSTAGE_FOLLOW_DISTANCE + followerIndex * HOSTAGE_SPACING;
      followerIndex += 1;

      // В зоне эвакуации заложники идут прямо к игроку, чтобы не топтаться у края
      const target = this.evacRect.contains(this.player.x, this.player.y)
        ? { x: this.player.x, y: this.player.y }
        : this.trailPointAtDistance(followDistance) ?? {
            x: this.player.x,
            y: this.player.y,
          };
      const dist = Phaser.Math.Distance.Between(
        hostage.sprite.x,
        hostage.sprite.y,
        target.x,
        target.y,
      );

      if (dist > 8) {
        const speed = dist > 260 ? HOSTAGE_FOLLOW_SPEED * 1.4 : HOSTAGE_FOLLOW_SPEED;
        const angle = Math.atan2(target.y - hostage.sprite.y, target.x - hostage.sprite.x);
        body.setVelocity(Math.cos(angle) * speed, Math.sin(angle) * speed);
        hostage.visual.setRotation(angle);
      } else {
        body.setVelocity(0, 0);
      }
    }
  }

  /** Миссия «Изъятие»: подбор дела и перенос его к эвакуации. */
  private updateCase(): void {
    if (this.contract.type !== 'extract') return;

    if (this.casePicked) {
      this.caseCarrier
        ?.setPosition(this.player.x, this.player.y - 30)
        .setVisible(true);
      return;
    }

    if (!this.caseSprite) return;

    const dist = Phaser.Math.Distance.Between(
      this.caseSprite.x,
      this.caseSprite.y,
      this.player.x,
      this.player.y,
    );
    if (dist > HOSTAGE_PICKUP_RADIUS) return;

    this.pickupHint
      .setText('E — забрать дело')
      .setPosition(this.caseSprite.x, this.caseSprite.y - 30)
      .setVisible(true);

    if (this.interactPressed()) {
      this.casePicked = true;
      this.caseSprite.destroy();
      this.caseSprite = undefined;
      this.caseLabel?.destroy();
      this.caseLabel = undefined;
      this.pickupHint.setVisible(false);
      this.showFloatingText(this.player.x, this.player.y, 'Дело у вас');
      playPickup();
      this.showToast('Дело у вас — уходите к эвакуации');
    }
  }

  /** Подбор аптечки при приближении: +30 HP, но не выше максимума. */
  private updateMedkits(): void {
    for (let i = this.medkits.length - 1; i >= 0; i--) {
      const medkit = this.medkits[i];
      const dist = Phaser.Math.Distance.Between(
        medkit.sprite.x,
        medkit.sprite.y,
        this.player.x,
        this.player.y,
      );
      if (dist > MEDKIT_PICKUP_RADIUS) continue;
      if (this.hp >= this.maxHp) continue;

      const hpBefore = this.hp;
      const healed = Math.min(MEDKIT_HEAL, this.maxHp - this.hp);
      this.hp += healed;
      this.showFloatingText(medkit.sprite.x, medkit.sprite.y, `+${healed} HP`);
      playPickup();
      track('medkit_pickup', {
        hp_before: hpBefore,
        hp_after: this.hp,
        healed,
        elapsed_sec: this.missionElapsedSec(),
      });

      medkit.sprite.destroy();
      medkit.label.destroy();
      this.medkits.splice(i, 1);
    }
  }

  private showFloatingText(x: number, y: number, message: string, color = '#86efac'): void {
    const text = this.add
      .text(x, y - 20, message, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '16px',
        fontStyle: 'bold',
        color,
      })
      .setOrigin(0.5)
      .setDepth(12);

    this.tweens.add({
      targets: text,
      y: y - 60,
      alpha: 0,
      duration: 800,
      onComplete: () => text.destroy(),
    });
  }

  private updatePickupHint(): void {
    let nearest: Hostage | null = null;
    let bestDist = Infinity;

    for (const hostage of this.hostages) {
      if (hostage.rescued) continue;
      const dist = Phaser.Math.Distance.Between(
        hostage.sprite.x,
        hostage.sprite.y,
        this.player.x,
        this.player.y,
      );
      if (dist < HOSTAGE_PICKUP_RADIUS && dist < bestDist) {
        nearest = hostage;
        bestDist = dist;
      }
    }

    if (nearest) {
      this.pickupHint
        .setText('E — забрать заложника')
        .setPosition(nearest.sprite.x, nearest.sprite.y - HOSTAGE_SIZE - 6)
        .setVisible(true);
      if (this.interactPressed()) {
        nearest.rescued = true;
        this.paintHostage(nearest, true);
        this.showFloatingText(nearest.sprite.x, nearest.sprite.y, 'Спасён!');
        playPickup();
        track('hostage_rescued', {
          hostages_rescued: this.hostages.filter((item) => item.rescued).length,
          hostages_total: this.generated.hostageSpawns.length,
          elapsed_sec: this.missionElapsedSec(),
        });
      }
    } else {
      this.pickupHint.setVisible(false);
    }
  }

  private updateBullets(seconds: number): void {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const bullet = this.bullets[i];
      const sprite = bullet.sprite;
      sprite.x += bullet.vx * seconds;
      sprite.y += bullet.vy * seconds;

      let hit = false;

      if (
        sprite.x < 0 ||
        sprite.x > WORLD_WIDTH ||
        sprite.y < 0 ||
        sprite.y > WORLD_HEIGHT ||
        this.pointInWall(sprite.x, sprite.y)
      ) {
        hit = true;
      } else if (bullet.fromPlayer) {
        // Своя пуля может задеть заложника — придётся целиться аккуратнее
        let hitHostage = false;
        for (const hostage of this.hostages) {
          if (
            Phaser.Math.Distance.Between(
              sprite.x,
              sprite.y,
              hostage.sprite.x,
              hostage.sprite.y,
            ) <
            HOSTAGE_SIZE + BULLET_RADIUS
          ) {
            this.damageHostage(hostage, this.playerDamage());
            hit = true;
            hitHostage = true;
            break;
          }
        }

        if (!hitHostage) {
          for (const enemy of this.enemyGroup.getChildren() as Phaser.GameObjects.Rectangle[]) {
            if (
              Phaser.Math.Distance.Between(sprite.x, sprite.y, enemy.x, enemy.y) <
              enemy.width / 2 + BULLET_RADIUS
            ) {
              this.damageEnemy(enemy);
              hit = true;
              break;
            }
          }
        }
      } else {
        let hitHostage = false;

        for (const hostage of this.hostages) {
          if (
            Phaser.Math.Distance.Between(
              sprite.x,
              sprite.y,
              hostage.sprite.x,
              hostage.sprite.y,
            ) <
            HOSTAGE_SIZE + BULLET_RADIUS
          ) {
            this.damageHostage(hostage, bullet.damage);
            hit = true;
            hitHostage = true;
            break;
          }
        }

        if (
          !hitHostage &&
          Phaser.Math.Distance.Between(sprite.x, sprite.y, this.player.x, this.player.y) <
            PLAYER_SIZE / 2 + BULLET_RADIUS
        ) {
          this.damagePlayer(bullet.damage);
          hit = true;
        }
      }

      if (hit) {
        sprite.destroy();
        this.bullets.splice(i, 1);
      }
    }
  }

  private damageEnemy(enemy: Phaser.GameObjects.Rectangle): void {
    const hp = (enemy.getData('hp') as number) - this.playerDamage();
    enemy.setData('hp', hp);
    const isBoss = enemy.getData('isBoss') === true;

    if (isBoss) {
      this.bossHp = Math.max(0, hp);
      this.updateBossHud();
      if (hp > 0 && hp <= this.bossMaxHp / 2 && !enemy.getData('summoned')) {
        enemy.setData('summoned', true);
        this.summonBossGuards(enemy);
      }
    }

    if (hp <= 0) {
      const x = enemy.x;
      const y = enemy.y;
      const color = enemy.getData('baseColor') as number;
      const size = enemy.width;
      (enemy.getData('sprite') as Phaser.GameObjects.Image | undefined)?.destroy();
      enemy.destroy();
      this.enemiesKilled += 1;
      this.registerKill(x, y);
      this.spawnDeathBurst(x, y, color, size);
      this.cameras.main.shake(120, 0.003);
      playKill();

      if (isBoss) {
        this.bossDefeated = true;
        this.boss = undefined;
        this.bossKills += 1;
        this.writeNumber(BOSS_TIER_KEY, this.bossKills);
        this.hideBossHud();
        this.addMoney(BOSS_REWARD);
        this.showToast('Командир уничтожен');
        this.cameras.main.flash(240, 120, 80, 200);
      }
      return;
    }

    // Вспышка при попадании, но враг ещё жив
    const sprite = enemy.getData('sprite') as Phaser.GameObjects.Image | undefined;
    sprite?.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
    this.time.delayedCall(90, () => {
      if (sprite?.active) sprite.clearTint();
    });
  }

  /** Короткий разлёт осколков при уничтожении врага. */
  private spawnDeathBurst(x: number, y: number, color: number, size: number): void {
    const pieces = 4 + Math.round(size / 12);

    for (let i = 0; i < pieces; i++) {
      const angle = Math.random() * Math.PI * 2;
      const distance = 14 + Math.random() * 26;
      const piece = this.add
        .circle(x, y, 2 + Math.random() * 3, color, 0.9)
        .setDepth(7);

      this.tweens.add({
        targets: piece,
        x: x + Math.cos(angle) * distance,
        y: y + Math.sin(angle) * distance,
        alpha: 0,
        duration: 240 + Math.random() * 180,
        onComplete: () => piece.destroy(),
      });
    }
  }

  /** Множитель за серию убийств без полученного урона: ×1 … ×3. */
  private comboMultiplier(): number {
    const steps = Phaser.Math.Clamp(this.combo - 1, 0, COMBO_MAX_STEPS);
    return 1 + steps * 0.5;
  }

  private registerKill(x: number, y: number): void {
    this.combo = this.time.now <= this.comboExpiresAt ? this.combo + 1 : 1;
    this.comboExpiresAt = this.time.now + COMBO_WINDOW_MS;

    const multiplier = this.comboMultiplier();
    const reward = Math.round(ECONOMY.enemyReward * multiplier);
    this.addMoney(reward);

    if (this.combo > 1) {
      const label = multiplier.toFixed(1).replace('.0', '');
      this.showFloatingText(x, y, `×${label}  +${reward}₽`);
    }
  }

  private damagePlayer(damage = ENEMY_DAMAGE): void {
    if (this.time.now < this.invulnUntil) return;

    this.hp -= damage;
    this.combo = 0;
    this.comboExpiresAt = 0;
    this.invulnUntil = this.time.now + PLAYER_INVULN_MS;
    this.playerVisual.setAlpha(0.35);
    this.time.delayedCall(120, () => this.playerVisual.setAlpha(1));
    playHit();
    this.cameras.main.shake(160, 0.008);
    this.cameras.main.flash(90, 90, 0, 0);

    if (this.hp <= 0) {
      this.hp = 0;
      this.endGame('defeat');
    }
  }

  private damageHostage(hostage: Hostage, damage = ENEMY_DAMAGE): void {
    if (!hostage.sprite.active) return;

    hostage.hp -= damage;
    if (hostage.hp > 0) {
      hostage.visual.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
      this.time.delayedCall(90, () => {
        if (hostage.sprite.active) hostage.visual.clearTint();
      });
      playHit();
      return;
    }

    const x = hostage.sprite.x;
    const y = hostage.sprite.y;
    hostage.sprite.destroy();
    hostage.visual.destroy();

    const index = this.hostages.indexOf(hostage);
    if (index >= 0) this.hostages.splice(index, 1);

    this.hostageDeaths += 1;
    this.applyHostagePenalty(x, y);
  }

  /** Штраф за гибель заложника: деньги сразу, звёзды — в конце миссии. */
  private applyHostagePenalty(x: number, y: number): void {
    this.wallet = Math.max(0, this.wallet - HOSTAGE_DEATH_FINE);
    this.moneyEarned = Math.max(0, this.moneyEarned - HOSTAGE_DEATH_FINE);
    this.writeNumber(WALLET_KEY, this.wallet);

    this.showFloatingText(x, y, `−${HOSTAGE_DEATH_FINE}₽`, '#f87171');
    this.showToast(`Заложник погиб: штраф ${HOSTAGE_DEATH_FINE}₽`);
    playHostageDown();
    this.cameras.main.flash(160, 120, 0, 0);
  }

  private checkEvacuation(): void {
    if (this.gameOver) return;

    for (let i = this.hostages.length - 1; i >= 0; i--) {
      const hostage = this.hostages[i];
      if (!hostage.rescued) continue;
      if (this.evacRect.contains(hostage.sprite.x, hostage.sprite.y)) {
        hostage.sprite.destroy();
        hostage.visual.destroy();
        this.hostages.splice(i, 1);
        this.hostagesEvacuated += 1;
        this.addMoney(ECONOMY.hostageReward);
        track('hostage_evacuated', {
          hostages_evacuated: this.hostagesEvacuated,
          hostages_total: this.generated.hostageSpawns.length,
          elapsed_sec: this.missionElapsedSec(),
          hp: this.hp,
        });
        this.showFloatingText(
          this.player.x,
          this.player.y,
          `+${ECONOMY.hostageReward}₽`,
        );
      }
    }
  }

  /** Цель контракта и условия поражения. */
  private checkMissionObjective(): void {
    if (this.gameOver) return;

    if (this.contract.type === 'boss') {
      if (this.bossDefeated) this.endGame('win');
      return;
    }

    if (this.contract.type === 'rescue') {
      if (this.hostages.length > 0) return;
      if (this.hostagesEvacuated > 0) {
        // Кто-то спасён: миссия выполнена, но потери снижают звёзды и деньги.
        this.endGame('win');
      } else {
        this.endGame('defeat', 'Все заложники погибли — операция провалена.');
      }
      return;
    }

    if (this.contract.type === 'eliminate') {
      if (this.enemiesKilled >= this.enemiesTotal) this.endGame('win');
      return;
    }

    if (this.casePicked && this.evacRect.contains(this.player.x, this.player.y)) {
      // Спасённые заложники дошли до эвакуации вместе с игроком.
      this.evacuateRescuedHostages();
      this.endGame('win');
    }
  }

  /** Засчитывает всех спасённых заложников (финиш «Изъятия»). */
  private evacuateRescuedHostages(): void {
    for (let i = this.hostages.length - 1; i >= 0; i--) {
      const hostage = this.hostages[i];
      if (!hostage.rescued) continue;

      hostage.sprite.destroy();
      hostage.visual.destroy();
      this.hostages.splice(i, 1);
      this.hostagesEvacuated += 1;
      this.addMoney(ECONOMY.hostageReward);
      track('hostage_evacuated', {
        hostages_evacuated: this.hostagesEvacuated,
        hostages_total: this.generated.hostageSpawns.length,
        elapsed_sec: this.missionElapsedSec(),
        hp: this.hp,
      });
    }
  }

  private endGame(result: 'win' | 'defeat', reason?: string): void {
    this.gameOver = true;
    this.resultWasWin = result === 'win';
    // Время фиксируем до обнуления missionStartedAt ниже.
    const elapsedSec = this.missionElapsedSec();
    this.playerBody.setVelocity(0, 0);
    this.pickupHint.setVisible(false);
    this.goalPointer.setVisible(false);
    this.hudPanel.setVisible(false);
    this.hudText.setVisible(false);
    this.caseCarrier?.setVisible(false);
    this.hideBossHud();
    this.setTouchControlsVisible(false);
    this.touchFire = false;
    this.touchMove = { x: 0, y: 0 };

    const stars = this.starsFor(result);
    this.stats.playMs += this.missionElapsedMs();
    this.missionStartedAt = 0;
    this.writeStats();

    let speedBonus = 0;
    let winBonus = 0;
    if (result === 'win') {
      speedBonus = Math.floor(this.missionTimeLeftMs() / 1000) * SPEED_BONUS_PER_SECOND;
      if (speedBonus > 0) this.addMoney(speedBonus);
      winBonus = this.contract.winBonus;
      if (winBonus > 0) this.addMoney(winBonus);
      this.totalStars += stars;
      this.writeNumber(TOTAL_STARS_KEY, this.totalStars);
      playWin();
      this.cameras.main.flash(220, 40, 180, 90);
    } else {
      playLose();
      this.cameras.main.shake(260, 0.01);
    }

    if (this.moneyEarned > this.bestRun) {
      this.bestRun = this.moneyEarned;
      this.writeNumber(BEST_RUN_KEY, this.bestRun);
    }

    track('mission_end', {
      result,
      phase: this.phaseIndex + 1,
      phase_name: this.phase.name,
      elapsed_sec: elapsedSec,
      hostages_evacuated: this.hostagesEvacuated,
      hostages_total: this.generated.hostageSpawns.length,
      enemies_killed: this.enemiesKilled,
      enemies_total: this.enemiesTotal,
      money_earned: this.moneyEarned,
      hp: this.hp,
      hp_max: this.maxHp,
      upgrades: this.upgradesLine(),
      weapon: this.selectedWeaponId,
      auto_aim: this.autoAim,
      mission_index: this.missionIndex,
      difficulty: this.difficultyId,
    });
    this.writeString(LAST_RESULT_KEY, result);
    this.writeNumber(LAST_END_AT_KEY, Date.now());
    setMissionId(null);

    const title = result === 'win' ? 'ОПЕРАЦИЯ ЗАВЕРШЕНА' : 'ОПЕРАЦИЯ ПРОВАЛЕНА';
    const starLine = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    const bonusParts = [`скорость +${speedBonus}₽`];
    if (winBonus > 0) bonusParts.push(`контракт +${winBonus}₽`);
    const subtitle =
      result === 'win'
        ? `${this.contract.name}: задача выполнена. Заработано ${this.moneyEarned}₽ (${bonusParts.join(', ')}).`
        : reason ?? `${this.contract.name}: задача провалена. Заработано ${this.moneyEarned}₽.`;
    const hint = this.nextStarHint(result, stars);
    const deathLine =
      this.hostageDeaths > 0
        ? `Погибли заложники: ${this.hostageDeaths} · штраф ${this.hostageDeaths * HOSTAGE_DEATH_FINE}₽`
        : '';
    const cx = this.scale.width / 2;
    const cy = this.scale.height / 2;
    const tight = this.scale.height < 560;
    const narrow = this.scale.width < 720;
    const compact = tight || narrow;
    const wrap = Math.max(200, Math.min(760, this.scale.width - 32));
    const layout = tight
      ? { title: -92, stars: -58, subtitle: -28, hint: 14, death: 44, total: 70, action: 94, buttons: 124 }
      : compact
        ? { title: -150, stars: -110, subtitle: -68, hint: 42, death: 82, total: 110, action: 138, buttons: 174 }
        : { title: -96, stars: -42, subtitle: 12, hint: 62, death: 108, total: 148, action: 180, buttons: 230 };

    this.add
      .rectangle(cx, cy, this.scale.width, this.scale.height, 0x000000, 0.72)
      .setScrollFactor(0)
      .setDepth(20);
    this.add
      .text(cx, cy + layout.title, title, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: tight ? '24px' : compact ? '26px' : '40px',
        fontStyle: 'bold',
        color: '#ffffff',
        align: 'center',
        wordWrap: { width: wrap },
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(21);
    this.add
      .text(cx, cy + layout.stars, starLine, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: tight ? '24px' : compact ? '28px' : '34px',
        color: '#facc15',
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(21);
    this.add
      .text(cx, cy + layout.subtitle, subtitle, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: tight ? '13px' : compact ? '14px' : '18px',
        color: '#cbd5e1',
        align: 'center',
        wordWrap: { width: wrap },
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(21);
    this.add
      .text(cx, cy + layout.hint, hint, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: tight ? '12px' : compact ? '13px' : '16px',
        color: '#fca5a5',
        align: 'center',
        wordWrap: { width: wrap },
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(21);
    if (deathLine) {
      this.add
        .text(cx, cy + layout.death, deathLine, {
          fontFamily: 'system-ui, sans-serif',
          fontSize: tight ? '12px' : compact ? '13px' : '15px',
          color: '#f87171',
          align: 'center',
          wordWrap: { width: wrap },
        })
        .setOrigin(0.5, 0)
        .setScrollFactor(0)
        .setDepth(21);
    }
    this.add
      .text(cx, cy + layout.total, `Всего звёзд: ${this.totalStars}★   ·   Рекорд миссии: ${this.bestRun}₽`, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: tight ? '12px' : compact ? '13px' : '15px',
        color: '#94a3b8',
        align: 'center',
        wordWrap: { width: wrap },
      })
      .setOrigin(0.5, 0)
      .setScrollFactor(0)
      .setDepth(21);
    const actionHint =
      result === 'win'
        ? 'ПРОБЕЛ — следующая миссия · R — заново · M — в магазин'
        : 'ПРОБЕЛ / R — заново · M — в магазин';
    // На телефоне клавиатуры нет — вместо подсказки показываем кнопки.
    if (!this.isTouch) {
      this.add
        .text(cx, cy + layout.action, actionHint, {
          fontFamily: 'system-ui, sans-serif',
          fontSize: tight ? '12px' : compact ? '13px' : '16px',
          fontStyle: 'bold',
          color: result === 'win' ? '#4ade80' : '#fca5a5',
          align: 'center',
          wordWrap: { width: wrap },
        })
        .setOrigin(0.5, 0)
        .setScrollFactor(0)
        .setDepth(21);
    }

    // Дублируем действия кнопками: на телефоне клавиатуры нет.
    // После поражения «дальше» недоступно — только повтор миссии.
    const actions = this.add.container(0, 0).setScrollFactor(0).setDepth(22);
    const buttonGap = narrow ? 8 : 20;
    const buttonW = narrow ? Math.min(200, (this.scale.width - 32 - buttonGap * 2) / 3) : 210;
    const buttonFont = narrow ? 11 : 17;
    const buttonY = cy + layout.buttons;
    this.addOverlayButton(actions, cx - (buttonW + buttonGap), buttonY, 'ЗАНОВО', () => this.restartMission(), buttonW, buttonFont);
    if (result === 'win') {
      this.addOverlayButton(actions, cx, buttonY, 'ДАЛЕЕ', () => this.advanceMission(), buttonW, buttonFont);
    } else {
      this.addOverlayButton(actions, cx, buttonY, 'ЕЩЁ РАЗ', () => this.restartMission(), buttonW, buttonFont);
    }
    this.addOverlayButton(actions, cx + (buttonW + buttonGap), buttonY, 'МАГАЗИН', () => this.openShop(), buttonW, buttonFont);
  }

  private nextStarHint(result: 'win' | 'defeat', stars: number): string {
    if (this.hostageDeaths > 0) {
      return `Погибли заложники: ${this.hostageDeaths}. Каждый снимает звезду и ${HOSTAGE_DEATH_FINE}₽.`;
    }
    if (result !== 'win') {
      return 'Подсказка: не стой на линии огня — за сохранённое HP и скорость дают звёзды.';
    }
    if (stars >= 3) return 'Максимум звёзд! Следующая миссия будет сложнее.';
    if (this.missionTimeLeftMs() <= 0) return 'До второй звезды: уложись в лимит времени.';
    return 'До третьей звезды: сохрани больше HP.';
  }

  private addMoney(amount: number): void {
    const scaled = Math.max(0, Math.round(amount * this.difficulty.rewardMultiplier));
    this.wallet += scaled;
    this.moneyEarned += scaled;
    this.writeNumber(WALLET_KEY, this.wallet);
  }

  // ---------------------------------------------------------------------------
  // Время, звёзды, указатель цели и метрики
  // ---------------------------------------------------------------------------

  private missionElapsedMs(): number {
    return this.missionStartedAt > 0 ? Math.max(0, this.time.now - this.missionStartedAt) : 0;
  }

  private missionElapsedSec(): number {
    return Math.round(this.missionElapsedMs() / 1000);
  }

  /** Компактная строка уровней прокачки для аналитики. */
  private upgradesLine(): string {
    return `armor:${this.upgradeLevels.armor},fireRate:${this.upgradeLevels.fireRate},damage:${this.upgradeLevels.damage},speed:${this.upgradeLevels.speed},magazine:${this.upgradeLevels.magazine}`;
  }

  private missionTimeLeftMs(): number {
    return Math.max(0, this.contract.timeLimitMs - this.missionElapsedMs());
  }

  private formatTime(ms: number): string {
    const totalSeconds = Math.ceil(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }

  /** 1 звезда за победу, ещё по одной за скорость и сохранённое HP, минус погибшие. */
  private starsFor(result: 'win' | 'defeat'): number {
    if (result !== 'win') return 0;
    let stars = 1;
    if (this.missionTimeLeftMs() > 0) stars += 1;
    if (this.hp >= this.maxHp * STAR_HP_RATIO) stars += 1;
    return Math.max(0, stars - this.hostageDeaths);
  }

  /** Куда вести игрока: зависит от типа контракта. */
  private goalTarget(): { x: number; y: number } | null {
    if (this.contract.type === 'boss') {
      return this.boss ? { x: this.boss.x, y: this.boss.y } : null;
    }

    if (this.contract.type === 'extract') {
      if (!this.casePicked && this.caseSprite) {
        return { x: this.caseSprite.x, y: this.caseSprite.y };
      }
      return { x: this.evacRect.centerX, y: this.evacRect.centerY };
    }

    if (this.contract.type === 'eliminate') {
      let nearestEnemy: { x: number; y: number } | null = null;
      let bestEnemyDist = Infinity;
      for (const enemy of this.enemyGroup.getChildren() as Phaser.GameObjects.Rectangle[]) {
        const dist = Phaser.Math.Distance.Between(
          enemy.x,
          enemy.y,
          this.player.x,
          this.player.y,
        );
        if (dist < bestEnemyDist) {
          bestEnemyDist = dist;
          nearestEnemy = { x: enemy.x, y: enemy.y };
        }
      }
      return nearestEnemy;
    }

    if (this.hostages.some((hostage) => hostage.rescued)) {
      return { x: this.evacRect.centerX, y: this.evacRect.centerY };
    }

    let nearest: Hostage | null = null;
    let bestDist = Infinity;
    for (const hostage of this.hostages) {
      if (hostage.rescued) continue;
      const dist = Phaser.Math.Distance.Between(
        hostage.sprite.x,
        hostage.sprite.y,
        this.player.x,
        this.player.y,
      );
      if (dist < bestDist) {
        nearest = hostage;
        bestDist = dist;
      }
    }

    return nearest ? { x: nearest.sprite.x, y: nearest.sprite.y } : null;
  }

  /** Стрелка у края экрана: подсказывает цель, если она вне кадра. */
  private updateGoalPointer(): void {
    const target = this.goalTarget();
    if (!target) {
      this.goalPointer.setVisible(false);
      return;
    }

    const camera = this.cameras.main;
    const screenX = target.x - camera.scrollX;
    const screenY = target.y - camera.scrollY;
    const onScreen =
      screenX > GOAL_POINTER_MARGIN &&
      screenX < camera.width - GOAL_POINTER_MARGIN &&
      screenY > GOAL_POINTER_MARGIN + 70 &&
      screenY < camera.height - GOAL_POINTER_MARGIN;

    if (onScreen) {
      this.goalPointer.setVisible(false);
      return;
    }

    const cx = camera.width / 2;
    const cy = camera.height / 2;
    const angle = Math.atan2(screenY - cy, screenX - cx);
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const halfW = camera.width / 2 - GOAL_POINTER_MARGIN;
    const halfH = camera.height / 2 - GOAL_POINTER_MARGIN;
    const distance = Math.min(
      halfW / Math.max(Math.abs(dx), 0.0001),
      halfH / Math.max(Math.abs(dy), 0.0001),
    );

    this.goalPointer
      .setPosition(cx + dx * distance, cy + dy * distance)
      .setRotation(angle)
      .setVisible(true);
  }

  private readStats(): { runs: number; playMs: number } {
    try {
      const raw = window.localStorage.getItem(STATS_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') {
        const data = parsed as { runs?: unknown; playMs?: unknown };
        return {
          runs: typeof data.runs === 'number' && Number.isFinite(data.runs) ? data.runs : 0,
          playMs: typeof data.playMs === 'number' && Number.isFinite(data.playMs) ? data.playMs : 0,
        };
      }
    } catch {
      // Битые данные не должны ломать игру.
    }
    return { runs: 0, playMs: 0 };
  }

  private writeStats(): void {
    this.writeString(STATS_KEY, JSON.stringify(this.stats));
  }

  private readNumber(key: string, fallback: number): number {
    try {
      const raw = window.localStorage.getItem(key);
      const value = raw === null ? Number.NaN : Number(raw);
      return Number.isFinite(value) ? value : fallback;
    } catch {
      return fallback;
    }
  }

  private writeNumber(key: string, value: number): void {
    try {
      window.localStorage.setItem(key, String(value));
    } catch {
      // localStorage недоступен — играем без сохранений
    }
  }

  private readString(key: string, fallback: string): string {
    try {
      return window.localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  }

  private writeString(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // localStorage недоступен — играем без сохранений
    }
  }

  private readUpgradeLevel(upgradeId: UpgradeId): number {
    const upgrade = UPGRADES.find((item) => item.id === upgradeId);
    const maxLevel = upgrade ? upgrade.maxLevel : 0;
    return Phaser.Math.Clamp(this.readNumber(UPGRADE_KEYS[upgradeId], 0), 0, maxLevel);
  }

  private readOwnedWeapons(): WeaponId[] {
    try {
      const raw = window.localStorage.getItem(WEAPONS_OWNED_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return ['pistol'];

      const owned = parsed.filter((id): id is WeaponId =>
        WEAPONS.some((weapon) => weapon.id === id),
      );
      return owned.includes('pistol') ? owned : ['pistol', ...owned];
    } catch {
      return ['pistol'];
    }
  }

  /** Проверка прямой видимости: не пересекает ли отрезок стену. */
  private canSee(fromX: number, fromY: number, toX: number, toY: number): boolean {
    const dist = Phaser.Math.Distance.Between(fromX, fromY, toX, toY);
    const steps = Math.max(1, Math.ceil(dist / 24));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (this.pointInWall(Phaser.Math.Linear(fromX, toX, t), Phaser.Math.Linear(fromY, toY, t))) {
        return false;
      }
    }
    return true;
  }

  private pointInWall(x: number, y: number): boolean {
    return this.levelWalls.some(
      (w) => x >= w.x && x <= w.x + w.width && y >= w.y && y <= w.y + w.height,
    );
  }

  /** Короткая строка цели для HUD: только иконка и числа. */
  private objectiveLine(): string {
    if (this.contract.type === 'boss') {
      return `☠ КОМАНДИР ${Math.max(0, this.bossHp)}/${this.bossMaxHp}`;
    }
    if (this.contract.type === 'eliminate') {
      return `☠ ${this.enemiesKilled}/${this.enemiesTotal}`;
    }
    if (this.contract.type === 'extract') {
      const carried = this.casePicked ? 'дело у вас' : 'дело в здании';
      return `💼 ${carried} · 👤 ${this.hostagesEvacuated}/${this.generated.hostageSpawns.length}`;
    }
    return `👤 ${this.hostagesEvacuated}/${this.generated.hostageSpawns.length}`;
  }

  private updateHud(): void {
    if (this.combo > 0 && this.time.now > this.comboExpiresAt) {
      this.combo = 0;
    }

    if (this.touchWeaponIcon) {
      this.touchWeaponIcon.setText(this.currentWeapon().icon);
      this.touchWeaponLabel?.setText(this.currentWeapon().name);
    }

    const reloading = this.reloadUntil > this.time.now;
    const ammoLine = reloading ? '🔫 …' : `🔫 ${this.ammo}/${this.magazineSize()}`;
    const lines = [
      `❤ ${this.hp}/${this.maxHp}   ⏱ ${this.formatTime(this.missionTimeLeftMs())}   💰 ${this.wallet}₽   ${ammoLine}`,
      `${this.contract.name} · ${this.objectiveLine()}   Фаза ${this.phaseIndex + 1} · ${this.phase.name}`,
    ];

    if (this.hostageDeaths > 0) {
      lines.push(`💀 заложники: ${this.hostageDeaths}`);
    }

    if (this.combo > 1) {
      lines.push(`🔥 комбо ×${this.comboMultiplier()} (${this.combo} подряд)`);
    }

    // Первые секунды миссии — короткая подсказка по управлению.
    const hintAge = this.missionStartedAt > 0 ? this.time.now - this.missionStartedAt : Infinity;
    if (!this.shopOpen && !this.gameOver && hintAge < 8000) {
      lines.push(
        this.isTouch
          ? 'Стик — идти · ОГОНЬ — стрелять · 🔫 — оружие'
          : 'ПРОБЕЛ / клик — огонь · E — забрать · Q — оружие',
      );
    }

    this.hudText.setText(lines.join('\n'));
  }
}
