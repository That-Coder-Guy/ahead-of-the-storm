// Quality presets, and a first guess for a device nobody has chosen one for yet.

/** maxPixels caps the rendered image whatever the window and the screen's pixel ratio are. */
export const QUALITY = {
  low:    { name: 'low',    dpr: 1,    msaa: 0, shadowRes: 1024, mirror: 0, grass: 0.35, clouds: 0.35, props: 0.6, rain: 0.5, detail: 0.5,  maxPixels: 1.0e6 },
  medium: { name: 'medium', dpr: 1,    msaa: 2, shadowRes: 2048, mirror: 0, grass: 0.6,  clouds: 0.6,  props: 0.8, rain: 0.75, detail: 0.7, maxPixels: 1.7e6 },
  high:   { name: 'high',   dpr: 1.25, msaa: 4, shadowRes: 2048, mirror: 1, grass: 1.0,  clouds: 1.0,  props: 1.0, rain: 1.0, detail: 1,  maxPixels: 2.4e6 },
  ultra:  { name: 'ultra',  dpr: 2,    msaa: 4, shadowRes: 4096, mirror: 1, grass: 1.6,  clouds: 1.5,  props: 1.0, rain: 1.3, detail: 1,  maxPixels: 8.3e6 },
};

export function gpuName(gl) {
  try { const x = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ''); } catch { return ''; }
}

// The first match counts. Browsers that hide the exact card name a stand-in ("GeForce GTX 980, or similar", "Apple GPU"); what is
// not listed starts at medium. Low is made for chips that share the processor's memory, high for about 4 teraflops and more.
const CARDS = [
  [/swiftshader|llvmpipe|softpipe|basic render|software/i, 'low'],
  [/vega ?(3|6|7|8|9|10|11)\b|radeon(\(tm\))? graphics|radeon(\(tm\))? 610m|radeon (hd|r[57])/i, 'low'],         // inside Ryzen processors, and old cards
  [/\brtx\b|titan|gtx (980|10[78]0|1660)|radeon (rx|pro) ?w?(5[67]|6[6-9]|7[5-9]|9)\d\d|vega|\barc\b.*\b[ab][57]\d\d/i, 'high'],
  [/apple m(\d+ (pro|max|ultra)|[3-9]\b|\d\d)/i, 'high'],
  [/\barc\b/i, 'medium'],                                                                                      // small Arc cards and the Core Ultra's
  [/intel|geforce (gt|mx) ?\d|geforce gt[xs]? [4-7]\d\d/i, 'low'],                                              // HD, UHD, Iris Xe
];

export function guessQuality(gl) {
  const g = gpuName(gl), touch = matchMedia('(pointer: coarse)').matches, small = Math.min(screen.width, screen.height) < 620, memory = navigator.deviceMemory || 8;
  if (gl.getParameter(gl.MAX_TEXTURE_SIZE) < 8192 || (touch && (small || memory <= 4 || /mali|adreno|powervr|videocore/i.test(g)))) return 'low';
  const q = CARDS.find(([name]) => name.test(g))?.[1] || 'medium'; return q === 'high' && (memory <= 4 || touch) ? 'medium' : q;
}

const LEVELS = ['low', 'medium', 'high'], SPARE = { low: 6, medium: 4.2 }; // GPU ms at full size that leave room for the next level, two to three times the work

/**
 * Corrects the guess for the next visit by how the drive went: a level lower when the picture had to shrink a lot for a minute, one
 * higher when the card was nearly idle. A level that was once too much is not tried again for a week.
 * learned: { gpu, quality, top } from an earlier visit or undefined; save(learned) is called when there is something new.
 */
export function createLearner(gpu, quality, learned, save) {
  let poor = 0, spare = 0, done = false; const at = LEVELS.indexOf(quality), top = learned?.gpu === gpu && Date.now() - (learned.when || 0) < 6048e5 ? learned.top : LEVELS.length - 1;
  return (dt, scale, ms) => {
    if (done || at < 0) return; poor = Math.max(0, poor + (scale < 0.62 ? dt : -dt)); spare = scale === 1 && ms > 0 && ms < SPARE[quality] ? spare + dt : 0;
    const to = poor > 60 ? at - 1 : spare > 45 ? at + 1 : at; if (to === at || to < 0 || to > top) return;
    done = true; save({ gpu, quality: LEVELS[to], top: to < at ? to : top, when: to < at ? Date.now() : learned?.when || 0 });
  };
}
