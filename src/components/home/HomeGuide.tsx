/**
 * 홈 첫 방문 안내 (12/14 파일럿 피드백: 홈에서 뭘 해야 할지, 오른쪽 아래 버튼이 하비코치인지 모르겠다)
 * - '알겠어요'를 누르면 기억하고, 로그아웃하고 다시 들어오면 또 보여 준다 (lib/homeGuide)
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { isHomeGuideSeen, markHomeGuideSeen, onOpenHomeGuide } from '../../lib/homeGuide';
import { COLORS } from '../../theme';
import { AppText } from '../AppText';
import { IconSlot } from '../IconSlot';
import { Touchable } from '../Touchable';

const STEPS: { icon: 'leaf' | 'check' | 'coach'; title: string; sub: string }[] = [
  { icon: 'leaf', title: '나무 카드를 누르면 로드맵', sub: '단계별로 어떤 활동이 있는지 볼 수 있어요' },
  { icon: 'check', title: '활동 고르기로 시작해요', sub: '활동을 하고 기록하면 나무가 자라요' },
  { icon: 'coach', title: '오른쪽 아래 버튼은 하비코치', sub: '무엇을 할지 막막할 때 AI 코치에게 물어보세요' },
];

export function HomeGuide() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let alive = true;
    isHomeGuideSeen().then((seen) => alive && setShow(!seen));
    const off = onOpenHomeGuide(() => setShow(true));
    return () => {
      alive = false;
      off();
    };
  }, []);
  if (!show) return null;
  const close = () => {
    setShow(false);
    markHomeGuideSeen();
  };
  return (
    <View style={styles.card}>
      <AppText variant="body16Bold" color="brandDeep">
        하비트리는 이렇게 써요
      </AppText>
      {STEPS.map((s) => (
        <View key={s.title} style={styles.row}>
          <View style={styles.icon}>
            <IconSlot name={s.icon} size={16} color="brandPrimary" />
          </View>
          <View style={styles.flex}>
            <AppText variant="callout14Bold" color="textPrimary">
              {s.title}
            </AppText>
            <AppText variant="caption12Medium" color="textBody">
              {s.sub}
            </AppText>
          </View>
        </View>
      ))}
      <Touchable accessibilityLabel="안내 닫기" onPress={close} style={styles.btn}>
        <AppText variant="callout14Bold" color="textOnDark">
          알겠어요
        </AppText>
      </Touchable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, gap: 2 },
  card: {
    marginHorizontal: 24,
    marginBottom: 12,
    padding: 16,
    gap: 12,
    borderRadius: 22,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderDefault,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.bgGreenSoft },
  btn: { alignSelf: 'stretch', alignItems: 'center', paddingVertical: 12, borderRadius: 999, backgroundColor: COLORS.brandDeep },
});
