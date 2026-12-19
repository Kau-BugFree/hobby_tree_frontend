/**
 * 하비 코치 음성 입력 (STT · 명세 v2 2026-11-27 POST /coach/transcribe)
 * - 마이크 버튼: 누르면 연속 대화 시작 → 다시 누를 때까지 계속 듣고 보낸다 (한 번에 최대 60초)
 * - 녹음 파일(m4a)을 multipart file 1개로 보내고, 받은 글자를 입력창에 넣는다
 * - 12/14 침묵 감지: 말을 한 뒤 3초 동안 조용하면 녹음을 끝내고 onText(text, true)로 알린다 → 화면에서 바로 전송
 *   (직접 마이크를 눌러 끝내면 지금처럼 입력창에만 넣는다 · 기기가 소리 크기(metering)를 주지 않으면 침묵 감지는 꺼진다)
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
/** 이만큼 조용하면 말이 끝난 것으로 본다 */
export const VOICE_SILENCE_MS = 3000;
/**
 * 12/16: 고정 기준(-42dB)으로는 실기기에서 주변 소리가 늘 기준보다 커서 ‘조용함’을 못 잡았다
 * → 녹음 중 가장 조용했던 값(바닥 소음)을 따라가며, 그보다 SPEECH_GAP_DB 이상 크면 말소리로 본다
 */
const SPEECH_GAP_DB = 10;
/** 바닥 소음이 너무 낮게 잡혀 작은 소리도 말로 보지 않도록 하는 하한 */
const MIN_FLOOR_DB = -60;
/** 바닥 소음 값이 천천히 다시 올라가게 (주변이 시끄러워졌을 때 따라가기) — 0.25초마다 */
const FLOOR_RISE_DB = 0.15;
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

/**
 * @param canListen 화면이 새 질문을 받을 수 있는지 (코치가 답하는 중이면 false)
 *   — 연속 대화(핸즈프리) 중에는 답이 끝나 canListen이 true가 되면 다시 듣기 시작한다
 */
