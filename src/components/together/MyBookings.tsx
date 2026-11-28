/**
 * 함께 탭 · 내 예약
 * - 앱에서 예약한 것(lib/bookings): 고른 날짜·시간·인원 그대로 → 누르면 T-04 예약 변경
 * - 서버 예약(API-38): 앱에서 바꾼 값이 있으면 그 값으로 보여 줌 → 누르면 T-04에서 일정·인원 변경
 */
import React from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import type { MyReservation, ReservationStatus } from '../../api/types';
import { Booking, bookingWhen, useBookings } from '../../lib/bookings';
import { withComma } from '../../lib/appState';
import { go } from '../../lib/nav';
import { COLORS } from '../../theme';
import { AppText } from '../AppText';
import { SectionTitle } from '../Blocks';
import { IconTile } from '../Graphics';
import { IconSlot } from '../IconSlot';
import { Touchable } from '../Touchable';

const RES_LABEL: Record<ReservationStatus, string> = {
  REDIRECTED: '예약 페이지로 이동함',
  PENDING_VERIFICATION: '예약 확인 중',
  CONFIRMED: '예약 확정',
  CANCELLED: '취소됨',
  COMPLETED: '참여 완료',
};

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function Row({ title, sub, onPress, onExternal }: { title: string; sub: string; onPress: () => void; onExternal?: () => void }) {
  return (
    <Touchable accessibilityLabel={`${title}, 일정·인원 바꾸기`} onPress={onPress} style={styles.row}>
      <IconTile size={40} radius={14}>
        <IconSlot name="calendar" size={20} color="brandDeep" />
      </IconTile>
      <View style={styles.flex}>
        <AppText variant="callout14Bold" color="textPrimary">
          {title}
        </AppText>
        <AppText variant="caption12Medium" color="textMuted">
          {sub}
        </AppText>
      </View>
      {onExternal ? (
        <Touchable small accessibilityLabel="예약 페이지 열기" onPress={onExternal}>
          <IconSlot name="external" size={18} color="textMuted" />
        </Touchable>
      ) : (
        <IconSlot name="chev" size={18} color="textMuted" />
      )}
    </Touchable>
  );
}

const subOf = (b: Booking, status?: string) =>
  [bookingWhen(b), `${b.people}명`, `${withComma(b.price * b.people)}원`, status].filter(Boolean).join(' · ');

export function MyBookings({ reservations = [] }: { reservations?: MyReservation[] }) {
  const { bookings, byReservation } = useBookings();
  const local = bookings.filter((b) => b.rid == null);
  const total = local.length + reservations.length;
  if (!total) return null;

  return (
    <>
      <SectionTitle title="내 예약" right={`${total}건`} />
      {local.map((b) => (
        <Row key={b.key} title={b.title} sub={subOf(b, '예약 완료')} onPress={() => go(`/together/book?bid=${encodeURIComponent(b.key)}`)} />
      ))}
      {reservations.map((r) => {
        const o = byReservation(r.reservationId);
        const status = RES_LABEL[r.status] ?? r.status;
        const d = r.startsAt ? new Date(r.startsAt) : null;
        const ok = d && !Number.isNaN(d.getTime());
        const q = o
          ? `bid=${encodeURIComponent(o.key)}`
          : `rid=${r.reservationId}&eid=${r.experienceId}${ok ? `&date=${ymd(d!)}&hour=${d!.getHours()}` : ''}`;
        const sub = o
          ? subOf(o, status)
          : `${ok ? bookingWhen({ date: ymd(d!), hour: d!.getHours() }) : '일정 미정'} · ${status}${r.attended ? ' · 참여 확인됨' : ''}`;
        return (
          <Row
            key={`r${r.reservationId}`}
            title={o?.title ?? r.title ?? '클래스'}
            sub={sub}
            onPress={() => go(`/together/book?${q}`)}
            onExternal={r.bookingUrl && /^https?:\/\//.test(r.bookingUrl) ? () => Linking.openURL(r.bookingUrl!).catch(() => undefined) : undefined}
          />
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
});
