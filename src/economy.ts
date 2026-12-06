import type { Appearance, DepartureReward, PassengerKind } from './sim';

export type ItemDefinition = {
  label: string;
  icon: string;
  category: 'placed' | 'use' | 'environment' | 'training';
  price: number;
  rank: number;
  radius: number;
  duration: number;
  cooldown: number;
  description: string;
  recoverable?: boolean;
};

export const LEGACY_ITEMS = {
  can: { label: '空き缶', icon: '🥫', category: 'placed', price: 40, rank: 1, radius: 1.4, duration: 26, cooldown: 8, description: '床を転がり、近くの人が足元を気にする。' },
  topic: { label: '話題カード', icon: '💬', category: 'use', price: 60, rank: 1, radius: 2.3, duration: 18, cooldown: 8, description: '会話を始めるきっかけを作る。' },
  noise: { label: '謎の物音', icon: '🔔', category: 'use', price: 80, rank: 1, radius: 2.5, duration: 14, cooldown: 8, description: '近くの乗客が振り向き、読書や画面操作を中断することがある。' },
  marker: { label: '居場所マーカー', icon: '📍', category: 'placed', price: 100, rank: 1, radius: 3, duration: 35, cooldown: 12, description: '立つ場所を探している乗客の候補を変える。', recoverable: true },
  air: { label: '局所空調', icon: '🌬️', category: 'environment', price: 120, rank: 1, radius: 2.4, duration: 32, cooldown: 12, description: '風の当たる場所を避ける人と、好む人に分かれる。' },
} satisfies Record<string, ItemDefinition>;
export const ITEMS = {
  bottle: { label: 'ペットボトル', icon: '🧴', category: 'placed', price: 25, rank: 1, radius: 1.6, duration: 32, cooldown: 8, description: '足元を転がり、乗客がよけたり拾ったりする。', recoverable: true },
  puddle: { label: '謎の水たまり', icon: '💧', category: 'placed', price: 120, rank: 1, radius: 1.3, duration: 38, cooldown: 12, description: '気づいた乗客が遠回りする。' },
  luggage: { label: '荷物の山', icon: '🧳', category: 'placed', price: 180, rank: 2, radius: 1.2, duration: 40, cooldown: 18, description: '近くの通路で一時的に遠回りが増える。', recoverable: true },
  shake: { label: '激しい揺れ', icon: '〰', category: 'environment', price: 250, rank: 2, radius: 24, duration: 12, cooldown: 25, description: '走行中、乗客が踏ん張り、床の小物が移動する。' },
  crowd: { label: '混雑ブースト', icon: '👥', category: 'environment', price: 300, rank: 3, radius: 24, duration: 180, cooldown: 90, description: '次の途中駅で乗ってくる人数が増える。' },
  hold: { label: '運転見合わせ', icon: '⏳', category: 'environment', price: 500, rank: 3, radius: 24, duration: 20, cooldown: 90, description: '走行が一時停止し、車内の会話や焦りが変化する。' },
  manual: { label: '迷惑行動指南書', icon: '📕', category: 'training', price: 20, rank: 1, radius: 0, duration: 0, cooldown: 0, description: '登録済み乗客の次回育成費用を30%軽減する。' },
  drink: { label: '覚醒ドリンク', icon: '🥤', category: 'training', price: 55, rank: 1, radius: 0, duration: 0, cooldown: 0, description: '乗車中の育成能力の作用がこの運行中だけ25%強まる。' },
  badge: { label: '才能開花バッジ', icon: '🏅', category: 'training', price: 180, rank: 2, radius: 0, duration: 0, cooldown: 0, description: 'Lv.3以上の登録済み乗客の得意な能力を恒久的に伸ばす。' },
} satisfies Record<string, ItemDefinition>;
export type NewItemId = keyof typeof ITEMS;
export type LegacyItemId = keyof typeof LEGACY_ITEMS;
export type ItemId = NewItemId | LegacyItemId;
export const itemDefinition = (id: ItemId): ItemDefinition => Object.hasOwn(ITEMS, id)
  ? ITEMS[id as NewItemId] : LEGACY_ITEMS[id as LegacyItemId];
export const isItemId = (id: unknown): id is ItemId => typeof id === 'string' &&
  (Object.hasOwn(ITEMS, id) || Object.hasOwn(LEGACY_ITEMS, id));

