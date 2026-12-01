# Карта событий (event map)

Документ описывает, какие события нужно логировать в **ron**, чтобы ответить
на 5 продуктовых вопросов. Именование — `snake_case`, без персональных данных.

Реализация — [`src/game/analytics.ts`](../src/game/analytics.ts): события уходят
в Яндекс.Метрику как цели (`reachGoal`, счётчик `114793174`). Если счётчик ещё
не загрузился, события ждут в очереди и отправляются позже. В dev-режиме они
дублируются в консоль (`[analytics]`).

## Вопросы, на которые отвечает карта

| № | Вопрос | Ключевые события |
|---|---|---|
| Q1 | Сколько посетителей начали операцию? | `session_start`, `mission_start` |
| Q2 | Сколько миссий дошло до фазы 2 «ТРЕВОГА»? | `mission_start`, `phase_change` |
| Q3 | На каком этапе чаще заканчивается миссия — до эвакуации первого заложника или после? | `hostage_rescued`, `hostage_evacuated`, `mission_end` |
| Q4 | Какие апгрейды и какое оружие покупают чаще? | `upgrade_buy`, `weapon_buy`, `weapon_select` |
| Q5 | Возвращаются ли игроки в магазин после поражения и начинают ли новую миссию? | `mission_end`, `shop_shown`, `mission_start` |

## Параметры событий (сводка)

| Событие | Параметры |
|---|---|
| `session_start` | `returning`, `wallet`, `best_run`, `owned_weapons`, `auto_aim` |
| `shop_shown` | `previous_result`, `wallet`, `best_run` |
| `mission_start` | `after_defeat`, `time_since_last_end_sec`, `hostage_total`, `enemy_total`, `medkit_total`, `wallet`, `upgrades`, `weapon`, `auto_aim`, `mission_index`, `difficulty` |
| `phase_change` | `phase`, `phase_name`, `elapsed_sec`, `hostages_evacuated`, `enemies_killed`, `hp`, `hp_max` |
| `hostage_rescued` | `hostages_rescued`, `hostages_total`, `elapsed_sec` |
| `hostage_evacuated` | `hostages_evacuated`, `hostages_total`, `elapsed_sec`, `hp` |
| `upgrade_buy` | `upgrade_id`, `level`, `price`, `wallet_after`, `phase` |
| `weapon_buy` | `weapon_id`, `price`, `wallet_after` |
| `weapon_select` | `weapon_id`, `source`, `owned_weapons`, `phase` |
| `auto_aim_toggle` | `enabled`, `source`, `difficulty`, `mission_index` |
| `difficulty_change` | `difficulty`, `difficulty_name`, `source`, `mission_index`, `wallet` |
| `medkit_pickup` | `hp_before`, `hp_after`, `healed`, `elapsed_sec` |
| `mission_end` | `result`, `phase`, `phase_name`, `elapsed_sec`, `hostages_evacuated`, `hostages_total`, `enemies_killed`, `enemies_total`, `money_earned`, `hp`, `hp_max`, `upgrades`, `weapon`, `auto_aim`, `mission_index`, `difficulty` |

**Общий контекст:** версия игры (`game_version`) и идентификатор попытки
(`mission_id`). Время события и визит Метрика добавляет сама.

**Не собираем:** персональные данные и покадровые координаты.

## Общие поля (context)

`track()` добавляет к каждому событию автоматически:

| Поле | Тип | Описание |
|---|---|---|
| `mission_id` | string | id текущей попытки; `none` в магазине и между миссиями |
| `game_version` | string | версия игры (сейчас `0.5.0`) |

Остальные поля (время, визит, источник, устройство) Метрика добавляет сама.

## События

### 1. `session_start`
**Когда:** первый `create()` сцены за загрузку страницы.
**Параметры:** `returning`, `wallet`, `best_run`, `owned_weapons`, `auto_aim`.
**Зачем:** знаменатель для Q1 (сколько всего посетителей).

### 2. `shop_shown`
**Когда:** открывается экран подготовки — при старте и после рестарта `R`.
**Параметры:** `previous_result` (`none` / `win` / `defeat`), `wallet`, `best_run`.
**Зачем:** Q5 — видно тех, кто вернулся в магазин, но не начал новую миссию.

### 3. `mission_start`
**Когда:** вход в бой через `beginMission()` — и из магазина, и при мгновенном
рестарте `R`/`M` (там магазин пропускается).
**Параметры:**
`after_defeat` (boolean), `time_since_last_end_sec` (number, `-1` — нет данных),
`hostage_total`, `enemy_total`, `medkit_total`, `wallet`, `upgrades`, `weapon`,
`auto_aim`, `mission_index`, `difficulty`.
**Зачем:** Q1 (конверсия посетитель → игрок), Q2 (знаменатель), Q5 (повторный старт).

### 4. `phase_change`
**Когда:** переход на новую фазу (`updatePhase()`).
**Параметры:**
`phase` (number), `phase_name`, `elapsed_sec`, `hostages_evacuated`,
`enemies_killed`, `hp`, `hp_max`.
**Зачем:** Q2 (доля миссий, дошедших до фазы 2), Q3 (где заканчиваются).

