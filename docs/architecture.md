# Архитектура игры ron

Схема классов и связей. Игра — одна сцена Phaser ([`GameScene`](../src/game/GameScene.ts)),
которая координирует модули: данные уровня, процедурный генератор планировки
и сущности (игрок, враги, заложники, пули).

```mermaid
classDiagram
    direction LR

    class MainTS["src/main.ts"] {
        точка входа
        +createGame('game')
    }

    class Config["src/game/config.ts"] {
        настройки Phaser
        +createGame(parent) Game
        -physics: arcade
    }

    class GameScene["src/game/GameScene.ts"] {
        координация кадра и правил
        -player: Rectangle
        -playerBody: Arcade.Body
        -walls: StaticGroup
        -enemyGroup: Group
        -hostageGroup: Group
        -hostages: Hostage[]
        -bullets: Bullet[]
        -levelWalls: Wall[]
        -generated: GeneratedLevel
        -phaseIndex: number
        -missionIndex / totalStars / combo
        -missionStartedAt: number
        -hp / maxHp / wallet / moneyEarned / bestRun
        +create() void
        +update(time, delta) void
        -movePlayer(time) void
        -updateAim() void
        -updatePhase() void
        -updateEnemies(time) void
        -updateHostages() void
        -updateBullets(seconds) void
        -checkEvacuation() void
        -updateGoalPointer() void
        -registerKill() / comboMultiplier()
        -endGame(result) void
        -starsFor(result) / nextStarHint()
        -restartMission() / openShop() / advanceMission()
        -canSee(x1, y1, x2, y2) boolean
        -updateShop() / tryBuy() / renderShop()
        -readNumber() / writeNumber() / readStats() / writeStats()
    }

    class LevelData["src/game/level.ts — данные и баланс"] {
        +PHASES: Phase[]
        +ECONOMY
        +BUILDING: Rect
        +WORLD_WIDTH / WORLD_HEIGHT
        +WALLS / ENEMY_PATROLS / HOSTAGE_SPAWNS
        +Wall / Point / PatrolRoute / Phase / Rect
    }

    class Generator["src/game/generator.ts"] {
        процедурная генерация
        +generateLevel(mission, options) GeneratedLevel
        -makeOuterLayout(...) / makeLines(...)
        -splitHorizontal(...) / splitVertical(...)
        -randInt(min, max) number
    }

    class Missions["src/game/missions.ts"] {
        контракты миссий
        +getContract(mission) MissionContract
        -pickModifiers(mission) MissionModifier[]
        +MissionType / MissionModifier / MissionContract
    }

    class Sfx["src/game/sfx.ts"] {
        звуки на WebAudio без ассетов
        +playShot(weaponId) / playHit() / playKill()
        +playPickup() / playHostageDown() / playUi()
        +playWin() / playLose()
    }

    class GeneratedLevel["GeneratedLevel (тип)"] {
        +walls: Wall[]
        +rooms: Rect[]
        +enemyPatrols: PatrolRoute[]
        +hostageSpawns: Point[]
        +medkitSpawns: Point[]
        +caseSpawn: Point
        +entrance: Entrance
        +evac: Rect
        +playerSpawn: Point
    }

    class EnemyStats["EnemyStats (тип)"] {
        +kind: scout | soldier | heavy
        +size / color / hp
        +speed / damage / bulletSpeed
    }

    class Bullet["Bullet (тип)"] {
        +sprite: Arc
        +vx: number
        +vy: number
        +fromPlayer: boolean
    }

    class Hostage["Hostage (тип)"] {
        +sprite: Arc
        +rescued: boolean
        +hp: number
    }

    class Phaser["Phaser 4"] {
        Scene
        Arcade Physics
        GameObjects (Rectangle, Arc, Text, Line)
        Input.Keyboard
        Camera
    }

    MainTS --> Config : createGame
    Config --> GameScene : регистрирует сцену
    Config --> Phaser
    GameScene --> Phaser
    GameScene --> LevelData : PHASES, ECONOMY, BUILDING
    GameScene --> Missions : getContract(missionIndex)
    GameScene --> Generator : generateLevel(missionIndex, options)
    GameScene --> Sfx : звуковые события
    Generator --> LevelData : BUILDING, типы
    Missions --> LevelData : типы
    GameScene ..> GeneratedLevel : результат генерации
    GameScene *-- Bullet : массив bullets
    GameScene *-- Hostage : массив hostages
```

