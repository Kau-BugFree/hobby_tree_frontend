/**
 * 활동 타이머 기억 (H-07) — 12/1 회의: 일시정지 상태가 저장되지 않음
 * - 경과 시간은 서버(API-28 elapsedSeconds)에도 저장하지만, '멈춘 상태였는지'는 서버 칸이 없어 기기에 둔다
 * - 서버 저장이 실패해도 이어서 셀 수 있게 경과 시간도 같이 기억한다
 * - 휴대폰: 문서 폴더 JSON(내 예약과 같은 방식) · 웹 미리보기: 메모리에만 (새로고침하면 사라짐)
 */
import * as FS from 'expo-file-system/legacy';

export interface TimerMemo {
  seconds: number;
  paused: boolean;
  /** 저장한 시각(ms) */
  at: number;
}

const FILE = FS.documentDirectory ? `${FS.documentDirectory}activity-timers.json` : null;
/** 오래된 기록이 쌓이지 않게 최근 것만 남긴다 */
const MAX_ITEMS = 30;

let memory: Record<string, TimerMemo> = {};
let loading: Promise<void> | null = null;

function load(): Promise<void> {
  if (!loading) {
    loading = (async () => {
      if (!FILE) return;
      try {
        if ((await FS.getInfoAsync(FILE)).exists) {
          const saved = JSON.parse(await FS.readAsStringAsync(FILE)) as Record<string, TimerMemo>;
          if (saved && typeof saved === 'object') memory = { ...saved, ...memory };
        }
      } catch {
        // 읽지 못하면 빈 상태로 시작
      }
    })();
  }
  return loading;
}

function persist() {
  const keys = Object.keys(memory).sort((a, b) => memory[b].at - memory[a].at);
  if (keys.length > MAX_ITEMS) for (const k of keys.slice(MAX_ITEMS)) delete memory[k];
  if (FILE) FS.writeAsStringAsync(FILE, JSON.stringify(memory)).catch(() => undefined);
}

/** key 예: `record:123`(서버 기록) · `mock:요리`(목업 화면) */
export async function readTimerMemo(key: string): Promise<TimerMemo | null> {
  await load();
  return memory[key] ?? null;
}

export function writeTimerMemo(key: string, value: { seconds: number; paused: boolean }) {
  memory[key] = { seconds: Math.max(0, Math.round(value.seconds)), paused: value.paused, at: Date.now() };
  load().then(persist);
}
