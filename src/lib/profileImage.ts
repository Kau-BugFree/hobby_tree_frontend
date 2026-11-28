import type { ImagePickerAsset } from 'expo-image-picker';

import { ApiError } from '../api/client';
import * as API from '../api/endpoints';
import type { ImageContentType } from '../api/types';

/**
 * 프로필 사진 올리기
 *   API-08 업로드 URL 발급 → 받은 uploadUrl에 파일을 직접 PUT (서버를 거치지 않음, 5분 유효)
 *   → API-06 profileImageKey = objectKey 로 프로필에 연결 → 응답의 profileImageUrl을 화면에 쓴다
 * 형식: JPEG·PNG·WebP · 최대 5MB
 */
const MAX_SIZE = 5_242_880;

function contentTypeOf(a: ImagePickerAsset): ImageContentType | null {
  const t = (a.mimeType ?? '').toLowerCase();
  if (t === 'image/jpeg' || t === 'image/jpg') return 'image/jpeg';
  if (t === 'image/png' || t === 'image/webp') return t;
  const ext = (a.fileName ?? a.uri).split('.').pop()?.toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  if (ext === 'webp') return 'image/webp';
  return null;
}

export async function uploadProfileImage(asset: ImagePickerAsset): Promise<string | null> {
  const contentType = contentTypeOf(asset);
  if (!contentType) throw new Error('JPEG·PNG·WebP 사진만 올릴 수 있어요');
  const blob = await (await fetch(asset.uri)).blob();
  // (11/28) 시스템 자르기를 끈 뒤로는 원본을 압축한 파일이 올라감 → asset.fileSize(원본 기준)와 실제 바이트가 달라질 수 있어
  //         서버가 발급 때 받은 크기와 올라간 파일 크기가 안 맞으면 실패한다. 실제로 보내는 바이트 수를 쓴다.
  const fileSize = blob.size || asset.fileSize || 0;
  if (!fileSize || fileSize > MAX_SIZE) throw new Error('5MB 이하 사진만 올릴 수 있어요');

  const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  // 원본 파일명(한글·공백·긴 이름)은 서버 키 생성에서 문제가 될 수 있어 ASCII 이름으로 보낸다 (표시용 필드)
  const fileName = `profile-${Date.now()}.${ext}`;
  // 실패 단계를 코드에 붙인다 → 토스트에 ‘COMMON500_1 · 08’처럼 보여서 BE가 어느 API 로그를 볼지 바로 안다
  const step = <T,>(tag: string, p: Promise<T>) =>
    p.catch((e) => {
      if (e instanceof ApiError) throw new ApiError(e.status, `${e.code} · ${tag}`, e.message);
      throw e;
    });
  const up = await step('API-08', API.issueProfileImageUploadUrl({ fileName, contentType, fileSize }));

  const put = await fetch(up.uploadUrl, {
    method: up.method ?? 'PUT',
    headers: { 'Content-Type': contentType, ...(up.requiredHeaders ?? {}) },
    body: blob,
  });
  if (!put.ok) {
    if (__DEV__) console.warn('[UPLOAD] PUT', put.status, await put.text().catch(() => ''));
    throw new ApiError(put.status, 'UPLOAD_PUT_FAILED', '사진을 올리지 못했어요. 잠시 후 다시 시도해 주세요.');
  }

  const res = await step('API-06', API.updateProfile({ profileImageKey: up.objectKey }));
  return res.profileImageUrl ?? null;
}
