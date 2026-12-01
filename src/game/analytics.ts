/**
 * Аналитика через Яндекс.Метрику.
 *
 * Все игровые события отправляются как цели (reachGoal) с параметрами.
 * Если счётчик ещё не загрузился, события складываются в очередь
 * и отправляются позже. В dev-режиме события дублируются в консоль.
 */

type Params = Record<string, string | number | boolean>;

type Metrika = (id: number, method: 'reachGoal', goal: string, params: Params) => void;

const COUNTER_ID = 114793174;
const GAME_VERSION = '0.5.0';

let currentMissionId: string | null = null;
let sessionStarted = false;
let flushTimer: number | undefined;

const pending: Array<{ event: string; data: Params }> = [];

function send(event: string, data: Params): boolean {
  const ym = (window as Window & { ym?: Metrika }).ym;
  if (typeof ym !== 'function') return false;

  try {
    ym(COUNTER_ID, 'reachGoal', event, data);
  } catch (error) {
    console.warn('Analytics error', error);
  }
  return true;
}

function scheduleFlush(): void {
  if (flushTimer !== undefined) return;

  flushTimer = window.setTimeout(() => {
    flushTimer = undefined;
    for (let i = pending.length - 1; i >= 0; i--) {
      if (send(pending[i].event, pending[i].data)) {
        pending.splice(i, 1);
      }
    }
    if (pending.length > 0) scheduleFlush();
  }, 1000);
}

/** Отправить игровое событие (цель Метрики). */
export function track(event: string, params: Params = {}): void {
  const data: Params = {
    mission_id: currentMissionId ?? 'none',
    ...params,
    game_version: GAME_VERSION,
  };

  if (import.meta.env.DEV) {
    console.log('[analytics]', event, data);
  }

  if (!send(event, data)) {
    pending.push({ event, data });
    scheduleFlush();
  }
}

/** Начало сессии — один раз за загрузку страницы. */
export function trackSessionStartOnce(params: Params): void {
  if (sessionStarted) return;
  sessionStarted = true;
  track('session_start', params);
}

/** Идентификатор попытки: связывает все события одной миссии. */
export function createMissionId(): string {
  return `${Date.now().toString(36)}-${Math.floor(Math.random() * 1_000_000).toString(36)}`;
}

/** Текущая попытка попадает в общий контекст каждого события. */
export function setMissionId(missionId: string | null): void {
  currentMissionId = missionId;
}
