/**
 * O-06-1 추가 확인 · ‘직접 입력’ 칸 (12/10)
 * - 요리 B03 ‘제외할 재료 입력’을 고르면 바로 아래에 글 입력칸을 연다
 * - 적은 글은 hobbyChecks['요리:B03:text'] 에 둔다 (B01~B03 답과 같이 기기 안에만 저장)
 */
import React from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { AppText } from '../AppText';
import { useAppState } from '../../lib/appState';
import { COLORS, TYPO } from '../../theme';

/** 이 선택지를 고르면 입력칸을 연다 → 입력칸 안내 문구 */
const TEXT_OPTIONS: Record<string, string> = {
  '제외할 재료 입력': '예: 땅콩, 우유, 고수',
};
const MAX = 100;

export function HobbyCheckText({ checkKey }: { checkKey: string }) {
  const { state, update } = useAppState();
  const picked = state.hobbyChecks[checkKey];
  const placeholder = picked ? TEXT_OPTIONS[picked] : undefined;
  if (!placeholder) return null;

  const textKey = `${checkKey}:text`;
  const value = state.hobbyChecks[textKey] ?? '';
  const empty = !value.trim();
  return (
    <View style={styles.box}>
      <TextInput
        value={value}
        onChangeText={(t) => update({ hobbyChecks: { ...state.hobbyChecks, [textKey]: t.slice(0, MAX) } })}
        maxLength={MAX}
        placeholder={placeholder}
        placeholderTextColor={COLORS.textMuted}
        accessibilityLabel={picked}
        autoFocus
        style={[TYPO.callout14Regular, styles.field]}
      />
      <AppText variant="caption12Medium" color={empty ? 'accentDanger' : 'textMuted'}>
        {empty ? '제외할 재료를 적어 주세요 · 여러 개면 쉼표로 나눠요' : `${value.trim().length} / ${MAX}`}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 6 },
  field: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1.5,
    borderColor: COLORS.brandPrimary,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
});
