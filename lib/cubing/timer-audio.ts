/**
 * Timer sounds shared by every timer: one lazily created AudioContext and
 * the beep/alert tones the timers have always used.
 */

let context: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!context) {
    try {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return null;
      context = new Ctor();
    } catch {
      return null;
    }
  }
  if (context.state === "suspended") void context.resume();
  return context;
}

/** Browsers only allow audio after a user gesture; call on first input. */
export function unlockTimerAudio(): void {
  getContext();
}

export function playTone(
  frequency: number,
  durationSec: number,
  volume: number,
  type: OscillatorType = "sine",
): void {
  const ctx = getContext();
  if (!ctx) return;
  try {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.frequency.value = frequency;
    oscillator.type = type;
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + durationSec);
    oscillator.start(ctx.currentTime);
    oscillator.stop(ctx.currentTime + durationSec);
  } catch {
    // Audio is a nicety; never let it break timing.
  }
}

/** Solve start/stop beep. */
export function playBeep(): void {
  playTone(800, 0.1, 0.3);
}

/** Inspection call (8s / 12s) and phase-split alert. */
export function playAlert(): void {
  playTone(1200, 0.2, 0.4);
}