export function useVoiceInput(onText: (text: string, auto?: boolean) => void, onError: (msg: string) => void, canListen = true) {
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const status = useAudioRecorderState(recorder, 250);
  /** 침묵 감지: 말소리를 한 번이라도 들었는지 · 마지막으로 말소리를 들은 시각 */
  const spoke = useRef(false);
  const lastLoud = useRef(0);
  /** 바닥 소음(dB) · 소리 크기 값을 한 번이라도 받았는지 · 기기가 소리 크기를 안 준다고 알렸는지 */
  const floor = useRef<number | null>(null);
  const gotMeter = useRef(false);
  const warnedNoMeter = useRef(false);
  const [state, setState] = useState<VoiceState>('idle');
  const busy = useRef(false);
  const sec = Math.floor((status.durationMillis ?? 0) / 1000);
  /**
   * 12/15 연속 대화(핸즈프리): 마이크를 한 번 켜면 사용자가 다시 눌러 끌 때까지
   * 말하기 → 3초 조용 → 자동 전송 → 코치 답이 끝나면 다시 듣기 를 반복한다 (요리 중 손을 못 쓸 때)
   */
  const [handsFree, setHandsFree] = useState(false);
  const handsFreeRef = useRef(false);
  const setHF = useCallback((v: boolean) => {
    handsFreeRef.current = v;
    setHandsFree(v);
  }, []);
  /** 화면을 벗어났으면 아무것도 다시 시작하지 않는다 */
  const mounted = useRef(true);

  const start = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setHF(false);
        onError('마이크 권한이 꺼져 있어요. 설정에서 마이크를 허용해 주세요.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      spoke.current = false;
      lastLoud.current = Date.now();
      floor.current = null;
      gotMeter.current = false;
      setState('recording');
    } catch {
      setHF(false);
      onError('녹음을 시작하지 못했어요.');
    } finally {
      busy.current = false;
    }
  }, [recorder, onError, setHF]);

  /**
   * @param auto  침묵 감지·시간 초과로 끝남 → 인식 글을 바로 보낸다
   * @param discard 말소리가 없었음 → 서버로 보내지 않고 버린다 (연속 대화에서 60초 동안 조용할 때)
   */
  const stop = useCallback(
    async (auto = false, discard = false) => {
      if (busy.current) return;
      busy.current = true;
      try {
        await recorder.stop();
        await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
        if (discard) return;
        const uri = recorder.uri;
        if (!uri) {
          onError('녹음 파일을 찾지 못했어요. 다시 녹음해 주세요.');
          return;
        }
        setState('sending');
        if (__DEV__) console.log('[STT] 녹음 파일', uri);
        const res = await transcribeVoiceFile(uri);
        const text = (res?.text ?? '').trim();
        if (text) onText(text, auto);
        else onError('말소리를 알아듣지 못했어요. 다시 말해 주세요.');
      } catch (e) {
        onError(voiceErrorMessage(e));
      } finally {
        setState('idle');
        busy.current = false;
      }
    },
    [recorder, onText, onError],
  );

  // 60초가 되면 끝낸다 — 말을 했으면 보내고, 연속 대화 중 계속 조용했으면 버리고 다시 듣는다
  useEffect(() => {
    if (state !== 'recording' || sec < VOICE_MAX_SEC) return;
    if (spoke.current || !handsFreeRef.current) stop(handsFreeRef.current || spoke.current);
    else stop(false, true);
  }, [state, sec, stop]);

  // 침묵 감지: 말한 뒤 3초 조용하면 끝내고 자동 전송 (기준은 바닥 소음에 맞춰 움직인다)
  const level = status.metering;
  useEffect(() => {
    if (state !== 'recording') return;
    if (typeof level !== 'number' || !Number.isFinite(level)) {
      // 2초가 지나도 소리 크기를 못 받으면 이 기기에서는 자동 전송이 안 된다고 한 번 알린다
      if (!gotMeter.current && !warnedNoMeter.current && (status.durationMillis ?? 0) > 2000) {
        warnedNoMeter.current = true;
        onError('이 기기에서는 말이 끝난 걸 알아채지 못해요. 다 말한 뒤 정지 버튼을 눌러 주세요.');
      }
      return;
    }
    gotMeter.current = true;
    const now = Date.now();
    const f = floor.current == null ? level : Math.min(level, floor.current + FLOOR_RISE_DB);
    floor.current = Math.max(f, MIN_FLOOR_DB);
    if (level > floor.current + SPEECH_GAP_DB) {
      spoke.current = true;
      lastLoud.current = now;
    } else if (spoke.current && now - lastLoud.current >= VOICE_SILENCE_MS) {
      spoke.current = false;
      stop(true);
    }
    if (__DEV__) console.log('[STT] level', level.toFixed(1), 'floor', floor.current.toFixed(1), spoke.current ? 'speaking' : '');
  }, [state, level, status.durationMillis, stop, onError]);

  // 연속 대화: 쉬는 중이고 화면이 받을 준비가 되면 다시 듣기 (답을 기다리는 동안은 듣지 않는다)
  useEffect(() => {
    if (!handsFree || state !== 'idle' || !canListen || !mounted.current) return;
    const t = setTimeout(() => {
      if (handsFreeRef.current && mounted.current && !busy.current) start();
    }, 600);
    return () => clearTimeout(t);
  }, [handsFree, state, canListen, start]);

  // 화면을 나가면 연속 대화를 끄고 녹음을 멈춘다
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      handsFreeRef.current = false;
      recorder.stop().catch(() => undefined);
    };
  }, [recorder]);

  /** 마이크 버튼: 꺼져 있으면 연속 대화 시작 · 켜져 있으면 연속 대화 끝 (듣던 말은 바로 보낸다) */
  const toggle = useCallback(() => {
    if (handsFreeRef.current || state !== 'idle') {
      // 정지: 연속 대화를 끝내고, 녹음 중이던 말은 바로 코치에게 보낸다
      setHF(false);
      if (state === 'recording') stop(true);
      return;
    }
    setHF(true);
    start();
  }, [state, start, stop, setHF]);

  return { state, sec, toggle, handsFree };
}
