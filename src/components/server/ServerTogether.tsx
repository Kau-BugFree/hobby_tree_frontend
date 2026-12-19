/**
 * T-01 서버판 · 함께 탭 (Figma v6 T-01 · T-01-1 · T-01-2 레이아웃)
 *   취미 칩(요리·악기·독서) → 내 활동 지역의 근처 업체 검색(/local-businesses) 맨 위 업체 카드
 *   (12/15 회의: 고정 목록이던 ‘근처 다른 활동’ 영역 삭제)
 *   내 예약(API-38 + 앱에서 예약·변경한 값, components/together/MyBookings) → 누르면 T-04에서 일정·인원 변경
 *   항목 → 클래스 상세(API-36)
 */
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '../../api/client';
import { getMe, listMyReservations, searchLocalBusinesses, selectLocalBusiness } from '../../api/endpoints';
import type { LocalBusiness, LocalHobbyCode, MyReservation } from '../../api/types';
import { CLASS_ART_BY_HOBBY } from '../../assets/classArt';
import { SUPPORTED_HOBBIES } from '../../data/hobbies';
import { useAppState } from '../../lib/appState';
import { go } from '../../lib/nav';
import { COLORS, SHADOWS } from '../../theme';
import { AppText } from '../AppText';
import { Chip } from '../Chip';
import { ChatbotFab } from '../ChatbotFab';
import type { HobbyKey } from '../Graphics';
import { IllustrationSlot } from '../Graphics';
import { IconSlot } from '../IconSlot';
import { TAB_BAR_HEIGHT } from '../TabBar';
import { PlantTreeButton, TabHeader } from '../TabHeader';
import { Tag } from '../Tag';
import { useToast } from '../Toast';
import { Touchable } from '../Touchable';
import { MyBookings } from '../together/MyBookings';

