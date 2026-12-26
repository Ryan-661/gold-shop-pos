const SOUND_PREF_KEY = "gold-shop-pos:scanner-sound-v1";

export function readScannerSoundPreference(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_PREF_KEY);
    if (raw === "off") return false;
    return true;
  } catch {
    return true;
  }
}

export function writeScannerSoundPreference(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? "on" : "off");
  } catch {
    // ignore storage errors
  }
}

export type ScannerToneKind = "ok" | "duplicate" | "error";

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  try {
    if (!sharedAudioContext || sharedAudioContext.state === "closed") {
      sharedAudioContext = new Ctor();
    }
    if (sharedAudioContext.state === "suspended") {
      void sharedAudioContext.resume().catch(() => undefined);
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

/** Plays a brief offline synthesized tone for barcode scan feedback (no audio files or network). */
export function playScannerTone(kind: ScannerToneKind): void {
  if (!readScannerSoundPreference()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const playBeep = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === "error" ? "sawtooth" : "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.08, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        now + startOffset + duration,
      );
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.01);
    };
    if (kind === "ok") {
      playBeep(1046.5, 0, 0.09);
    } else if (kind === "duplicate") {
      playBeep(659.25, 0, 0.07);
      playBeep(659.25, 0.1, 0.07);
    } else {
      playBeep(280, 0, 0.18);
    }
  } catch {
    // ignore audio synthesis failures in headless environments
  }
}
