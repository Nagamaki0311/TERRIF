import type { Appearance, PassengerKind } from './sim';

export type ItemDefinition = {
  label: string;
  icon: string;
  category: 'placed' | 'use' | 'environment';
  price: number;
  rank: number;
  radius: number;
  duration: number;
  cooldown: number;
  description: string;
  recoverable?: boolean;
};

export const ITEMS = {
  can: { label: '空き缶', icon: '🥫', category: 'placed', price: 40, rank: 1, radius: 1.4, duration: 26, cooldown: 8, description: '床を転がり、近くの人が足元を気にする。' },
  bottle: { label: 'ペットボトル', icon: '🧴', category: 'placed', price: 60, rank: 1, radius: 1.6, duration: 32, cooldown: 8, description: '足元を転がり、乗客がよけたり拾ったりする。' },
  puddle: { label: '謎の水たまり', icon: '💧', category: 'placed', price: 120, rank: 1, radius: 1.3, duration: 38, cooldown: 12, description: '気づいた乗客が遠回りする。' },
  topic: { label: '話題カード', icon: '💬', category: 'use', price: 60, rank: 1, radius: 2.3, duration: 18, cooldown: 8, description: '会話を始めるきっかけを作る。' },
  noise: { label: '謎の物音', icon: '🔔', category: 'use', price: 80, rank: 1, radius: 2.5, duration: 14, cooldown: 8, description: '近くの乗客が振り向き、読書や画面操作を中断することがある。' },
  marker: { label: '居場所マーカー', icon: '📍', category: 'placed', price: 100, rank: 1, radius: 3, duration: 35, cooldown: 12, description: '立つ場所を探している乗客の候補を変える。', recoverable: true },
  air: { label: '局所空調', icon: '🌬️', category: 'environment', price: 120, rank: 1, radius: 2.4, duration: 32, cooldown: 12, description: '風の当たる場所を避ける人と、好む人に分かれる。' },
  luggage: { label: '荷物の山', icon: '🧳', category: 'placed', price: 180, rank: 2, radius: 1.2, duration: 40, cooldown: 18, description: '近くの通路で一時的に遠回りが増える。', recoverable: true },
  shake: { label: '激しい揺れ', icon: '〰', category: 'environment', price: 250, rank: 2, radius: 24, duration: 12, cooldown: 25, description: '走行中、乗客が踏ん張り、床の小物が移動する。' },
  crowd: { label: '混雑ブースト', icon: '👥', category: 'environment', price: 300, rank: 3, radius: 24, duration: 180, cooldown: 90, description: '次の途中駅で乗ってくる人数が増える。' },
  hold: { label: '運転見合わせ', icon: '⏳', category: 'environment', price: 500, rank: 3, radius: 24, duration: 20, cooldown: 90, description: '走行が一時停止し、車内の会話や焦りが変化する。' },
} satisfies Record<string, ItemDefinition>;
export type ItemId = keyof typeof ITEMS;

export const TRAITS = {
  temper: { label: '短気', description: '不満を早めに表に出す。' },
  stubborn: { label: '頑固', description: '現在の居場所や目的を変えにくい。' },
  nuisance: { label: '迷惑度', description: '周囲の反応に気づくのが遅い。' },
  influence: { label: '影響力', description: '声や反応が周囲に伝わりやすい。' },
  competitive: { label: '闘争心', description: '応酬が始まった場面で会話を続けやすい。' },
  thickSkin: { label: '図太さ', description: '周囲の刺激で現在の行動を中断しにくい。' },
} as const;
export type TraitId = keyof typeof TRAITS;
export type Training = { level: number; traits: Partial<Record<TraitId, number>> };
export type Trainee = { id: string; kind: PassengerKind; age: number; appearance: Appearance; training: Training };
export type TrainIdentity = Pick<Trainee, 'kind' | 'age' | 'appearance'> & { id?: string };
export type ResearchId = 'storage' | 'roster' | 'advanced';
export const RESEARCH = {
  storage: { label: '所持品枠の拡張', price: 180, rank: 2, description: '各アイテムの上限を5個から8個にする。' },
  roster: { label: '育成記録の拡張', price: 250, rank: 2, description: '育成済み乗客の登録枠を8人から12人にする。' },
  advanced: { label: '上級育成', price: 300, rank: 3, description: '乗客をLv.4以上に育成できる。' },
} as const;

