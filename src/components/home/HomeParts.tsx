import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import type { StageRecommendation, TreeData } from '../../data/hobbies';
import { ACTIVITIES } from '../../data/hobbies';
import { go } from '../../lib/nav';
import { COLORS, shadow } from '../../theme';
import { AppText } from '../AppText';
import { HobbyIcon, IconTile, STAGE_NAME, TreeStage, TreeStageNo } from '../Graphics';
import { IconSlot } from '../IconSlot';
import { Tag } from '../Tag';
import { Touchable } from '../Touchable';

/** 한 페이지 너비 (Figma Hobby page w:326) */
export const HOBBY_PAGE_WIDTH = 326;

/** 받침 있으면 ‘으로’, 없거나 ㄹ 받침이면 ‘로’ */
const ro = (word: string) => {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  if (c < 0 || c > 11171) return '로';
  const jong = c % 28;
  return jong === 0 || jong === 8 ? '로' : '으로';
};

/**
 * 지금 단계 안의 진행 (12/1): 단계당 활동 수(growthRule, 기본 3) 중 몇 개를 했는지 · 몇 개 남았는지
 * 서버 나무 = remainingCountForNextStage, 체험 나무 = 예시 문구(‘완료 N개 · M개 더 하면 …’)에서 읽음
 */
function stageProgress(tree: TreeData) {
  const sv = tree.server;
  const per = Math.max(1, sv?.roadmap?.growthRule?.distinctActivitiesPerStage ?? 3);
  const left = sv ? sv.remaining : Number(/(\d+)개 더/.exec(tree.growthStatus)?.[1] ?? NaN);
  const isMax = sv ? !!sv.isMaxStage || tree.stage >= 5 : tree.stage >= 5;
  const remaining = Number.isFinite(left as number) && left != null ? Math.max(0, Math.min(per, left as number)) : null;
  const done = remaining != null ? per - remaining : (sv ? sv.completed : 0) % per;
  return { per, done: isMax ? per : done, remaining, isMax };
}

/** Figma "Tree card/…" : 그라데이션 카드 + 나무 + 6칸 단계 트랙 + 성장 상태 */
export function TreeCard({ tree }: { tree: TreeData }) {
  const { per, done, remaining, isMax } = stageProgress(tree);
  const name = STAGE_NAME[tree.stage];
  const next = STAGE_NAME[Math.min(5, tree.stage + 1) as TreeStageNo];
  const line1 = isMax ? `${name} 단계 완료` : `${name} 단계 ${done}/${per} 완료`;
  const line2 = isMax
    ? '가장 높은 단계까지 자랐어요!'
    : `${remaining ?? per - done}개 더 하면 ${next}${ro(next)} 성장해요!`;
  return (
    <LinearGradient colors={[COLORS.bgForest2, COLORS.bgForest]} style={[styles.treeCard, CARD_SHADOW]}>
      <View style={styles.treeTop}>
        <View style={styles.treeName}>
          <HobbyIcon hobby={tree.hobby} size={16} color="textOnDark" />
          <AppText variant="callout14Bold" color="textOnDark">
            {`${tree.name} 나무`}
          </AppText>
        </View>
        <Tag label={tree.stageLabel} tone="onDark" />
      </View>
      <View style={styles.treeArt}>
        <TreeStage stage={tree.stage} scale={0.75} />
      </View>
      <View style={styles.track} accessibilityLabel={`6단계 중 ${tree.stage}단계`}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <View key={i} style={[styles.trackSeg, { backgroundColor: i <= tree.stage ? COLORS.paletteKhaki : COLORS.onDarkTrack }]} />
        ))}
      </View>
      <View style={styles.growth}>
        <View style={styles.growthIcon} accessibilityLabel={`이번 단계 활동 ${per}개 중 ${done}개 완료`}>
          {/* 이번 단계 활동 진행 — 위쪽 단계 트랙처럼 찬 칸 = 완료한 활동 */}
          <View style={styles.miniTrack}>
            {Array.from({ length: per }, (_, i) => (
              <View key={i} style={[styles.miniSeg, { backgroundColor: i < done ? COLORS.paletteKhaki : COLORS.onDarkTrack }]} />
            ))}
          </View>
          <IconSlot name="sprout" size={18} color="textOnDark" />
        </View>
        <View style={styles.flex}>
          <AppText variant="callout14Bold" color="textOnDark" numberOfLines={1}>
            {line1}
          </AppText>
          <AppText variant="caption12Medium" color="textOnDarkMuted" numberOfLines={1}>
            {line2}
          </AppText>
        </View>
      </View>
    </LinearGradient>
  );
}

