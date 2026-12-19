/**
 * E-03 서버판 · 활동 상세
 *   API-25 활동 상세(준비물·단계·주의) · API-31/32 저장·저장 취소 · API-49 제휴 콘텐츠(광고·제휴 표시) · API-48 신고(더보기 → 신고)
 *   ‘이 활동 시작하기’ → 나무가 있으면 활동 진행 화면(API-26 시작은 진행 화면에서)
 *   나무가 없으면 이 취미로 나무 심기 안내
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';

import { ActivityDetailView } from '../activity/ActivityDetailView';

import { ApiError, errorMessage } from '../../api/client';
import { getActivity, getItemRecommendations, getSponsoredContent, saveActivity, unsaveActivity } from '../../api/endpoints';
import { COOKING_CATEGORY_ID, getHobbyCategoryId } from '../../lib/hobbyCategory';
import { cleanActivityText, DIFFICULTY_LABEL, PLACE_LABEL, stepLine } from '../../api/mappers';
import type { ActivityDetail, ItemRecResponse, SponsoredContent } from '../../api/types';
import { useAppState } from '../../lib/appState';
import { formatWon } from '../../lib/appState';
import { useForest } from '../../lib/forest';
import { go } from '../../lib/nav';
import { COLORS } from '../../theme';
import { AppText } from '../AppText';
import { Card, InfoNote } from '../Blocks';
import { Button } from '../Button';
import { IconSlot } from '../IconSlot';
import { Screen } from '../Screen';
import { Tag } from '../Tag';
import { useToast } from '../Toast';
import { TopBar } from '../TopBar';
import { Touchable } from '../Touchable';

/** ‘1만 원까지’ → 10000 · ‘직접 금액 입력’ → 입력값 (없으면 비교하지 않음) */
/** 상품 가격 — 숫자 가격이 있으면 ‘12,900원’, 없으면 표시 가격에 ‘원’이 빠져 있을 때만 붙인다 */
const priceText = (krw?: number | null, display?: string | null): string | undefined => {
  if (krw != null) return formatWon(krw);
  const d = (display ?? '').trim();
  if (!d) return undefined;
  return /원\s*$/.test(d) || !/\d/.test(d) ? d : `${d}원`;
};

const budgetOf = (answer: unknown, custom: number) => {
  if (answer === '직접 금액 입력') return custom > 0 ? custom : null;
  const m = String(answer ?? '').match(/(\d+)만/);
  return m ? Number(m[1]) * 10000 : answer === '0원' ? 0 : null;
};

