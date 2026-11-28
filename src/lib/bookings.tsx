/**
 * 내 예약 (앱 안 저장) — 11/28 회의: 실제 예약 처리 대신 프론트 흐름만 구성
 * - T-04에서 고른 날짜·시간·인원을 그대로 저장 → 함께 탭 ‘내 예약’에 보인다
 * - 서버 예약(API-38) 행을 눌러 일정·인원을 바꾸면 reservationId로 덮어쓴 값을 저장해 그 값으로 보여 준다
 * - 앱을 껐다 켜도 남도록 기기 문서 폴더에 JSON으로 저장 (실패하면 메모리에만 둔다)
 */
import * as FS from 'expo-file-system/legacy';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import type { HobbyKey } from '../components/Graphics';

export interface Booking {
  key: string;
  title: string;
  meta?: string;
  hobby: HobbyKey;
  price: number;
  /** yyyy-mm-dd */
  date: string;
  /** 9~20 */
  hour: number;
  people: number;
  /** 체험 모드 클래스 id */
  id?: string;
  /** 서버 클래스 id (API-36) */
  eid?: number;
  /** 서버 예약(API-38)을 고친 경우 그 예약 id */
  rid?: number;
  updatedAt: number;
}

const WEEK = '일월화수목금토';
export const hourLabel = (h: number) => `${h < 12 ? '오전' : '오후'} ${h > 12 ? h - 12 : h}:00`;
/** '2026-11-29', 14 → '11/29(일) 오후 2:00' */
export function bookingWhen(b: Pick<Booking, 'date' | 'hour'>): string {
  const d = new Date(`${b.date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return `${b.date} ${hourLabel(b.hour)}`;
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEK[d.getDay()]}) ${hourLabel(b.hour)}`;
}

const FILE = FS.documentDirectory ? `${FS.documentDirectory}bookings.json` : null;

interface Ctx {
  bookings: Booking[];
  get: (key?: string | null) => Booking | undefined;
  byReservation: (rid: number) => Booking | undefined;
  save: (b: Omit<Booking, 'updatedAt'>) => void;
  remove: (key: string) => void;
}

const BookingsContext = createContext<Ctx | null>(null);

export function BookingsProvider({ children }: { children: React.ReactNode }) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const loaded = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        if (FILE && (await FS.getInfoAsync(FILE)).exists) {
          const list = JSON.parse(await FS.readAsStringAsync(FILE)) as Booking[];
          if (Array.isArray(list)) setBookings((cur) => (cur.length ? cur : list));
        }
      } catch {
        // 읽지 못하면 빈 목록으로 시작
      } finally {
        loaded.current = true;
      }
    })();
  }, []);

  useEffect(() => {
    if (!loaded.current || !FILE) return;
    FS.writeAsStringAsync(FILE, JSON.stringify(bookings)).catch(() => undefined);
  }, [bookings]);

  const save = useCallback((b: Omit<Booking, 'updatedAt'>) => {
    loaded.current = true;
    setBookings((cur) => [{ ...b, updatedAt: Date.now() }, ...cur.filter((x) => x.key !== b.key)]);
  }, []);
  const remove = useCallback((key: string) => {
    loaded.current = true;
    setBookings((cur) => cur.filter((x) => x.key !== key));
  }, []);
  const value = useMemo<Ctx>(
    () => ({
      bookings,
      get: (key) => (key ? bookings.find((b) => b.key === key) : undefined),
      byReservation: (rid) => bookings.find((b) => b.rid === rid),
      save,
      remove,
    }),
    [bookings, save, remove],
  );
  return <BookingsContext.Provider value={value}>{children}</BookingsContext.Provider>;
}

export function useBookings() {
  const ctx = useContext(BookingsContext);
  if (!ctx) throw new Error('useBookings must be used inside BookingsProvider');
  return ctx;
}

export const newBookingKey = () => `bk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
