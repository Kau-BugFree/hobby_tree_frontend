/**
 * T-04 예약하기 (11/28 회의: 실제 예약·결제 대신 프론트 흐름만)
 * - 날짜: 달력(월 이동) — 예약 가능한 날만 고를 수 있음
 * - 날짜: 오늘부터 90일 안의 날만 고를 수 있음 (지난 날은 흐리게)
 * - 시간: 오전 9시~오후 8시, 1시간 단위 (오늘은 이미 지난 시간 막음) / 인원: 1~10명 (± → 금액 갱신)
 * - ‘예약하기’ → 예약 완료 모달 (서버 예약 API는 부르지 않음)
 * - 저장: lib/bookings → 함께 탭 ‘내 예약’에 고른 날짜·시간·인원 그대로 보임
 *   ?bid= 앱에 저장한 예약 고치기 · ?rid=&date=&hour= 서버 예약(API-38) 고치기 (앱 안에서만 덮어씀)
 * 데이터: 체험 모드 = 클래스 목록(data/together) · 로그인 상태(?eid=) = API-36 (제목·가격만 사용)
 */
import { useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { getExperience } from '../../api/endpoints';
import type { ExperienceDetail } from '../../api/types';
import { AppText, Button, Divider, HobbyIcon, IconSlot, IconTile, Screen, SectionTitle, TopBar, Touchable } from '../../components';
import { ConfirmModal } from '../../components/ConfirmModal';
import { hobbyKeyOf, hobbyLabel } from '../../api/mappers';
import { classById, REFUND_RULES } from '../../data/together';
import { withComma } from '../../lib/appState';
import { newBookingKey, useBookings } from '../../lib/bookings';
import { logEvent } from '../../lib/eventLog';
import { reset } from '../../lib/nav';
import { COLORS } from '../../theme';

const MAX_PEOPLE = 10;
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const BOOK_DAYS = 90;
/** 09~20시 1시간 단위 */
const HOURS = Array.from({ length: 12 }, (_, i) => 9 + i);
const hourLabel = (h: number) => `${h < 12 ? '오전' : '오후'} ${h > 12 ? h - 12 : h}:00`;

/** 시간 고르기 — 3칸 격자 */
function TimeGrid({ value, minHour, onChange }: { value: number | null; minHour: number; onChange: (h: number) => void }) {
  return (
    <View style={styles.timeGrid}>
      {HOURS.map((h) => {
        const off = h < minHour;
        const on = h === value;
        return (
          <Touchable
            key={h}
            small
            accessibilityRole="radio"
            accessibilityState={{ checked: on, disabled: off }}
            accessibilityLabel={`${hourLabel(h)}${off ? ', 지난 시간' : ''}`}
            disabled={off}
            onPress={() => onChange(h)}
            style={[styles.time, on ? styles.timeOn : styles.timeOff, off && styles.timePast]}
          >
            <AppText variant={on ? 'callout14Bold' : 'callout14Regular'} color={on ? 'brandDeep' : 'textBody'} align="center">
              {hourLabel(h)}
            </AppText>
          </Touchable>
        );
      })}
    </View>
  );
}

/** 달력 — 예약 가능한 날(available)만 누를 수 있다 */
function Calendar({ available, value, onChange }: { available: Set<string>; value: string | null; onChange: (d: string) => void }) {
  const first = useMemo(() => {
    const start = value ? new Date(`${value}T00:00:00`) : new Date();
    return new Date(start.getFullYear(), start.getMonth(), 1);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [month, setMonth] = useState(first);
  const cells = useMemo(() => {
    const out: (Date | null)[] = Array(month.getDay()).fill(null);
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    for (let i = 1; i <= days; i++) out.push(new Date(month.getFullYear(), month.getMonth(), i));
    while (out.length % 7) out.push(null);
    return out;
  }, [month]);
  const move = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1));
  return (
    <View style={styles.cal}>
      <View style={styles.calHead}>
        <Touchable small accessibilityLabel="이전 달" onPress={() => move(-1)} style={styles.calNav}>
          <IconSlot name="back" size={18} color="textBody" />
        </Touchable>
        <AppText variant="body16Bold" color="textPrimary">{`${month.getFullYear()}년 ${month.getMonth() + 1}월`}</AppText>
        <Touchable small accessibilityLabel="다음 달" onPress={() => move(1)} style={styles.calNav}>
          <IconSlot name="chev" size={18} color="textBody" />
        </Touchable>
      </View>
      <View style={styles.calRow}>
        {WEEK.map((w, i) => (
          <AppText key={w} variant="micro11Bold" color={i === 0 ? 'accentDanger' : 'textMuted'} align="center" style={styles.calCell}>
            {w}
          </AppText>
        ))}
      </View>
      {Array.from({ length: cells.length / 7 }, (_, r) => (
        <View key={r} style={styles.calRow}>
          {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={styles.calCell} />;
            const key = ymd(d);
            const ok = available.has(key);
            const on = key === value;
            return (
              <Touchable
                key={key}
                small
                accessibilityRole="radio"
                accessibilityState={{ checked: on, disabled: !ok }}
                accessibilityLabel={`${d.getMonth() + 1}월 ${d.getDate()}일${ok ? '' : ', 예약 불가'}`}
                disabled={!ok}
                onPress={() => onChange(key)}
                style={[styles.calCell, styles.day, on && styles.dayOn]}
              >
                <AppText variant="callout14Bold" color={on ? 'textOnDark' : ok ? 'textPrimary' : 'borderStrong'} align="center">
                  {String(d.getDate())}
                </AppText>
              </Touchable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function PeopleStepper({ count, price, onChange }: { count: number; price: number; onChange: (n: number) => void }) {
  return (
    <View style={styles.stepper}>
      <View style={styles.stepperRow}>
        <View>
          <AppText variant="body16Bold" color="textPrimary">
            인원
          </AppText>
          <AppText variant="caption12Medium" color="textMuted">
            {`1인 ${withComma(price)}원 · 1~${MAX_PEOPLE}명`}
          </AppText>
        </View>
        <View style={styles.stepperCtrl}>
          <Touchable accessibilityLabel="인원 줄이기" disabled={count <= 1} onPress={() => onChange(count - 1)} style={[styles.minus, count <= 1 && styles.disabled]}>
            <IconSlot name="minus" size={18} color={count <= 1 ? 'borderStrong' : 'textPrimary'} />
          </Touchable>
          <AppText variant="headline18Bold" color="textPrimary" align="center" style={styles.count}>
            {`${count}명`}
          </AppText>
          <Touchable accessibilityLabel="인원 늘리기" disabled={count >= MAX_PEOPLE} onPress={() => onChange(count + 1)} style={[styles.plus, count >= MAX_PEOPLE && styles.plusOff]}>
            <IconSlot name="plus" size={18} color={count >= MAX_PEOPLE ? 'textMuted' : 'textOnDark'} />
          </Touchable>
        </View>
      </View>
      <Divider />
      <View style={styles.stepperRow}>
        <AppText variant="callout14Regular" color="textBody">
          금액
        </AppText>
        <AppText variant="headline18Bold" color="brandDeep">
          {`${withComma(price * count)}원`}
        </AppText>
      </View>
    </View>
  );
}

interface BookModel {
  title: string;
  meta: string;
  hobby: ReturnType<typeof hobbyKeyOf>;
  price: number;
}

export default function BookScreen() {
  const params = useLocalSearchParams<{ id?: string; eid?: string; bid?: string; rid?: string; date?: string; hour?: string; people?: string }>();
  const { get, byReservation, save } = useBookings();
  const paramRid = params.rid ? Number(params.rid) : undefined;
  /** 고치는 중인 예약 (앱 저장분 또는 서버 예약을 덮어쓴 값) */
  const editing = get(params.bid) ?? (paramRid ? byReservation(paramRid) : undefined);
  const rid = paramRid ?? editing?.rid;
  const id = params.id ?? editing?.id;
  const eid = params.eid ?? (editing?.eid != null ? String(editing.eid) : undefined);
  const isEdit = !!editing || !!rid;
  const [server, setServer] = useState<ExperienceDetail | null>(null);
  const [loading, setLoading] = useState(!!eid);

  useEffect(() => {
    if (!eid) return;
    getExperience(Number(eid))
      .then(setServer)
      .catch(() => setServer(null))
      .finally(() => setLoading(false));
  }, [eid]);

  const model: BookModel = useMemo(() => {
    if (eid && server) {
      return {
        title: server.title,
        meta: [server.provider?.name, server.region?.name].filter(Boolean).join(' · '),
        hobby: hobbyKeyOf(server.hobbyName),
        price: server.price ?? 0,
      };
    }
    const c = classById(id);
    return { title: c.title, meta: `${c.host} · ${c.area.split(' · ')[0]} · ${c.duration}`, hobby: c.hobby, price: c.price };
  }, [eid, server, id]);

  // 오늘부터 90일 — 지난 날은 고를 수 없다
  const today = new Date();
  const todayKey = ymd(today);
  const dates = useMemo(() => {
    const set = new Set<string>();
    const t = new Date();
    for (let i = 0; i < BOOK_DAYS; i++) set.add(ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() + i)));
    // 오늘 예약 가능한 시간이 없으면(20시 이후) 오늘은 뺀다
    if (t.getHours() >= HOURS[HOURS.length - 1]) set.delete(ymd(t));
    return set;
  }, []);
  const [date, setDate] = useState<string | null>(() => editing?.date ?? params.date ?? [...dates].sort()[0] ?? null);
  const [hour, setHour] = useState<number | null>(() => {
    const h = editing?.hour ?? (params.hour ? Number(params.hour) : NaN);
    return HOURS.includes(h) ? h : null;
  });
  const [people, setPeople] = useState(() => Math.max(1, Math.min(MAX_PEOPLE, editing?.people ?? (Number(params.people) || 1))));
  const [done, setDone] = useState(false);

  // 오늘이면 지금 이후 시간부터
  const minHour = date === todayKey ? today.getHours() + 1 : 0;
  useEffect(() => {
    if (hour != null && hour < minHour) setHour(null);
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  const time = hour != null ? hourLabel(hour) : null;

  const dateLabel = date ? (() => {
    const d = new Date(`${date}T00:00:00`);
    return `${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEK[d.getDay()]})`;
  })() : '';

  const onBook = () => {
    if (!date || hour == null) return;
    save({
      key: editing?.key ?? (rid ? `res-${rid}` : newBookingKey()),
      title: model.title,
      meta: model.meta,
      hobby: model.hobby,
      price: model.price,
      date,
      hour,
      people,
      id: eid ? undefined : id,
      eid: eid ? Number(eid) : undefined,
      rid,
    });
    // 12/1 회의: 알림 탭에 예약 완료·변경 내역을 남긴다
    logEvent({
      type: isEdit ? 'BOOKING_CHANGED' : 'BOOKED',
      title: `${model.title} · 예약 ${isEdit ? '변경' : '완료'}`,
      sub: `${dateLabel} ${hourLabel(hour)} · ${people}명`,
      href: '/together',
    });
    setDone(true);
  };

  if (loading) {
    return (
      <Screen header={<TopBar title="예약하기" />}>
        <View style={styles.center}>
          <ActivityIndicator color={COLORS.brandPrimary} />
        </View>
      </Screen>
    );
  }

  return (
    <>
      <Screen
        header={<TopBar title={isEdit ? '예약 변경' : '예약하기'} />}
        footer={<Button label={`${withComma(model.price * people)}원 · ${isEdit ? '이대로 변경하기' : '예약하기'}`} disabled={!date || !time} onPress={onBook} />}
        contentStyle={styles.content}
      >
        <View style={styles.summary}>
          <IconTile size={52} radius={16} bg="bgKhaki">
            <HobbyIcon hobby={model.hobby} size={26} />
          </IconTile>
          <View style={styles.flex}>
            <AppText variant="body16Bold" color="textPrimary">
              {model.title}
            </AppText>
            <AppText variant="caption12Medium" color="textMuted">
              {`${model.meta} · 1인 ${withComma(model.price)}원`}
            </AppText>
          </View>
        </View>

        <SectionTitle title="날짜" right="오늘부터 90일" />
        <Calendar available={dates} value={date} onChange={setDate} />

        <SectionTitle title="시간" right={dateLabel || '1시간 단위'} />
        <TimeGrid value={hour} minHour={minHour} onChange={setHour} />

        <PeopleStepper count={people} price={model.price} onChange={setPeople} />

        <SectionTitle title="취소·환불 안내" />
        <View style={styles.refund}>
          {REFUND_RULES.map((r) => (
            <AppText key={r} variant="callout14Regular" color="textBody">
              {`· ${r}`}
            </AppText>
          ))}
        </View>
      </Screen>
      <ConfirmModal
        visible={done}
        icon="check"
        title={isEdit ? '예약을 변경했어요' : '예약이 완료됐어요'}
        message={`${model.title}\n${dateLabel} ${time ?? ''} · ${people}명 · ${withComma(model.price * people)}원`}
        highlight={hobbyLabel(model.hobby) ? `${hobbyLabel(model.hobby)} 나무와 연결돼요` : undefined}
        confirmLabel="확인"
        onConfirm={() => {
          setDone(false);
          reset('/together');
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 60 },
  content: { gap: 16 },
  summary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 20,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderDefault,
  },
  cal: { gap: 4, padding: 12, borderRadius: 20, backgroundColor: COLORS.bgSurface, borderWidth: 1, borderColor: COLORS.borderDefault },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 6 },
  calNav: { padding: 6 },
  calRow: { flexDirection: 'row' },
  calCell: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 40 },
  day: { borderRadius: 999 },
  dayOn: { backgroundColor: COLORS.brandPrimary },
  timeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  time: { width: '31.5%', height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  timeOff: { backgroundColor: COLORS.bgSurface, borderWidth: 1, borderColor: COLORS.borderDefault },
  timeOn: { backgroundColor: COLORS.bgGreenSoft, borderWidth: 1.5, borderColor: COLORS.brandPrimary },
  timePast: { opacity: 0.4 },
  stepper: {
    gap: 12,
    padding: 16,
    borderRadius: 20,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderDefault,
  },
  stepperRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepperCtrl: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  minus: {
    width: 36,
    height: 36,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1.5,
    borderColor: COLORS.borderStrong,
  },
  plus: { width: 36, height: 36, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.brandPrimary },
  plusOff: { backgroundColor: COLORS.bgSunken },
  disabled: { opacity: 0.6 },
  count: { minWidth: 36 },
  refund: { gap: 6, padding: 14, borderRadius: 16, backgroundColor: COLORS.bgSunken },
});
