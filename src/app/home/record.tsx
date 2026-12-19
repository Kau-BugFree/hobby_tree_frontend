/**
 * H-04 활동 기록 (바텀 시트 오버레이)
 * - Figma 프레임은 홈 화면 복사본 위에 시트를 얹은 형태 → 배경 복사본은 버리고 transparentModal로 실제 이전 화면 위에 띄움
 * - 단일 선택 그룹 3개 → Segmented
 * 서버 기록(recordId)이면 API-29 활동 완료 및 피드백
 *   했어요 → COMPLETED · 조금 했어요 → PARTIAL (만족도·난이도 필수) · 못 했어요 → NOT_DONE (이유 필수)
 *   응답 growth.stageChanged면 성장 화면, 아니면 기록 완료 화면
 */
import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { ApiError } from '../../api/client';
import { completeActivityRecord, getActivityRecord } from '../../api/endpoints';
import type { CompleteRecordRequest } from '../../api/types';
import { useToast } from '../../components';
import { logEvent } from '../../lib/eventLog';
import { useForest } from '../../lib/forest';
import { Platform, StyleSheet, TextInput, View } from 'react-native';

import { AppText, HobbyIcon, IconSlot, IconTile, OverlaySheet, Touchable } from '../../components';
import { Segmented } from '../../components/Segmented';
import { ACTIVITIES, treeByHobby } from '../../data/hobbies';
import { swap } from '../../lib/nav';
import { COLORS, shadow, TYPO } from '../../theme';

const DID = ['했어요', '조금 했어요', '못 했어요'] as const;
const FUN = ['1', '2', '3', '4', '5'] as const;
const LEVEL = ['쉬웠어요', '적당해요', '어려웠어요'] as const;

const LEVEL_TO_SERVER = { 쉬웠어요: 'EASY', 적당해요: 'APPROPRIATE', 어려웠어요: 'HARD' } as const;