/** 서버 나무: 진행 중인 활동(API-20 currentActivityRecord)이 있으면 이어하기, 없으면 단계 활동 고르기 */
function ServerCurrentCard({ tree }: { tree: TreeData }) {
  const sv = tree.server!;
  const cur = sv.current;
  const paused = sv.treeStatus !== 'ACTIVE';
  const stageHref = `/experience/stage?hobby=${encodeURIComponent(tree.hobby)}&hobbyId=${sv.hobbyId}&userHobbyId=${sv.userHobbyId}${sv.currentStageId ? `&stageId=${sv.currentStageId}` : ''}&stage=${tree.stage}`;
  return (
    <View style={[styles.bento, styles.current]}>
      <View style={styles.rowGap6}>
        <IconTile size={30} radius={12}>
          <HobbyIcon hobby={tree.hobby} size={17} />
        </IconTile>
        <AppText variant="caption12Bold" color="textMuted">
          {cur ? '지금 하는 활동' : '다음 활동'}
        </AppText>
      </View>
      <AppText variant="body16Bold" color="textPrimary" numberOfLines={2}>
        {cur?.title ?? (paused ? '쉬는 중인 나무예요' : `${sv.stageNumber}단계 활동을 골라 보세요`)}
      </AppText>
      <AppText variant="caption12Medium" color="textMuted">
        {cur ? `${sv.stageNumber}단계 · 진행 ${cur.progressPercent ?? 0}%` : `완료 ${sv.completed}개`}
      </AppText>
      {cur ? (
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${cur.progressPercent ?? 0}%` }]} />
        </View>
      ) : null}
      <View style={styles.flex} />
      <Touchable
        accessibilityLabel={cur ? `${tree.name} 이어하기` : `${tree.name} 활동 고르기`}
        onPress={() =>
          cur
            ? go(`/home/continue/${encodeURIComponent(tree.hobby)}?userHobbyId=${sv.userHobbyId}`)
            : paused
              ? go(`/my/roadmap?hobby=${encodeURIComponent(tree.hobby)}&userHobbyId=${sv.userHobbyId}`)
              : go(stageHref)
        }
        style={styles.continue}
      >
        <AppText variant="caption12Bold" color="textOnDark">
          {cur ? '이어하기' : paused ? '나무 관리' : '활동 고르기'}
        </AppText>
      </Touchable>
    </View>
  );
}

/** Figma "Current activity" 카드 */
export function CurrentActivityCard({ tree }: { tree: TreeData }) {
  if (tree.server) return <ServerCurrentCard tree={tree} />;
  const a = ACTIVITIES[tree.currentActivityId];
  return (
    <View style={[styles.bento, styles.current]}>
      <View style={styles.rowGap6}>
        <IconTile size={30} radius={12}>
          <HobbyIcon hobby={tree.hobby} size={17} />
        </IconTile>
        <AppText variant="caption12Bold" color="textMuted">
          지금 하는 활동
        </AppText>
      </View>
      <AppText variant="body16Bold" color="textPrimary" numberOfLines={2}>
        {a.title}
      </AppText>
      <AppText variant="caption12Medium" color="textMuted">
        {`${a.stage}단계 · ${a.minutes}분 · ${a.category}`}
      </AppText>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${Math.round(tree.progress * 100)}%` }]} />
      </View>
      <View style={styles.rowGap4}>
        <IconSlot name="sprout" size={14} color="brandPrimary" />
        <AppText variant="micro11Bold" color="brandPrimary">
          {a.finishHint}
        </AppText>
      </View>
      <View style={styles.flex} />
      <Touchable
        accessibilityLabel={`${tree.name} 이어하기`}
        onPress={() => go(`/home/continue/${tree.hobby}`)}
        style={styles.continue}
      >
        <AppText variant="caption12Bold" color="textOnDark">
          이어하기
        </AppText>
      </Touchable>
    </View>
  );
}

function RecoItem({ reco, index, tree }: { reco: StageRecommendation; index: number; tree: TreeData }) {
  const sv = tree.server;
  // 서버 활동 ID가 있으면 활동 상세로 바로, 없으면 단계 활동 목록으로
  const href = sv && reco.activityId
    ? `/experience/detail?activityId=${reco.activityId}&userHobbyId=${sv.userHobbyId}`
    : sv
    ? `/experience/stage?hobby=${encodeURIComponent(tree.hobby)}&hobbyId=${sv.hobbyId}&userHobbyId=${sv.userHobbyId}${sv.currentStageId ? `&stageId=${sv.currentStageId}` : ''}&stage=${reco.stage}`
    : `/experience/stage?hobby=${tree.hobby}&stage=${reco.stage}`;
  return (
    <Touchable
      accessibilityLabel={reco.title}
      onPress={() => go(href)}
      style={[styles.reco, { backgroundColor: index === 0 ? COLORS.bgKhaki : COLORS.bgSunken }]}
    >
      <View style={styles.rowGap5}>
        <Tag label={reco.ai ? 'AI 추천' : `${reco.stage}단계`} tone={reco.tone} />
        {reco.minutes ? (
          <AppText variant="micro11Bold" color="textMuted">
            {`${reco.minutes}분`}
          </AppText>
        ) : null}
      </View>
      <AppText variant="caption12Bold" color="textPrimary" numberOfLines={2}>
        {reco.title}
      </AppText>
    </Touchable>
  );
}

