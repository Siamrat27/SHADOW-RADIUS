// Which controls the player uses: keyboard + mouse, or touch (left analog stick, Dash / Skill buttons, auto-aim).
export type Device = 'pc' | 'mobile';
const KEY = 'sr_device';

/** The saved choice; the first time, a guess from the pointer (touch screens → mobile). */
export function getDevice(): Device {
  const v = localStorage.getItem(KEY);
  if (v === 'pc' || v === 'mobile') return v;
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'mobile' : 'pc';
}

export function setDevice(d: Device) { localStorage.setItem(KEY, d); }