export const INITIAL_CP = 400;
const MAX_TOTAL = 1_000_000_000;
const rankThresholds = [0, 1800, 6500, 14000, 30000];
const trainingPrices = [100, 250, 600, 1200];

export type RunLedger = {
  id: string;
  openingCP: number;
  score: number;
  earnedCP: number;
  trainingCP: number;
  itemCP: number;
  researchCP: number;
  settled: boolean;
  used: Partial<Record<ItemId, number>>;
  trained: string[];
};

export type Profile = {
  version: 1;
  cp: number;
  lifetimeScore: number;
  completedRuns: number;
  nextRun: number;
  nextTrainee: number;
  inventory: Partial<Record<ItemId, number>>;
  roster: Trainee[];
  research: ResearchId[];
  achievements: string[];
  run: RunLedger | null;
};

export type EconomyResult<T = undefined> = { ok: true; value: T } | { ok: false; reason: string };
const success = <T>(value: T): EconomyResult<T> => ({ ok: true, value });
const failure = (reason: string): EconomyResult<never> => ({ ok: false, reason });

export function createProfile(): Profile {
  return { version: 1, cp: INITIAL_CP, lifetimeScore: 0, completedRuns: 0, nextRun: 1, nextTrainee: 1,
    inventory: {}, roster: [], research: [], achievements: [], run: null };
}

export function chaosRank(profile: Profile): number {
  return rankThresholds.filter(threshold => profile.lifetimeScore >= threshold).length;
}
export const inventoryLimit = (profile: Profile): number => profile.research.includes('storage') ? 8 : 5;
export const rosterLimit = (profile: Profile): number => profile.research.includes('roster') ? 12 : 8;
export const trainingCost = (level: number): number | null => trainingPrices[level - 1] ?? null;
export const availableItem = (profile: Profile, id: ItemId): boolean => chaosRank(profile) >= ITEMS[id].rank;

export function startRun(profile: Profile, previousScore = 0): string {
  if (!integer(previousScore, 0, MAX_TOTAL)) throw new RangeError('Invalid opening score');
  if (profile.nextRun >= MAX_TOTAL) throw new RangeError('Run limit reached');
  const id = `r${profile.nextRun++}`;
  profile.run = { id, openingCP: profile.cp, score: previousScore, earnedCP: 0,
    trainingCP: 0, itemCP: 0, researchCP: 0, settled: false, used: {}, trained: [] };
  return id;
}

/** Earn on score increases only. An imported journey starts at its existing score. */
export function syncRunScore(profile: Profile, id: string, score: number): number {
  const run = profile.run;
  if (!run || run.id !== id || run.settled || !integer(score, 0, MAX_TOTAL) || score <= run.score) return 0;
  const reward = Math.min(MAX_TOTAL - profile.cp, Math.floor(score / 8) - Math.floor(run.score / 8));
  run.score = score;
  run.earnedCP += reward;
  profile.cp += reward;
  return reward;
}

export function settleRun(profile: Profile, id: string, score: number, events: readonly string[] = []): boolean {
  const run = profile.run;
  if (!run || run.id !== id || run.settled || !integer(score, run.score, MAX_TOTAL)) return false;
  syncRunScore(profile, id, score);
  run.settled = true;
  profile.lifetimeScore = Math.min(MAX_TOTAL, profile.lifetimeScore + score);
  profile.completedRuns = Math.min(MAX_TOTAL, profile.completedRuns + 1);
  profile.achievements = [...new Set([...profile.achievements, ...events.filter(validAchievement)])].slice(0, 128);
  return true;
}

export function buyItem(profile: Profile, id: ItemId, expectedCount?: number): EconomyResult<number> {
  if (!Object.hasOwn(ITEMS, id)) return failure('不明なアイテム');
  const item = ITEMS[id];
  const count = profile.inventory[id] ?? 0;
  if (expectedCount !== undefined && count !== expectedCount) return failure('所持数が変わりました');
  if (!availableItem(profile, id)) return failure(`カオスランク${item.rank}で解禁`);
  if (count >= inventoryLimit(profile)) return failure('所持上限です');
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
  const run = profile.run;
  if (run && !run.settled) run.used[id] = (run.used[id] ?? 0) + 1;
  return success(result);
}

/** Recovery must remove the placed object successfully before returning stock. */
export function refundItem(profile: Profile, id: ItemId, remove: () => boolean): EconomyResult<number> {
  if (!Object.hasOwn(ITEMS, id) || !(ITEMS[id] as ItemDefinition).recoverable) return failure('回収できません');
  const count = profile.inventory[id] ?? 0;
  if (count >= inventoryLimit(profile)) return failure('所持上限です');
  if (!remove()) return failure('配置物が見つかりません');
  profile.inventory[id] = count + 1;
  return success(count + 1);
}