export const TRAITS = {
  temper: { label: '短気', description: '不満を早めに表に出す。' },
  stubborn: { label: '頑固', description: '現在の居場所や目的を変えにくい。' },
  nuisance: { label: '迷惑度', description: '周囲の反応に気づくのが遅い。' },
  influence: { label: '影響力', description: '声や反応が周囲に伝わりやすい。' },
  competitive: { label: '闘争心', description: '応酬が始まった場面で会話を続けやすい。' },
  thickSkin: { label: '図太さ', description: '周囲の刺激で現在の行動を中断しにくい。' },
} as const;
export type TraitId = keyof typeof TRAITS;
export type Training = { level: number; traits: Partial<Record<TraitId, number>>; talent?: TraitId };
export type Temperament = { patience: number; sociability: number; personalSpace: number };
export type Trainee = {
  id: string; kind: PassengerKind; age: number; appearance: Appearance; training: Training;
  name?: string; temperament?: Temperament; discount?: boolean; spentCP?: number;
  rides?: number; specialties?: number; duels?: number; brawls?: number;
};
export type Entry = { rider: Trainee; board: number; alight: number };
export type TrainIdentity = Pick<Trainee, 'kind' | 'age' | 'appearance'> & { id?: string; temperament?: Temperament };
export type ResearchId = 'storage' | 'roster' | 'advanced';
export const RESEARCH = {
  storage: { label: '所持品枠の拡張', price: 180, rank: 2, description: '所持枠を拡張する。' },
  roster: { label: '育成記録の拡張', price: 250, rank: 2, description: '育成済み乗客の登録枠と次回の投入枠を拡張する。' },
  advanced: { label: '上級育成', price: 300, rank: 3, description: '乗客をLv.4以上に育成できる。' },
} as const;

export const INITIAL_CP = 400;
const MAX_TOTAL = 1_000_000_000;
const rankThresholds = [0, 1800, 6500, 14000, 30000];
const trainingPrices = [85, 220, 500, 1000];
export const STACK_LIMIT = 5;
const POINTS_PER_CP = 5;

const activityKeys = ['rides','specialties','duels','brawls'] as const;
export type RiderStats = Partial<Record<typeof activityKeys[number], number>>;

export type RunLedger = {
  id: string;
  openingCP: number;
  score: number;
  earnedCP: number;
  departureCP?: number;
  departureIds?: string[];
  pointsPerCP?: 8;
  trainingCP: number;
  itemCP: number;
  researchCP: number;
  settled: boolean;
  used: Partial<Record<ItemId, number>>;
  trained: string[];
  openingScore?: number;
  riderActivity?: Record<string,RiderStats>;
};

export type Profile = {
  version: 2;
  cp: number;
  lifetimeScore: number;
  completedRuns: number;
  nextRun: number;
  nextTrainee: number;
  inventory: Partial<Record<ItemId, number>>;
  roster: Trainee[];
  deployed: Partial<Record<ItemId, number>>;
  lineup: string[] | null;
  migration?: { bottles: number; cp: number; activeConverted?: boolean };
  research: ResearchId[];
  achievements: string[];
  run: RunLedger | null;
};

export type EconomyResult<T = undefined> = { ok: true; value: T } | { ok: false; reason: string };
const success = <T>(value: T): EconomyResult<T> => ({ ok: true, value });
const failure = (reason: string): EconomyResult<never> => ({ ok: false, reason });

export function createProfile(): Profile {
  return { version: 2, cp: INITIAL_CP, lifetimeScore: 0, completedRuns: 0, nextRun: 1, nextTrainee: 1,
    inventory: {}, roster: [], deployed: {}, lineup: null, research: [], achievements: [], run: null };
}

