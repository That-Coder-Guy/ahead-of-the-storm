// Quality presets, and a first guess for a device nobody has chosen one for yet.

/** maxPixels caps the rendered image whatever the window and the screen's pixel ratio are. */
export const QUALITY = {
  low:    { name: 'low',    dpr: 1,    msaa: 0, shadowRes: 1024, mirror: 0, grass: 0.35, clouds: 0.35, props: 0.6, rain: 0.5,  maxPixels: 1.0e6 },
  medium: { name: 'medium', dpr: 1,    msaa: 2, shadowRes: 2048, mirror: 0, grass: 0.6,  clouds: 0.6,  props: 0.8, rain: 0.75, maxPixels: 1.7e6 },
  high:   { name: 'high',   dpr: 1.25, msaa: 4, shadowRes: 2048, mirror: 1, grass: 1.0,  clouds: 1.0,  props: 1.0, rain: 1.0,  maxPixels: 2.4e6 },
  ultra:  { name: 'ultra',  dpr: 2,    msaa: 4, shadowRes: 4096, mirror: 1, grass: 1.6,  clouds: 1.5,  props: 1.0, rain: 1.3,  maxPixels: 8.3e6 },
};

export function gpuName(gl) {
  try { const x = gl.getExtension('WEBGL_debug_renderer_info'); return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || ''); } catch { return ''; }
}

export function guessQuality(gl) {
  const g = gpuName(gl), touch = matchMedia('(pointer: coarse)').matches, small = Math.min(screen.width, screen.height) < 620, memory = navigator.deviceMemory || 8;
  if (/swiftshader|llvmpipe|softpipe|basic render|software/i.test(g) || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 8192) return 'low';
  if (touch && (small || memory <= 4 || /mali|adreno|powervr|videocore/i.test(g))) return 'low';
  let q = 'medium';                      // unknown, integrated and older cards
  if (/\brtx\b|quadro rtx|gtx (1070|1080|16[56]0|980)|titan|radeon (rx|pro) ?(5[67]|6[5-9]|7[5-9]|9)\d\d|rx vega|\barc\b.*a[57]\d\d|arc.*b\d\d\d|apple m\d+ (pro|max|ultra)|apple m[3-9]/i.test(g)) q = 'high';
  else if (/intel.*(hd graphics|uhd graphics|gma)|geforce (gt|mx) ?\d|geforce gt[xs]? [4-7]\d\d|radeon (hd|r[57])/i.test(g)) q = 'low';
  if (q === 'high' && (memory <= 4 || touch)) q = 'medium';
  return q;
}
