/** '내 폰 확인' 샘플: 정답을 아는 가상 킥 (scripts/virtual-lab/render.py 의 lens 0.74, 킥 1·3). 영상은 public/phone-check */
import type { Truth } from '../virtual-lab/measure-clip';

export interface Sample extends Truth {
  src: string;
  speedKmh: number;
  lens: number;
}
export const SAMPLES: Sample[] = [
  { src: '/phone-check/kick-70.mp4', speedKmh: 70.0, lens: 0.74, tap: 0.3, width: 1920, height: 1080, goalKind: 'adult', ballM: 0.22, goal: [[559.17, 535.84], [979.76, 530.95], [979.86, 394.32], [557.0, 388.97]], ball: [1360.35, 731.97, 54.98], track: null },
  { src: '/phone-check/kick-110.mp4', speedKmh: 110.0, lens: 0.74, tap: 0.3, width: 1920, height: 1080, goalKind: 'adult', ballM: 0.22, goal: [[560.47, 534.15], [981.25, 531.72], [981.36, 393.48], [558.36, 390.82]], ball: [1358.94, 731.9, 54.96], track: null },
];

/** 정답과 이만큼 안이면 정상 (같은 영상을 PC 에서 재면 1% 안) */
export const SAMPLE_TOL = 0.04;
