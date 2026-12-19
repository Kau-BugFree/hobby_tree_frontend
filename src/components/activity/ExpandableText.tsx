/**
 * 활동 설명 글 — 12/14 피드백: 글이 흐려 잘 안 읽히고 길다
 * → 본문색(textPrimary)으로 진하게, 4줄까지만 보여 주고 '더보기'로 펼친다
 */
import React, { useState } from 'react';
import { StyleSheet, TextLayoutEvent, View } from 'react-native';

import { AppText } from '../AppText';
import { Touchable } from '../Touchable';

export function ExpandableText({ text, lines = 4 }: { text: string; lines?: number }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const onLayout = (e: TextLayoutEvent) => {
    if (!long && e.nativeEvent.lines.length > lines) setLong(true);
  };
  return (
    <View style={styles.box}>
      {/* 전체 줄 수를 재는 보이지 않는 사본 */}
      {!long ? (
        <AppText variant="callout14Regular" color="textPrimary" onTextLayout={onLayout} style={styles.measure}>
          {text}
        </AppText>
      ) : null}
      <AppText variant="callout14Regular" color="textPrimary" numberOfLines={open ? undefined : lines}>
        {text}
      </AppText>
      {long ? (
        <Touchable small accessibilityLabel={open ? '설명 접기' : '설명 더보기'} onPress={() => setOpen((v) => !v)}>
          <AppText variant="caption12Bold" color="brandPrimary">
            {open ? '접기' : '더보기'}
          </AppText>
        </Touchable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 4 },
  measure: { position: 'absolute', opacity: 0, left: 0, right: 0 },
});