/** 추천 활동이 없을 때 안내 (다음 활동 추천 status별) */
const RECO_EMPTY: Record<string, string> = {
  RESUME: '진행 중인 활동을 먼저 마쳐 주세요',
  INACTIVE: '쉬는 중인 나무예요',
  NO_CANDIDATES: '지금 추천할 활동이 없어요',
  AI_UNAVAILABLE: '지금은 추천을 불러올 수 없어요',
  NONE: '이 단계 활동이 아직 없어요',
};

/** Figma "Stage recommendations" 카드 (다음 활동 추천 2개 — AI 추천 우선) */
export function StageRecoCard({ tree }: { tree: TreeData }) {
  return (
    <View style={[styles.bento, styles.recoCard]}>
      <View style={styles.rowGap5}>
        <IconSlot name="spark" size={14} color="brandPrimary" />
        <AppText variant="caption12Bold" color="textMuted">
          단계별 추천 활동
        </AppText>
      </View>
      {tree.recommendations.map((r, i) => (
        <RecoItem key={r.title} reco={r} index={i} tree={tree} />
      ))}
      {tree.server && tree.recommendations.length === 0 ? (
        <AppText variant="caption12Medium" color="textMuted">
          {RECO_EMPTY[tree.server.nextStatus ?? 'NONE'] ?? RECO_EMPTY.NONE}
        </AppText>
      ) : null}
      {tree.server?.nextStatus === 'AI_UNAVAILABLE' && tree.recommendations.length ? (
        <AppText variant="micro11Bold" color="textMuted">
          AI 추천을 잠시 쓸 수 없어 단계 활동을 보여 드려요
        </AppText>
      ) : null}
    </View>
  );
}

/** 한 취미 페이지 (나무 카드 + 2열 bento) */
export function HobbyPage({ tree, width }: { tree: TreeData; width?: number }) {
  return (
    <View style={[styles.page, width ? { width } : null]}>
      {tree.server ? (
        // 서버 나무: 나무 카드를 누르면 로드맵·나무 관리 (API-22·21)
        <Touchable
          accessibilityLabel={`${tree.name} 나무 로드맵`}
          onPress={() => go(`/my/roadmap?hobby=${encodeURIComponent(tree.hobby)}&userHobbyId=${tree.server!.userHobbyId}`)}
        >
          <TreeCard tree={tree} />
        </Touchable>
      ) : (
        <TreeCard tree={tree} />
      )}
      <View style={styles.bentoRow}>
        <CurrentActivityCard tree={tree} />
        <StageRecoCard tree={tree} />
      </View>
    </View>
  );
}

const CARD_SHADOW = shadow(COLORS.shadowForest, 14, 30, 0.25, 10);

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { width: HOBBY_PAGE_WIDTH, gap: 12 },
  treeCard: { height: 328, gap: 10, padding: 16, borderRadius: 34 },
  treeTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  treeName: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: 999,
    backgroundColor: COLORS.onDarkGlass,
  },
  treeArt: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  track: { flexDirection: 'row', gap: 4 },
  trackSeg: { flex: 1, height: 6, borderRadius: 3 },
  growth: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  growthIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: COLORS.onDarkTile,
  },
  miniTrack: { flexDirection: 'row', gap: 2, width: 26 },
  miniSeg: { flex: 1, height: 3, borderRadius: 2 },
  bentoRow: { flexDirection: 'row', gap: 10 },
  bento: {
    flex: 1,
    minHeight: 212,
    padding: 14,
    borderRadius: 26,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderDefault,
  },
  current: { gap: 7 },
  recoCard: { gap: 8 },
  rowGap4: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rowGap5: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rowGap6: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  progressTrack: { height: 6, borderRadius: 999, backgroundColor: COLORS.bgSunken, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: COLORS.brandPrimary },
  continue: { paddingVertical: 9, borderRadius: 999, backgroundColor: COLORS.bgForest, alignItems: 'center' },
  reco: { flex: 1, gap: 4, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 18 },
});