### 5. `hostage_rescued`
**Когда:** игрок забрал заложника клавишей `E` (`updatePickupHint()`).
**Параметры:** `hostages_rescued`, `hostages_total`, `elapsed_sec`.
**Зачем:** Q3 — отметка «первый заложник взят», до/после неё заканчиваются миссии.

### 6. `hostage_evacuated`
**Когда:** заложник доведён в зону эвакуации (`checkEvacuation()`).
**Параметры:** `hostages_evacuated`, `hostages_total`, `elapsed_sec`, `hp`.
**Зачем:** Q3 — прогресс эвакуации; Q2 — момент, когда обычно наступает фаза 2.

### 7. `upgrade_buy`
**Когда:** успешная покупка апгрейда (`tryBuy()`).
**Параметры:** `upgrade_id` (`armor` / `fireRate` / `damage` / `speed`),
`level` (новый), `price`, `wallet_after`, `phase`.
**Зачем:** Q4 — какие ветки прокачки популярнее.

### 8. `weapon_buy`
**Когда:** первая покупка оружия (`tryBuyWeapon()`).
**Параметры:** `weapon_id`, `price`, `wallet_after`.
**Зачем:** Q4 — какое оружие покупают.

### 9. `weapon_select`
**Когда:** выбор оружия в магазине (`selectWeapon()`) или переключение `Q` в бою (`cycleWeapon()`).
**Параметры:** `weapon_id`, `source` (`shop` / `cycle`), `owned_weapons`, `phase`.
**Зачем:** Q4 — что реально используют, а не только покупают.

### 10. `auto_aim_toggle`
**Когда:** переключение автонаводки (`toggleAutoAim()`).
**Параметры:** `enabled`, `source` (`key` / `shop`), `difficulty`, `mission_index`;
`mission_id` = `none` в магазине.
**Зачем:** бонус — сколько игроков отключают автонаводку и на какой сложности.

### 11. `medkit_pickup`
**Когда:** подобрана аптечка (`updateMedkits()`).
**Параметры:** `hp_before`, `hp_after`, `healed`, `elapsed_sec`.
**Зачем:** бонус — насколько аптечки нужны и не подбираются ли «впустую».

### 12. `mission_end`
**Когда:** победа или поражение (`endGame()`).
**Параметры:**
`result` (`win` / `defeat`), `phase`, `phase_name`, `elapsed_sec`,
`hostages_evacuated`, `hostages_total`, `enemies_killed`, `enemies_total`,
`money_earned`, `hp`, `hp_max`, `upgrades`, `weapon`, `auto_aim`,
`mission_index`, `difficulty`.
**Зачем:** Q3 (где заканчивается), Q5 (после чего возвращаются), общая воронка.

### 13. `difficulty_change`
**Когда:** переключение сложности в магазине (`cycleDifficulty()` — клик по
кнопке или клавиша `F`).
**Параметры:** `difficulty` (`recruit` / `operator` / `veteran`), `difficulty_name`,
`source` (`shop` / `key`), `mission_index`, `wallet`.
**Зачем:** бонус — какую сложность выбирают и меняют ли её по ходу серии миссий.

## Как считать ответы

| № | Формула |
|---|---|
| Q1 | число уникальных визитов (`ym:s:visitID`) с `mission_start` / с `session_start` |
| Q2 | `missions с phase_change.phase = 2` / `missions с mission_start` |
| Q3 | Распределение `mission_end` по `phase` и по `hostages_evacuated` (0 — до первого, ≥1 — после); либо доля `mission_end` до первого `hostage_rescued` |
| Q4 | Топ по `upgrade_buy.upgrade_id`; топ по `weapon_buy.weapon_id` и `weapon_select.weapon_id` |
| Q5 | `mission_start.after_defeat = true` / `mission_end.result = defeat`; медиана `time_since_last_end_sec`; доля `shop_shown(previous_result=defeat)` без последующего `mission_start` |
| Бонус | Распределение `difficulty_change.difficulty`; доля `auto_aim_toggle.enabled=false` по сложностям |

## Где вызывать в коде

| Событие | Метод в `GameScene` |
|---|---|
| `session_start` | `create()` (один раз за загрузку, флаг в модуле аналитики) |
| `shop_shown` | `create()` после `createShop()` (только если магазин показан) |
| `mission_start` | `beginMission()` — общий вход в бой, включая рестарт `R`/`M` |
| `phase_change` | `updatePhase()` |
| `hostage_rescued` | `updatePickupHint()` (ветка `JustDown(rescueKey)`) |
| `hostage_evacuated` | `checkEvacuation()` |
| `upgrade_buy` | `tryBuy()` (после списания денег) |
| `weapon_buy` | `tryBuyWeapon()` (после списания денег) |
| `weapon_select` | `selectWeapon()` и `cycleWeapon()` |
| `auto_aim_toggle` | `toggleAutoAim()` |
| `difficulty_change` | `cycleDifficulty()` |
| `medkit_pickup` | `updateMedkits()` |
| `mission_end` | `endGame()` |

## Правила

- Только игровые данные: никаких имён, e-mail, IP и точной геолокации.
- `mission_id` создаётся при `mission_start` и живёт до `mission_end`.
- События не должны ломать игру: `ym()` вызывается внутри `try/catch`.
- Если счётчик ещё не загрузился, события копятся в очереди (без потери).
- Для локальной отладки — `console.log('[analytics]', ...)` в dev-режиме.
