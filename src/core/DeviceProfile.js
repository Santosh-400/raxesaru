/**
 * Detects touch/mobile/iOS capabilities and returns a tuned quality preset
 * to keep desktop at 144 FPS and phones locked at 60 FPS.
 */
export function getDeviceProfile() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;

  const hasCoarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;

  const isTouchDevice = hasCoarsePointer || maxTouchPoints > 0;

  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && maxTouchPoints > 1);

  const isAndroid = /Android/i.test(ua);
  const isMobile = isIOS || isAndroid || (isTouchDevice && Math.min(window.innerWidth, window.innerHeight) <= 920);

  if (isMobile) {
    return {
      tier: 'mobile',
      isTouchDevice,
      isIOS,
      isAndroid,
      isMobile,
      maxDpr: 1.25,
      shadowSize: 512,
      grassScale: 0.45,
      grainIntensity: 0.0, // Skip heavy grain on mobile for crisp locked 60 FPS
    };
  }

  return {
    tier: 'desktop',
    isTouchDevice,
    isIOS,
    isAndroid,
    isMobile: false,
    maxDpr: 1.5,
    shadowSize: 1024,
    grassScale: 1.0,
    grainIntensity: 0.055,
  };
}