export function trainPassenger(profile: Profile, identity: TrainIdentity, trait: TraitId): EconomyResult<Trainee> {
  if (!Object.hasOwn(TRAITS, trait) || !validIdentity(identity)) return failure('育成対象が無効です');
  const existing = identity.id === undefined ? undefined : profile.roster.find(rider => rider.id === identity.id);
  if (identity.id !== undefined && (!existing || existing.kind !== identity.kind || existing.age !== identity.age ||
    Object.keys(existing.appearance).some(key => existing.appearance[key as keyof Appearance] !== identity.appearance[key as keyof Appearance]))) {
    return failure('育成記録と一致しません');
  }
  if (!existing && profile.roster.length >= rosterLimit(profile)) return failure('育成記録の登録枠が満杯です');
  const level = existing?.training.level ?? 1;
  const price = trainingCost(level);
  if (price === null) return failure('最高ランクです');
  if (level >= 3 && !profile.research.includes('advanced')) return failure('上級育成の研究が必要です');
  if (profile.cp < price) return failure('CPが足りません');
  const trainee: Trainee = existing ?? {
    id: `rider-${profile.nextTrainee++}`, kind: identity.kind, age: identity.age,
    appearance: { ...identity.appearance }, training: { level: 1, traits: {} },
  };
  trainee.training.level++;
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
    Object.values(value.traits).reduce<number>((sum, points) => sum + Number(points), 0) === value.level - 1;
}

function validItemCounts(value: unknown, limit: number): boolean {
  return record(value) && Object.entries(value).every(([id, count]) => Object.hasOwn(ITEMS, id) && integer(count, 0, limit));
}

export function serializeProfile(profile: Profile): string { return JSON.stringify(profile); }

export function restoreProfile(raw: string): Profile | null {
  if (typeof raw !== 'string' || raw.length > 50_000) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!record(value) || value.version !== 1 || !integer(value.cp, 0, MAX_TOTAL) ||
      !integer(value.lifetimeScore, 0, MAX_TOTAL) || !integer(value.completedRuns, 0, MAX_TOTAL) ||
      !integer(value.nextRun, 1, MAX_TOTAL) || !integer(value.nextTrainee, 1, MAX_TOTAL) ||
      !Array.isArray(value.research) || value.research.length > Object.keys(RESEARCH).length ||
      !value.research.every(id => typeof id === 'string' && Object.hasOwn(RESEARCH, id)) ||
      new Set(value.research).size !== value.research.length ||
      !validItemCounts(value.inventory, value.research.includes('storage') ? 8 : 5) ||
      !Array.isArray(value.achievements) || value.achievements.length > 128 ||
      !value.achievements.every(validAchievement) || !Array.isArray(value.roster) ||
      value.roster.length > (value.research.includes('roster') ? 12 : 8)) return null;
    const ids = new Set<string>();
    for (const rider of value.roster) {
      if (!record(rider) || !validIdentity(rider) || typeof rider.id !== 'string' ||
        !/^rider-[1-9]\d{0,8}$/.test(rider.id) || Number(rider.id.slice(6)) >= value.nextTrainee ||
        ids.has(rider.id) || !('training' in rider) || !validTraining(rider.training)) return null;
      ids.add(rider.id);
    }
    if (value.run !== null) {
      const run = value.run;
      if (!record(run) || run.id !== `r${value.nextRun - 1}` ||
        ![run.openingCP, run.score, run.earnedCP, run.trainingCP, run.itemCP, run.researchCP].every(v => integer(v, 0, MAX_TOTAL)) ||
        typeof run.settled !== 'boolean' || !validItemCounts(run.used, MAX_TOTAL) ||
        !Array.isArray(run.trained) || run.trained.length > ids.size ||
        !run.trained.every(id => typeof id === 'string' && ids.has(id)) ||
        new Set(run.trained).size !== run.trained.length) return null;
      const { openingCP, earnedCP, trainingCP, itemCP, researchCP, score } = run as RunLedger;
      if (earnedCP > Math.floor(score / 8) ||
        !run.settled && value.cp !== openingCP + earnedCP - trainingCP - itemCP - researchCP) return null;
    }
    return value as Profile;
  } catch { return null; }
}
