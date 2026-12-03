/**
 * M-03 프로필 관리
 * - 사진(96) + 카메라 배지 + ‘사진 변경’ → M-05 시트
 * - 프로필: 닉네임(TextInput) · 연령대(단일 칩) · 지역(→ M-08 직접 입력, ‘현재 위치’ → M-04 동의 시트)
 * - 추천 조건: 관심 취미(복수) · 꼭 피하고 싶은 조건(복수, ‘없음’ 배타)
 * - 예산: 월/1회 슬라이더 · 시간: 일주일/1회 단일 칩
 * - ‘저장하기’ → 상태 반영 후 M-01로 돌아감. 화면 안 값은 저장 전까지 로컬 상태로만 바뀐다.
 * 로그인 상태: 닉네임·연령대는 API-06 PATCH /users/me로 서버에도 저장 (실패하면 화면에 남고 안내)
 * 예산(12/1 회의): 온보딩 Q04(1회)·Q05(월) 답을 슬라이더에 그대로 보여 주고, 바꾸면 저장
 *   - 체험 모드: 이 기기의 온보딩 답변 · 로그인 상태: API-12로 저장된 설문을 읽고 API-11로 Q04·Q05만 바꿔 다시 저장
 * TODO(API): 관심 취미·시간 등 나머지 항목도 취향 API-11과 연결 예정
 */
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { AppText, Button, ChipGroup, IconSlot, InfoNote, Screen, TopBar, Touchable, useToast } from '../../components';
import { Avatar, BudgetSlider, FieldLabel, FormSection } from '../../components/my/MyParts';
import {
  AGE_OPTIONS,
  BUDGET_SLIDERS,
  hobbyToInterest,
  INTEREST_OPTIONS,
  InterestOption,
  interestToHobby,
  ONCE_TIME_OPTIONS,
  ProfileData,
  WEEK_TIME_OPTIONS,
} from '../../data/my';
import { STEP3 } from '../../data/onboarding';
import { ApiError, errorMessage } from '../../api/client';
import { getPreferences, savePreferences, updateProfile } from '../../api/endpoints';
import { ageToServer, NICKNAME_MAX, QUESTIONNAIRE_SCHEMA } from '../../api/mappers';
import type { Preferences } from '../../api/types';
import { nextSelection, useAppState } from '../../lib/appState';
import { answerOfAmount, budgetFromAnswers, budgetFromQuestionnaire, BudgetPair, withBudget } from '../../lib/budget';
import { useSession } from '../../lib/session';
import { recordConsent } from '../../lib/locationConsent';
import { isNicknameTakenError, NICKNAME_GUIDE, useNicknameCheck } from '../../lib/nickname';
import { back, go } from '../../lib/nav';
import { COLORS, TYPO } from '../../theme';

/** Q09 ‘반드시 제외’ 선택지 (‘직접 입력’은 온보딩에서만 받음) */
const EXCLUDE_GROUP = STEP3.questions.flatMap((q) => q.groups).find((g) => g.key === 'q09Exclude');
const EXCLUDE_OPTIONS = (EXCLUDE_GROUP?.options ?? []).filter((o) => o !== '직접 입력');
const EXCLUDE_EXCLUSIVE = EXCLUDE_GROUP?.exclusive ?? ['없음'];

const NICK_MAX = NICKNAME_MAX;