export default function RecordSheet() {
  const p = useLocalSearchParams<{ hobby?: string; recordId?: string; version?: string; title?: string; requiredLeft?: string; userHobbyId?: string }>();
  const recordId = Number(p.recordId) || 0;
  const mock = treeByHobby(p.hobby ?? '독서');
  const mockA = ACTIVITIES[mock.currentActivityId];
  const toast = useToast();
  const { reload } = useForest();
  const tree = mock;
  const a = recordId ? { ...mockA, title: p.title ?? '활동' } : mockA;
  // 12/14: 기본값이 ‘조금 했어요’(PARTIAL)로 잡혀 그대로 누르면 완료로 안 잡혔다 → 기본은 ‘했어요’
  // (필수 할 일을 다 체크해야 이 시트로 온다 — ServerActivityRun)
  // 12/15 회의: 고른 평가와 상관없이 기록이 완료로 집계돼야 한다
  //   → 할 일을 모두 체크해야 이 시트로 오므로 ‘오늘 해 봤나요?’는 묻지 않고 항상 완료(COMPLETED)로 보낸다
  const did = '했어요' as (typeof DID)[number];
  const [fun, setFun] = useState<(typeof FUN)[number]>('4');
  const [level, setLevel] = useState<(typeof LEVEL)[number]>('적당해요');
  const [busy, setBusy] = useState(false);
  /**
   * 12/14 피드백: 자유롭게 남기는 한 줄 기록 (API-29 feedback.memo, 최대 1000자 · 비면 memo를 빼고 보냄)
   * 12/16 AI: 다음 활동 추천이 소감을 반영한다 — ‘재밌었어요’면 같은 종류, ‘지루했어요’면 다른 종류를 먼저 (예시 문구를 보여 주면 더 잘 잡힘)
   */
  const [memo, setMemo] = useState('');

  /** 12/1 회의: 알림 탭에 활동 완료(기록) 내역을 남긴다 */
  const logDone = (grewTo?: number | null) =>
    logEvent({
      type: 'ACTIVITY_DONE',
      title: `${a.title} · ${did === '못 했어요' ? '기록 완료' : '활동 완료'}`,
      sub: grewTo != null ? `${did} · 나무가 ${grewTo}단계로 자랐어요` : did,
      href: '/home',
    });

  const onRecord = async () => {
    if (!recordId) {
      logDone();
      return swap('/home/growth');
    }
    const expectedVersion = Number(p.version) || 0;
    const feedback = { satisfactionScore: Number(fun), perceivedDifficulty: LEVEL_TO_SERVER[level], ...(memo.trim() ? { memo: memo.trim().slice(0, 1000) } : {}) };
    const body: CompleteRecordRequest =
      did === '못 했어요'
        ? { status: 'NOT_DONE', expectedVersion, notDoneReason: memo.trim().slice(0, 300) || '오늘은 하지 못했어요' }
        : { status: did === '했어요' ? 'COMPLETED' : 'PARTIAL', expectedVersion, feedback };
    setBusy(true);
    try {
      let res;
      try {
        res = await completeActivityRecord(recordId, body);
      } catch (e) {
        // 버전 충돌(RECORD409_3) → 최신 version으로 한 번 더 (같은 종료 내용이면 서버가 최초 응답을 돌려준다)
        if (!(e instanceof ApiError) || e.code !== 'RECORD409_3') throw e;
        const fresh = await getActivityRecord(recordId);
        res = await completeActivityRecord(recordId, { ...body, expectedVersion: fresh.version });
      }
      // 한 줄 기록(feedback.memo) 저장 확인 — 보낸 memo가 응답에 없으면 개발 빌드 콘솔에만 경고
      if (__DEV__ && 'feedback' in body && body.feedback.memo && res.feedback?.memo !== body.feedback.memo) {
        console.warn('[record] feedback.memo가 응답에 없어요', { sent: body.feedback.memo, received: res.feedback?.memo ?? null, recordId });
      }
      reload();
      const g = res.growth;
      logDone(g?.stageChanged ? g.currentStageNumber : null);
      if (g?.stageChanged) {
        logEvent({
          type: 'TREE_GROWTH',
          title: `나무가 ${g.currentStageNumber ?? ''}단계로 자랐어요`,
          sub: a.title,
          href: '/home',
        });
      }
      if (g?.stageChanged) {
        // 실제로 오른 단계를 성장 화면에 넘긴다 (이전 → 새 단계, 최고 단계 여부)
        const uh = res.userHobbyId ?? p.userHobbyId ?? '';
        const to = g.currentStageNumber ?? '';
        const from = g.previousStageNumber ?? (typeof to === 'number' ? to - 1 : '');
        swap(`/home/growth?uh=${uh}&from=${from}&to=${to}&max=${g.isMaxStage ? 1 : 0}`);
      } else swap('/home/record-done');
    } catch (e) {
      const msg =
        e instanceof ApiError && e.code === 'RECORD409_4'
          ? '꼭 해야 하는 단계를 모두 체크해야 ‘했어요’로 기록할 수 있어요. ‘조금 했어요’로 기록해 보세요.'
          : e instanceof ApiError && e.code === 'RECORD409_2'
            ? '이미 다른 내용으로 기록을 마친 활동이에요.'
            : e instanceof ApiError && e.code === 'TREE409_4'
              ? '쉬거나 종료한 나무라 기록할 수 없어요.'
              : e instanceof ApiError
            ? `${e.message} (${e.code})`
            : '기록하지 못했어요';
      toast({ title: '기록하지 못했어요', sub: msg, icon: 'info' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <OverlaySheet gap={16} style={styles.sheet}>
      <View style={styles.head}>
        <IconTile size={48} radius={16}>
          <HobbyIcon hobby={tree.hobby} size={22} color="brandPrimary" />
        </IconTile>
        <View style={styles.flex}>
          <AppText variant="title22Bold" color="brandDeep">
            활동 기록
          </AppText>
          <AppText variant="caption12Medium" color="textMuted">
            {recordId ? a.title : `${a.title} · ${tree.name} ${a.stage}단계`}
          </AppText>
        </View>
      </View>
      <View style={styles.q}>
        <AppText variant="callout14Bold" color="textBody">
          얼마나 즐거웠나요?
        </AppText>
        <Segmented options={FUN} value={fun} onChange={setFun} variant="headline18Bold" accessibilityLabel="얼마나 즐거웠나요?" />
      </View>
      <View style={styles.q}>
        <AppText variant="callout14Bold" color="textBody">
          난이도는요?
        </AppText>
        <Segmented options={LEVEL} value={level} onChange={setLevel} accessibilityLabel="난이도" />
      </View>
      <View style={styles.q}>
        <AppText variant="callout14Bold" color="textBody">
          {did === '못 했어요' ? '못 한 이유를 적어 볼까요? (선택)' : '한 줄 기록 (선택)'}
        </AppText>
        <TextInput
          value={memo}
          onChangeText={(t) => setMemo(t.slice(0, 1000))}
          multiline
          maxLength={1000}
          placeholder={did === '못 했어요' ? '예: 재료가 없어서 다음에 하기로 했어요' : '예: 재밌었어요, 조금 지루했어요, 시간이 오래 걸렸어요'}
          placeholderTextColor={COLORS.textMuted}
          accessibilityLabel="한 줄 기록"
          style={[TYPO.callout14Regular, styles.memo, Platform.OS === 'android' ? styles.memoAndroid : null]}
        />
      </View>
      {recordId ? null : (
      <View style={styles.preview}>
        <IconSlot name="sprout" size={26} color="brandPrimary" />
        <View style={styles.flex}>
          <AppText variant="callout14Bold" color="brandDeep">
            {`이 기록으로 ${a.stage}단계 활동 3개 완료`}
          </AppText>
          <AppText variant="caption12Medium" color="textBody">
            {`${tree.name} 나무가 큰 나무로 자라요`}
          </AppText>
        </View>
      </View>
      )}
      <Touchable accessibilityLabel="기록하기" disabled={busy} onPress={onRecord} style={[styles.record, RECORD_SHADOW]}>
        <IconSlot name="pen" size={20} color="textOnDark" />
        <AppText variant="body16Bold" color="textOnDark">
          기록하기
        </AppText>
      </Touchable>
    </OverlaySheet>
  );
}

const RECORD_SHADOW = shadow(COLORS.shadowWater, 8, 20, 0.4, 8);

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { backgroundColor: COLORS.bgApp, borderTopLeftRadius: 34, borderTopRightRadius: 34 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  q: { gap: 8 },
  memo: {
    minHeight: 64,
    maxHeight: 120,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.borderDefault,
    backgroundColor: COLORS.bgSurface,
    color: COLORS.textPrimary,
  },
  memoAndroid: { textAlignVertical: 'top' },
  preview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: COLORS.bgGreenSoft,
  },
  record: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 17,
    borderRadius: 999,
    backgroundColor: COLORS.brandPrimary,
  },
});