export function chaosRank(profile: Profile): number {
  return rankThresholds.filter(threshold => profile.lifetimeScore >= threshold).length;
}
export const inventoryLimit = (profile: Profile): number => Math.min(16, 8 + (chaosRank(profile) - 1) + (profile.research.includes('storage') ? 4 : 0));
export const rosterLimit = (profile: Profile): number => Math.min(20, 10 + (chaosRank(profile) - 1) * 2 + (profile.research.includes('roster') ? 4 : 0));
export const deploymentLimit = (profile: Profile): number => Math.min(10, 5 + chaosRank(profile) - 1 + (profile.research.includes('roster') ? 2 : 0));
export function inventorySlots(profile: Profile): number {
  return Object.keys(ITEMS).reduce((total, key) => {
    const id = key as NewItemId;
    return total + Math.ceil(((profile.inventory[id] ?? 0) + (profile.deployed[id] ?? 0)) / STACK_LIMIT);
  }, 0);
}
export const trainingCost = (level: number, discounted = false): number | null => {
  const price = trainingPrices[level - 1];
  return price === undefined ? null : discounted ? Math.ceil(price * .7) : price;
};
export const availableItem = (profile: Profile, id: ItemId): boolean => Object.hasOwn(ITEMS, id) &&
  chaosRank(profile) >= itemDefinition(id).rank;

