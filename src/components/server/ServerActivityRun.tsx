/**
 * H-07 서버판 · 활동 진행
 *   진입: activityId(+userHobbyId) → API-26 활동 시작(같은 활동 진행 중이면 기존 기록 reused)
 *         recordId만 있으면 → API-27 진행 상황
 *   단계 체크 → API-28 (완료 목록 전체 교체 · expectedVersion, 버전 충돌이면 다시 읽기)
 *   타이머 → 일시정지·화면 나가기·앱 백그라운드 때 API-28 elapsedSeconds 저장, 다시 들어오면 그 값부터 이어서 센다
 *            (멈춘 상태는 서버 칸이 없어 기기에 기억 · lib/activityTimer)
 *   다 했어요 → 경과 시간을 먼저 저장한 뒤 H-04 기록 시트(API-29, 새 version으로)
 * 명세 v2(API-26~29): 서버 기록으로 진행한다. 경로 자체가 없을 때(COMMON404_1·네트워크)만 ‘이 기기에서만’ 진행
 * 오류: RECORD409_1 다른 활동 진행 중 · TREE409_4 쉬는 나무 · ACTIVITY403_1 잠긴 단계 · RECORD409_5 과거 기록 정비 필요 · RECORD409_3 버전 충돌
 */
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ApiError } from '../../api/client';
import { cleanActivityText } from '../../api/mappers';
import { completeActivityRecord, getActivity, getActivityRecord, listActivityRecords, saveActivity, saveActivityProgress, startActivity } from '../../api/endpoints';
import type { ActivityStep } from '../../api/types';
import { readTimerMemo, writeTimerMemo } from '../../lib/activityTimer';
import { logEvent } from '../../lib/eventLog';
import { useForest } from '../../lib/forest';
import { go, reset } from '../../lib/nav';
import { COLORS } from '../../theme';
import { AskCoachButton, DoneButton, StepList, TimerCard, TimerSnapshot, TimerSnapshotReason } from '../activity/ActivityParts';
import { AppText } from '../AppText';
import { Button } from '../Button';
import { InfoNote } from '../Blocks';
import { ConfirmModal } from '../ConfirmModal';
import { ExpandableText } from '../activity/ExpandableText';
import { Screen } from '../Screen';
import { Tag } from '../Tag';
import { useToast } from '../Toast';
import { TopBar } from '../TopBar';

interface RunState {
  title: string;
  description?: string;
  steps: ActivityStep[];
  done: number[];
  recordId: number | null;
  version: number;
  /** 서버 기록 없이 이 기기에서만 진행 중 */
  localOnly: boolean;
  canUpdate: boolean;
  /** 타이머 시작 값 (서버 elapsedSeconds와 기기 기억 중 큰 값) */
  elapsed: number;
  /** 나가기 전에 멈춰 둔 상태였는지 */
  paused: boolean;
  activityId: number | null;
}

const MAX_ELAPSED = 86400;
const timerKey = (recordId: number | null) => (recordId ? `record:${recordId}` : null);

/** 이 나무에서 진행 중인 기록을 그만둔다: 저장한 활동에 담고 NOT_DONE으로 닫는다 → 닫은 활동 제목 (사용자가 팝업에서 고를 때만) */
async function parkInProgress(userHobbyId: number): Promise<string[]> {
  const list = await listActivityRecords(userHobbyId, 'IN_PROGRESS', null, 10);
  const titles: string[] = [];
  for (const it of list.items ?? []) {
    await saveActivity(it.activityId).catch(() => undefined);
    const body = { status: 'NOT_DONE' as const, notDoneReason: '다른 활동을 하려고 그만뒀어요' };
    const fresh = await getActivityRecord(it.recordId);
    try {
      await completeActivityRecord(it.recordId, { ...body, expectedVersion: fresh.version });
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'RECORD409_3') throw e;
      const again = await getActivityRecord(it.recordId);
      await completeActivityRecord(it.recordId, { ...body, expectedVersion: again.version });
    }
    titles.push(it.title ?? fresh.title ?? '진행 중이던 활동');
  }
  return titles;
}