export default function ProfileScreen() {
  const { state, update, setAnswer, updateServer } = useAppState();
  const toast = useToast();
  const [nick, setNick] = useState(state.userName);
  // 온보딩에서 고른 예산(Q04·Q05)이 있으면 그 값으로 시작
  const [profile, setProfile] = useState<ProfileData>(() => ({ ...state.profile, ...budgetFromAnswers(state.answers, state.customAmount) }));
  /** 화면을 열었을 때(또는 서버에서 읽었을 때)의 예산 — 저장할 때 바뀐 것만 보낸다 */
  const baseBudget = useRef({ monthBudget: profile.monthBudget, onceBudget: profile.onceBudget });
  const budgetTouched = useRef(false);
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [interests, setInterests] = useState<InterestOption[]>(state.picked.map(hobbyToInterest));
  const [exclude, setExclude] = useState<string[]>(
    Array.isArray(state.answers.q09Exclude) ? state.answers.q09Exclude : [],
  );
  const patch = (p: Partial<ProfileData>) => setProfile((cur) => ({ ...cur, ...p }));
  const { signedIn } = useSession();
  const [saving, setSaving] = useState(false);
  // 11/16 회의: 규칙·중복 확인 결과를 입력칸 밑 작은 글씨로 (모달 없음)
  const nickCheck = useNicknameCheck(nick, state.userName);
  const canSave = nickCheck.ok && interests.length > 0 && !saving;

  /** 로그인 상태: 서버에 저장된 온보딩 설문(API-12)에서 예산을 읽어 슬라이더에 */
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    getPreferences()
      .then((p) => {
        if (!alive) return;
        setPrefs(p);
        const b = budgetFromQuestionnaire(p.questionnaire);
        if (b.monthBudget == null && b.onceBudget == null) return;
        baseBudget.current = { ...baseBudget.current, ...b };
        if (!budgetTouched.current) setProfile((cur) => ({ ...cur, ...b }));
        // MY 카드 태그(#월 ○만 원)도 서버 값으로
        update({ profile: { ...state.profile, ...b } });
      })
      .catch(() => undefined); // 아직 저장된 설문이 없거나 읽기 실패 → 기기 값 그대로
    return () => {
      alive = false;
    };
  }, [signedIn]);

  const changeBudget = (p: Partial<ProfileData>) => {
    budgetTouched.current = true;
    patch(p);
  };

  /** 처음 값과 달라진 예산만 */
  const budgetChange = (): BudgetPair => ({
    ...(profile.monthBudget !== baseBudget.current.monthBudget ? { monthBudget: profile.monthBudget } : {}),
    ...(profile.onceBudget !== baseBudget.current.onceBudget ? { onceBudget: profile.onceBudget } : {}),
  });

  /** API-11 — 저장된 설문 전체에서 Q04·Q05만 바꿔 다시 저장 (버전이 어긋나면 새로 읽고 한 번 더) */
  const saveBudgetToServer = async (change: BudgetPair) => {
    let cur = prefs ?? (await getPreferences());
    for (let attempt = 0; ; attempt++) {
      const questionnaire = withBudget(cur.questionnaire, change);
      try {
        const saved = await savePreferences({
          optionsVersion: cur.questionnaire?.schema_version ?? QUESTIONNAIRE_SCHEMA,
          expectedVersion: cur.preferencesVersion ?? 0,
          questionnaire,
        });
        updateServer({ preferencesVersion: saved.preferencesVersion });
        return;
      } catch (e) {
        if (attempt > 0 || !(e instanceof ApiError) || e.status !== 409) throw e;
        cur = await getPreferences();
      }
    }
  };

  /** 이 기기의 온보딩 답변도 같은 값으로 (MY 카드 태그·다시 추천받을 때 같은 예산) */
  const saveBudgetToAnswers = (change: BudgetPair) => {
    const custom = { ...state.customAmount };
    if (change.onceBudget != null) {
      const a = answerOfAmount('q04', change.onceBudget);
      setAnswer('q04', a.answer);
      if (a.custom != null) custom.q04 = a.custom;
    }
    if (change.monthBudget != null) {
      const a = answerOfAmount('q05', change.monthBudget);
      setAnswer('q05', a.answer);
      if (a.custom != null) custom.q05 = a.custom;
    }
    return custom;
  };

  const onSave = async () => {
    const change = budgetChange();
    if (signedIn) {
      setSaving(true);
      try {
        await updateProfile({ nickname: nick.trim(), ageRange: ageToServer(profile.age) });
      } catch (e) {
        // 닉네임 중복(409 USER409_2)은 모달·토스트 없이 입력칸 밑 빨간 글씨로 (11/16 회의)
        if (isNicknameTakenError(e)) nickCheck.markTaken();
        else toast({ title: '프로필을 저장하지 못했어요', sub: errorMessage(e), icon: 'info' });
        setSaving(false);
        return;
      }
      if (change.monthBudget != null || change.onceBudget != null) {
        try {
          await saveBudgetToServer(change);
        } catch (e) {
          toast({ title: '예산을 저장하지 못했어요', sub: errorMessage(e), icon: 'info' });
          setSaving(false);
          return;
        }
      }
      setSaving(false);
    }
    const customAmount = saveBudgetToAnswers(change);
    update({ userName: nick.trim(), profile, picked: interests.map(interestToHobby), customAmount });
    setAnswer('q09Exclude', exclude);
    back();
    toast({ title: '프로필을 저장했어요', sub: '바뀐 정보로 추천을 다시 맞춰요', icon: 'check' });
  };

  /** 위치 동의 철회 — 로그인: API-43 agreed:false (기기 위치로 정한 지역이면 서버가 함께 지움) */
  const onWithdraw = async () => {
    let cleared = false;
    if (signedIn) {
      try {
        cleared = !!(await recordConsent(state.server.options, false)).locationCleared;
      } catch (e) {
        toast({ title: '동의를 철회하지 못했어요', sub: errorMessage(e), icon: 'info' });
        return;
      }
    }
    update({ locationConsent: false, ...(cleared ? { region: '지역 미설정' } : {}) });
    toast({
      title: '위치 정보 동의를 철회했어요',
      sub: cleared ? '현재 위치로 정한 지역도 지웠어요. 지역을 직접 입력해 주세요' : '지역은 직접 입력한 값으로만 써요',
      icon: 'check',
    });
  };

  return (
    <Screen
      keyboard
      header={<TopBar title="프로필 관리" />}
      footer={<Button label={saving ? '저장하는 중…' : '저장하기'} disabled={!canSave} onPress={onSave} />}
      contentStyle={styles.content}
    >
      <View style={styles.photo}>
        <Touchable accessibilityLabel="프로필 사진 변경" onPress={() => go('/my/photo-sheet')}>
          <Avatar size={96} name={nick || state.userName} photoUri={state.profilePhotoUri} />
          <View style={styles.badge}>
            <IconSlot name="camera" size={16} color="textOnDark" />
          </View>
        </Touchable>
        <Touchable small accessibilityLabel="사진 변경" onPress={() => go('/my/photo-sheet')}>
          <AppText variant="caption12Bold" color="brandPrimary">
            사진 변경
          </AppText>
        </Touchable>
      </View>

      <FormSection title="프로필">
        <View style={styles.field}>
          <FieldLabel label="닉네임" right={`${nick.length}/${NICK_MAX}`} />
          <TextInput
            value={nick}
            onChangeText={(t) => setNick(t.replace(/\s/g, '').slice(0, NICK_MAX))}
            maxLength={NICK_MAX}
            placeholder="2~12자 닉네임"
            placeholderTextColor={COLORS.textMuted}
            returnKeyType="done"
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="닉네임"
            style={[
              TYPO.body16Regular,
              styles.input,
              nickCheck.bad && styles.inputError,
              nickCheck.status === 'available' && styles.inputOk,
            ]}
          />
          <AppText
            variant="caption12Medium"
            color={nickCheck.bad ? 'accentDanger' : nickCheck.status === 'available' ? 'brandPrimary' : 'textMuted'}
            accessibilityLiveRegion="polite"
          >
            {nickCheck.message ?? NICKNAME_GUIDE}
          </AppText>
        </View>
        <View style={styles.field}>
          <FieldLabel label="연령대" hint="선택" />
          <ChipGroup options={AGE_OPTIONS} value={profile.age} onChange={(age) => patch({ age })} />
        </View>
        <View style={styles.field}>
          <FieldLabel label="지역" />
          <View style={styles.regionRow}>
            <Touchable accessibilityLabel={`지역 ${state.region}, 직접 입력`} onPress={() => go('/my/region')} style={styles.regionField}>
              <IconSlot name="pin" size={16} color="textMuted" />
              <AppText variant="body16Regular" color="textPrimary" style={styles.flex}>
                {state.region}
              </AppText>
            </Touchable>
            <Touchable accessibilityLabel="현재 위치로 찾기" onPress={() => go('/my/location-consent')} style={styles.locate}>
              <IconSlot name="locate" size={16} color="brandDeep" />
              <AppText variant="caption12Bold" color="brandDeep">
                현재 위치
              </AppText>
            </Touchable>
          </View>
          {state.locationConsent ? (
            <Touchable small accessibilityLabel="위치 정보 동의 철회" onPress={onWithdraw} style={styles.withdraw}>
              <AppText variant="caption12Bold" color="textMuted" style={styles.underline}>
                위치 정보 동의 철회
              </AppText>
            </Touchable>
          ) : null}
        </View>
      </FormSection>

      <FormSection title="추천 조건">
        <View style={styles.field}>
          <FieldLabel label="관심 취미" hint="여러 개" />
          <ChipGroup
            options={INTEREST_OPTIONS}
            value={interests}
            onChange={(o) => setInterests((cur) => (cur.includes(o) ? cur.filter((x) => x !== o) : [...cur, o]))}
          />
        </View>
        <View style={styles.field}>
          <FieldLabel label="꼭 피하고 싶은 조건" hint="여러 개" />
          <ChipGroup
            options={EXCLUDE_OPTIONS}
            value={exclude}
            onChange={(o) => setExclude((cur) => nextSelection(cur, o, 'multi', EXCLUDE_EXCLUSIVE) as string[])}
          />
        </View>
      </FormSection>

      <FormSection title="예산">
        <BudgetSlider {...BUDGET_SLIDERS.month} value={profile.monthBudget} onChange={(monthBudget) => changeBudget({ monthBudget })} />
        <BudgetSlider {...BUDGET_SLIDERS.once} value={profile.onceBudget} onChange={(onceBudget) => changeBudget({ onceBudget })} />
      </FormSection>

      <FormSection title="시간">
        <View style={styles.field}>
          <FieldLabel label="일주일" />
          <ChipGroup options={WEEK_TIME_OPTIONS} value={profile.weekTime} onChange={(weekTime) => patch({ weekTime })} />
        </View>
        <View style={styles.field}>
          <FieldLabel label="1회 시간" />
          <ChipGroup options={ONCE_TIME_OPTIONS} value={profile.onceTime} onChange={(onceTime) => patch({ onceTime })} />
        </View>
      </FormSection>

      <InfoNote text="바꾸면 추천 취미와 활동이 다시 맞춰져요. 월·주 기준은 계획에, 1회 기준은 활동 고르기에 써요." />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: 24 },
  photo: { alignItems: 'center', gap: 8 },
  badge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 32,
    height: 32,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.bgForest,
    borderWidth: 3,
    borderColor: COLORS.bgApp,
  },
  field: { gap: 8 },
  inputError: { borderColor: COLORS.accentDanger },
  inputOk: { borderColor: COLORS.brandPrimary },
  input: {
    height: 52,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderDefault,
    color: COLORS.textPrimary,
    includeFontPadding: false,
  },
  regionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  regionField: {
    flex: 1,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: COLORS.bgSurface,
    borderWidth: 1,
    borderColor: COLORS.borderDefault,
  },
  locate: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: COLORS.bgGreenSoft,
  },
  withdraw: { alignSelf: 'flex-start' },
  underline: { textDecorationLine: 'underline' },
});
