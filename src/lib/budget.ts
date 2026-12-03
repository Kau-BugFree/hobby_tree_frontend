/**
 * 온보딩 예산 답변(Q04 · Q05) ↔ 프로필 관리 예산 슬라이더 (12/1 회의: 온보딩에서 정한 예산이 프로필에 그대로 보이고, 바꾸면 저장되게)
 * - Q04 ‘첫 활동에 새로 쓸 수 있는 돈’ → 1회 예산 · Q05 ‘한 달 한도’ → 월 예산
 * - ‘직접 금액 입력’이면 그 금액, ‘확인한 뒤 결정’ · ‘아직 모르겠어요’ · 미응답이면 값 없음(프로필 기본값 유지)
 * - 슬라이더에서 바꾸면: 같은 금액의 선택지가 있으면 그 선택지, 없으면 ‘직접 금액 입력’ + 금액
 */
import { CUSTOM_OPTION, QUESTIONNAIRE_SCHEMA } from '../api/mappers';
import type { QuestionnaireAnswers } from '../api/types';
import { BUDGET_SLIDERS } from '../data/my';
import { STEP2 } from '../data/onboarding';

const AMOUNT_OF: Record<string, number> = {
  '0원': 0,
  '1만 원까지': 10000,
  '3만 원까지': 30000,
  '5만 원까지': 50000,
  '10만 원까지': 100000,
};

/** 질문별 선택지 (온보딩 화면과 같은 문구) */
const optionsOf = (key: 'q04' | 'q05') =>
  STEP2.questions.flatMap((q) => q.groups).find((g) => g.key === key)?.options ?? [];

type Raw = string | string[] | null | undefined;

/** 답변 하나 → 금액(원). 금액으로 바꿀 수 없으면 null */
function amountOf(answer: Raw, custom: number | null | undefined): number | null {
  const a = Array.isArray(answer) ? answer[0] : answer;
  if (!a) return null;
  if (a === CUSTOM_OPTION.q04) return typeof custom === 'number' && Number.isFinite(custom) ? custom : null;
  return a in AMOUNT_OF ? AMOUNT_OF[a] : null;
}

/** 슬라이더 칸(5,000원 단위 · 최소~최대)에 맞춘다 */
const snap = (n: number, s: { min: number; max: number; step: number }) =>
  Math.max(s.min, Math.min(s.max, Math.round(n / s.step) * s.step));

export interface BudgetPair {
  monthBudget?: number;
  onceBudget?: number;
}

/** 온보딩 답변 → 슬라이더 값 (답이 없거나 ‘모르겠어요’면 그 항목은 빠진다) */
export function budgetFromAnswers(
  answers: Record<string, Raw>,
  custom: { q04?: number | null; q05?: number | null },
): BudgetPair {
  const once = amountOf(answers.q04, custom.q04);
  const month = amountOf(answers.q05, custom.q05);
  return {
    ...(month != null ? { monthBudget: snap(month, BUDGET_SLIDERS.month) } : {}),
    ...(once != null ? { onceBudget: snap(once, BUDGET_SLIDERS.once) } : {}),
  };
}

/** 서버에 저장된 설문(API-12) → 슬라이더 값 */
export function budgetFromQuestionnaire(q?: Partial<QuestionnaireAnswers> | null): BudgetPair {
  if (!q?.answers) return {};
  return budgetFromAnswers(q.answers, { q04: q.custom_values?.q04_amount_krw, q05: q.custom_values?.q05_amount_krw });
}

/** 금액 → 그 질문의 답변 (같은 금액 선택지가 있으면 선택지, 없으면 직접 입력) */
export function answerOfAmount(key: 'q04' | 'q05', amount: number): { answer: string; custom?: number } {
  const hit = optionsOf(key).find((o) => AMOUNT_OF[o] === amount);
  return hit ? { answer: hit } : { answer: CUSTOM_OPTION[key], custom: amount };
}

/**
 * 서버에 저장된 설문 전체에서 Q04·Q05만 바꾼다 (API-11은 통째로 바꾸는 방식 → 나머지 답변은 그대로 다시 보낸다)
 * month·once가 undefined면 그 질문은 건드리지 않는다
 */
export function withBudget(q: Partial<QuestionnaireAnswers> | null | undefined, change: BudgetPair): QuestionnaireAnswers {
  const answers = { ...(q?.answers ?? {}) };
  const custom = { ...(q?.custom_values ?? {}) };
  const apply = (key: 'q04' | 'q05', amount: number | undefined) => {
    if (amount == null) return;
    const next = answerOfAmount(key, amount);
    answers[key] = next.answer;
    const field = key === 'q04' ? 'q04_amount_krw' : 'q05_amount_krw';
    if (next.custom != null) custom[field] = next.custom;
    else delete custom[field];
  };
  apply('q04', change.onceBudget);
  apply('q05', change.monthBudget);
  return {
    schema_version: q?.schema_version ?? QUESTIONNAIRE_SCHEMA,
    answers,
    custom_values: custom,
    context_text: q?.context_text ?? null,
    resources: { ...(q?.resources ?? {}) },
  };
}
