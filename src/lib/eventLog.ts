/**
 * 알림 탭 이벤트 내역 (H-08) — 12/1 회의: 예약 완료·활동 시작·활동 완료가 알림에 쌓이게
 * - 서버 알림(API-44)에는 이 종류가 없고, 앱이 알림을 만드는 API도 없다 → 기기에 기록을 쌓아 알림 화면에 같이 보여 준다
 * - 휴대폰: 문서 폴더 JSON(내 예약과 같은 방식) · 웹 미리보기: 메모리에만 (새로고침하면 사라짐)
 * - 앱을 지우거나 다른 기기로 로그인하면 내역이 남지 않는다
 */
import * as FS from 'expo-file-system/legacy';
import { useEffect, useState } from 'react';

export type AppEventType = 'BOOKED' | 'BOOKING_CHANGED' | 'ACTIVITY_STARTED' | 'ACTIVITY_DONE' | 'TREE_GROWTH';

export interface AppEvent {
  id: string;
  type: AppEventType;
  title: string;
  sub?: string;
  /** 누르면 이동할 화면 */
  href?: string;
  /** 기록한 시각(ms) */
  at: number;
}

export const EVENT_ICON: Record<AppEventType, string> = {
  BOOKED: 'calendar',
  BOOKING_CHANGED: 'calendar',
  ACTIVITY_STARTED: 'play',
  ACTIVITY_DONE: 'check-circle',
  TREE_GROWTH: 'sprout',
};

const FILE = FS.documentDirectory ? `${FS.documentDirectory}event-log.json` : null;
/** 최근 것만 남긴다 */
const MAX_ITEMS = 50;

let events: AppEvent[] = [];
let loading: Promise<void> | null = null;
const listeners = new Set<(list: AppEvent[]) => void>();

function load(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      if (!FILE) return;
      try {
        if ((await FS.getInfoAsync(FILE)).exists) {
          const saved = JSON.parse(await FS.readAsStringAsync(FILE)) as AppEvent[];
          if (Array.isArray(saved)) {
            const ids = new Set(events.map((e) => e.id));
            events = [...events, ...saved.filter((e) => !ids.has(e.id))].sort((a, b) => b.at - a.at).slice(0, MAX_ITEMS);
          }
        }
      } catch {
        // 읽지 못하면 빈 내역으로 시작
      }
      listeners.forEach((l) => l(events));
    })();
  }
  return loading;
}

/** 이벤트 한 건 기록 (최신이 맨 앞) */
export function logEvent(e: Omit<AppEvent, 'id' | 'at'>) {
  const at = Date.now();
  events = [{ ...e, id: `${at}-${Math.random().toString(36).slice(2, 8)}`, at }, ...events].slice(0, MAX_ITEMS);
  listeners.forEach((l) => l(events));
  load().then(() => {
    if (FILE) FS.writeAsStringAsync(FILE, JSON.stringify(events)).catch(() => undefined);
  });
}

/** 알림 화면용 — 새 이벤트가 쌓이면 다시 그린다 */
export function useEventLog(): AppEvent[] {
  const [list, setList] = useState<AppEvent[]>(events);
  useEffect(() => {
    listeners.add(setList);
    load().then(() => setList(events));
    return () => {
      listeners.delete(setList);
    };
  }, []);
  return list;
}

/** "오늘 14:05" · "12/3 14:05" */
export function eventTimeLabel(at: number): string {
  const d = new Date(at);
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  return sameDay ? `오늘 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}
