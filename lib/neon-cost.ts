/**
 * 이번 달 Neon(DB) 사용량과 예상 비용 — 관리자 대시보드용.
 * Neon API 의 프로젝트 정보(GET /projects/{id})에 있는 '이번 사용 기간' 숫자로 계산한다.
 * DB 자체에는 접속하지 않으므로 이 화면을 열어도 DB 가 깨지 않는다 (비용 0).
 * Neon 문서상 이 숫자는 청구용이 아닌 현재 사용량이라, 실제 청구서와 조금 다를 수 있다 → '예상'.
 *
 * 필요: Vercel 환경변수 NEON_API_KEY (Neon 콘솔 → 설정 → API keys). NEON_PROJECT_ID 는 없으면 아래 기본값.
 */

// Launch 플랜 단가 (https://neon.com/pricing, 2026-12 확인)
export const NEON_PRICE = { cuHour: 0.106, storageGbMonth: 0.35, transferGb: 0.09, freeTransferGb: 500 };
export const NEON_FREE_CU_HOURS = 100; // 무료 플랜 한도 (참고선)
const DEFAULT_PROJECT = "flat-cherry-47959908";

export type NeonCost = {
  configured: boolean;
  error?: string;
  periodStart?: string;
  periodEnd?: string;
  fetchedAt?: string;
  cuHours?: number;
  activeHours?: number;
  storageGb?: number;
  transferGb?: number;
  costSoFar?: number;
  costMonth?: number; // 이 속도로 기간 끝까지 쓰면
  cuHoursMonth?: number;
};

let cache: { at: number; value: NeonCost } | null = null;
const CACHE_MS = 10 * 60 * 1000;

export async function neonCost(): Promise<NeonCost> {
  const key = process.env.NEON_API_KEY?.trim();
  if (!key) return { configured: false };
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const id = process.env.NEON_PROJECT_ID?.trim() || DEFAULT_PROJECT;
  try {
    const res = await fetch(`https://console.neon.tech/api/v2/projects/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) return { configured: true, error: `Neon API ${res.status}` };
    const p = ((await res.json()) as { project?: Record<string, unknown> }).project ?? {};
    const n = (k: string) => (typeof p[k] === "number" ? (p[k] as number) : 0);
    const cuHours = n("compute_time_seconds") / 3600;
    const storageGb = n("synthetic_storage_size") / 1e9;
    const transferGb = n("data_transfer_bytes") / 1e9;
    const start = typeof p.consumption_period_start === "string" ? new Date(p.consumption_period_start) : null;
    const now = new Date();
    // 사용 기간은 달 단위 — 끝은 다음 달 같은 날로 본다
    const end = start ? new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate())) : null;
    const frac = start && end ? Math.min(1, Math.max(0.02, (now.getTime() - start.getTime()) / (end.getTime() - start.getTime()))) : 1;
    const transferCost = Math.max(0, transferGb - NEON_PRICE.freeTransferGb) * NEON_PRICE.transferGb;
    const storageMonth = storageGb * NEON_PRICE.storageGbMonth;
    const costSoFar = cuHours * NEON_PRICE.cuHour + storageMonth * frac + transferCost;
    const cuHoursMonth = cuHours / frac;
    const costMonth = cuHoursMonth * NEON_PRICE.cuHour + storageMonth + Math.max(0, transferGb / frac - NEON_PRICE.freeTransferGb) * NEON_PRICE.transferGb;
    const value: NeonCost = {
      configured: true,
      periodStart: start?.toISOString(),
      periodEnd: end?.toISOString(),
      fetchedAt: now.toISOString(),
      cuHours,
      activeHours: n("active_time_seconds") / 3600,
      storageGb,
      transferGb,
      costSoFar,
      costMonth,
      cuHoursMonth,
    };
    cache = { at: Date.now(), value };
    return value;
  } catch {
    return { configured: true, error: "Neon API 에 닿지 않음" };
  }
}
