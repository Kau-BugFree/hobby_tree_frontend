/**
 * 홈 사용법 안내(HomeGuide) 표시 여부
 * - '알겠어요'를 누르면 이 기기에 기억하고, 로그아웃·탈퇴하면 지워서 다시 로그인했을 때 또 보여 준다
 */
import * as SecureStore from 'expo-secure-store';

const KEY = 'hobbytree.homeGuideSeen.v1';

export const isHomeGuideSeen = () => SecureStore.getItemAsync(KEY).then((v) => v === '1').catch(() => false);
export const markHomeGuideSeen = () => SecureStore.setItemAsync(KEY, '1').catch(() => undefined);
export const resetHomeGuide = () => SecureStore.deleteItemAsync(KEY).catch(() => undefined);

/** 홈 ‘도움말(i)’ 버튼 → 안내 카드를 다시 연다 (12/15 회의) */
const listeners = new Set<() => void>();
export const openHomeGuide = () => listeners.forEach((l) => l());
export const onOpenHomeGuide = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
