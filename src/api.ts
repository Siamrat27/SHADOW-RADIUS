// Talks to Supabase PostgREST RPC endpoints (sr_* functions). The publishable key is safe to ship to browsers:
// all game tables are locked down by RLS and only reachable through these functions.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? 'https://nvpwhbkruwcjjsgyllti.supabase.co';
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY ?? 'sb_publishable_zaUK0A3qsv9__puL9aQOQw_hqBvMxL5';
const TOKEN_KEY = 'sr_token';

const MESSAGES: Record<string, string> = {
  CAPTCHA_WRONG: 'คำตอบกันบอทไม่ถูกต้อง ลองข้อใหม่อีกครั้ง',
  USERNAME_INVALID: 'Username ต้องยาว 3–16 ตัว ใช้ได้เฉพาะ a-z, 0-9 และ _',
  PASSWORD_INVALID: 'Password ต้องยาว 6–72 ตัวอักษร',
  USERNAME_TAKEN: 'Username นี้มีคนใช้แล้ว',
  RATE_LIMIT: 'สมัครบ่อยเกินไป กรุณารอสักครู่',
  LOGIN_FAILED: 'Username หรือ Password ไม่ถูกต้อง',
  LOCKED: 'ใส่รหัสผิดหลายครั้ง กรุณารอ 1 นาที',
  NOT_LOGGED_IN: 'Session หมดอายุ กรุณาเข้าสู่ระบบใหม่',
  RUN_INVALID: 'รอบการเล่นนี้ไม่ถูกต้อง',
  MODE_LOCKED: 'ยังไม่ได้ปลดล็อกโหมดนี้',
  NOT_ENOUGH_COINS: 'เงินไม่พอ',
  ALREADY_UNLOCKED: 'ปลดล็อกโหมดนี้ไว้แล้ว',
  SCORE_REJECTED: 'คะแนนไม่ผ่านการตรวจสอบ',
};

export class ApiError extends Error {}

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
  } catch {
    throw new ApiError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const code = data?.message as string | undefined;
    throw new ApiError((code && MESSAGES[code]) || 'เกิดข้อผิดพลาด ลองใหม่อีกครั้ง');
  }
  return data as T;
}

export interface Me { username: string; is_admin?: boolean; nightmare_unlocked?: boolean; best_stage?: number; best_nightmare?: number; best_bossrush?: number; nmrush_unlocked?: boolean; best_stage_nightmare?: number; best_bossrush_nm?: number; challenge_unlocked?: boolean; best_challenge?: number; coins?: number; open?: Partial<Record<LockedMode, boolean>>; best_score: number; games: number; rank: number; }
export interface Captcha { id: string; question: string; }
export interface LeaderRow { rank: number; username: string; score: number; kills: number; level: number; duration_s: number; stage?: number; created_at: string; }
export type Mode = 'normal' | 'nightmare' | 'bossrush' | 'bossrush_nm' | 'challenge';
/** Modes that open by a condition, or by spending coins. */
export type LockedMode = 'nightmare' | 'bossrush' | 'bossrush_nm' | 'challenge';

export const api = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  setToken(t: string | null) { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); },

  captcha: () => rpc<Captcha>('sr_captcha_new'),
  async register(username: string, password: string, captchaId: string, answer: number) {
    const r = await rpc<{ token: string; username: string }>('sr_register', { p_username: username, p_password: password, p_captcha_id: captchaId, p_captcha_answer: answer });
    api.setToken(r.token);
    return r;
  },
  async login(username: string, password: string) {
    const r = await rpc<{ token: string; username: string }>('sr_login', { p_username: username, p_password: password });
    api.setToken(r.token);
    return r;
  },
  async logout() {
    const t = api.token;
    api.setToken(null);
    if (t) await rpc('sr_logout', { p_token: t }).catch(() => {});
  },
  async me(): Promise<Me | null> {
    const t = api.token;
    if (!t) return null;
    const r = await rpc<Me | null>('sr_me', { p_token: t });
    if (!r) api.setToken(null);
    return r;
  },
  startRun: (mode: Mode = 'normal') => rpc<string>('sr_start_run', { p_token: api.token, p_mode: mode }),
  submitScore: (runId: string, s: { exp: number; kills: number; level: number; seconds: number; stage: number }) =>
    rpc<{ score: number; coins_earned?: number; unlocked_nightmare?: boolean; unlocked_nmrush?: boolean; unlocked_challenge?: boolean }>('sr_submit_score', { p_token: api.token, p_run_id: runId, p_exp: s.exp, p_kills: s.kills, p_level: s.level, p_duration_s: s.seconds, p_stage: s.stage }),
  buyUnlock: (mode: LockedMode) => rpc<{ coins: number }>('sr_buy_unlock', { p_token: api.token, p_mode: mode }),
  leaderboard: (limit = 20, mode: Mode = 'normal') => rpc<LeaderRow[]>('sr_leaderboard', { p_limit: limit, p_mode: mode }),
};