/** '2026-11-07T14:00:00+09:00' → '11/7(토) 14:00' */
export function formatWhen(iso?: string | null): string {
  if (!iso) return '일정 미정';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const day = '일월화수목금토'[d.getDay()];
  return `${d.getMonth() + 1}/${d.getDate()}(${day}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** 근처 업체(네이버 지역 검색) 대표 카드 — 누르면 업체를 체험으로 등록(select)하고 클래스 상세로 */
function BizCard({ biz, hobby, region, busy, onPress }: { biz: LocalBusiness; hobby: HobbyKey; region: string; busy: boolean; onPress: () => void }) {
  return (
    <Touchable accessibilityLabel={`${biz.name} 보기`} disabled={busy} onPress={onPress} style={[styles.featured, SHADOWS.card]}>
      <View style={styles.featuredImage}>
        <IllustrationSlot name={CLASS_ART_BY_HOBBY[hobby] ?? ''} width={180} height={108} />
        <View style={styles.imageTags}>
          <Tag label={`${region} 근처`} tone="solid" />
        </View>
      </View>
      <View style={styles.featuredBody}>
        <AppText variant="headline18Bold" color="textPrimary">
          {biz.name}
        </AppText>
        {biz.category ? (
          <AppText variant="caption12Bold" color="brandPrimary">
            {biz.category}
          </AppText>
        ) : null}
        <View style={styles.rowGap6}>
          <IconSlot name="pin" size={14} color="textMuted" />
          <AppText variant="caption12Medium" color="textMuted" style={styles.flex}>
            {biz.roadAddress || biz.address || '주소 정보 없음'}
          </AppText>
        </View>
        <View style={styles.priceRow}>
          <AppText variant="caption12Medium" color="textMuted">
            네이버 지역 검색 결과
          </AppText>
          {busy ? <ActivityIndicator color={COLORS.brandPrimary} /> : <Tag label={`${hobby} 활동으로 인정`} tone="water" />}
        </View>
      </View>
    </Touchable>
  );
}

const LOCAL_CODE: Record<string, LocalHobbyCode> = { 요리: 'COOKING', 악기: 'INSTRUMENT', 독서: 'READING' };
/** ‘서울특별시 양천구’ → ‘양천구’ (네이버 검색 키워드) */
const regionWord = (r?: string | null) => (r ?? '').trim().split(/\s+/).pop() ?? '';

export function ServerTogether() {
  const insets = useSafeAreaInsets();
  const { state } = useAppState();
  const toast = useToast();
  const [hobby, setHobby] = useState<HobbyKey>(SUPPORTED_HOBBIES[0]);
  const [reservations, setReservations] = useState<MyReservation[]>([]);
  /**
   * 12/15 회의: ‘근처 다른 활동’(고양시 고정 목록)은 없애고,
   * 대표 카드는 내 활동 지역 + 고른 취미로 근처 업체 찾기(위치 기반 API)를 불러 맨 위 업체를 보여 준다
   */
  const [region, setRegion] = useState<string>(regionWord(state.region));
  const [biz, setBiz] = useState<LocalBusiness | null | undefined>(undefined);
  const [bizError, setBizError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  useFocusEffect(
    useCallback(() => {
      getMe()
        .then((me) => {
          const w = regionWord(me.location?.name ?? me.location?.fullName);
          if (w) setRegion(w);
        })
        .catch(() => undefined);
      listMyReservations(undefined, null, 10)
        .then((r) => setReservations(r.items ?? []))
        .catch(() => undefined);
    }, []),
  );

  useEffect(() => {
    if (!region) {
      setBiz(null);
      return;
    }
    let alive = true;
    setBiz(undefined);
    setBizError(null);
    searchLocalBusinesses(region, LOCAL_CODE[hobby] ?? 'COOKING')
      .then((r) => alive && setBiz(r.items?.[0] ?? null))
      .catch((e) => {
        if (!alive) return;
        setBiz(null);
        setBizError(errorMessage(e));
      });
    return () => {
      alive = false;
    };
  }, [region, hobby]);

  const openBiz = async () => {
    if (!biz) return;
    setPicking(true);
    try {
      const res = await selectLocalBusiness({ hobby: LOCAL_CODE[hobby] ?? 'COOKING', name: biz.name, category: biz.category, address: biz.roadAddress || biz.address, mapX: biz.mapX, mapY: biz.mapY });
      go(`/together/class/${res.experienceId}`);
    } catch (e) {
      toast({ title: '업체를 준비하지 못했어요', sub: errorMessage(e), icon: 'info' });
    } finally {
      setPicking(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <TabHeader
        eyebrow="밖에서 함께하는 취미"
        title="함께"
        actions={
          <>
            <PlantTreeButton />
            <Touchable accessibilityLabel="채팅, 준비 중" onPress={() => go('/together/chat-soon')} style={styles.chatBtn}>
              <IconSlot name="chat" size={16} color="textBody" />
              <AppText variant="caption12Bold" color="textBody">
                채팅
              </AppText>
            </Touchable>
          </>
        }
      />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + TAB_BAR_HEIGHT + 60 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.filters} accessibilityRole="radiogroup">
          {SUPPORTED_HOBBIES.map((h) => (
            <Chip key={h} label={h} selected={hobby === h} onPress={() => setHobby(h)} />
          ))}
        </View>

        {biz === undefined ? <ActivityIndicator color={COLORS.brandPrimary} /> : null}
        {biz ? (
          <BizCard biz={biz} hobby={hobby} region={region} busy={picking} onPress={openBiz} />
        ) : biz === null ? (
          <View style={styles.empty}>
            <AppText variant="callout14Bold" color="textBody">
              {region ? `${region} 근처 ${hobby} 업체를 찾지 못했어요` : '활동 지역을 먼저 정해 주세요'}
            </AppText>
            <AppText variant="caption12Medium" color="textMuted">
              {bizError ?? (region ? '아래 ‘근처 업체 찾기’에서 다른 동네 이름으로 찾아보세요.' : 'MY > 프로필 관리에서 지역을 정할 수 있어요.')}
            </AppText>
          </View>
        ) : null}

        <Touchable accessibilityLabel="근처 업체 찾기" onPress={() => go('/together/nearby')} style={styles.findNearby}>
          <IconSlot name="pin" size={18} color="brandDeep" />
          <View style={styles.flex}>
            <AppText variant="callout14Bold" color="brandDeep">
              근처 업체 찾기
            </AppText>
            <AppText variant="caption12Medium" color="textMuted">
              동네 요리교실·악기학원·독서모임을 찾아 예약까지 이어가요
            </AppText>
          </View>
          <IconSlot name="chev" size={16} color="textMuted" />
        </Touchable>

        <MyBookings reservations={reservations} />
      </ScrollView>
      <ChatbotFab />
    </View>
  );
}

const styles = StyleSheet.create({
  findNearby: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: COLORS.bgGreenSoft },
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: COLORS.bgApp },
  content: { gap: 12, paddingHorizontal: 24 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tags: { flexDirection: 'row', gap: 6, marginBottom: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 20,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderDefault,
  },
  empty: { gap: 4, padding: 20, borderRadius: 24, backgroundColor: COLORS.bgSunken, alignItems: 'center' },
  featured: { borderRadius: 24, backgroundColor: COLORS.bgSurface, borderWidth: 1, borderColor: COLORS.borderDefault, overflow: 'hidden' },
  featuredImage: { height: 132, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bgKhaki },
  imageTags: { position: 'absolute', top: 14, left: 16, flexDirection: 'row', gap: 6 },
  featuredBody: { gap: 4, padding: 16 },
  priceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  rowGap6: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderDefault,
  },
});
