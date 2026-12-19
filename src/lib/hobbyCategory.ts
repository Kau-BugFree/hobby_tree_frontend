import * as API from '../api/endpoints';

/**
 * 취미 ID → 카테고리 ID (1 요리 · 2 악기 · 3 독서)
 * - 이미 불러온 취미 목록(API-16)·취미 상세(API-17) 값은 rememberHobbyCategory로 넣어 두고 그대로 쓴다
 * - 없으면 GET /hobbies/{hobbyId}(API-17)로 한 번만 확인 (같은 취미는 다시 부르지 않음)
 */
const cache = new Map<number, number | null>();
const pending = new Map<number, Promise<number | null>>();

export const COOKING_CATEGORY_ID = 1;

export function rememberHobbyCategory(hobbyId?: number | null, categoryId?: number | null) {
  if (hobbyId && categoryId != null) cache.set(hobbyId, categoryId);
}

export async function getHobbyCategoryId(hobbyId?: number | null): Promise<number | null> {
  if (!hobbyId) return null;
  if (cache.has(hobbyId)) return cache.get(hobbyId) ?? null;
  let p = pending.get(hobbyId);
  if (!p) {
    p = API.getHobby(hobbyId)
      .then((h) => {
        const id = h.category?.categoryId ?? null;
        cache.set(hobbyId, id);
        return id;
      })
      .catch(() => null)
      .finally(() => pending.delete(hobbyId));
    pending.set(hobbyId, p);
  }
  return p;
}