export function ServerActivityRun({ userHobbyId, activityId, recordId }: { userHobbyId?: number; activityId?: number; recordId?: number }) {
  const toast = useToast();
  const { trees, reload } = useForest();
  const tree = trees.find((t) => t.server?.userHobbyId === userHobbyId);
  const [run, setRun] = useState<RunState | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** RECORD409_1: 같은 나무에서 진행 중인 다른 활동 (이어 하기 버튼용) */
  const [blocking, setBlocking] = useState<{ recordId: number; activityId: number; title?: string } | null>(null);
  const [leaving, setLeaving] = useState(false);
  /** 진행 중 활동 안내 팝업 · 나중에 하기 확인 팝업 */
  const [blockModal, setBlockModal] = useState(false);
  const [askLater, setAskLater] = useState(false);
  /** ‘그만두고 이 활동 시작’ 뒤 다시 불러오기 */
  const [attempt, setAttempt] = useState(0);
  /** 타이머 지금 값 (TimerCard가 매초 채움) */
  const timerNow = useRef<TimerSnapshot>({ seconds: 0, running: true });
  /** 서버에 마지막으로 저장한 경과 시간 — 같으면 다시 보내지 않는다 */
  const savedElapsed = useRef(0);
  /** 기록 시트로 넘어가는 중이면 화면을 나갈 때 또 저장하지 않는다 */
  const finishing = useRef(false);
  const runRef = useRef<RunState | null>(null);
  useEffect(() => {
    runRef.current = run;
  }, [run]);
  // 기록 시트에서 뒤로 돌아오면 다시 저장할 수 있게 푼다 (시트가 열린 동안 저장하면 version이 바뀌어 API-29가 충돌)
  useFocusEffect(
    useCallback(() => {
      finishing.current = false;
    }, []),
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        // 1) 서버 기록 (시작 또는 이어하기)
        let rec: {
          recordId: number;
          version: number;
          completedStepIds?: number[];
          activityId: number;
          canUpdate?: boolean;
          steps?: ActivityStep[];
          title?: string;
          elapsedSeconds?: number;
        } | null = null;
        /** 이번에 새로 시작한 활동인지 (이어하기·reused는 알림 내역에 남기지 않음) */
        let startedNew = false;
        try {
          if (recordId) rec = await getActivityRecord(recordId);
          else if (userHobbyId && activityId) {
            // 12/15 회의: 진행 중인 활동이 있으면 새 활동은 시작하지 않고(RECORD409_1) 팝업으로 안내한다
            const started = await startActivity(userHobbyId, activityId);
            rec = started;
            startedNew = !started.reused;
          }
        } catch (e) {
          // 서버에 활동 기록 API가 없거나 연결이 안 될 때만 이 기기에서 진행, 나머지 업무 오류는 그대로 안내
          const routeMissing = !(e instanceof ApiError) || e.code === 'COMMON404_1' || (e.status === 404 && !e.code);
          if (!routeMissing) throw e;
          rec = null;
        }
        // 2) 활동 내용 (기록 스냅샷 우선)
        const id = rec?.activityId ?? activityId;
        const detail = id ? await getActivity(id).catch(() => null) : null;
        const steps = [...(rec?.steps ?? detail?.steps ?? [])].sort((a, b) => a.stepNumber - b.stepNumber);
        // 12/1 회의: 알림 탭에 활동 시작 내역을 남긴다
        if (startedNew) {
          logEvent({ type: 'ACTIVITY_STARTED', title: `${rec?.title ?? detail?.title ?? '활동'} · 활동 시작`, sub: '홈에서 이어서 할 수 있어요', href: '/home' });
        }
        // 3) 타이머: 서버 경과 시간 + 기기에 기억한 값(서버 저장이 실패했을 수 있음) 중 큰 값부터 이어서
        const key = timerKey(rec?.recordId ?? null);
        const memo = key ? await readTimerMemo(key) : null;
        const serverElapsed = rec?.elapsedSeconds ?? 0;
        const elapsed = Math.min(MAX_ELAPSED, Math.max(serverElapsed, memo?.seconds ?? 0));
        if (!alive) return;
        savedElapsed.current = serverElapsed;
        timerNow.current = { seconds: elapsed, running: !memo?.paused };
        setRun({
          title: rec?.title ?? detail?.title ?? '활동',
          description: cleanActivityText(detail?.description),
          steps,
          done: rec?.completedStepIds ?? [],
          recordId: rec?.recordId ?? null,
          version: rec?.version ?? 0,
          localOnly: !rec,
          canUpdate: rec?.canUpdate ?? true,
          elapsed,
          paused: memo?.paused ?? false,
          activityId: id ?? null,
        });
      } catch (e) {
        if (!alive) return;
        if (e instanceof ApiError && e.code === 'RECORD409_1') {
          setError('이 나무에서 진행 중인 다른 활동이 있어요');
          if (userHobbyId)
            listActivityRecords(userHobbyId, 'IN_PROGRESS', null, 5)
              .then((r) => {
                const cur = r.items?.[0];
                if (alive && cur) {
                  setBlocking({ recordId: cur.recordId, activityId: cur.activityId, title: cur.title });
                  setBlockModal(true);
                }
              })
              .catch(() => undefined);
        }
        else if (e instanceof ApiError && e.code === 'RECORD409_5') setError('예전 진행 기록을 정리해야 해요. 운영팀에 알려 주세요. (RECORD409_5)');
        else if (e instanceof ApiError && e.code === 'RECORD404_1') setError('활동 기록을 찾을 수 없어요. 삭제된 기록일 수 있어요.');
        else if (e instanceof ApiError && e.code === 'ACTIVITY404_1') setError('지금은 시작할 수 없는 활동이에요.');
        else if (e instanceof ApiError && e.code === 'TREE409_4') setError('쉬거나 종료한 나무에서는 활동을 시작할 수 없어요.');
        else if (e instanceof ApiError && e.code === 'ACTIVITY403_1') setError('아직 열리지 않은 단계의 활동이에요.');
        else setError('활동을 불러오지 못했어요.');
      }
    })();
    return () => {
      alive = false;
    };
  }, [userHobbyId, activityId, recordId, attempt]);

  /** API-28 — 버전 충돌(RECORD409_3)이면 최신 기록을 읽어 다시 맞춘다 · 이미 종료(RECORD409_2)면 잠금 */
  const toggle = useCallback(
    async (i: number) => {
      if (!run || !run.canUpdate) return;
      const step = run.steps[i];
      const next = run.done.includes(step.stepId) ? run.done.filter((x) => x !== step.stepId) : [...run.done, step.stepId];
      setRun({ ...run, done: next });
      if (run.localOnly || !run.recordId) return;
      try {
        const res = await saveActivityProgress(run.recordId, {
          completedStepIds: next,
          elapsedSeconds: Math.min(MAX_ELAPSED, timerNow.current.seconds),
          expectedVersion: run.version,
        });
        savedElapsed.current = Math.min(MAX_ELAPSED, timerNow.current.seconds);
        setRun((r) => (r ? { ...r, done: res.completedStepIds, version: res.version } : r));
      } catch (e) {
        if (e instanceof ApiError && e.code === 'RECORD409_2') {
          setRun((r) => (r ? { ...r, canUpdate: false } : r));
          toast({ title: '이미 기록을 마친 활동이에요', icon: 'info' });
        } else if (e instanceof ApiError && e.code === 'RECORD409_3') {
          const fresh = await getActivityRecord(run.recordId).catch(() => null);
          if (fresh) setRun((r) => (r ? { ...r, done: fresh.completedStepIds ?? [], version: fresh.version } : r));
          toast({ title: '다른 곳에서 진행이 바뀌었어요', sub: '최신 상태로 맞췄어요', icon: 'info' });
        } else {
          toast({ title: '진행을 저장하지 못했어요', sub: e instanceof ApiError ? `${e.message} (${e.code})` : undefined, icon: 'info' });
        }
      }
    },
    [run, toast],
  );

  /**
   * 타이머 경과 시간만 API-28로 저장 (완료 목록은 그대로) — 새 version을 돌려준다
   * 화면을 나간 뒤에도 불릴 수 있어 화면 상태 대신 runRef를 읽는다 · 실패해도 기기 기억이 남아 있어 조용히 넘어간다
   */
  const saveElapsed = useCallback(async (seconds: number): Promise<number | null> => {
    const cur = runRef.current;
    const value = Math.min(MAX_ELAPSED, Math.max(0, seconds));
    if (!cur || cur.localOnly || !cur.recordId || !cur.canUpdate) return null;
    if (value === savedElapsed.current) return cur.version;
    try {
      const res = await saveActivityProgress(cur.recordId, { completedStepIds: cur.done, elapsedSeconds: value, expectedVersion: cur.version });
      savedElapsed.current = value;
      runRef.current = { ...cur, version: res.version };
      setRun((r) => (r ? { ...r, version: res.version } : r));
      return res.version;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'RECORD409_3') {
        // 다른 곳에서 바뀜 → 최신 version으로 맞춰 둔다 (다음 저장 때 다시 시도)
        const fresh = await getActivityRecord(cur.recordId).catch(() => null);
        if (fresh) {
          runRef.current = { ...cur, done: fresh.completedStepIds ?? cur.done, version: fresh.version };
          setRun((r) => (r ? { ...r, done: fresh.completedStepIds ?? r.done, version: fresh.version } : r));
          return fresh.version;
        }
      }
      return null;
    }
  }, []);

  /** 일시정지 → 서버 저장 · 화면 나가기/백그라운드 → 서버 저장 · 항상 기기에 멈춤 상태 기억 */
  const onTimer = useCallback(
    (snap: TimerSnapshot, reason: TimerSnapshotReason) => {
      timerNow.current = snap;
      const key = timerKey(runRef.current?.recordId ?? null);
      if (key) writeTimerMemo(key, { seconds: snap.seconds, paused: !snap.running });
      if (finishing.current) return;
      if (reason === 'toggle' && snap.running) return; // 다시 시작할 때는 저장할 게 없다
      void saveElapsed(snap.seconds);
    },
    [saveElapsed],
  );

  const resumeBlocking = () => {
    if (!blocking) return;
    setBlockModal(false);
    go(`/home/activity/${encodeURIComponent(tree?.hobby ?? '활동')}?userHobbyId=${userHobbyId ?? ''}&recordId=${blocking.recordId}&activityId=${blocking.activityId}`);
  };
  /** 진행 중이던 활동을 그만두고(저장한 활동에 담음) 이 활동을 새로 시작 */
  const giveUpBlocking = async () => {
    if (!userHobbyId || leaving) return;
    setLeaving(true);
    try {
      const moved = await parkInProgress(userHobbyId);
      if (moved.length) toast({ title: `‘${moved.join(', ')}’은(는) 그만뒀어요`, sub: 'MY > 저장한 활동에서 다시 시작할 수 있어요', icon: 'bookmark' });
      setBlocking(null);
      setError(null);
      setAttempt((n) => n + 1);
    } catch (e) {
      toast({ title: '진행 중인 활동을 정리하지 못했어요', sub: e instanceof ApiError ? `${e.message} (${e.code})` : undefined, icon: 'info' });
    } finally {
      setLeaving(false);
    }
  };

  if (error || !run) {
    return (
      <Screen header={<TopBar title="지금 하는 활동" />} contentStyle={styles.fill}>
        <View style={styles.center}>
          {error ? (
            <>
              <AppText variant="headline18Bold" color="textPrimary" align="center">
                {error}
              </AppText>
              {blocking ? (
                <>
                  <AppText variant="callout14Regular" color="textBody" align="center">
                    {`‘${blocking.title ?? '진행 중인 활동'}’을(를) 먼저 마무리하거나\n그만두면 새 활동을 시작할 수 있어요.`}
                  </AppText>
                  <Button label="진행 중인 활동 이어서 하기" onPress={resumeBlocking} style={styles.wide} />
                  <Button label={leaving ? '정리하는 중…' : '그 활동은 그만두고 이 활동 시작'} variant="ghost" disabled={leaving} onPress={giveUpBlocking} />
                  <ConfirmModal
                    visible={blockModal}
                    icon="info"
                    title="진행 중인 활동이 있어요"
                    message={`‘${blocking.title ?? '진행 중인 활동'}’을(를) 먼저 마무리해 주세요.\n한 나무에서는 활동을 하나씩 진행할 수 있어요.`}
                    confirmLabel="이어서 하기"
                    cancelLabel="다른 방법 보기"
                    onConfirm={resumeBlocking}
                    onCancel={() => setBlockModal(false)}
                  />
                </>
              ) : null}
            </>
          ) : (
            <ActivityIndicator color={COLORS.brandPrimary} />
          )}
        </View>
      </Screen>
    );
  }

  /**
   * 12/15 회의: ‘나중에 하기’ — 확인 팝업 → 지금까지 체크한 할 일·타이머를 저장하고 진행 중 상태 그대로 나간다
   * 다시 들어오면(홈 ‘이어서 하기’·저장한 활동) 체크한 상태부터 이어서 한다 · 그동안 이 나무의 다른 활동은 시작할 수 없다
   */
  const onLater = async () => {
    if (leaving) return;
    setAskLater(false);
    setLeaving(true);
    finishing.current = true;
    try {
      const cur = runRef.current ?? run;
      const key = timerKey(cur.recordId);
      if (key) await writeTimerMemo(key, { seconds: timerNow.current.seconds, paused: true });
      if (!cur.localOnly && cur.recordId && cur.canUpdate) {
        const body = { completedStepIds: cur.done, elapsedSeconds: Math.min(MAX_ELAPSED, timerNow.current.seconds) };
        try {
          await saveActivityProgress(cur.recordId, { ...body, expectedVersion: cur.version });
        } catch (e) {
          if (!(e instanceof ApiError) || e.code !== 'RECORD409_3') throw e;
          const fresh = await getActivityRecord(cur.recordId);
          await saveActivityProgress(cur.recordId, { ...body, expectedVersion: fresh.version });
        }
      }
      if (cur.activityId) await saveActivity(cur.activityId).catch(() => undefined);
      reload();
      toast({ title: '진행 상황을 저장했어요', sub: '홈이나 MY > 저장한 활동에서 이어서 할 수 있어요', icon: 'bookmark' });
      reset('/home');
    } catch (e) {
      finishing.current = false;
      toast({ title: '저장하지 못했어요', sub: e instanceof ApiError ? `${e.message} (${e.code})` : undefined, icon: 'info' });
    } finally {
      setLeaving(false);
    }
  };

  const doneFlags = run.steps.map((s) => run.done.includes(s.stepId));
  const requiredLeft = run.steps.filter((s) => s.isRequired !== false && !run.done.includes(s.stepId)).length;
  const onFinish = async () => {
    if (run.localOnly || !run.recordId) {
      // 서버 기록이 없으면 완료를 저장할 수 없다 → 기록 완료 화면만
      reload();
      return go('/home/record-done');
    }
    // 12/14 피드백: 할 일을 체크하지 않아도 기록할 수 있었다 → 꼭 해야 하는 할 일을 모두 체크해야 기록
    if (requiredLeft > 0) {
      toast({ title: `할 일 ${requiredLeft}개를 더 체크해 주세요`, sub: '다 하지 못했다면 ‘나중에 하기’로 지금 상태를 저장해 두고 이어서 할 수 있어요', icon: 'info' });
      return;
    }
    // 경과 시간을 먼저 저장 → 기록 시트(API-29)에는 바뀐 version을 넘겨야 버전 충돌(RECORD409_3)이 안 난다
    finishing.current = true;
    const version = (await saveElapsed(timerNow.current.seconds)) ?? runRef.current?.version ?? run.version;
    go(
      `/home/record?recordId=${run.recordId}&version=${version}&title=${encodeURIComponent(run.title)}&userHobbyId=${userHobbyId ?? ''}&requiredLeft=${requiredLeft}`,
    );
  };

  return (
    <Screen
      header={<TopBar title="지금 하는 활동" />}
      footer={
        <>
          <DoneButton label="다 했어요 · 기록하기" onPress={onFinish} />
          <Button label={leaving ? '저장하는 중…' : '나중에 하기'} variant="ghost" disabled={leaving} onPress={() => setAskLater(true)} />
        </>
      }
    >
      <View style={styles.hero}>
        <View style={styles.tags}>
          {tree ? <Tag label={`${tree.name} · ${tree.server?.stageNumber ?? ''}단계`} tone="solid" /> : null}
        </View>
        <AppText variant="title22Bold" color="brandDeep">
          {run.title}
        </AppText>
        {run.description ? <ExpandableText text={run.description} /> : null}
      </View>
      {run.localOnly ? <InfoNote text="서버에 연결하지 못해 이 기기에서만 진행돼요. 완료해도 나무 성장에는 반영되지 않아요." /> : null}
      {!run.canUpdate ? <InfoNote text="쉬거나 종료한 나무라 진행을 바꿀 수 없어요." /> : null}
      <StepList steps={run.steps.map((s) => ({ title: s.title, sub: s.description && s.description.trim() !== s.title?.trim() ? s.description : '' }))} done={doneFlags} onToggle={toggle} />
      <TimerCard
        startSeconds={run.elapsed}
        startPaused={run.paused}
        snapshotRef={timerNow}
        onSnapshot={onTimer}
        label={`하는 중 · 할 일 ${run.steps.length}개 중 ${doneFlags.filter(Boolean).length}개 완료`}
      />
      <AskCoachButton />
      <ConfirmModal
        visible={askLater}
        icon="bookmark"
        title="나중에 이어서 할까요?"
        message={`체크한 할 일 ${doneFlags.filter(Boolean).length}개와 진행 시간을 저장해요.\n다시 들어오면 이 상태부터 이어서 할 수 있어요.`}
        highlight="그동안 이 나무의 다른 활동은 시작할 수 없어요"
        confirmLabel="저장하고 나가기"
        cancelLabel="계속 하기"
        busy={leaving}
        onConfirm={onLater}
        onCancel={() => setAskLater(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 60 },
  fill: { flexGrow: 1 },
  wide: { alignSelf: 'stretch', marginTop: 8 },
  hero: { gap: 8, padding: 20, borderRadius: 30, backgroundColor: COLORS.bgKhaki },
  tags: { flexDirection: 'row', gap: 6 },
});
