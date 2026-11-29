/**
 * H-05 성장 화면 — 단계가 오를 때 (11/29: 고정 문구 → 실제로 오른 단계에 맞춰 표시)
 * 로그인 상태: API-29 응답 growth(previousStageNumber → currentStageNumber, isMaxStage)를 H-04가 넘겨 준다
 *   ?uh=userHobbyId&from=이전 단계&to=새 단계&max=1(최고 단계)
 *   나무 이름·단계 이름·다음 단계 조건은 내 숲(API-18·20·22 로드맵)에서 찾는다
 * 체험 모드: 파라미터가 없으면 예시(독서 3 → 4단계)
 */
import { useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText, Button, IconSlot, Screen, Tag, Touchable, TreeStage } from '../../components';
import { STAGE_NAME, TreeStageNo } from '../../components/Graphics';
import { useForest } from '../../lib/forest';
import { go, reset } from '../../lib/nav';
import { COLORS } from '../../theme';

const clampStage = (n: number): TreeStageNo => Math.max(0, Math.min(5, Math.round(n))) as TreeStageNo;
/** 받침 있으면 ‘으로’, 없거나 ㄹ 받침이면 ‘로’ */
const ro = (word: string) => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  if (c < 0 || c > 11171) return '로';
  const jong = c % 28;
  return jong === 0 || jong === 8 ? '로' : '으로';
};

export default function GrowthScreen() {
  const p = useLocalSearchParams<{ uh?: string; from?: string; to?: string; max?: string }>();
  const { trees } = useForest();
  const live = p.to != null && p.to !== '';
  const tree = live ? trees.find((t) => String(t.server?.userHobbyId) === p.uh) : undefined;

  const to = live ? Number(p.to) : 4;
  const from = live ? (p.from != null && p.from !== '' ? Number(p.from) : to - 1) : 3;
  const isMax = live ? p.max === '1' || to >= 5 : false;
  const hobbyName = tree?.name || (live ? '내' : '독서');
  const sv = tree?.server;
  const stages = sv?.roadmap?.stages ?? [];
  const per = sv?.roadmap?.growthRule?.distinctActivitiesPerStage ?? 3;
  const toStage = stages.find((s) => s.stageNumber === to);
  /** 서버 단계 이름이 있으면 그걸로 (예: ‘비교하며 깊게 읽기’) */
  const toServerName = live ? toStage?.name : '비교하며 깊게 읽기';
  const nameOf = (n: number) => STAGE_NAME[clampStage(n)];

  const title = isMax
    ? `${hobbyName} 나무가\n세계수가 됐어요!`
    : `${hobbyName} 나무가\n${nameOf(to)}${ro(nameOf(to))} 자랐어요!`;
  const desc = isMax
    ? `${from}단계 활동 ${per}개를 마쳤어요. 가장 높은 단계에 도달했어요.`
    : `${from}단계 활동 ${per}개를 마쳤어요. ${to}단계${toServerName ? ` ‘${toServerName}’` : ''} 활동을 시작할 수 있어요.`;
  const nextName = nameOf(to + 1);
  const nextLine = `다음: ${to}단계 활동 ${per}개를 마치면 ${nextName}`;

  const stageHref =
    live && sv
      ? `/experience/stage?hobby=${encodeURIComponent(tree!.hobby)}&hobbyId=${sv.hobbyId}&userHobbyId=${sv.userHobbyId}${toStage ? `&stageId=${toStage.stageId}` : ''}&stage=${clampStage(to)}`
      : live
        ? '/home'
        : '/experience';

  return (
    <Screen
      bg="bgApp"
      footer={
        <>
          {isMax ? (
            <Button label="세계수 보기" onPress={() => go('/home/world-tree')} />
          ) : (
            <Button label={`${to}단계 활동 보기`} onPress={() => reset(stageHref)} />
          )}
          <Touchable small onPress={() => reset('/home')} style={styles.link}>
            <AppText variant="callout14Bold" color="textMuted">
              홈으로
            </AppText>
          </Touchable>
        </>
      }
      contentStyle={styles.content}
    >
      <LinearGradient colors={[COLORS.bgGreenSoft, COLORS.bgApp]} style={styles.glow}>
        <TreeStage stage={clampStage(to)} scale={1.1} />
      </LinearGradient>
      <View style={styles.tags}>
        <Tag label={`${from}단계 ${nameOf(from)}`} tone="green" />
        <IconSlot name="arrow-right" size={18} color="brandPrimary" />
        <Tag label={`${to}단계 ${nameOf(to)}`} tone="solid" />
      </View>
      <AppText variant="title26Black" color="brandDeep" align="center">
        {title}
      </AppText>
      <AppText variant="callout14Regular" color="textMuted" align="center">
        {desc}
      </AppText>
      {isMax ? null : (
        <Touchable
          accessibilityLabel="다음 단계 안내"
          disabled={to + 1 < 5}
          onPress={() => go('/home/world-tree')}
          style={styles.next}
        >
          <IconSlot name="flag" size={18} color="brandDeep" />
          <AppText variant="caption12Bold" color="brandDeep" style={styles.flex}>
            {nextLine}
          </AppText>
        </Touchable>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { alignItems: 'center', gap: 12, paddingTop: 20 },
  glow: { alignSelf: 'stretch', height: 300, borderRadius: 150, alignItems: 'center', justifyContent: 'center' },
  tags: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  next: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: COLORS.bgGreenSoft,
  },
  link: { paddingVertical: 8 },
});