export function recommendFormation(profile: Profile): string[] {
  return [...profile.roster].sort((a,b) => b.training.level-a.training.level || a.id.localeCompare(b.id))
    .slice(0, deploymentLimit(profile)).map(rider => rider.id);
}
export function setFormation(profile: Profile, ids: readonly string[]): boolean {
  if (ids.length > deploymentLimit(profile) || new Set(ids).size !== ids.length ||
    ids.some(id => !profile.roster.some(rider => rider.id === id))) return false;
  profile.lineup = [...ids];
  return true;
}
export function formation(profile: Profile, seed: string): Entry[] {
  const ids = profile.lineup ?? recommendFormation(profile);
  return ids.slice(0, deploymentLimit(profile)).flatMap((id, index) => {
    const rider = profile.roster.find(r => r.id === id);
    if (!rider) return [];
    let hash = 2166136261;
    for (const char of seed + id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    const board = index % 4;
    const alight = board + 2 + ((hash >>> 0) % (5 - board));
    return [{rider: structuredClone(rider), board, alight}];
  });
}
export function unregisterPassenger(profile: Profile, id: string): boolean {
  if (profile.run && !profile.run.settled) return false;
  const index = profile.roster.findIndex(rider => rider.id === id);
  if (index < 0) return false;
  profile.roster.splice(index, 1);
  if (profile.lineup) profile.lineup = profile.lineup.filter(candidate => candidate !== id);
  // The ledger remains historical; an unregistered rider may appear in it.
  return true;
}

export function startRun(profile: Profile, previousScore = 0): string {
  if (!integer(previousScore, 0, MAX_TOTAL)) throw new RangeError('Invalid opening score');
  if (profile.nextRun >= MAX_TOTAL) throw new RangeError('Run limit reached');
  recoverStock(profile);
  const id = `r${profile.nextRun++}`;
  profile.run = { id, openingCP: profile.cp, openingScore: previousScore, score: previousScore, earnedCP: 0, pointsPerCP: 8,
    trainingCP: 0, itemCP: 0, researchCP: 0, settled: false, used: {}, trained: [] };
  return id;
}

/** Earn on score increases only. An imported journey starts at its existing score. */
export function syncRunScore(profile: Profile, id: string, score: number): number {
  const run = profile.run;
  if (!run || run.id !== id || run.settled || !integer(score, 0, MAX_TOTAL) || score <= run.score) return 0;
  const rate = run.pointsPerCP ?? POINTS_PER_CP;
  const reward = Math.min(MAX_TOTAL - profile.cp, Math.floor(score / rate) - Math.floor(run.score / rate));
  run.score = score;
  run.earnedCP += reward;
  profile.cp += reward;
  return reward;
}

/** A passenger departure is paid once in the current run, even after save/reload. */
export function syncDepartureRewards(
  profile: Profile, runId: string, departures: readonly Pick<DepartureReward, 'passengerId' | 'reward'>[],
): number {
  const run = profile.run;
  if (!run || run.id !== runId || run.settled || !departures.length) return 0;
  const recorded = new Set(run.departureIds);
  let added = 0;
  for (const { passengerId, reward } of departures) {
    if (!/^p(?:0|[1-9]\d{0,3})$/.test(passengerId) || !integer(reward, 1, 31) || recorded.has(passengerId)) continue;
    const credit = Math.min(MAX_TOTAL - profile.cp, reward);
    profile.cp += credit;
    added += credit;
    recorded.add(passengerId);
  }
  run.departureIds = [...recorded];
  run.departureCP = (run.departureCP ?? 0) + added;
  return added;
}

/** Merge actual per-run activity totals. Repeated checkpoints never add the same activity twice. */
export function syncRiderActivity(profile: Profile, runId: string, activity: Readonly<Record<string, RiderStats>>): void {
  const run = profile.run;
  if (!run || run.id !== runId || run.settled) return;
  for (const rider of profile.roster) {
    if (!Object.hasOwn(activity, rider.id)) continue;
    const input = activity[rider.id];
    const saved = (run.riderActivity ??= {})[rider.id] ??= {};
    for (const key of activityKeys) {
      const count = input[key];
      const previous = saved[key] ?? 0;
      if (!integer(count, previous + 1, key === 'rides' ? 1 : 1000)) continue;
      rider[key] = Math.min(MAX_TOTAL, (rider[key] ?? 0) + count - previous);
      saved[key] = count;
    }
  }
}

export function settleRun(profile: Profile, id: string, score: number, events: readonly string[] = []): boolean {
  const run = profile.run;
  if (!run || run.id !== id || run.settled || !integer(score, run.score, MAX_TOTAL)) return false;
  syncRunScore(profile, id, score);
  run.settled = true;
  recoverStock(profile);
  profile.lifetimeScore = Math.min(MAX_TOTAL, profile.lifetimeScore + score);
  profile.completedRuns = Math.min(MAX_TOTAL, profile.completedRuns + 1);
  profile.achievements = [...new Set([...profile.achievements, ...events.filter(validAchievement)])].slice(0, 128);
  return true;
}

export function buyItem(profile: Profile, id: ItemId, expectedCount?: number): EconomyResult<number> {
  if (!Object.hasOwn(ITEMS, id)) return failure('販売終了、または不明なアイテム');
  const item = itemDefinition(id);
  const count = profile.inventory[id] ?? 0;
  if (expectedCount !== undefined && count !== expectedCount) return failure('所持数が変わりました');
  if (!availableItem(profile, id)) return failure(`カオスランク${item.rank}で解禁`);
  const reserved = profile.deployed[id] ?? 0;
  const currentSlots = inventorySlots(profile);
  if (currentSlots > inventoryLimit(profile) ||
      currentSlots + (Math.ceil((count + reserved + 1) / STACK_LIMIT) - Math.ceil((count + reserved) / STACK_LIMIT)) > inventoryLimit(profile)) {
    return failure('所持枠が満杯です');
  }
  if (profile.cp < item.price) return failure('CPが足りません');
  profile.cp -= item.price;
  profile.inventory[id] = count + 1;
  if (profile.run && !profile.run.settled) profile.run.itemCP += item.price;
  return success(count + 1);
}

/** Call only with a synchronous action. Failed placements leave the item untouched. */
export function useItem<T extends { applied: boolean; reason?: string }>(
  profile: Profile, id: ItemId, apply: () => T,
): EconomyResult<T> {
  if (!Object.hasOwn(ITEMS, id) || !(profile.inventory[id] ?? 0)) return failure('所持していません');
  // Reserve the item before the action so a reentrant call cannot spend it twice.
  profile.inventory[id] = (profile.inventory[id] ?? 0) - 1;
  let result: T;
  try { result = apply(); }
  catch (error) {
    profile.inventory[id] = (profile.inventory[id] ?? 0) + 1;
    throw error;
  }
  if (!result.applied) {
    profile.inventory[id] = (profile.inventory[id] ?? 0) + 1;
    return failure(result.reason || 'ここでは使えません');
  }
  if (itemDefinition(id).recoverable) profile.deployed[id] = (profile.deployed[id] ?? 0) + 1;
  const run = profile.run;
  if (run && !run.settled) run.used[id] = (run.used[id] ?? 0) + 1;
  return success(result);
}

/** Recovery must remove the placed object successfully before returning stock. */
export function refundItem(profile: Profile, id: ItemId, remove: () => boolean): EconomyResult<number> {
  if (!Object.hasOwn(ITEMS, id) || !itemDefinition(id).recoverable || !(profile.deployed[id] ?? 0)) return failure('回収できません');
  if (!remove()) return failure('配置物が見つかりません');
  profile.deployed[id] = (profile.deployed[id] ?? 0) - 1;
  const count = (profile.inventory[id] ?? 0) + 1;
  profile.inventory[id] = count;
  return success(count);
}

function recoverStock(profile: Profile): void {
  for (const [key, count] of Object.entries(profile.deployed)) {
    const id = key as ItemId;
    profile.inventory[id] = (profile.inventory[id] ?? 0) + (count ?? 0);
  }
  profile.deployed = {};
}

export function previewTrainingAid(profile: Profile, id: 'manual' | 'badge', targetId: string): EconomyResult<{savings?: number; talent?: TraitId}> {
  const target = profile.roster.find(rider => rider.id === targetId);
  if (!target) return failure('登録済み乗客に使用できます');
  if (id === 'manual') {
    const price = trainingCost(target.training.level);
    const reduced = trainingCost(target.training.level, true);
    if (price === null || reduced === null) return failure('最高ランクです');
    if (target.discount) return failure('割引は適用済みです');
    return success({savings: price-reduced});
  }
  if (target.training.level < 3) return failure('Lv.3以上で使用できます');
  if (target.training.talent) return failure('才能は解禁済みです');
  const talent = (Object.keys(TRAITS) as TraitId[]).sort((a,b) => (target.training.traits[b] ?? 0)-(target.training.traits[a] ?? 0))[0];
  return success({talent});
}

export function useTrainingAid(profile: Profile, id: 'manual' | 'badge', targetId: string): EconomyResult<Trainee> {
  const preview = previewTrainingAid(profile, id, targetId);
  if (!preview.ok) return preview;
  const target = profile.roster.find(rider => rider.id === targetId)!;
  const result = useItem(profile, id, () => {
    if (id === 'manual') target.discount = true;
    else target.training.talent = preview.value.talent;
    return {applied: true};
  });
  return result.ok ? success(structuredClone(target)) : result;
}

export function trainingOffer(profile: Profile, record?: Trainee): { price: number | null; reason: string } {
  const level = record?.training.level ?? 1;
  const price = trainingCost(level, record?.discount);
  const reason = price === null ? '最高レベルです'
    : !record && profile.roster.length >= rosterLimit(profile) ? '育成記録の登録枠が満杯です'
    : level >= 3 && !profile.research.includes('advanced') ? '上級育成の研究が必要です'
    : profile.cp < price ? `あと ${price - profile.cp} CP 必要です` : '';
  return { price, reason };
}

export function trainPassenger(profile: Profile, identity: TrainIdentity, trait: TraitId): EconomyResult<Trainee> {
  if (!Object.hasOwn(TRAITS, trait) || !validIdentity(identity)) return failure('育成対象が無効です');
  const existing = identity.id === undefined ? undefined : profile.roster.find(rider => rider.id === identity.id);
  if (identity.id !== undefined && (!existing || existing.kind !== identity.kind || existing.age !== identity.age ||
    Object.keys(existing.appearance).some(key => existing.appearance[key as keyof Appearance] !== identity.appearance[key as keyof Appearance]))) {
    return failure('育成記録と一致しません');
  }
  const { price, reason } = trainingOffer(profile, existing);
  if (price === null || reason) return failure(reason);
  const trainee: Trainee = existing ?? {
    id: `rider-${profile.nextTrainee++}`, kind: identity.kind, age: identity.age,
    appearance: { ...identity.appearance }, training: { level: 1, traits: {} },
    name: `乗客 ${profile.nextTrainee - 1}`, ...(identity.temperament ? {temperament: {...identity.temperament}} : {}),
  };
  trainee.training.level++;
  trainee.discount = false;
  trainee.spentCP = (trainee.spentCP ?? 0) + price;
  trainee.training.traits[trait] = (trainee.training.traits[trait] ?? 0) + 1;
  if (!existing) profile.roster.push(trainee);
  profile.cp -= price;
  if (profile.run && !profile.run.settled) {
    profile.run.trainingCP += price;
    if (!profile.run.trained.includes(trainee.id)) profile.run.trained.push(trainee.id);
  }
  return success(structuredClone(trainee));
}

export function research(profile: Profile, id: ResearchId): EconomyResult<ResearchId> {
  if (!Object.hasOwn(RESEARCH, id)) return failure('不明な研究');
  const entry = RESEARCH[id];
  if (profile.research.includes(id)) return failure('研究済みです');
  if (chaosRank(profile) < entry.rank) return failure(`カオスランク${entry.rank}が必要です`);
  if (profile.cp < entry.price) return failure('CPが足りません');
  profile.cp -= entry.price;
  profile.research.push(id);
  if (profile.run && !profile.run.settled) profile.run.researchCP += entry.price;
  return success(id);
}

const integer = (value: unknown, minimum: number, maximum: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const color = (value: unknown): value is string => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
const validRiderId = (value: unknown): value is string => typeof value === 'string' && /^rider-[1-9]\d{0,8}$/.test(value);
const validAchievement = (value: unknown): value is string => typeof value === 'string' && /^[a-z][a-z0-9:-]{0,63}$/.test(value);

function validIdentity(value: unknown): value is TrainIdentity {
  if (!record(value) || !['若人', '働人', '老人', '客人', '休人'].includes(String(value.kind)) ||
    !integer(value.age, 10, 90) || !record(value.appearance)) return false;
  const { skin, hair, top, bottom, style } = value.appearance;
  return color(skin) && color(hair) && color(top) && color(bottom) && integer(style, 0, 3);
}

function validTraining(value: unknown): value is Training {
  return record(value) && integer(value.level, 2, 5) && record(value.traits) &&
    Object.entries(value.traits).every(([id, points]) => Object.hasOwn(TRAITS, id) && integer(points, 1, 4)) &&
    (value.talent === undefined || typeof value.talent === 'string' && Object.hasOwn(TRAITS, value.talent) && value.level >= 3 && Object.hasOwn(value.traits, value.talent)) &&
    Object.values(value.traits).reduce<number>((sum, points) => sum + Number(points), 0) === value.level - 1;
}

function validItemCounts(value: unknown, limit: number): boolean {
  return record(value) && Object.entries(value).every(([id, count]) => isItemId(id) && integer(count, 0, limit));
}

export function serializeProfile(profile: Profile): string { return JSON.stringify(profile); }

export function restoreProfile(raw: string): Profile | null {
  if (typeof raw !== 'string' || raw.length > 50_000) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!record(value) || value.version !== 1 && value.version !== 2 || !integer(value.cp, 0, MAX_TOTAL) ||
      !integer(value.lifetimeScore, 0, MAX_TOTAL) || !integer(value.completedRuns, 0, MAX_TOTAL) ||
      !integer(value.nextRun, 1, MAX_TOTAL) || !integer(value.nextTrainee, 1, MAX_TOTAL) ||
      !Array.isArray(value.research) || value.research.length > Object.keys(RESEARCH).length ||
      !value.research.every(id => typeof id === 'string' && Object.hasOwn(RESEARCH, id)) ||
      new Set(value.research).size !== value.research.length ||
      !validItemCounts(value.inventory, value.version === 1 ? (value.research.includes('storage') ? 8 : 5) : 1000) ||
      !Array.isArray(value.achievements) || value.achievements.length > 128 ||
      !value.achievements.every(validAchievement) || !Array.isArray(value.roster) ||
      value.roster.length > 1000) return null;
    const ids = new Set<string>();
    for (const rider of value.roster) {
      if (!record(rider) || !validIdentity(rider) || !validRiderId(rider.id) || Number(rider.id.slice(6)) >= value.nextTrainee ||
        ids.has(rider.id) || !('training' in rider) || !validTraining(rider.training)) return null;
      const extras = rider as Record<string, unknown>;
      if ((extras.name !== undefined && (typeof extras.name !== 'string' || extras.name.length > 80)) ||
          (extras.discount !== undefined && typeof extras.discount !== 'boolean') ||
          (rider.temperament !== undefined && !validTemperament(rider.temperament)) ||
          !['spentCP','rides','specialties','duels','brawls'].every(key => {
            const stat = extras[key];
            return stat === undefined || integer(stat, 0, MAX_TOTAL);
          })) return null;
      ids.add(rider.id);
    }
    if (value.run !== null) {
      const run = value.run;
      if (!record(run) || run.id !== `r${value.nextRun - 1}` ||
        ![run.openingCP, run.score, run.earnedCP, run.trainingCP, run.itemCP, run.researchCP].every(v => integer(v, 0, MAX_TOTAL)) ||
        typeof run.settled !== 'boolean' || !validItemCounts(run.used, MAX_TOTAL) ||
        !Array.isArray(run.trained) || run.trained.length > 1000 ||
        !run.trained.every(id => validRiderId(id) && Number(id.slice(6)) < Number(value.nextTrainee)) ||
        new Set(run.trained).size !== run.trained.length) return null;
      if (run.riderActivity !== undefined && (!record(run.riderActivity) || Object.keys(run.riderActivity).length > 1000 ||
        Object.entries(run.riderActivity).some(([id, stats]) => !validRiderId(id) || Number(id.slice(6)) >= Number(value.nextTrainee) ||
          !record(stats) || Object.entries(stats).some(([key, n]) => !activityKeys.includes(key as typeof activityKeys[number]) ||
            !integer(n, 0, key === 'rides' ? 1 : 1000))))) return null;
      const { openingCP, earnedCP, trainingCP, itemCP, researchCP, score, departureCP, departureIds, pointsPerCP } = run as RunLedger;
      if (pointsPerCP !== undefined && (pointsPerCP !== 8 || value.version !== 2)) return null;
      if ((departureCP !== undefined || departureIds !== undefined) && (value.version !== 2 ||
          !integer(departureCP, 0, MAX_TOTAL) || !Array.isArray(departureIds) || departureIds.length > 250 ||
          departureCP > departureIds.length * 31 || new Set(departureIds).size !== departureIds.length ||
          !departureIds.every(id => typeof id === 'string' && /^p(?:0|[1-9]\d{0,3})$/.test(id)))) return null;
      if ((run.openingScore !== undefined && !integer(run.openingScore, 0, score)) ||
        earnedCP > Math.floor(score / (value.version === 1 ? 8 : pointsPerCP ?? POINTS_PER_CP)) ||
        !run.settled && value.cp !== openingCP + earnedCP + (departureCP ?? 0) - trainingCP - itemCP - researchCP) return null;
    }
    if (value.version === 1) return migrateProfile(value as unknown as Profile);
    if (!validItemCounts(value.deployed, 1000) || Object.entries(value.deployed as Record<string,number>).some(([id, count]) =>
      count > 0 && (!Object.hasOwn(ITEMS, id) || !itemDefinition(id as ItemId).recoverable)) ||
      Object.keys(value.inventory as object).some(id => !Object.hasOwn(ITEMS, id)) ||
      !(value.lineup === null || Array.isArray(value.lineup) && value.lineup.length <= 10 &&
        value.lineup.every(id => typeof id === 'string' && ids.has(id)) &&
        new Set(value.lineup).size === value.lineup.length)) return null;
    if (value.migration !== undefined && (!record(value.migration) || !integer(value.migration.cp,0,MAX_TOTAL) ||
      !integer(value.migration.bottles,0,1000) ||
      value.migration.activeConverted !== undefined && typeof value.migration.activeConverted !== 'boolean')) return null;
    return value as Profile;
  } catch { return null; }
}

