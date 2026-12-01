# Карта событий (event map)

Документ описывает, какие события нужно логировать в **ron**, чтобы ответить
на 5 продуктовых вопросов. Именование — `snake_case`, без персональных данных.
Пока бэкенда нет, события можно писать в `console` и в кольцевой буфер
`localStorage` (`ron.events`), позже — заменить одним вызовом `track()`.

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
| `mission_start` | `after_defeat`, `time_since_last_end_sec`, `hostage_total`, `enemy_total`, `medkit_total`, `wallet`, `upgrades`, `weapon`, `auto_aim` |
| `phase_change` | `phase`, `phase_name`, `elapsed_sec`, `hostages_evacuated`, `enemies_killed`, `hp`, `hp_max` |
| `hostage_rescued` | `hostages_rescued`, `hostages_total`, `elapsed_sec` |
| `hostage_evacuated` | `hostages_evacuated`, `hostages_total`, `elapsed_sec`, `hp` |
| `upgrade_buy` | `upgrade_id`, `level`, `price`, `wallet_after` |
| `weapon_buy` | `weapon_id`, `price`, `wallet_after` |
| `weapon_select` | `weapon_id`, `source`, `owned_weapons` |
| `auto_aim_toggle` | `enabled`, `source` |
| `medkit_pickup` | `hp_before`, `hp_after`, `healed`, `elapsed_sec` |
| `mission_end` | `result`, `phase`, `phase_name`, `elapsed_sec`, `hostages_evacuated`, `hostages_total`, `enemies_killed`, `enemies_total`, `money_earned`, `hp`, `hp_max`, `upgrades`, `weapon`, `auto_aim` |

**Общий контекст:** версия игры (`build`) и идентификатор попытки (`mission_id`),
а также `session_id` и время события `ts`.

**Не собираем:** персональные данные и покадровые координаты.

## Общие поля (context)

Добавляются к каждому событию автоматически:

| Поле | Тип | Описание |
|---|---|---|
| `event` | string | имя события |
| `ts` | number | время события (мс, `Date.now()`) |
| `session_id` | string | id вкладки/сессии (генерируется при загрузке) |
| `mission_id` | string \| null | id текущей попытки; `null` в магазине |
| `build` | string | версия сборки (например, короткий git-хэш) |
| `returning` | boolean | есть ли сохранённый прогресс (`ron.wallet` / `ron.up.*`) |
| `wallet` | number | кошелёк на момент события |
| `upgrades` | object | `{armor, fireRate, damage, speed}` |
| `weapon` | string | выбранное оружие (`pistol` / `shotgun` / `smg`) |
| `auto_aim` | boolean | включена ли автонаводка |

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
**Когда:** нажата кнопка «НАЧАТЬ ОПЕРАЦИЮ» (`startMission()`).
**Параметры:**
`after_defeat` (boolean), `time_since_last_end_sec` (number \| null),
`hostage_total`, `enemy_total`, `medkit_total`, `wallet`, `upgrades`, `weapon`, `auto_aim`.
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
`level` (новый), `price`, `wallet_after`.
**Зачем:** Q4 — какие ветки прокачки популярнее.

### 8. `weapon_buy`
**Когда:** первая покупка оружия (`tryBuyWeapon()`).
**Параметры:** `weapon_id`, `price`, `wallet_after`.
**Зачем:** Q4 — какое оружие покупают.

### 9. `weapon_select`
**Когда:** выбор оружия в магазине (`selectWeapon()`) или переключение `Q` в бою (`cycleWeapon()`).
**Параметры:** `weapon_id`, `source` (`shop` / `cycle`), `owned_weapons`.
**Зачем:** Q4 — что реально используют, а не только покупают.

### 10. `auto_aim_toggle`
**Когда:** переключение автонаводки (`toggleAutoAim()`).
**Параметры:** `enabled`, `source` (`key` / `shop`), `mission_id` (может быть `null`).
**Зачем:** бонус — сколько игроков отключают автонаводку.

### 11. `medkit_pickup`
**Когда:** подобрана аптечка (`updateMedkits()`).
**Параметры:** `hp_before`, `hp_after`, `healed`, `elapsed_sec`.
**Зачем:** бонус — насколько аптечки нужны и не подбираются ли «впустую».

### 12. `mission_end`
**Когда:** победа или поражение (`endGame()`).
**Параметры:**
`result` (`win` / `defeat`), `phase`, `phase_name`, `elapsed_sec`,
`hostages_evacuated`, `hostages_total`, `enemies_killed`, `enemies_total`,
`money_earned`, `hp`, `hp_max`, `upgrades`, `weapon`, `auto_aim`.
**Зачем:** Q3 (где заканчивается), Q5 (после чего возвращаются), общая воронка.

## Как считать ответы

| № | Формула |
|---|---|
| Q1 | `unique(session_id)` в `mission_start` / `unique(session_id)` в `session_start` |
| Q2 | `missions с phase_change.phase = 2` / `missions с mission_start` |
| Q3 | Распределение `mission_end` по `phase` и по `hostages_evacuated` (0 — до первого, ≥1 — после); либо доля `mission_end` до первого `hostage_rescued` |
| Q4 | Топ по `upgrade_buy.upgrade_id`; топ по `weapon_buy.weapon_id` и `weapon_select.weapon_id` |
| Q5 | `mission_start.after_defeat = true` / `mission_end.result = defeat`; медиана `time_since_last_end_sec`; доля `shop_shown(previous_result=defeat)` без последующего `mission_start` |

## Где вызывать в коде

| Событие | Метод в `GameScene` |
|---|---|
| `session_start` | `create()` (один раз за загрузку, флаг в модуле аналитики) |
| `shop_shown` | `create()` после `createShop()` |
| `mission_start` | `startMission()` |
| `phase_change` | `updatePhase()` |
| `hostage_rescued` | `updatePickupHint()` (ветка `JustDown(rescueKey)`) |
| `hostage_evacuated` | `checkEvacuation()` |
| `upgrade_buy` | `tryBuy()` (после списания денег) |
| `weapon_buy` | `tryBuyWeapon()` (после списания денег) |
| `weapon_select` | `selectWeapon()` и `cycleWeapon()` |
| `auto_aim_toggle` | `toggleAutoAim()` |
| `medkit_pickup` | `updateMedkits()` |
| `mission_end` | `endGame()` |

## Правила

- Только игровые данные: никаких имён, e-mail, IP и точной геолокации.
- `mission_id` создаётся при `mission_start` и живёт до `mission_end`.
- События не должны ломать игру: `track()` оборачивается в `try/catch`.
- Для локальной отладки — `localStorage`-буфер с лимитом (например, 200 последних событий).