## Поток одного кадра

1. `GameScene.update()` — если магазин открыт, обрабатывает только покупки;
   если игра окончена — `ПРОБЕЛ` (следующая миссия), `R` (заново) или `M` (магазин).
2. `movePlayer()` — WASD задаёт скорость тела игрока; пробел стреляет по прицелу.
3. `updateTrail()` — запоминает путь игрока для escort-а заложников.
4. `updateAim()` — прицел: стрелки или курсор, рисуется линией `aimLine`.
5. `updatePhase()` — переход между фазами из `PHASES`; у «Зачистки» фаза зависит
   от числа убитых врагов, у остальных — от спасённых заложников.
6. `updateEnemies()` — патрули, агрессия и стрельба по ближайшей видимой цели
   (игрок или заложник) с проверкой прямой видимости через `canSee()`;
   скорость, HP и урон берутся из архетипа врага (`EnemyStats`).
7. `updateHostages()` — спасённые заложники идут цепочкой по следу игрока.
8. `updateCase()` — в миссии «Изъятие» подбор дела по `E`.
9. `updateBullets()` — движение пуль, попадания в стены/врагов/заложников/игрока,
   награды с комбо-множителем.
10. `checkEvacuation()` — заложники в зоне эвакуации засчитываются.
11. `checkMissionObjective()` — победа/поражение по типу контракта; в «Спасении»
    гибель всех заложников без единого спасённого — поражение.
12. `updateGoalPointer()` — стрелка у края экрана показывает цель контракта.
13. `updateHud()` — миссия, контракт, таймер, цель, HP, враги, кошелёк, комбо.

## Мобильный режим

- На устройствах с грубым указателем (`pointer: coarse`) игра запускается в
  `Phaser.Scale.RESIZE`: canvas занимает всю доступную область, а не
  вписывается в 960×640 с полосами.
- `GameScene.handleResize()` ловит `Phaser.Scale.Events.RESIZE` и перестраивает
  HUD, магазин, паузу, итоговый экран и сенсорные кнопки под новый размер.
- Джойстик плавающий: `placeJoystick()` ставит его базу в точку касания в левой
  части экрана, `updateJoystick()` считает вектор движения. Справа — крупные
  кнопки огня, действия (`E`), смены оружия и паузы.
- Магазин в `createShop()` использует компактную сетку карточек, если экран
  меньше 900×640.

## Данные между сессиями

- Контракт миссии (`missions.ts`) зависит только от `ron.mission`, поэтому
  цель и модификаторы можно показать в магазине до старта.
- `localStorage` ключи:
  - `ron.wallet` — кошелёк, `ron.bestRun` — рекорд миссии;
  - `ron.mission` — номер текущей операции, `ron.stars` — всего звёзд;
  - `ron.weapons` / `ron.weapon` — купленный арсенал и выбранное оружие;
  - `ron.autoAim` — настройка автонаводки;
  - `ron.up.armor` / `ron.up.fireRate` / `ron.up.damage` / `ron.up.speed` — уровни прокачки;
  - `ron.stats` — число заходов и суммарное время игры (метрики удержания).
- Флаг `ron.skipShop` хранится в `registry` Phaser: `R` включает его (сразу в бой),
  `M` и переход к следующей миссии — выключают.
- Кнопка «Сбросить прогресс» в магазине удаляет все ключи `ron.*` и перезапускает сцену.
- Всё остальное состояние (планировка, враги, заложники, HP) создаётся заново
  в `create()` при каждом запуске сцены.
