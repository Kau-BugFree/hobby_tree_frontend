/**
 * H-07-1~4 진행 활동 (요리 · 커피 · 악기 연주 · 독서)
 * - 서브 컴포넌트: StepList(할 일 토글 ×3), TimerCard(일시정지/재생), AskCoachButton, DoneButton
 */
import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Screen, TagRow, TopBar } from '../../../components';
import { AskCoachButton, DoneButton, StepList, TimerCard, TimerSnapshot } from '../../../components/activity/ActivityParts';
import { ACTIVITIES, treeByHobby } from '../../../data/hobbies';
import { readTimerMemo, TimerMemo, writeTimerMemo } from '../../../lib/activityTimer';
import { logEvent } from '../../../lib/eventLog';
import { go } from '../../../lib/nav';
import { useSession } from '../../../lib/session';
import { ServerActivityRun } from '../../../components/server/ServerActivityRun';
import { COLORS } from '../../../theme';

/** 서버 나무(userHobbyId) + 활동(activityId) 또는 기록(recordId)으로 들어오면 서버판 (API-26~28) */
export default function ActivityRoute() {
  const p = useLocalSearchParams<{ hobby: string; userHobbyId?: string; activityId?: string; recordId?: string }>();
  const { signedIn } = useSession();
  if (signedIn && (Number(p.activityId) > 0 || Number(p.recordId) > 0)) {
    return (
      <ServerActivityRun
        userHobbyId={Number(p.userHobbyId) || undefined}
        activityId={Number(p.activityId) || undefined}
        recordId={Number(p.recordId) || undefined}
      />
    );
  }
  return <ActivityScreen />;
}

function ActivityScreen() {
  const { hobby } = useLocalSearchParams<{ hobby: string }>();
  const tree = treeByHobby(hobby);
  const a = ACTIVITIES[tree.currentActivityId];
  const [done, setDone] = useState<boolean[]>([true, false, false]);
  // 서버 기록이 없는 목업 화면도 나갔다 와서 이어서 세도록 기기에 기억 (멈춘 상태 포함)
  const timerKey = `mock:${tree.hobby}`;
  const [memo, setMemo] = useState<TimerMemo | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    readTimerMemo(timerKey).then((m) => alive && setMemo(m));
    return () => {
      alive = false;
    };
  }, [timerKey]);
  const onTimer = useCallback(
    (snap: TimerSnapshot) => writeTimerMemo(timerKey, { seconds: snap.seconds, paused: !snap.running }),
    [timerKey],
  );

  // Figma: 독서(H-07-4)는 기록 시트(H-04), 나머지(H-07-1~3)는 기록 완료(OV-10)로 이어진다.
  // 독서는 기록 시트(record.tsx)에서 완료 내역을 남기고, 나머지는 여기서 남긴다 (12/1 회의: 알림 탭 내역)
  const onFinish = () => {
    if (tree.hobby === '독서') return go(`/home/record?hobby=${tree.hobby}`);
    logEvent({ type: 'ACTIVITY_DONE', title: `${a.title} · 활동 완료`, sub: `${tree.name} 나무`, href: '/home' });
    go('/home/record-done');
  };

  return (
    <Screen
      header={<TopBar title="지금 하는 활동" onAction={() => go(`/overlay/more?title=${encodeURIComponent(a.title)}&path=${encodeURIComponent(`/activity/${a.id}`)}`)} />}
      footer={<DoneButton label="다 했어요 · 기록하기" onPress={onFinish} />}
    >
      <View style={styles.hero}>
        <TagRow tags={a.tags} />
        <AppText variant="title22Bold" color="brandDeep">
          {a.title}
        </AppText>
        <AppText variant="callout14Regular" color="textBody">
          {a.description}
        </AppText>
      </View>
      <StepList steps={a.steps} done={done} onToggle={(i) => setDone((d) => d.map((v, j) => (j === i ? !v : v)))} />
      {memo === undefined ? null : (
        <TimerCard
          initial={a.timer}
          startSeconds={memo?.seconds}
          startPaused={memo?.paused}
          onSnapshot={onTimer}
          label={`하는 중 · 할 일 ${a.steps.length}개 중 ${done.filter(Boolean).length}개 완료`}
        />
      )}
      <AskCoachButton />
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { gap: 8, padding: 20, borderRadius: 30, backgroundColor: COLORS.bgKhaki },
});
