/**
 * M-02 로그인 상태 · 나무 로드맵 + 나무 관리 — 화면은 Figma v6 M-02와 같은 RoadmapView
 *   API-20 상세(성장 현황) · API-22 로드맵(완료·현재·잠김) · API-23 단계별 활동 수 · API-21 쉬기·다시 키우기·종료
 *   단계 → 단계별 활동(API-24) · 진행 중 활동 → 이어하기
 *   활동 기록(API-30 최근 10개) · 기록 삭제(API-50, 마지막 완료 기록이면 성장이 취소될 수 있음을 먼저 안내)
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ApiError, errorMessage } from '../../api/client';
import { deleteActivityRecord, getRoadmap, getTree, listActivityRecords, listStages } from '../../api/endpoints';
import { hobbyKeyOf, hobbyLabel } from '../../api/mappers';
import type { ActivityRecordItem, HobbyStage, Roadmap, StageState, TreeStatus, UserHobbyDetail } from '../../api/types';
import { Touchable } from '../Touchable';
import { useForest } from '../../lib/forest';
import { go, reset } from '../../lib/nav';
import { growText, stageProgressText } from '../../lib/stageText';
import { COLORS } from '../../theme';
import { AppText } from '../AppText';
import { Button } from '../Button';
import { ConfirmModal } from '../ConfirmModal';
import type { TreeStageNo } from '../Graphics';
import { STAGE_NAME } from '../Graphics';
import type { NodeState, RoadmapNode } from '../my/RoadmapView';
import { RoadmapView } from '../my/RoadmapView';
import { Screen } from '../Screen';
import { useToast } from '../Toast';
import { TopBar } from '../TopBar';

const RECORD_LABEL: Record<string, string> = { COMPLETED: '했어요', PARTIAL: '조금 했어요', NOT_DONE: '못 했어요', IN_PROGRESS: '진행 중' };
const DIFF_LABEL: Record<string, string> = { EASY: '쉬웠어요', APPROPRIATE: '적당해요', HARD: '어려웠어요' };

const NODE_STATE: Record<StageState, NodeState> = { COMPLETED: 'done', CURRENT: 'current', LOCKED: 'next' };
const STATUS_TEXT: Record<TreeStatus, string> = { ACTIVE: '키우는 중', PAUSED: '쉬는 중', ENDED: '종료' };

const daysSince = (iso?: string) => {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? null : Math.max(1, Math.floor((Date.now() - t) / 86400000) + 1);
};

export function ServerRoadmap({ userHobbyId }: { userHobbyId: number }) {
  const toast = useToast();
  const { changeStatus } = useForest();
  const [tree, setTree] = useState<UserHobbyDetail | null>(null);
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [counts, setCounts] = useState<Record<number, HobbyStage>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [askEnd, setAskEnd] = useState(false);
  const [records, setRecords] = useState<ActivityRecordItem[] | null>(null);
  const [askDelete, setAskDelete] = useState<ActivityRecordItem | null>(null);
  const { reload: reloadForest } = useForest();

  const load = useCallback(async () => {
    setError(null);
    try {
      const [t, r] = await Promise.all([getTree(userHobbyId), getRoadmap(userHobbyId)]);
      setTree(t);
      setRoadmap(r);
      // 최근 활동 기록 (API-30)
      listActivityRecords(userHobbyId, undefined, null, 10)
        .then((p) => setRecords(p.items ?? []))
        .catch(() => setRecords([]));
      // 단계별 활동 수 (실패해도 로드맵은 보여 준다)
      listStages(t.hobbyId)
        .then((l) => setCounts(Object.fromEntries((l.stages ?? []).map((s) => [s.stageId, s]))))
        .catch(() => undefined);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [userHobbyId]);

  useEffect(() => {
    load();
  }, [load]);

  const setStatus = async (status: TreeStatus) => {
    setBusy(true);
    try {
      await changeStatus(userHobbyId, status);
      await load();
      toast({ title: status === 'ACTIVE' ? '다시 키우기 시작했어요' : status === 'PAUSED' ? '나무가 쉬고 있어요' : '나무를 종료했어요', icon: 'check' });
    } catch (e) {
      const msg =
        e instanceof ApiError && e.code === 'TREE409_1'
          ? '키우는 나무가 이미 5그루예요. 다른 나무를 종료하면 다시 키울 수 있어요.'
          : errorMessage(e);
      toast({ title: '상태를 바꾸지 못했어요', sub: msg, icon: 'info' });
    } finally {
      setBusy(false);
      setAskEnd(false);
    }
  };

  /** API-50 — 진행 중(RECORD409_6)은 삭제 불가 */
  const onDelete = async () => {
    if (!askDelete) return;
    setBusy(true);
    try {
      const res = await deleteActivityRecord(askDelete.recordId);
      await load();
      reloadForest();
      const g = res.growth;
      toast({
        title: '활동 기록을 삭제했어요',
        sub: g?.stageChanged ? `나무가 ${g.previousStageNumber}단계에서 ${g.currentStageNumber}단계로 바뀌었어요` : g?.growthRevoked ? '이 활동의 성장 기여가 취소됐어요' : undefined,
        icon: 'check',
      });
    } catch (e) {
      const msg =
        e instanceof ApiError && e.code === 'RECORD409_6'
          ? '진행 중인 활동은 먼저 기록을 마쳐야 삭제할 수 있어요.'
          : e instanceof ApiError && e.code === 'RECORD409_7'
            ? '성장 기록을 확인할 수 없어 삭제를 멈췄어요. 운영팀에 알려 주세요.'
            : errorMessage(e);
      toast({ title: '기록을 삭제하지 못했어요', sub: msg, icon: 'info' });
    } finally {
      setBusy(false);
      setAskDelete(null);
    }
  };

  if (error || !tree) {
    return (
      <Screen header={<TopBar title="나무 로드맵" />}>
        <View style={styles.center}>
          {error ? (
            <>
              <AppText variant="callout14Regular" color="textBody" align="center">
                {error}
              </AppText>
              <Button label="다시 시도" variant="outline" hug onPress={load} />
            </>
          ) : (
            <ActivityIndicator color={COLORS.brandPrimary} />
          )}
        </View>
      </Screen>
    );
  }

  const key = hobbyKeyOf(tree.hobbyName);
  const stageNo = Math.max(0, Math.min(5, tree.currentStageNumber)) as TreeStageNo;
  const cur = tree.currentActivityRecord;
  const stages = [...(roadmap?.stages ?? [])].sort((a, b) => a.stageNumber - b.stageNumber);
  const per = roadmap?.growthRule?.distinctActivitiesPerStage;
  const doneStages = stages.filter((s) => s.state === 'COMPLETED').length;
  const total = tree.totalStages ?? (stages.length || 6);
  const days = daysSince(tree.plantedAt);
  const openStage = (stageId?: number) =>
    go(`/experience/stage?hobbyId=${tree.hobbyId}&userHobbyId=${tree.userHobbyId}&hobby=${encodeURIComponent(tree.hobbyName)}${stageId ? `&stageId=${stageId}` : ''}`);

  const nodes: RoadmapNode[] = stages.map((s) => {
    const state = NODE_STATE[s.state];
    const count = counts[s.stageId]?.activityCount;
    const need = tree.currentStageRequiredCount ?? per;
    const doneHere = tree.currentStageCompletedCount ?? 0;
    const lvl = Math.max(0, Math.min(5, s.stageNumber)) as TreeStageNo;
    return {
      key: String(s.stageId),
      stage: s.stageNumber,
      title: `${s.stageNumber}단계 ${STAGE_NAME[lvl]}${s.name && s.name !== STAGE_NAME[lvl] ? ` · ${s.name}` : ''}`,
      state,
      tag: state === 'done' ? '완료' : need ? `${Math.min(doneHere, need)}/${need} 완료` : '지금 단계',
      right: count != null ? `활동 ${count}개` : s.unlockAtDistinctCompletedCount ? `${s.unlockAtDistinctCompletedCount}개 완료 시 열림` : undefined,
      rows:
        state === 'current' && cur
          ? [{ id: `cur-${cur.recordId}`, title: `${cur.title ?? '활동'} · 진행 중 ${cur.progressPercent ?? 0}%`, done: false }]
          : [],
      // 12/3: "N개 더 하면 ○○으로 성장해요!"는 위 요약 카드에 보여 주고, 단계 칸에는 "0/3 완료" 태그만
      rest: undefined,
      onPress: () => openStage(s.stageId),
    };
  });

  return (
    <>
      <RoadmapView
        m={{
          title: `${hobbyLabel(tree.hobbyName)} 로드맵`,
          treeStage: stageNo,
          plantedTag: tree.plantedAt ? `${tree.plantedAt.slice(0, 10).replace(/-/g, '.')} 심음${days ? ` · ${days}일째` : ''}` : undefined,
          statusTag: tree.treeStatus !== 'ACTIVE' ? STATUS_TEXT[tree.treeStatus] : undefined,
          headline: `${hobbyLabel(tree.hobbyName)} 나무 · ${tree.currentStageNumber}단계 ${tree.currentStageName ?? STAGE_NAME[stageNo]}`,
          sub: tree.isMaxStage
            ? `최고 단계예요 · 전체 완료 ${tree.distinctCompletedActivityCount ?? 0}개`
            : // 12/3: 홈 나무 카드와 같은 표기 ("새싹 단계 0/3 완료" + "3개 더 하면 묘목으로 성장해요!")
              [
                stageProgressText(
                  tree.currentStageNumber,
                  tree.currentStageCompletedCount ?? 0,
                  tree.currentStageRequiredCount ?? per ?? (tree.currentStageCompletedCount ?? 0) + (tree.remainingCountForNextStage ?? 0),
                ),
                tree.remainingCountForNextStage != null ? growText(tree.currentStageNumber, tree.remainingCountForNextStage) : '',
              ]
                .filter(Boolean)
                .join('\n'),
          sectionRight: `${doneStages}/${total} 단계 완료`,
          nodes,
          resume: cur
            ? {
                title: `${cur.title ?? '활동'} · ${cur.progressPercent ?? 0}%`,
                onPress: () => go(`/home/activity/${encodeURIComponent(key)}?userHobbyId=${tree.userHobbyId}&recordId=${cur.recordId}&activityId=${cur.activityId}`),
              }
            : undefined,
          footerLabel: `체험에서 ${hobbyLabel(tree.hobbyName)} 활동 전체 보기`,
          onFooter: () => reset('/experience'),
          children: (
            <View style={styles.manage}>
              <AppText variant="headline18Bold" color="textPrimary">
                최근 활동 기록
              </AppText>
              {records === null ? <ActivityIndicator color={COLORS.brandPrimary} /> : null}
              {records && records.length === 0 ? (
                <AppText variant="callout14Regular" color="textMuted">
                  아직 기록이 없어요. 활동을 마치면 여기에 쌓여요.
                </AppText>
              ) : null}
              {(records ?? []).map((r) => (
                <View key={r.recordId} style={styles.record}>
                  <View style={styles.flex}>
                    <AppText variant="caption12Bold" color="textMuted">
                      {`${(r.finishedAt ?? r.startedAt ?? '').slice(0, 10).replace(/-/g, '.')} · ${RECORD_LABEL[r.status] ?? r.status}${r.growthApplied ? ' · 성장 반영' : ''}`}
                    </AppText>
                    <AppText variant="callout14Bold" color="textPrimary" numberOfLines={1}>
                      {r.title ?? '활동'}
                    </AppText>
                    {r.satisfactionScore ? (
                      <AppText variant="caption12Medium" color="textMuted">
                        {`즐거움 ${r.satisfactionScore}${r.perceivedDifficulty ? ` · ${DIFF_LABEL[r.perceivedDifficulty]}` : ''}`}
                      </AppText>
                    ) : null}
                  </View>
                  {r.status !== 'IN_PROGRESS' ? (
                    <Touchable small accessibilityLabel={`${r.title ?? '활동'} 기록 삭제`} disabled={busy} onPress={() => setAskDelete(r)} style={styles.del}>
                      <AppText variant="caption12Bold" color="accentDanger">
                        삭제
                      </AppText>
                    </Touchable>
                  ) : null}
                </View>
              ))}
              {tree.treeStatus === 'ACTIVE' ? (
                <Button label="잠시 쉬기" variant="outline" disabled={busy} onPress={() => setStatus('PAUSED')} />
              ) : (
                <Button label="다시 키우기" disabled={busy} onPress={() => setStatus('ACTIVE')} />
              )}
              {tree.treeStatus !== 'ENDED' ? <Button label="이 나무 종료하기" variant="ghost" disabled={busy} onPress={() => setAskEnd(true)} /> : null}
            </View>
          ),
        }}
      />
      <ConfirmModal
        visible={!!askDelete}
        title="이 활동 기록을 삭제할까요?"
        message="삭제하면 되돌릴 수 없어요. 이 활동의 마지막 완료 기록이면 성장 기여가 취소되고 나무 단계가 내려갈 수 있어요."
        icon="info"
        confirmLabel="삭제하기"
        cancelLabel="취소"
        tone="danger"
        busy={busy}
        onConfirm={onDelete}
        onCancel={() => setAskDelete(null)}
      />
      <ConfirmModal
        visible={askEnd}
        title="나무를 종료할까요?"
        message="단계와 활동 기록은 그대로 남고, 나중에 다시 키울 수 있어요. 종료하면 자리 하나가 비어요."
        tree={stageNo}
        confirmLabel="종료하기"
        cancelLabel="취소"
        tone="danger"
        busy={busy}
        onConfirm={() => setStatus('ENDED')}
        onCancel={() => setAskEnd(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 60 },
  manage: { gap: 8, paddingTop: 8 },
  flex: { flex: 1, gap: 2 },
  record: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: COLORS.bgSurface, borderWidth: 1, borderColor: COLORS.borderDefault },
  del: { paddingHorizontal: 10, paddingVertical: 6 },
});
