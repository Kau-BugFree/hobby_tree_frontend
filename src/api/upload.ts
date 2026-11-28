/**
 * 기기 파일을 multipart로 올리는 요청 (지금은 STT 음성 파일만)
 * - fetch + FormData 대신 expo-file-system의 uploadAsync(MULTIPART)를 쓴다
 * - 응답 봉투 {isSuccess, code, message, result}와 오류 처리는 client.ts와 같게 맞춘다
 */
import { FileSystemUploadType, uploadAsync } from 'expo-file-system/legacy';

import { API_BASE_URL, API_PREFIX } from '../lib/config';
import { ApiError, reissueTokens } from './client';
import { getAccessToken } from './tokens';

/** 녹음 파일 경로를 file:// 주소로 맞춘다 (경로만 오면 파일을 읽지 못한다) */
export const toFileUri = (uri: string) => (/^[a-z]+:\/\//i.test(uri) ? uri : `file://${uri.startsWith('/') ? '' : '/'}${uri}`);

async function sendOnce(fileUri: string): Promise<{ status: number; body: string; retryAfter?: number }> {
  const token = await getAccessToken();
  try {
    const res = await uploadAsync(`${API_BASE_URL}${API_PREFIX}/coach/transcribe`, fileUri, {
      httpMethod: 'POST',
      uploadType: FileSystemUploadType.MULTIPART,
      fieldName: 'file',
      mimeType: 'audio/mp4',
      headers: { Accept: 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    const ra = Number(res.headers?.['Retry-After'] ?? res.headers?.['retry-after']) || undefined;
    return { status: res.status, body: res.body ?? '', retryAfter: ra };
  } catch (e) {
    if (__DEV__) console.warn('[API] POST /coach/transcribe 업로드 실패', e);
    throw new ApiError(0, 'NETWORK', '음성 파일을 보내지 못했어요. 인터넷 연결을 확인해 주세요.');
  }
}

/** POST /coach/transcribe → result.text */
export async function transcribeVoiceFile(uri: string): Promise<{ text: string }> {
  const fileUri = toFileUri(uri);
  let res = await sendOnce(fileUri);
  if (res.status === 401 && (await reissueTokens())) res = await sendOnce(fileUri);

  let json: { isSuccess?: boolean; code?: string; message?: string; result?: { text?: string } } | null = null;
  if (res.body) {
    try {
      json = JSON.parse(res.body);
    } catch {
      throw new ApiError(res.status, 'PARSE', '서버 응답을 읽을 수 없어요.');
    }
  }
  if (res.status >= 200 && res.status < 300 && json?.isSuccess !== false) return { text: json?.result?.text ?? '' };
  if (__DEV__) console.warn(`[API] POST /coach/transcribe → ${res.status} ${json?.code ?? ''} ${json?.message ?? ''}`);
  throw new ApiError(res.status, json?.code ?? `HTTP_${res.status}`, json?.message ?? '요청을 처리하지 못했어요.', null, res.retryAfter);
}
