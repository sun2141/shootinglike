/**
 * 속도를 구하는 방법들. 한 번 잴 때마다 둘 다 계산해 값을 모두 남긴다 (RearviewResult.methods)
 * → 실제 스피드건 값이 모이면 어느 쪽이 맞는지 같은 킥으로 견줄 수 있다. 자세한 설명: docs/SPEED_METHODS.md
 *
 *   flight  : 화면에 보인 공의 궤적만으로 (2026-12 까지 쓰던 방법)
 *   arrival : 궤적 + 공이 골망·골대에 닿은 순간. 닿는 순간을 못 찾으면 flight 와 같은 값
 *
 * 되돌리려면 SPEED_METHOD 를 'flight' 로 바꾼다. 레퍼런스도 다음 실행 때 알아서 다시 잰다.
 */
export type SpeedMethod = 'flight' | 'arrival';
export const SPEED_METHOD: SpeedMethod = 'arrival';

export interface MethodSpeed {
  kmh: number;
  lo: number;
  hi: number;
  elevDeg: number;
}
/** net: 골망 · frame: 기둥이나 크로스바 · before: 닿는 순간은 못 봤지만 이때까지 골대 안에서 날고 있었다 */
export type HitAt = 'net' | 'frame' | 'before';
export interface Methods {
  /** 대표 속도에 쓴 방법 */
  used: SpeedMethod;
  flight: MethodSpeed;
  /** 닿는 순간을 못 찾았으면 null */
  arrival: MethodSpeed | null;
  /** 닿은 순간 (영상 시각, 초). given: 사람이 장면을 보고 적은 것 */
  hit: { t: number; at: HitAt; given: boolean } | null;
}
