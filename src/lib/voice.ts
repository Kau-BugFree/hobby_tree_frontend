/**
 * 하비 코치 음성 입력 (STT · 명세 v2 2026-11-27 POST /coach/transcribe)
 * - 마이크 버튼: 누르면 녹음 시작 → 다시 누르면 끝 (최대 60초면 자동으로 끝)
 * - 녹음 파일(m4a)을 multipart file 1개로 보내고, 받은 글자를 입력창에 넣는다 (자동 전송하지 않음 · 사용자가 확인·편집)
 * - 자동 재시도 없음: 다시 보내면 새로 인식(과금)될 수 있어 중복 탭을 막고 사용자가 직접 다시 누른다
 * 네이티브 모듈(expo-audio)이 필요 → npx expo install expo-audio 후 APK/개발 빌드를 다시 만든다
 */
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError, errorMessage } from '../api/client';
import { transcribeVoiceFile } from '../api/endpoints';

export const VOICE_MAX_SEC = 60;
export type VoiceState = 'idle' | 'recording' | 'sending';

/** STT 오류 코드 → 사용자 안내 */
export function voiceErrorMessage(e: unknown): string {
  const code = e instanceof ApiError ? e.code : '';
  switch (code) {
    case 'COACH400_3':
    case 'COACH422_1':
      return '말소리를 알아듣지 못했어요. 조용한 곳에서 다시 녹음해 주세요.';
    case 'COACH413_1':
      return '녹음이 너무 길어요. 60초 안으로 짧게 다시 말해 주세요.';
    case 'COACH415_1':
    case 'COMMON415_1':
      return '이 녹음 형식은 인식할 수 없어요. 다시 녹음해 주세요.';
    case 'COACH503_2':
      return '음성 인식이 잠시 쉬고 있어요. 지금은 글자로 물어봐 주세요.';
    case 'COACH504_2':
    case 'TIMEOUT':
      return '인식이 늦어지고 있어요. 다시 녹음해서 보내 주세요.';
    case 'COACH502_2':
      return '음성 인식 결과를 받지 못했어요. 다시 시도해 주세요.';
    default:
      return errorMessage(e);
  }
}

export function useVoiceInput(onText: (text: string) => void, onError: (msg: string) => void) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const status = useAudioRecorderState(recorder, 500);
  const [state, setState] = useState<VoiceState>('idle');
  const busy = useRef(false);
  const sec = Math.floor((status.durationMillis ?? 0) / 1000);

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        onError('마이크 권한이 꺼져 있어요. 설정에서 마이크를 허용해 주세요.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setState('recording');
    } catch {
      onError('녹음을 시작하지 못했어요.');
    } finally {
      busy.current = false;
    }
  }, [recorder, onError]);

  const stop = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      const uri = recorder.uri;
      if (!uri) {
        onError('녹음 파일을 찾지 못했어요. 다시 녹음해 주세요.');
        setState('idle');
        return;
      }
      setState('sending');
      if (__DEV__) console.log('[STT] 녹음 파일', uri);
      const res = await transcribeVoiceFile(uri);
      const text = (res?.text ?? '').trim();
      if (text) onText(text);
      else onError('말소리를 알아듣지 못했어요. 다시 녹음해 주세요.');
    } catch (e) {
      onError(voiceErrorMessage(e));
    } finally {
      setState('idle');
      busy.current = false;
    }
  }, [recorder, onText, onError]);

  // 60초가 되면 자동으로 끝낸다
  useEffect(() => {
    if (state === 'recording' && sec >= VOICE_MAX_SEC) stop();
  }, [state, sec, stop]);

  const toggle = useCallback(() => {
    if (state === 'idle') start();
    else if (state === 'recording') stop();
  }, [state, start, stop]);

  return { state, sec, toggle };
}