function validTemperament(value: unknown): value is Temperament {
  return record(value) && ['patience','sociability','personalSpace'].every(key =>
    typeof value[key] === 'number' && Number.isFinite(value[key]) && Number(value[key]) >= 0 && Number(value[key]) <= 3);
}

function migrateProfile(profile: Profile): Profile {
  const bottles = profile.inventory.can ?? 0;
  const refund = (['topic','noise','marker','air'] as const).reduce((cp, id) =>
    cp + (profile.inventory[id] ?? 0) * LEGACY_ITEMS[id].price, 0);
  const credit = Math.min(MAX_TOTAL-profile.cp, refund);
  profile.version = 2;
  profile.inventory.bottle = (profile.inventory.bottle ?? 0) + bottles;
  for (const id of Object.keys(LEGACY_ITEMS) as LegacyItemId[]) delete profile.inventory[id];
  profile.cp += credit;
  if (profile.run && !profile.run.settled) profile.run.openingCP += credit;
  profile.deployed = {};
  profile.lineup = null;
  profile.migration = {bottles, cp: credit};
  return profile;
}

/** Import only active recoverable objects during the v1 envelope transition. */
export function reserveLegacyPlacements(profile: Profile, kinds: readonly ItemId[]): void {
  if (!profile.migration || profile.migration.activeConverted) return;
  profile.migration.activeConverted = true;
  for (const item of kinds) {
    const id = item === 'can' ? 'bottle' : item;
    if (id === 'bottle' || id === 'luggage') profile.deployed[id] = (profile.deployed[id] ?? 0) + 1;
  }
  if (profile.run?.settled) recoverStock(profile);
}
