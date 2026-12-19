/**
 * MY · 저장한 활동 (API-33 · 저장 취소 API-32)
 * - 최근 저장 순 · 20개씩 · 더 보기
 * - 비공개로 바뀐 활동(isAvailable:false)은 열 수 없고 저장 취소만 가능
 */
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { errorMessage } from '../../api/client';
import { listSavedActivities, unsaveActivity } from '../../api/endpoints';
import { DIFFICULTY_LABEL, hobbyLabel } from '../../api/mappers';
import type { SavedActivity } from '../../api/types';
import { AppText, Button, IconSlot, Screen, TopBar, Touchable, useToast } from '../../components';
import { useForest } from '../../lib/forest';
import { go } from '../../lib/nav';
import { useSession } from '../../lib/session';
import { COLORS } from '../../theme';

export default function SavedActivitiesScreen() {
  const { signedIn } = useSession();
  const { trees } = useForest();
  const toast = useToast();
  const [items, setItems] = useState<SavedActivity[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [hasNext, setHasNext] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (after: string | null) => {
    try {
      const page = await listSavedActivities(undefined, after, 20);
      setItems((prev) => (after && prev ? [...prev, ...(page.items ?? [])] : (page.items ?? [])));
      setCursor(page.nextCursor ?? null);
      setHasNext(!!page.hasNext && !!page.nextCursor);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
      setItems((prev) => prev ?? []);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (signedIn) load(null);
    }, [signedIn, load]),
  );

  const remove = async (a: SavedActivity) => {
    try {
      await unsaveActivity(a.activityId);
      setItems((prev) => (prev ?? []).filter((x) => x.activityId !== a.activityId));
      toast({ title: '저장을 취소했어요', icon: 'bookmark' });
    } catch (e) {
      toast({ title: '저장을 취소하지 못했어요', sub: errorMessage(e), icon: 'info' });
    }
  };

  const open = (a: SavedActivity) => {
    const tree = trees.find((t) => t.server?.hobbyId === a.hobbyId);
    go(`/experience/detail?activityId=${a.activityId}${tree?.server ? `&userHobbyId=${tree.server.userHobbyId}` : ''}`);
  };

  return (
    <Screen header={<TopBar title="저장한 활동" />} contentStyle={styles.content}>
      {!signedIn ? (
        <AppText variant="callout14Regular" color="textMuted" align="center" style={styles.empty}>
          로그인하면 저장한 활동을 모아 볼 수 있어요
        </AppText>
      ) : items === null ? (
        <ActivityIndicator color={COLORS.brandPrimary} />
      ) : null}
      {error ? (
        <AppText variant="callout14Regular" color="textBody">
          {error}
        </AppText>
      ) : null}
      {signedIn && items && items.length === 0 && !error ? (
        <View style={styles.emptyBox}>
          <IconSlot name="bookmark" size={36} color="textMuted" />
          <AppText variant="headline18Bold" color="textPrimary" align="center">
            아직 저장한 활동이 없어요
          </AppText>
          <AppText variant="callout14Regular" color="textMuted" align="center">
            {'활동 세부 설명에서\n‘나중에 할래요 · 저장’을 눌러 보세요'}
          </AppText>
        </View>
      ) : null}
      {(items ?? []).map((a) => {
        const ok = a.isAvailable !== false;
        const meta = [hobbyLabel(a.hobbyName), a.stageNumber ? `${a.stageNumber}단계` : null, a.durationMinutes ? `${a.durationMinutes}분` : null, a.difficulty ? DIFFICULTY_LABEL[a.difficulty] : null]
          .filter(Boolean)
          .join(' · ');
        return (
          <View key={a.activityId} style={styles.row}>
            <Touchable accessibilityLabel={`${a.title} 열기`} disabled={!ok} onPress={() => open(a)} style={styles.flex}>
              <AppText variant="callout14Bold" color={ok ? 'textPrimary' : 'textMuted'} numberOfLines={2}>
                {a.title}
              </AppText>
              <AppText variant="caption12Medium" color="textMuted">
                {ok ? meta : '지금은 볼 수 없는 활동이에요'}
              </AppText>
            </Touchable>
            <Touchable small accessibilityLabel={`${a.title} 저장 취소`} onPress={() => remove(a)} style={styles.unsave}>
              <IconSlot name="bookmark" size={18} color="brandPrimary" />
            </Touchable>
          </View>
        );
      })}
      {hasNext ? <Button label="더 보기" variant="outline" onPress={() => load(cursor)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  content: { gap: 10, flexGrow: 1 },
  emptyBox: { flex: 1, minHeight: 360, alignItems: 'center', justifyContent: 'center', gap: 8 },
  empty: { paddingVertical: 24 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: COLORS.bgSurface, borderWidth: 1, borderColor: COLORS.borderDefault },
  unsave: { padding: 8 },
});