/** 서버가 준 외부 링크만 연다 (http/https) */
const openExternal = (url?: string) => {
  if (url && /^https?:\/\//.test(url)) Linking.openURL(url).catch(() => undefined);
};

/** 서버 글자 값 정리 — null·undefined·'null' 글자·공백만 있는 값은 빈 값으로 */

export function ServerActivity({ activityId, userHobbyId }: { activityId: number; userHobbyId?: number }) {
  const toast = useToast();
  const { trees } = useForest();
  const [a, setA] = useState<ActivityDetail | null>(null);
  const [ads, setAds] = useState<SponsoredContent[]>([]);
  /** API-51 준비물 상품 추천 (AI 연동이 꺼져 있으면 ITEMREC503_1 → 조용히 숨김) */
  const [items, setItems] = useState<ItemRecResponse | null>(null);
  /** 12/15: 요리 활동인데 준비물 추천이 안 보일 때 이유를 화면에 남긴다 (조용히 숨기면 원인을 알 수 없었다) */
  const [itemsNote, setItemsNote] = useState<string | null>(null);
  const { state } = useAppState();
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [detail, sponsored] = await Promise.all([getActivity(activityId), getSponsoredContent(activityId).catch(() => null)]);
      setA(detail);
      setAds([...(sponsored?.items ?? [])].sort((x, y) => (x.sortOrder ?? 0) - (y.sortOrder ?? 0)));
      // 준비물별 상품 1개씩 · 예산은 첫 활동 예산(Q04)과 비교만 (가격 필터 아님)
      const budget = budgetOf(state.answers.q04, state.customAmount.q04);
      const mats = (detail.materials ?? []).filter((m) => m.materialId).slice(0, 20);
      // 준비물 상품 추천은 요리(categoryId 1) 활동만 — 악기·독서는 호출하지 않고 영역을 숨긴다
      const categoryId = await getHobbyCategoryId(detail.hobbyId);
      // 카테고리 ID를 못 받았으면 내 나무의 취미 이름으로 한 번 더 확인
      const byName = trees.find((t) => t.server?.hobbyId === detail.hobbyId)?.hobby === '요리';
      const cooking = categoryId === COOKING_CATEGORY_ID || (categoryId == null && byName);
      const failNote = (e: unknown) =>
        setItemsNote(
          e instanceof ApiError && e.code === 'ITEMREC503_1'
            ? '준비물 상품 추천이 잠시 쉬고 있어요 (ITEMREC503_1)'
            : `준비물 상품 추천을 불러오지 못했어요${e instanceof ApiError ? ` (${e.code})` : ''}`,
        );
      const onItems = (r: ItemRecResponse) => {
        setItems(r);
        const n = (r.materialResults ?? []).reduce((k, m) => k + (m.products?.length ?? 0), 0);
        setItemsNote(n ? null : r.status === 'NO_MATERIALS' ? '이 활동은 추천할 준비물이 없어요' : '준비물에 맞는 상품을 찾지 못했어요');
      };
      setItemsNote(null);
      if (!cooking) setItems(null);
      else if (detail.contentVersion == null || !mats.length) {
        setItems(null);
        setItemsNote(mats.length ? '활동 버전 정보가 없어 준비물 추천을 부르지 못했어요' : '이 활동은 준비물 정보(materialId)가 없어 상품 추천을 할 수 없어요');
      } else {
        getItemRecommendations(activityId, {
          activityContentVersion: detail.contentVersion,
          materialSelections: mats.map((m) => ({ materialId: m.materialId!, ...(budget ? { budgetKrw: budget } : {}) })),
          maxProductsPerMaterial: 1,
        })
          .then(onItems)
          .catch(async (e) => {
            // 활동 내용이 바뀜(ITEMREC409_1) → API-25를 다시 읽어 새 contentVersion으로 한 번만 다시
            if (!(e instanceof ApiError) || e.code !== 'ITEMREC409_1') {
              setItems(null);
              return failNote(e);
            }
            const fresh = await getActivity(activityId).catch(() => null);
            if (!fresh?.contentVersion) {
              setItems(null);
              return failNote(e);
            }
            setA(fresh);
            const freshMats = (fresh.materials ?? []).filter((m) => m.materialId).slice(0, 20);
            getItemRecommendations(activityId, {
              activityContentVersion: fresh.contentVersion,
              materialSelections: freshMats.map((m) => ({ materialId: m.materialId!, ...(budget ? { budgetKrw: budget } : {}) })),
              maxProductsPerMaterial: 1,
            })
              .then(onItems)
              .catch((e2) => {
                setItems(null);
                failNote(e2);
              });
          });
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activityId]);

  useEffect(() => {
    load();
  }, [load]);

  // 이 활동의 취미 나무 (파라미터 우선, 없으면 내 나무 중 같은 취미)
  const tree = trees.find((t) => (userHobbyId ? t.server?.userHobbyId === userHobbyId : a?.hobbyId && t.server?.hobbyId === a.hobbyId));

  const toggleSave = async () => {
    if (!a) return;
    setSaving(true);
    try {
      const res = a.isSaved ? await unsaveActivity(a.activityId) : await saveActivity(a.activityId);
      setA({ ...a, isSaved: res.isSaved });
      toast({ title: res.isSaved ? '활동을 저장했어요' : '저장을 취소했어요', icon: 'bookmark' });
    } catch (e) {
      toast({ title: '저장하지 못했어요', sub: errorMessage(e), icon: 'info' });
    } finally {
      setSaving(false);
    }
  };

  const onStart = () => {
    if (!a) return;
    if (!tree?.server) {
      if (a.hobbyId) go(`/home/plant?pick=${a.hobbyId}`);
      return;
    }
    if (tree.server.treeStatus !== 'ACTIVE') {
      toast({ title: '쉬는 나무예요', sub: '나무를 다시 키우기로 바꾸면 활동을 시작할 수 있어요', icon: 'info' });
      return;
    }
    go(`/home/activity/${encodeURIComponent(tree.hobby)}?userHobbyId=${tree.server.userHobbyId}&activityId=${a.activityId}`);
  };

  const moreHref = a
    ? `/overlay/more?title=${encodeURIComponent(a.title)}&path=${encodeURIComponent(`/activity/${a.activityId}`)}&targetType=ACTIVITY&targetId=${a.activityId}`
    : '/overlay/more';

  if (error || !a) {
    return (
      <Screen header={<TopBar title="활동 세부 설명" />}>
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

  const steps = [...(a.steps ?? [])].sort((x, y) => x.stepNumber - y.stepNumber);
  const stageName = tree?.server?.roadmap?.stages?.find((st) => st.stageId === a.stageId)?.name;

  return (
    <ActivityDetailView
      m={{
        title: a.title,
        group: a.difficulty ? DIFFICULTY_LABEL[a.difficulty] : a.stageNumber ? `${a.stageNumber}단계` : '활동',
        minutes: a.durationMinutes,
        goal: cleanActivityText(a.description),
        hobbyLine: [tree?.name, a.stageNumber ? `${a.stageNumber}단계${stageName ? ` ${stageName}` : ''}` : null, a.indoorOutdoor ? PLACE_LABEL[a.indoorOutdoor] : null, a.estimatedCost != null ? (a.estimatedCost ? formatWon(a.estimatedCost) : '0원') : null]
          .filter(Boolean)
          .join(' · '),
        materials: (a.materials ?? []).map((m) => `${m.name}${m.quantity ? ` · ${m.quantity}` : ''}${m.isRequired === false ? ' (선택)' : ''}`),
        // 서버 활동 데이터에 제목이 비어 있는 단계가 있어 'null — 설명'으로 보이던 문제 → 빈 값·'null' 글자는 빼고 이어 붙인다
        steps: steps.map((st) => stepLine(st.title, st.description)).filter(Boolean),
        cautions: a.cautions,
        itemsNote: itemsNote ?? undefined,
        adsNote: items?.affiliateDisclosure ? [items.affiliateDisclosure, ...(items.notices ?? [])].join(' ') : undefined,
        ads: [
          ...(items?.materialResults ?? []).flatMap((r) =>
            r.products.slice(0, 1).map((p) => ({
              id: `item-${p.offerRef}`,
              kind: 'product' as const,
              title: p.title,
              seller: `${r.material.name} · ${p.merchantName ?? '제휴 판매처'}`,
              fit: p.budgetComparison?.message ?? undefined,
              price: priceText(p.priceKrw, p.displayPrice),
              // 예산 비교: 예산보다 비싸면 빨강, 예산 안이면 초록 (가격 미상·예산 미설정은 기본색)
              budget: p.budgetComparison?.status === 'OVER_BUDGET' ? ('over' as const) : p.budgetComparison?.status === 'WITHIN_BUDGET' ? ('within' as const) : undefined,
              // 상품 이미지 (여러 쇼핑몰 https 주소 · 실패하면 기본 아이콘)
              imageUrl: p.imageUrl ?? undefined,
              label: '제휴',
              onPress: () => go(`/overlay/external?title=${encodeURIComponent(p.merchantName ?? '판매처')}&url=${encodeURIComponent(p.purchaseUrl)}`),
            })),
          ),
          ...ads.map((ad) => ({
          id: String(ad.sponsoredContentId),
          kind: (ad.contentType === 'PLACE' || ad.contentType === 'CLASS' ? 'place' : 'product') as 'place' | 'product',
          title: ad.title,
          seller: ad.sponsorName ?? '',
          fit: ad.description,
          label: ad.disclosureLabel ?? '광고·제휴',
          onPress: () => openExternal(ad.externalUrl),
          })),
        ],
        startLabel: tree?.server ? '이 활동 시작하기' : '이 취미로 나무 심고 시작하기',
        onStart,
        onMore: () => go(moreHref),
        saved: !!a.isSaved,
        saving,
        onToggleSave: toggleSave,
      }}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 60 },
  content: { gap: 14 },
  hero: { gap: 8, padding: 20, borderRadius: 30, backgroundColor: COLORS.bgKhaki },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  bullet: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  step: { flexDirection: 'row', gap: 10 },
  num: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bgForest },
  rowGap6: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ads: { gap: 8 },
  ad: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 18,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderDefault,
  },
});
