/** 목록을 n개씩 나눈다 (넘기는 카드 한 장에 넘치지 않게). 서버·클라이언트 공용 */
export function chunk<T>(list: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}
