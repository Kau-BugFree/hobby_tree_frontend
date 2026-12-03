/**
 * 단계 진행 문구 — 홈 나무 카드(12/3 김민수)와 같은 표기
 * - "새싹 단계 0/3 완료"
 * - "3개 더 하면 묘목으로 성장해요!"
 */
import type { TreeStageNo } from '../components/Graphics';
import { STAGE_NAME } from '../components/Graphics';

const clampStage = (n: number) => Math.max(0, Math.min(5, n)) as TreeStageNo;

/** 받침이 없거나 ㄹ 받침이면 '로', 아니면 '으로' (어린 나무로 · 묘목으로) */
function ro(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return '로';
  const jong = code % 28;
  return jong === 0 || jong === 8 ? '로' : '으로';
}

/** "새싹 단계 0/3 완료" */
export function stageProgressText(stage: number, done: number, need: number): string {
  return `${STAGE_NAME[clampStage(stage)]} 단계 ${Math.min(done, need)}/${need} 완료`;
}

/** "3개 더 하면 묘목으로 성장해요!" (최고 단계면 빈 문자열) */
export function growText(stage: number, remaining: number): string {
  if (stage >= 5) return '';
  const next = STAGE_NAME[clampStage(stage + 1)];
  return `${remaining}개 더 하면 ${next}${ro(next)} 성장해요!`;
}
