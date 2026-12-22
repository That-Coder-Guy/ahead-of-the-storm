// Title screen, pause, settings and driving overlay. One band across the bottom of the view holds every menu page, so
// the windshield above it always shows the actual weather while a setting changes.
//
// Modes come from ctx.state.mode ('menu' | 'drive' | 'paused'); `page` is what the band shows ('main' | 'more' | 'controls').
import { h, setText, coarsePointer, reducedMotion } from './dom.js';
import { createSkySlider } from './sky-slider.js';
import { createStormSlider } from './storm-slider.js';
import { createSettingsPanel, carriedSettings } from './settings-panel.js';
import { createControlsList, LOOK } from './controls-list.js';
import { createHud } from './hud.js';
import { createTouch } from './touch.js';

const FONTS = 'https://fonts.googleapis.com/css2?family=Overpass:wght@400..800&family=Overpass+Mono:wght@400..600&display=swap';
const MENU_CRUISE = 24;                 // m/s the truck rolls at behind the title screen

export async function create(ctx) {
  const { bus, settings, input, car } = ctx;
  const root = document.getElementById('ui');
  let touching = coarsePointer.matches; // which kind of pointer was used last
  document.head.append(h('link', { rel: 'stylesheet', href: FONTS })); // not render-blocking; the fallbacks stand alone

  // ---------------------------------------------------------------- settings, at most one applySettings a frame
  let pending = null;
  const set = patch => { pending = { ...pending, ...patch }; };
  function flush() {
    if (!pending) return;
    const patch = pending; pending = null;
    const { noiseX } = ctx.storm;
    ctx.applySettings(patch);
    if ('stormKm' in patch) { ctx.storm.noiseX = noiseX; ctx.storm.sample(); } // moving a storm must not swap it for another
    if ('timeOfDay' in patch) bus.emit('snapExposure');
  }

  const carried = carriedSettings();
  if (carried) { delete carried.quality; ctx.applySettings(carried); }

  // ---------------------------------------------------------------- the band
  const inMenu = () => ctx.state.mode === 'menu';
  const sky = createSkySlider({
    sunrise: ctx.SUNRISE, sunset: ctx.SUNSET,
    get: () => pending?.timeOfDay ?? ctx.state.time, set: v => set({ timeOfDay: v }),
  });
  const storm = createStormSlider({
    settings, set: v => set({ stormKm: v }),
    west: () => (inMenu() ? null : -car.vz),
    get: () => pending?.stormKm ?? (inMenu() ? settings.stormKm : ctx.storm.distance / 1000),
  });
  const settingsPanel = createSettingsPanel(ctx, set, { readout: () => touching });
  const button = (cls, text, onclick) => h(`button.${cls}`, { type: 'button', onclick }, text);

  const go = button('primary', 'Start driving', () => (inMenu() ? start() : resume()));
  const more = button('plain', 'More settings', () => show('more'));
  const controls = button('plain', 'Controls', () => show('controls'));
  const restart = button('plain', 'Restart drive', start);
  const unstick = button('plain', 'Back on the road', () => { resume(); input.trigger('KeyR'); });
  const fullscreen = button('plain', 'Fullscreen', toggleFullscreen);
  fullscreen.hidden = !document.fullscreenEnabled;
  const back = button('primary', 'Done', () => show('main'));
  const title = h('h1', { tabindex: -1 }), reduce = h('input', { type: 'checkbox', onchange: () => set({ reduceFlashes: reduce.checked }) });
  const notice = h('p.notice', {}, h('span', {}, 'This game has flashing lightning.'), h('label', {}, reduce, h('span', {}, 'Reduce flashes')));
  const rotate = h('p.rotate', {}, 'Turn your phone sideways for the full windshield.');

  const pages = {
    main: h('div.page.sliders', {}, sky.el, storm.el),
    more: h('div.page', {}, settingsPanel.el),
    controls: h('div.page', {}, createControlsList()),
  };
  const mainButtons = h('div.buttons', {}, go, h('div.secondary', {}, more, controls, restart, unstick, fullscreen));
  const band = h('div.band', {}, h('div.inner', {}, h('header.title-block', {}, title, mainButtons, back, notice, rotate), ...Object.values(pages)));
  const hud = createHud(ctx, { onMenu: () => pause(), readout: () => settings.readout ?? touching }), touch = createTouch(ctx);
  root.replaceChildren(touch.el, hud.el, band);

  // ---------------------------------------------------------------- modes and pages
  let bandHeight = 0, page = 'main', mode = null;
  function show(next) {
    const from = page; page = next; render();
    if (next === 'main') ({ more, controls }[from] || go).focus({ preventScroll: true }); else title.focus({ preventScroll: true });
    band.scrollTop = 0;
  }
  function render() {
    root.dataset.mode = mode; root.dataset.page = page;
    band.hidden = mode === 'drive'; hud.el.hidden = mode !== 'drive';
    for (const [k, el] of Object.entries(pages)) el.hidden = k !== page;
    const paused = mode === 'paused', main = page === 'main';
    setText(title, page === 'more' ? 'Settings' : page === 'controls' ? 'Controls' : paused ? 'Paused' : 'Ahead of the storm');
    setText(go, paused ? 'Resume' : 'Start driving');
    mainButtons.hidden = !main; back.hidden = main; notice.hidden = !main || paused; restart.hidden = unstick.hidden = !paused;
    reduce.checked = !!settings.reduceFlashes;
    touch.show(mode === 'drive' && touching);
    bandHeight = band.offsetHeight;
  }
  /** Runs whenever ctx.state.mode differs from what is on screen, whoever changed it. */
  function onMode() {
    const from = mode; mode = ctx.state.mode; page = 'main'; render();
    if (mode === 'menu') { car.autopilot = true; car.cruise = MENU_CRUISE; if (!reducedMotion.matches) car.setSpeed(MENU_CRUISE); }
    if (mode === 'paused') { settingsPanel.sync(); storm.refresh(); if (from) go.focus({ preventScroll: true }); }
    if (mode === 'drive') document.activeElement?.blur?.();
  }
  bus.on('mode', onMode);
  bus.on('settings', ({ patch }) => { if ('units' in patch) storm.layout(); settingsPanel.sync(); reduce.checked = !!settings.reduceFlashes; });

  let pausedAt = -1e9, hinted = false;
  function pause() {
    if (ctx.state.mode !== 'drive') return;
    pausedAt = performance.now(); ctx.setMode('paused');
    if (document.pointerLockElement) document.exitPointerLock?.();
  }
  /** Frames may refuse to hand over the mouse. Dragging always works, so then the hints say that. */
  let captured = null;                  // null: not known yet
  function setCaptured(yes) {
    if (captured === yes) return; captured = yes;
    hud.dragToLook(!yes); const text = root.querySelector('.controls .look'); if (text) setText(text, yes ? LOOK.captured : LOOK.drag);
  }
  document.addEventListener('pointerlockerror', () => { if (!captured) setCaptured(false); });
  function grabMouse() {
    if (touching) return;
    input.lock();
    if (!captured) setTimeout(() => { if (ctx.state.mode === 'drive' && !document.pointerLockElement && !captured) setCaptured(false); }, 400);
    // browsers refuse to lock again for about a second after Esc released the mouse; ask once more after that
    setTimeout(() => { if (ctx.state.mode === 'drive' && !document.pointerLockElement && navigator.userActivation?.isActive) input.lock(); }, 1400);
  }
  function start() {
    flush();
    const seen = inMenu() ? ctx.storm.noiseX : null;
    ctx.startDrive(); grabMouse();
    if (seen !== null) { ctx.storm.noiseX = seen; ctx.storm.sample(); } // drive toward the storm shown behind the title
    if (!hinted) { hinted = true; hud.showHint(touching); }
  }
  function resume(event) { flush(); ctx.setMode('drive'); if (event !== 'key') grabMouse(); }

  bus.on('escape', () => {
    if (page !== 'main') show('main');
    else if (mode === 'drive') pause();
    // the Esc press that released the mouse has already paused the game; do not let it resume as well
    else if (mode === 'paused' && performance.now() - pausedAt > 350) resume('key');
  });
  bus.on('blur', pause);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement) setCaptured(true); else pause(); });
  document.addEventListener('fullscreenchange', () => {
    setText(fullscreen, document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen');
    if (!document.fullscreenElement) pause();
  });
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else { await document.documentElement.requestFullscreen(); if (touching) await screen.orientation?.lock?.('landscape'); }
    } catch { /* refused by the browser or the frame: the game plays the same in the window */ }
  }

  // ---------------------------------------------------------------- pointer: hidden while driving, back when it moves
  const canvas = ctx.renderer.domElement; let idleAt = 0, awake = null;
  const wake = on => { if (on !== awake) { awake = on; root.classList.toggle('awake', on); canvas.style.cursor = on ? '' : 'none'; } };
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !document.pointerLockElement) { idleAt = performance.now() + 1500; wake(true); } });
  addEventListener('pointerdown', e => { const t = e.pointerType !== 'mouse'; if (t !== touching && e.pointerType) { touching = t; render(); } }, true);

  // ---------------------------------------------------------------- keep the horizon in the part of the view above the band
  let tilt = 0;                         // radians added to the driver's own look angle, removed again when the drive resumes
  function frameView(dt) {
    let want = 0;
    if (mode !== 'drive') {
      const free = Math.max(0.2, 1 - bandHeight / innerHeight), half = Math.tan(settings.fov * Math.PI / 360);
      const horizon = 0.5 + Math.tan(-0.035) / half * 0.5; // where it sits now, as a fraction of the height
      if (horizon > free * 0.8) want = Math.atan((free * 0.8 - 0.5) * 2 * half) + 0.035;
    }
    const next = mode === 'menu' ? want : tilt + (want - tilt) * (1 - Math.exp(-dt * 7));
    input.lookY += next - tilt; tilt = next;
  }
  new ResizeObserver(() => { bandHeight = band.offsetHeight; }).observe(band);

  // ---------------------------------------------------------------- hot reload in Claude artifacts keeps the settings
  const hot = window.claude?.hot;
  try {
    hot?.snapshot?.(() => ({ settings }));
    hot?.ready?.(data => { if (data?.settings) set(data.settings); });
  } catch { /* not running as an artifact */ }

  onMode(); settingsPanel.sync(); wake(true);

  return {
    update(simDt, realDt) {
      if (mode !== ctx.state.mode) onMode();
      flush(); frameView(realDt);
      if (mode === 'drive') { hud.update(simDt); wake(performance.now() < idleAt && !document.pointerLockElement); return; }
      wake(true);
      if (mode === 'menu') {
        // The truck rolls on and on while the storm keeps the distance and the hour the sliders show.
        car.autopilot = true; if (reducedMotion.matches) car.setSpeed(0);
        ctx.storm.frontZ = car.z - settings.stormKm * 1000; ctx.state.time = settings.timeOfDay;
      }
      if (page === 'main') { sky.sync(); storm.sync(); }
    },
    /** For tests: act as if the player had used a touch screen. */
    useTouch(on = true) { touching = on; render(); },
    showPage: show,
  };
}
