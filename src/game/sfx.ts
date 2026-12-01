/**
 * Минимальные звуки на WebAudio: без файлов, ассетов и библиотек.
 *
 * Контекст создаётся при первом вызове, то есть после действия игрока,
 * поэтому браузер не блокирует автозапуск. Если звук недоступен —
 * игра продолжает работать молча.
 */

let context: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;

  if (!context) {
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      context = new Ctor();
    } catch {
      return null;
    }
  }

  if (context.state === 'suspended') {
    void context.resume().catch(() => undefined);
  }
  return context;
}

/** Короткий тон с плавным затуханием. */
function tone(
  frequency: number,
  endFrequency: number,
  durationMs: number,
  type: OscillatorType,
  volume: number,
): void {
  const audio = getContext();
  if (!audio) return;

  try {
    const now = audio.currentTime;
    const duration = durationMs / 1000;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), now + duration);

    gain.gain.setValueAtTime(Math.max(0.0001, volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.02);
  } catch {
    // Звук не критичен для игры.
  }
}

export function playShot(weaponId: 'pistol' | 'shotgun' | 'smg'): void {
  if (weaponId === 'shotgun') {
    tone(220, 70, 140, 'square', 0.06);
  } else if (weaponId === 'smg') {
    tone(520, 180, 70, 'square', 0.04);
  } else {
    tone(420, 140, 90, 'square', 0.05);
  }
}

export function playHit(): void {
  tone(180, 90, 110, 'sawtooth', 0.05);
}

export function playKill(): void {
  tone(320, 60, 180, 'triangle', 0.06);
}

export function playPickup(): void {
  tone(520, 880, 120, 'sine', 0.05);
}

export function playHostageDown(): void {
  tone(240, 60, 380, 'sawtooth', 0.06);
}

export function playUi(): void {
  tone(660, 660, 60, 'sine', 0.035);
}

export function playWin(): void {
  tone(523, 523, 140, 'sine', 0.06);
  window.setTimeout(() => tone(659, 659, 140, 'sine', 0.06), 130);
  window.setTimeout(() => tone(784, 784, 220, 'sine', 0.06), 260);
}

export function playLose(): void {
  tone(330, 90, 420, 'sawtooth', 0.05);
}
