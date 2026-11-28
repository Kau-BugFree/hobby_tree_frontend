/**
 * M-05 프로필 사진 변경 (바텀 시트 오버레이)
 * - 앨범에서 선택 → 시스템 사진 선택기(M-10 대체, iOS 14+ PHPicker는 권한 알림 없음)
 * - 사진 찍기 → 카메라 권한(M-11 시스템 알림) → 시스템 카메라(M-12 대체)
 * - 기본 이미지로 되돌리기 → M-13 확인창 (SWAP)
 * - (11/28) 안드로이드 시스템 자르기 화면은 확인 버튼이 상태바에 가려 누를 수 없음 → 시스템 자르기를 끄고
 *   앱 안에서 둥글게 잘린 미리보기 + ‘확인’/‘다시 고르기’로 확정한다
 * 로그인 상태: 고른 사진 → API-08 업로드 URL → 직접 PUT → API-06 profileImageKey (lib/profileImage.ts)
 */
import * as ImagePicker from 'expo-image-picker';
import React from 'react';
import { Image, Linking, StyleSheet, View } from 'react-native';

import { ApiError, errorMessage } from '../../api/client';
import { AppText, Button, Divider, IconSlot, OverlaySheet, Touchable, useToast } from '../../components';
import { useAppState } from '../../lib/appState';
import { uploadProfileImage } from '../../lib/profileImage';
import { useSession } from '../../lib/session';
import { back, swap } from '../../lib/nav';
import { COLORS, ColorToken } from '../../theme';

interface PhotoOption {
  key: 'album' | 'camera' | 'reset';
  label: string;
  icon: string;
  color: ColorToken;
}

const OPTIONS: PhotoOption[] = [
  { key: 'album', label: '앨범에서 선택', icon: 'image', color: 'textPrimary' },
  { key: 'camera', label: '사진 찍기', icon: 'camera', color: 'textPrimary' },
  { key: 'reset', label: '기본 이미지로 되돌리기', icon: 'reset', color: 'accentDanger' },
];

const PICK_OPTIONS: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  allowsEditing: false,
  quality: 0.8,
};

function OptionRow({ item, disabled, onPress }: { item: PhotoOption; disabled?: boolean; onPress: () => void }) {
  return (
    <>
      <Touchable accessibilityLabel={item.label} disabled={disabled} onPress={onPress} style={[styles.row, disabled && styles.disabled]}>
        <IconSlot name={item.icon} size={20} color={item.color} />
        <AppText variant="body16Bold" color={item.color}>
          {item.label}
        </AppText>
      </Touchable>
      <Divider />
    </>
  );
}

export default function PhotoSheet() {
  const { state, update } = useAppState();
  const toast = useToast();
  const { signedIn } = useSession();
  const [busy, setBusy] = React.useState(false);
  /** 고른 사진 — ‘확인’을 눌러야 프로필이 바뀐다 */
  const [preview, setPreview] = React.useState<ImagePicker.ImagePickerAsset | null>(null);
  const pick = (res: ImagePicker.ImagePickerResult) => {
    if (res.canceled || !res.assets[0]) return;
    setPreview(res.assets[0]);
  };
  const apply = async () => {
    const asset = preview;
    if (!asset) return;
    if (signedIn) {
      setBusy(true);
      try {
        const url = await uploadProfileImage(asset);
        update({ profilePhotoUri: url ?? asset.uri });
      } catch (e) {
        // 어느 단계에서 실패했는지 알 수 있게 오류 코드를 같이 보여 준다 (예: COMMON500 · UPLOAD_PUT_FAILED)
        const code = e instanceof ApiError ? ` (${e.code ?? e.status})` : '';
        toast({ title: '사진을 바꾸지 못했어요', sub: `${e instanceof ApiError ? errorMessage(e) : e instanceof Error ? e.message : '알 수 없는 오류'}${code}`, icon: 'info' });
        return;
      } finally {
        setBusy(false);
      }
    } else {
      update({ profilePhotoUri: asset.uri });
    }
    back();
    toast({ title: '프로필 사진을 바꿨어요', icon: 'check' });
  };

  const onAlbum = async () => pick(await ImagePicker.launchImageLibraryAsync(PICK_OPTIONS));

  const onCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      toast({ title: '카메라 권한이 필요해요', sub: perm.canAskAgain ? undefined : '설정에서 카메라 접근을 허용해 주세요', icon: 'camera' });
      if (!perm.canAskAgain) Linking.openSettings();
      return;
    }
    pick(await ImagePicker.launchCameraAsync(PICK_OPTIONS));
  };

  const handlers: Record<PhotoOption['key'], () => void> = {
    album: onAlbum,
    camera: onCamera,
    reset: () => swap('/my/reset-photo'),
  };

  if (preview) {
    return (
      <OverlaySheet>
        <View style={styles.head}>
          <AppText variant="headline18Bold" color="textPrimary">
            이 사진으로 바꿀까요?
          </AppText>
          <AppText variant="caption12Medium" color="textMuted">
            프로필에는 가운데를 둥글게 잘라서 보여 줘요
          </AppText>
        </View>
        <View style={styles.previewWrap}>
          <Image source={{ uri: preview.uri }} style={styles.preview} resizeMode="cover" accessibilityLabel="고른 프로필 사진 미리보기" />
        </View>
        <Button label={busy ? '바꾸는 중…' : '확인'} disabled={busy} onPress={apply} />
        <Button label="다시 고르기" variant="ghost" disabled={busy} onPress={() => setPreview(null)} />
      </OverlaySheet>
    );
  }

  return (
    <OverlaySheet>
      <View style={styles.head}>
        <AppText variant="headline18Bold" color="textPrimary">
          프로필 사진 변경
        </AppText>
        <AppText variant="caption12Medium" color="textMuted">
          사진은 프로필에만 보이고, 추천에는 쓰지 않아요
        </AppText>
      </View>
      <View>
        {OPTIONS.map((o) => (
          <OptionRow key={o.key} item={o} disabled={busy || (o.key === 'reset' && !state.profilePhotoUri)} onPress={handlers[o.key]} />
        ))}
      </View>
      <Button label="취소" variant="ghost" onPress={back} />
    </OverlaySheet>
  );
}

const styles = StyleSheet.create({
  head: { gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 16, paddingHorizontal: 4 },
  disabled: { opacity: 0.4 },
  previewWrap: { alignItems: 'center', paddingVertical: 8 },
  preview: { width: 200, height: 200, borderRadius: 100, backgroundColor: COLORS.bgSunken },
});
