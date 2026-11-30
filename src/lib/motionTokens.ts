export const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];
export const EASE_IN_OUT_SMOOTH: [number, number, number, number] = [0.4, 0, 0.2, 1];

export const SPRING_TAB = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 38,
  mass: 0.85,
};

export const SPRING_TACTILE = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 32,
  mass: 0.7,
};

export const VIEW_TRANSITION = {
  duration: 0.16,
  ease: EASE_OUT_EXPO,
};

export const OVERLAY_BACKDROP_TRANSITION = {
  duration: 0.16,
  ease: EASE_IN_OUT_SMOOTH,
};

export const DRAWER_PANEL_TRANSITION = {
  duration: 0.22,
  ease: EASE_OUT_EXPO,
};

export const MODAL_PANEL_TRANSITION = {
  duration: 0.18,
  ease: EASE_OUT_EXPO,
};

export const POPOVER_TRANSITION = {
  duration: 0.15,
  ease: EASE_OUT_EXPO,
};

export const ACCORDION_TRANSITION = {
  duration: 0.18,
  ease: EASE_OUT_EXPO,
};

/**
 * Pure helper computing a bounded stagger delay in seconds so large lists never feel sluggish.
 */
export function getStaggerDelay(index: number, stepMs = 35, capMs = 210): number {
  if (!Number.isFinite(index) || index <= 0) return 0;
  const safeStep = Math.max(0, stepMs);
  const safeCap = Math.max(0, capMs);
  return Math.min(index * safeStep, safeCap) / 1000;
}

/**
 * Clamps a percentage (0..100) into a normalized GPU scaleX factor (0..1),
 * preserving a visible hairline sliver (0.06) for tiny non-zero positive values.
 */
export function clampProgressScale(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  if (percent >= 100) return 1;
  return Math.max(0.06, percent / 100);
}

/**
 * Pure linear interpolation helper used for deterministic numeric counter updates.
 */
export function interpolateNumericValue(from: number, to: number, progress: number): number {
  const t = Math.max(0, Math.min(1, progress));
  return from + (to - from) * t;
}

/**
 * Returns an instant zero-duration transition when reduced motion is preferred.
 */
export function getMotionDuration(prefersReduced: boolean | null, normalDurationSec: number): number {
  if (prefersReduced) return 0;
  return Math.max(0, normalDurationSec);
}
