/**
 * Android 키보드 높이 (11/28 에뮬레이터 확인: 숫자·글자 키보드가 금액 시트·입력칸을 가림)
 * - Android 앱이 화면 끝까지 그리는(edge-to-edge) 방식이라 키보드가 올라와도 화면이 줄어들지 않는다.
 *   → 키보드가 보이는 동안 그 높이만큼 아래 여백을 줘서 내용이 키보드 위로 올라오게 한다.
 * - iOS는 기존처럼 KeyboardAvoidingView(padding)가 처리하므로 항상 0을 돌려준다.
 */
import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

export function useAndroidKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => setHeight(e.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return height;
}
