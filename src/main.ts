import './style.css';
import { GameAudio } from './audio.ts';
import type { AudioOperation } from './audio.ts';
import { createWorld, recordRiderBoarded, tick, applyItem, previewItem, removeItem, itemKindOf, serializeWorld, restoreWorld, STATIONS, journeyScore, incidentLevel, passengerValue, HIGH_DEPARTURE_REWARD } from './sim.ts';
import type { Incident, World, Passenger, Tool, Vec } from './sim.ts';
import { TrainScene } from './scene.ts';
import { usesCartoonSound } from './cartoon.ts';
import { drawCharacter } from './character-rig.ts';
import {
  ITEMS, TRAITS, RESEARCH, availableItem, inventoryLimit, inventorySlots, rosterLimit, deploymentLimit, formation, itemDefinition, STACK_LIMIT, reserveLegacyPlacements, createProfile, restoreProfile, serializeProfile, buyItem, useItem,
  refundItem, trainPassenger, syncRunScore, syncDepartureRewards, syncRiderActivity, settleRun, chaosRank, trainingOffer, research, startRun,
  setFormation, recommendFormation, unregisterPassenger, previewTrainingAid, useTrainingAid,
} from './economy.ts';
import type { ItemId, TraitId, ResearchId, ItemDefinition, Profile, Trainee } from './economy.ts';

// ===== SECTION: Session and stable interface =====
const LEGACY_SAVE_KEY = 'manin-densha.sim.v1';
const SAVE_KEY = 'manin-densha.session.v3';
const CINEMATIC_KEY = 'manin-densha.cinematic';
const REDUCED_KEY = 'manin-densha.reduced-effects';
let cinematicEnabled = true;
let reducedEffects = false;
try {
  cinematicEnabled = localStorage.getItem(CINEMATIC_KEY) !== 'off';
  reducedEffects = localStorage.getItem(REDUCED_KEY) === 'on';
} catch { /* Defaults remain available. */ }
document.documentElement.classList.toggle('reduced-effects',reducedEffects);
const SPEED_KEY = 'manin-densha.speed';
let speed = 2;
try { const storedSpeed = Number(localStorage.getItem(SPEED_KEY)); if ([1, 2, 3, 4].includes(storedSpeed)) speed = storedSpeed; } catch { /* Speed remains available without storage. */ }
const audio = new GameAudio();
const app = document.querySelector<HTMLDivElement>('#app')!;
const randomSeed = (): string => `TRAIN-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase()}`;
function matchingSession(profile: Profile, candidate: World): boolean {
  const ledger = profile.run;
  const score = journeyScore(candidate).score;
  if (!ledger || ledger.score > score || ledger.settled !== Boolean(candidate.outcome) ||
      (ledger.settled && ledger.score !== score)) return false;
  const rewards = candidate.departureRewards ?? [];
  const paid = ledger.departureIds ?? [];
  if (paid.length > rewards.length || ledger.settled && paid.length !== rewards.length ||
      paid.some((id,index) => id !== rewards[index].passengerId)) return false;
  const paidMaximum = rewards.slice(0,paid.length).reduce((sum, entry) => sum + entry.reward,0);
  if ((ledger.departureCP ?? 0) > paidMaximum) return false;
  for (const id of ['bottle', 'luggage'] as const) {
    const count = (candidate.items ?? []).filter(entry => (entry.kind === 'can' ? 'bottle' : entry.kind) === id).length
      + (candidate.recoveredItems ?? []).filter(entry => entry.kind === id).length;
    if ((profile.deployed[id] ?? 0) !== count) return false;
  }
  const identities = new Set<string>();
  for (const person of candidate.passengers) {
    if (!person.profileId && !person.training) continue;
    if (!person.profileId || !person.training || identities.has(person.profileId)) return false;
    identities.add(person.profileId);
    const record = profile.roster.find(entry => entry.id === person.profileId);
    if (!record || record.kind !== person.kind || record.age !== person.age || person.training.level !== record.training.level) return false;
    if ((Object.keys(record.appearance) as (keyof Passenger['appearance'])[]).some(key => record.appearance[key] !== person.appearance[key])) return false;
    if (person.training.talent !== record.training.talent ||
        Object.keys(TRAITS).some(key => record.training.traits[key as TraitId] !== person.training!.traits[key as TraitId])) return false;
  }
  return true;
}
let profile = createProfile();
let restored: World | null = null;
let saveBlocked = false;
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw !== null) {
    const stored = JSON.parse(raw);
    const loaded = stored.version === 1 && typeof stored.profile === 'string' ? restoreProfile(stored.profile) : null;
    const journey = stored.version === 1 && typeof stored.world === 'string' ? restoreWorld(stored.world) : null;
    if (loaded && journey && JSON.parse(stored.profile).version === 1) {
      reserveLegacyPlacements(loaded, (journey.items ?? []).map(entry => entry.kind));
    }
    if (loaded && journey && matchingSession(loaded,journey)) { profile = loaded; restored = journey; }
    else saveBlocked = true;
  } else {
    const previous = localStorage.getItem(LEGACY_SAVE_KEY);
    restored = previous === null ? null : restoreWorld(previous);
    if (previous !== null && !restored) saveBlocked = true;
  }
} catch { saveBlocked = true; }
let world = restored ?? createWorld(randomSeed());
if (restored) world.paused = true;
if (!profile.run) startRun(profile, journeyScore(world).score);
let selectedId: string | null = null;
let rosterSelection: string | null = null;
let nextSeed = world.seed;
let pendingUnregister: string | null = null;
let previousLineup = world.rosterSchedule?.map(entry => entry.profileId) ?? null;
let reclaimedThisRun = 0;
let followId: string | null = null;
let item: ItemId | null = null;
let checkedScore = -1;
let displayedCinematic = false;
let pendingPurchase: ItemId | null = null;
let lastEarnSound = -5000;
let holdWasActive = false;
let resumeAfterMenu = false;
let resultShown = false;
let accumulator = 0;
let lastFrame = performance.now();
let lastHud = 0;
let lastSave = performance.now();
let lastEventSound = -8000;
let lastDoorSound = -1000;
const seenPromotions=new Map<string,number>();
const seenSpecialStages = new Map<string,string>();
const heardSettlements = new Set<string>();
let activeCutinTimer: ReturnType<typeof setTimeout> | undefined;
let cutinActive = false;
let departureCursor = world.departureRewards?.length ?? 0;
let departureNoticeTimer: ReturnType<typeof setTimeout> | undefined;
let announcedDepartureCP = profile.run?.departureCP ?? 0;
let departureBatchCP = 0;
const highDepartureStations = new Set<number>();
let departureBatch: NonNullable<World['departureRewards']> = [];
let lastCutinAt=-Infinity;
let observedIncidentId = world.incidents.at(-1)?.id ?? '';
let observedPhase = world.phase;
let noticeUntil = 0;
const activityNames: Record<Passenger['activity'], string> = { idle: '周囲を見ている', phone: 'スマホを見る', read: '読書', chat: '会話', sleep: '居眠り', bagadjust: '荷物を直す', yield: '道を譲る' };
const intentNames: Record<Passenger['intent'], string> = { seat: '座れる場所を探す', stand: '立つ場所を探す', exit: '出口へ向かう', friend: '同行者へ向かう', avoid: '居心地のよい場所を探す' };
const toolNames: Record<Tool, string> = { guide: '誘導', spark: '話題', draft: '空調', attention: '注目' };
const stageNames: Record<string,string> = {omen:'予兆',developing:'展開中',peak:'最高潮',settling:'収束へ'};
const escape = (value: string | number): string => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!));
const clock = (time: number): string => `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(Math.floor(time % 60)).padStart(2, '0')}`;
app.innerHTML = `<main class="sim-app">
  <header class="topbar"><h1><span aria-hidden="true">満</span>満員電車</h1><div class="toolbar"><span class="run-clock"><b id="clock">00:00</b><small> / 35:00</small></span><select id="speed-select" aria-label="運行速度">${[1, 2, 3, 4].map(rate => `<option value="${rate}" ${rate === speed ? 'selected' : ''}>${rate}倍</option>`).join('')}</select><button id="pause-toggle" aria-label="一時停止">停止</button><button id="menu-open" aria-label="メニューを開く">メニュー</button></div></header>
  <section class="journey" aria-label="運行状況"><strong id="route"></strong><span id="phase"></span><span id="condition"></span><strong id="wallet" class="wallet"></strong></section>
  <div id="resume-banner" class="resume-banner" ${restored ? '' : 'hidden'}><span>中断した運行があります</span><button id="resume-run">再開</button><button id="fresh-run">新規</button></div>
  <section class="carriage" aria-label="リアルタイムの車内"><canvas id="train-scene" tabindex="0" aria-label="車内。ドラッグで移動、乗客をタップして選択。キーボード操作はメニューの乗客一覧から利用できます。">車内の乗客を観察します。メニューから乗客一覧を開けます。</canvas>
    <div class="view-controls" role="group" aria-label="表示倍率"><button id="zoom-in" aria-label="拡大">＋</button><button id="zoom-out" aria-label="縮小">−</button><button id="view-close" aria-pressed="false">近く</button><button id="view-reset" aria-pressed="false">全体</button></div>
    <button id="skip-cinematic" class="skip-cinematic" hidden>演出をスキップ</button>
    <ol id="incident-feed" class="incident-feed" aria-label="最近の出来事"></ol>
    <section id="passenger-card" class="passenger-card" aria-label="選択した乗客" hidden><div class="passenger-heading"><strong id="passenger-name"></strong><button id="clear-passenger" aria-label="乗客の選択を解除">×</button></div><p id="passenger-intent"></p><p id="passenger-reaction"></p><p id="passenger-value" class="passenger-value"></p><div class="passenger-actions"><button id="follow-passenger" aria-pressed="false">追う</button><button id="train-selected">育成</button></div></section>
    <section id="departure-notice" class="departure-notice" aria-live="polite" hidden></section>
    <p id="notice" class="notice" role="status" hidden></p>
  </section>
  <footer class="intervention-panel"><div class="intervention-hint"><span id="tool-hint">乗客を選んで育成するか、所持品からアイテムを使えます。</span><button id="apply-selected" hidden>選択した乗客に使用</button><button id="cancel-tool" hidden>取り消す</button></div><div class="tools" role="group" aria-label="運行管理"><button id="open-shop">ショップ</button><button id="open-bag">所持品</button><button id="open-training">乗客・育成</button><button id="open-research">研究</button></div></footer>
</main>
<dialog id="menu-dialog" aria-labelledby="menu-title"><header class="dialog-header"><h2 id="menu-title">メニュー</h2><strong id="modal-wallet" class="wallet"></strong><button id="menu-close" aria-label="メニューを閉じる">×</button></header><nav class="menu-tabs" aria-label="メニュー項目"><button data-panel="prepare">次回運行</button><button data-panel="help">使い方</button><button data-panel="people">乗客・育成</button><button data-panel="shop">ショップ</button><button data-panel="bag">所持品</button><button data-panel="research">研究</button><button data-panel="record">記録</button><button data-panel="settings">設定</button></nav>
  <p id="management-status" class="management-status" role="status" hidden></p>
  <section data-content="help"><p>乗客は自分で歩き、座席を探し、周囲に反応します。車内の出来事と実際に降車した乗客の価値からCPを獲得し、育成やアイテムに使えます。CPを消費しても運行スコアは減りません。</p><dl class="help-tools"><div><dt>乗客・育成</dt><dd>乗客をタップするか、一覧から選んで育成します。</dd></div><div><dt>ショップと所持品</dt><dd>購入したアイテムは所持品に入ります。使うものを選び、車内で効果を与えたい場所を指定します。取り消しても消費されません。</dd></div><div><dt>運行をまたぐ成長</dt><dd>CP、未使用のアイテム、育成済みの乗客は、次の運行に引き継ぎます。</dd></div></dl><p>メニューを開くと一時停止します。画面を離れたときも運行を止めて保存します。</p></section>
  <section data-content="people" hidden><label for="passenger-list">乗客を選択</label><select id="passenger-list" size="5"></select><p id="list-detail"></p><button id="show-passenger" class="primary">車内で見る</button><div id="training-list" class="management-list"></div><details id="trained-roster" open><summary>育成済み乗客</summary><div id="trained-list" class="management-list"></div></details></section>
  <section data-content="prepare" hidden><p id="preparation-summary"></p><form id="prepare-run-form"><label for="next-seed">次回の運行シード</label><input id="next-seed" maxlength="80" value="${escape(nextSeed)}"><div class="prepare-actions"><button type="button" data-formation-action="recommend">おすすめ編成</button><button type="button" data-formation-action="previous">前回編成</button><button type="submit" class="primary">運行を開始</button></div></form><p id="deployment-usage"></p><div id="formation-list" class="management-list"></div></section>
  <section data-content="shop" hidden><div id="shop-list" class="management-list"></div></section>
  <section data-content="bag" hidden><p id="inventory-capacity"></p><div id="inventory-list" class="management-list"></div><h3>使用中</h3><div id="active-items" class="management-list"></div></section>
  <section data-content="research" hidden><div id="research-list" class="management-list"></div></section>
  <section data-content="settings" hidden><p class="muted">新規運行は終着到着まで定時19分。運行速度は画面上部の1〜4倍から選べます。</p><div class="settings-grid"><label>音を有効にする<input id="sound-enabled" type="checkbox" ${audio.muted ? '' : 'checked'}></label><label>自動カメラ演出<input id="cinematic-enabled" type="checkbox" ${cinematicEnabled ? 'checked' : ''}></label><label>演出を軽減<input id="reduce-effects" type="checkbox" ${reducedEffects ? 'checked' : ''}></label><label>BGM<input id="music-enabled" type="checkbox" ${audio.musicEnabled ? 'checked' : ''}></label><label>音量<input id="volume" type="range" min="0" max="1" step="0.01" value="${audio.volume}"></label></div><form id="new-run-form"><label class="seed-label" for="seed-input">新しい運行のシード</label><input id="seed-input" maxlength="80" value="${escape(world.seed)}"><button id="new-run" class="primary" type="submit">新しい運行を始める</button></form><p class="muted">同じシードで乗客や初期条件を再現できます。再開中の運行は置き換わります。</p></section>
  <section data-content="record" hidden><div id="outcome"></div><ol id="journey-record" class="journey-record"></ol></section>
</dialog>`;
const element = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
function setText(id: string, value: string): void {
  const node = element(id);
  if (node.textContent !== value) node.textContent = value;
}
function setAttribute(node: HTMLElement, name: string, value: string): void {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}
const dialog = element<HTMLDialogElement>('menu-dialog');
const canvas = element<HTMLCanvasElement>('train-scene');
const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
const usesSceneAudio = (event: Incident): boolean => !reducedEffects && !motionPreference.matches && usesCartoonSound(event);
const scene = new TrainScene(canvas, {
  onSelect(id) { selectedId = id; rosterSelection = null; if (id) operation('select'); else operation('cancel'); updateHud(); },
  onPoint(point, id) { applySelectedItem(point, id); },
  onViewChange() { followId = null; updateViewControls(); },
  onCartoonBeat(beat, scale) {
    if (!world.paused && !document.hidden) audio.playCartoon(beat, scale);
  },
});
scene.setCinematicEnabled(cinematicEnabled && !reducedEffects);
scene.setEffectsReduced(reducedEffects);
void scene.loadAtlas('art/passengers/atlas.json');
function updateViewControls(): void {
  element('view-close').setAttribute('aria-pressed', String(scene.getViewMode() === 'close'));
  element('view-reset').setAttribute('aria-pressed', String(scene.getViewMode() === 'overview'));
}
updateViewControls();
function unlock(): void { void audio.unlock().catch(() => notify('音を読み込めませんでした。設定から再度お試しください。')); }
function operation(kind: AudioOperation): void { unlock(); audio.playOperation(kind); }
function notify(message: string): void { element('notice').textContent = message; element('notice').hidden = false; noticeUntil = performance.now() + 3500; }
function reconcileRecoveredItems(): void {
  for (const recovered of world.recoveredItems ?? []) {
    if (refundItem(profile, recovered.kind, () => true).ok) reclaimedThisRun++;
  }
  if (world.recoveredItems?.length) world.recoveredItems = [];
}
let lastSavedSession: string | undefined;
function save(): void {
  reconcileRecoveredItems();
  const run = profile.run;
  if (run) {
    const score = journeyScore(world).score;
    syncRunScore(profile,run.id,score);
    syncDepartureRewards(profile,run.id,world.departureRewards ?? []);
    syncRiderActivity(profile,run.id,world.riderActivity ?? {});
    if (world.outcome) settleRun(profile,run.id,score,world.incidentTypes);
  }
  if (saveBlocked) return;
  try {
    const session = JSON.stringify({ version: 1, world: serializeWorld(world), profile: serializeProfile(profile) });
    // A cleared or externally changed key must still be written, even when the local state is identical.
    if (session === lastSavedSession && localStorage.getItem(SAVE_KEY) === session) return;
    localStorage.setItem(SAVE_KEY, session);
    lastSavedSession = session;
  } catch {
    notify('保存できませんでした。現在の運行はこの画面で続けられます。');
  }
}
function clearItem(): void {
  item = null;
  scene.setPlacementPreview(null);
}
function pause(paused: boolean): void {
  world.paused = paused || !!world.outcome;
  if (!world.paused) element('resume-banner').hidden = true;
  accumulator = 0;
  lastFrame = performance.now();
  clearItem();
  updateHud();
}
function selected(): Passenger | undefined { return world.passengers.find(passenger => passenger.id === selectedId); }
function applySelectedItem(point: Vec, targetId?: string): void {
  const chosen = item;
  if (!chosen || world.paused || world.outcome || dialog.open) {
    operation('invalid'); notify('運行を再開してから使用できます。'); return;
  }
  let message = '所持していないアイテムです。';
  const result = useItem(profile, chosen, () => {
    const effect = applyItem(world, chosen, point, targetId);
    message = effect.message;
    return { ...effect, reason: effect.message };
  });
  const applied = result.ok;
  if (!result.ok) message = result.reason;
  operation(applied ? chosen === 'shake' ? 'shake' : chosen === 'hold' ? 'hold' : chosen === 'bottle' ? 'roll' : 'item' : 'invalid');
  notify(message);
  if (applied) { clearItem(); save(); }
  updateHud();
}
function setPanel(panel: string): void {
  dialog.querySelectorAll<HTMLElement>('[data-content]').forEach(section => { section.hidden = section.dataset.content !== panel; });
  dialog.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.panel === panel)));
  if (panel !== 'shop') pendingPurchase = null;
  if (panel !== 'people') pendingUnregister = null;
  if (panel === 'prepare') updatePreparation();
  if (panel === 'people') updatePeople();
  if (panel === 'record') updateRecord();
  if (['shop', 'bag', 'research'].includes(panel)) updateManagement(panel);
}
function openMenu(panel = 'help'): void {
  if (!dialog.open) { element('management-status').hidden = true; resumeAfterMenu = !world.paused && !world.outcome; pause(true); dialog.showModal(); }
  setPanel(panel);
}
function closeMenu(): void {
  dialog.close();
  pendingPurchase = null;
  if (resumeAfterMenu && !document.hidden && !world.outcome) pause(false);
  resumeAfterMenu = false;
  element('menu-open').focus();
}
function newRun(seed: string): void {
  const chosenSeed = seed.trim().slice(0, 80) || randomSeed();
  world = createWorld(chosenSeed, formation(profile, chosenSeed));
  rosterSelection = null;
  // An explicitly empty deployment must remain distinguishable from an old save with no schedule.
  world.rosterSchedule ??= [];
  previousLineup = world.rosterSchedule.map(entry => entry.profileId);
  if (profile.lineup === null && previousLineup.length) setFormation(profile,previousLineup);
  reclaimedThisRun = 0;
  pendingUnregister = null;
  nextSeed = chosenSeed;
  selectedId = null; followId = null; clearItem(); resultShown = false; checkedScore = -1;
  startRun(profile);
  seenPromotions.clear(); seenSpecialStages.clear(); heardSettlements.clear(); closeCutin();
  departureCursor = 0;
  announcedDepartureCP = 0;
  departureBatchCP = 0;
  highDepartureStations.clear();
  departureBatch = [];
  if (departureNoticeTimer) clearTimeout(departureNoticeTimer);
  element('departure-notice').hidden = true;
  observedIncidentId = ''; observedPhase = world.phase; lastEventSound = -8000; lastDoorSound = -1000; lastCutinAt = -Infinity;
  accumulator = 0; lastFrame = performance.now();
  resumeAfterMenu = false;
  if (dialog.open) dialog.close();
  element('resume-banner').hidden = true;
  element<HTMLInputElement>('seed-input').value = world.seed;
  scene.resetView();
  operation('confirm'); save(); updateHud();
}
function updatePeople(): void {
  const list = element<HTMLSelectElement>('passenger-list');
  const options = world.passengers.map(passenger => `<option value="${escape(passenger.id)}">${escape(passenger.kind)} ${passenger.age}代 · ${activityNames[passenger.activity]}</option>`).join('');
  if (list.innerHTML !== options) list.innerHTML = options;
  list.value = selectedId ?? world.passengers[0]?.id ?? '';
  const passenger = world.passengers.find(entry => entry.id === list.value);
  element('list-detail').textContent = passenger ? `${intentNames[passenger.intent]} · ${passenger.reactionUntil > world.time && passenger.reaction ? passenger.reaction : activityNames[passenger.activity]}` : '現在、車内に乗客はいません。';
  element<HTMLButtonElement>('show-passenger').disabled = !passenger;
  updateTraining(passenger);
}
const itemIds = Object.keys(ITEMS) as ItemId[];
const traitIds = Object.keys(TRAITS) as TraitId[];
const researchIds = Object.keys(RESEARCH) as ResearchId[];
const categoryLabel: Record<ItemDefinition['category'], string> = {
  placed: '配置型', use: '使用型', environment: '環境型', training: '育成支援型',
};
function dialogStatus(message: string): void {
  element('management-status').textContent = message;
  element('management-status').hidden = false;
}
function portrait(container: HTMLElement, person: Pick<Passenger, 'kind'|'appearance'|'luggage'|'bagMode'>, compact = false, opposite = false): void {
  const preview = document.createElement('canvas');
  preview.width = compact ? 45 : 65;
  preview.height = compact ? 56 : 72;
  preview.className = 'profile-portrait';
  preview.setAttribute('aria-hidden','true');
  const context = preview.getContext('2d');
  if (!context) return;
  context.translate(preview.width / 2, preview.height - 8);
  context.scale(compact ? .9 : 1.2, compact ? .9 : 1.2);
  context.imageSmoothingEnabled = false;
  drawCharacter(context, person, { direction:opposite ? 'north' : 'east', motion:'idle', posture:'standing', seconds:0, phase:0, seated:0, transitioning:false, heading:opposite ? Math.PI : Math.PI / 2 });
  container.prepend(preview);
}
function card(title: string, detail: string, meta: string, action: string): string {
  return `<article class="management-card"><div><h3>${escape(title)}</h3><p>${escape(detail)}</p>${meta ? `<small>${escape(meta)}</small>` : ''}</div>${action}</article>`;
}
function updateRiderTraining(record: Trainee): void {
  const passenger = world.passengers.find(person => person.profileId === record.id);
  if (passenger) passenger.training = structuredClone(record.training);
  const scheduled = world.roster?.find(rider => rider.id === record.id);
  if (scheduled) scheduled.training = structuredClone(record.training);
}
function riderName(rider: Trainee): string {
  return rider.name ?? `${rider.kind} ${rider.age}代・${rider.id.slice(6)}`;
}
function riderStatus(rider: Trainee): string {
  if (world.passengers.some(person => person.profileId === rider.id)) return '乗車中';
  const schedule = world.rosterSchedule?.find(entry => entry.profileId === rider.id);
  if (schedule?.status === 'scheduled') return `${STATIONS[schedule.boardStation]}から乗車予定`;
  if (schedule?.status === 'missed') return '乗車できず・待機中';
  if (schedule?.status === 'boarded' || world.returnedProfiles?.includes(rider.id)) return '降車済み';
  return '待機中';
}
function riderAbility(rider: Trainee): string {
  const training = traitIds.filter(key => rider.training.traits[key])
    .map(key => `${TRAITS[key].label}+${rider.training.traits[key]}`).join(' / ');
  return [training, rider.training.talent ? `才能：${TRAITS[rider.training.talent].label}` : '',
    rider.discount ? '次回育成30%引き' : ''].filter(Boolean).join(' · ');
}
function valueText(value: ReturnType<typeof passengerValue>): string {
  return `価値 ${value.total}（基本 ${value.base}・育成 ${value.training}・活動 ${value.activity}） · 降車見込 +${value.reward} CP`;
}
function valueActivityText(value: ReturnType<typeof passengerValue>): string {
  return `活動内訳 起点 ${value.origin} / 直接参加 ${value.direct} / 波及 ${value.spread}`;
}
function registeredValue(rider: Trainee): string {
  const aboard = world.passengers.find(person => person.profileId === rider.id);
  const value = passengerValue(aboard ?? rider);
  return aboard ? `${valueText(value)} · ${valueActivityText(value)}`
    : `次回 ${valueText(value)}`;
}
function updatePreparation(): void {
  const entries = formation(profile, nextSeed || world.seed);
  const byId = new Map(entries.map(entry => [entry.rider.id, entry]));
  element('preparation-summary').textContent = world.outcome
    ? `前回 ${journeyScore(world).score}点 · 獲得 ${(profile.run?.earnedCP ?? 0) + (profile.run?.departureCP ?? 0)} CP · 残高 ${profile.cp} CP。編成と買い物は一時停止中に行えます。`
    : '次の運行に参加する乗客を選び、乗車区間を確認できます。';
  element('deployment-usage').textContent = `投入 ${entries.length}/${deploymentLimit(profile)}人 · 登録 ${profile.roster.length}/${rosterLimit(profile)}人`;
  const list = element('formation-list');
  list.innerHTML = profile.roster.map(rider => {
    const entry = byId.get(rider.id);
    return card(riderName(rider), `Lv.${rider.training.level} · ${riderAbility(rider)} · 特殊${rider.specialties ?? 0}件 · ${valueText(passengerValue(rider))}`,
      entry ? `${STATIONS[entry.board]} → ${STATIONS[entry.alight]}` : '未選択',
      `<div class="roster-actions"><button data-formation-rider="${escape(rider.id)}" aria-pressed="${Boolean(entry)}" ${!entry && entries.length >= deploymentLimit(profile) ? 'disabled' : ''}>${entry ? '選択解除' : '編成する'}</button><button data-roster-rider="${escape(rider.id)}">育成</button></div>`);
  }).join('') || '<p>育成済みの乗客が登録されると、ここから編成できます。</p>';
  [...list.querySelectorAll<HTMLElement>('.management-card > div:first-child')].forEach((holder,index) => {
    const rider = profile.roster[index];
    holder.classList.add('formation-passenger');
    const wrapper = document.createElement('div');
    wrapper.append(...holder.childNodes);
    holder.append(wrapper);
    portrait(holder,{...rider,luggage:false,bagMode:'none'},true);
  });
}
function updateTraining(passenger?: Passenger): void {
  const roster = rosterSelection ? profile.roster.find(rider => rider.id === rosterSelection) : undefined;
  if (roster) passenger = world.passengers.find(person => person.profileId === roster.id);
  const record = roster ?? profile.roster.find(rider => rider.id === passenger?.profileId);
  const target = record ?? passenger;
  let content = '<p>車内の乗客や登録一覧から育成対象を選んでください。</p>';
  if (target) {
    const level = target.training?.level ?? 1;
    const { price: cost, reason: invalid } = trainingOffer(profile, record);
    const location = passenger ? `降車 ${STATIONS[passenger.destination]} · 不満 ${Math.round(passenger.stress)} · ${activityNames[passenger.activity]}`
      : record ? riderStatus(record) : '';
    const value = passengerValue(passenger ?? target);
    const involvement = passenger ? world.incidents.filter(event => (event.affectedIds ?? event.participants).includes(passenger!.id)).slice(-3) : [];
    content = `<div id="training-profile" class="training-profile"><div><b>${escape(record ? riderName(record) : `${target.kind} ${target.age}代`)} · 乗客 Lv.${level}</b><br>${escape(location)}${passenger?.awakened ? ' · 覚醒中' : ''}<br><span class="muted">${escape(record ? riderAbility(record) : '')}</span><br><span class="passenger-value">${escape(valueText(value))}</span><br><span class="muted">${escape(valueActivityText(value))}</span></div></div>`;
    if (involvement.length) content += `<p class="muted">最近の出来事 ${involvement.map(event => escape(event.title)).join(' · ')}</p>`;
    content += traitIds.map(key => {
      const trait = TRAITS[key];
      const steps = target.training?.traits[key] ?? 0;
      return card(trait.label, trait.description, `強化 ${steps}回${invalid ? ` · ${invalid}` : ''}`,
        `<button data-train="${key}" data-level="${level}" data-rider="${escape(record?.id ?? passenger?.id ?? '')}" ${invalid ? 'disabled' : ''} aria-label="${trait.label}を育成">${cost === null ? 'MAX' : `${cost} CP`}</button>`);
    }).join('');
    if (record) content += (['manual', 'drink', 'badge'] as const).filter(id => profile.inventory[id]).map(id => {
      const definition = ITEMS[id];
      const eligibility = id === 'drink' ? undefined : previewTrainingAid(profile,id,record.id);
      const unavailable = eligibility?.ok === false ? eligibility.reason
        : id === 'drink' && (!passenger || world.outcome || passenger.awakened) ? '未覚醒の乗車中乗客が対象' : '';
      const effect = eligibility?.ok && eligibility.value.savings ? `次の育成 ${eligibility.value.savings} CP 引き`
        : eligibility?.ok && eligibility.value.talent ? `才能：${TRAITS[eligibility.value.talent].label}` : definition.description;
      return card(definition.label, effect, unavailable || `所持 ${profile.inventory[id]}`,
        `<button data-training-aid="${id}" data-aid-target="${escape(record.id)}" ${unavailable ? 'disabled' : ''}>使用</button>`);
    }).join('');
  }
  element('training-list').innerHTML = content;
  if (target) portrait(element('training-profile'), passenger ?? {...target,luggage:false,bagMode:'none'});
  element('trained-roster').querySelector('summary')!.textContent = `育成済み乗客 ${profile.roster.length}/${rosterLimit(profile)}人`;
  element('trained-list').innerHTML = profile.roster.map(rider => card(riderName(rider),
    `Lv.${rider.training.level} · ${riderAbility(rider)} · ${riderStatus(rider)}`,
    `投資 ${rider.spentCP ?? 0} CP · 乗車${rider.rides ?? 0}回 · 特殊${rider.specialties ?? 0}件 · 決闘${rider.duels ?? 0}件 · 乱闘${rider.brawls ?? 0}件 · ${registeredValue(rider)}`,
    `<div class="roster-actions"><button data-roster-rider="${escape(rider.id)}">詳細・育成</button>${world.outcome ? `<button data-unregister="${escape(rider.id)}">${pendingUnregister === rider.id ? '育成情報を削除' : '登録解除'}</button>` : ''}</div>`
  )).join('') || '<p>育成した乗客はここに記録されます。</p>';
}
function updateManagement(panel: string): void {
  if (panel === 'shop') {
    element('shop-list').innerHTML = itemIds.map(id => {
      const entry = itemDefinition(id);
      const count = profile.inventory[id] ?? 0;
      const unavailable = !availableItem(profile,id) ? `カオスランク${entry.rank}で解禁`
        : inventorySlots(profile) > inventoryLimit(profile) ||
          inventorySlots(profile) === inventoryLimit(profile) && (count + (profile.deployed[id] ?? 0)) % STACK_LIMIT === 0
          ? '所持枠不足' : profile.cp < entry.price ? 'CP不足' : '';
      return card(`${entry.icon} ${entry.label}`, entry.description,
        `${categoryLabel[entry.category]} · 所持${count} · 1枠${STACK_LIMIT}個${entry.duration ? ` · ${entry.duration}秒` : ''}${unavailable ? ` · ${unavailable}` : ''}`,
        pendingPurchase === id && !unavailable
          ? `<div class="shop-confirm"><button class="primary" data-buy="${id}" data-confirm-buy data-count="${count}">購入する</button><button data-cancel-buy>やめる</button></div>`
          : `<button data-buy="${id}" data-count="${count}" aria-label="${entry.label}を購入" ${unavailable ? 'disabled' : ''}>${entry.price} CP</button>`);
    }).join('');
  } else if (panel === 'bag') {
    reconcileRecoveredItems();
    const quantities = itemIds.filter(id => profile.inventory[id]);
    const placements = (world.items ?? []).filter(active => itemDefinition(active.kind).category === 'placed');
    element('inventory-capacity').textContent = `所持枠 ${inventorySlots(profile)}/${inventoryLimit(profile)} · 1枠${STACK_LIMIT}個 · 車内配置 ${placements.length}/4`;
    const paused = !resumeAfterMenu;
    element('inventory-list').innerHTML = quantities.map(id => {
      const entry = itemDefinition(id);
      const training = entry.category === 'training';
      return card(`${entry.icon} ${entry.label} ×${profile.inventory[id]}`, entry.description,
        `${categoryLabel[entry.category]} · ${Math.ceil(((profile.inventory[id] ?? 0) + (profile.deployed[id] ?? 0)) / STACK_LIMIT)}スタック${paused && !training ? ' · 運行再開後に使用可能' : ''}`,
        training ? '<button data-aid-people>対象を選ぶ</button>'
          : `<button data-equip="${id}" ${paused ? 'disabled' : ''}>${entry.category === 'placed' ? '配置する' : '使う'}</button>`);
    }).join('') || '<p>所持品はありません。ショップで購入できます。</p>';
    element('active-items').innerHTML = (world.items ?? []).filter(active => active.expiresAt > world.time).map(active => {
      const entry = itemDefinition(active.kind);
      return card(entry.label, `残り ${Math.max(0,Math.ceil(active.expiresAt - world.time))}秒`, entry.recoverable || active.kind === 'can' ? '回収可能' : '使い捨て',
        (entry.recoverable || active.kind === 'can') && Object.hasOwn(ITEMS, active.kind === 'can' ? 'bottle' : active.kind) ? `<button data-recover="${escape(active.id)}">回収</button>` : '');
    }).join('') || '<p>使用中のアイテムはありません。</p>';
  } else if (panel === 'research') {
    element('research-list').innerHTML = `<p>通算 ${profile.lifetimeScore}点 · ${profile.completedRuns}運行 · カオスランク ${chaosRank(profile)}</p>`
      + (profile.achievements.length ? `<p class="muted">記録済みイベント ${profile.achievements.length}種類</p>` : '')
      + researchIds.map(id => {
        const entry = RESEARCH[id];
        const unavailable = profile.research.includes(id) ? '研究済み'
          : chaosRank(profile) < entry.rank ? `カオスランク${entry.rank}で解禁`
          : profile.cp < entry.price ? 'CP不足' : '';
        return card(entry.label, entry.description, unavailable,
          `<button data-research="${id}" aria-label="${entry.label}を研究" ${unavailable ? 'disabled' : ''}>${entry.price} CP</button>`);
      }).join('');
  }
}
function updateEconomy(): void {
  const score = journeyScore(world).score;
  const run = profile.run;
  if (run && score !== checkedScore) {
    const reward = syncRunScore(profile, run.id, score);
    if (reward) {
      if (performance.now() - lastEarnSound > 3000 && !world.paused && !document.hidden) {
        audio.playOperation('earn'); lastEarnSound = performance.now();
      }
      const wallet = element('wallet');
      wallet.classList.remove('credited');
      void wallet.offsetWidth;
      wallet.classList.add('credited');
    }
    checkedScore = score;
  }
  if (run && world.outcome && !run.settled) save();
  setText('modal-wallet', `${profile.cp} CP`);
  setText('wallet', `${profile.cp} CP · カオスランク ${chaosRank(profile)}`);
  setText('open-bag', `所持品 (${itemIds.reduce((sum,id) => sum + (profile.inventory[id] ?? 0),0)})`);
}
function equipItem(id: ItemId): void {
  if (itemDefinition(id).category === 'training' || !profile.inventory[id] || !resumeAfterMenu || world.outcome || document.hidden) return;
  closeMenu();
  item = id;
  scene.skipCinematic();
  if (itemDefinition(id).radius >= 24) {
    applySelectedItem({ x: 0, z: 0 });
    return;
  }
  scene.setPlacementPreview({
    radius: itemDefinition(id).radius,
    kind: id,
    valid(point) { return item === id && !world.paused && !world.outcome && previewItem(world,id,point).applied; },
  });
  operation('select');
  updateHud();
}
function interventionName(id: string): string {
  const active = world.items?.find(entry => entry.id === id);
  const kind = itemKindOf(id) ?? active?.kind;
  if (kind) return itemDefinition(kind).label;
  const activeField = world.fields.find(field => field.id === id);
  if (activeField) return toolNames[activeField.tool];
  if (id.startsWith('spark-')) return toolNames.spark;
  if (id.startsWith('attention-')) return toolNames.attention;
  return '周囲への働きかけ';
}
function updateRecord(): void {
  const outcome = world.outcome;
  const ledger = profile.run;
  const finances = ledger ? `<dl class="outcome-grid"><div><dt>開始時CP</dt><dd>${ledger.openingCP}</dd></div><div><dt>即時獲得CP</dt><dd>${ledger.earnedCP}</dd></div><div><dt>降車報酬CP</dt><dd>${ledger.departureCP ?? 0}</dd></div><div><dt>育成支出</dt><dd>${ledger.trainingCP}</dd></div><div><dt>購入支出</dt><dd>${ledger.itemCP}</dd></div><div><dt>研究支出</dt><dd>${ledger.researchCP}</dd></div><div><dt>所持CP</dt><dd>${profile.cp}</dd></div></dl><p>育成 ${ledger.trained.length}人 · 使用 ${itemIds.filter(id => ledger.used[id]).map(id => `${itemDefinition(id).label}×${ledger.used[id]}`).join(' / ') || 'なし'}</p>` : '';
  const score=journeyScore(world);
  const highlights=[...new Map([...world.incidents,...world.highlights??[]].map(event=>[event.id,event])).values()].sort((a,b)=>(b.earned??0)-(a.earned??0)).slice(0,3);
  const used = itemIds.filter(id => ledger?.used[id]);
  const attributed = new Set([...world.incidents,...world.highlights??[]].map(event => event.interventionId ? itemKindOf(event.interventionId) : undefined));
  const actual = used.filter(id => attributed.has(id));
  const itemHistory = actual.length ? `<p>記録に残るアイテム効果 ${actual.map(id => itemDefinition(id).label).join(' / ')}</p>` : '';
  const distribution = [0, 0, 0];
  world.incidents.forEach(event => distribution[event.point.x < -4 ? 0 : event.point.x > 4 ? 2 : 1]++);
  element('outcome').innerHTML = `<h3>${escape(outcome?.label ?? '運行中の記録')}</h3><p>${escape(outcome?.summary ?? '人の動きと車内の変化を記録しています。')}</p><p>カオス ${score.score}点 · トラブル ${score.troubles}件 · 最大${score.maxAffected}人 · ${score.chain}連鎖</p><p>特殊 ${score.specials}件・${score.specialTypes}種類 · Lv.4 ${score.levels[3]}件 / Lv.5 ${score.levels[4]}件</p><p>決闘 ${world.metrics['repeat_special:duel'] ?? 0}件 · 乱闘 ${world.metrics['repeat_special:brawl'] ?? 0}件</p><p>得点内訳：特殊 ${score.specialScore}点 / 通常 ${score.normalScore}点</p>${finances}${itemHistory}<p>介入関連 ${score.interventionScore}点 / 自然発生 ${Math.max(0,score.score-score.interventionScore)}点</p>${world.scoreHistoryStartsAt!==undefined?`<p>旧保存の採点は、残っていた${clock(world.scoreHistoryStartsAt)}以降の記録から再集計しています。</p>`:''}<p>主な出来事 ${highlights.map(e=>`${clock(e.time)} ${escape(e.title)} (${e.earned??0}点)${e.lineage?.length?` ← ${e.lineage.map(p=>`${clock(p.time)} ${escape(p.title)}`).join(' → ')}`:''}`).join(' · ')}</p><p>規模別 ${score.levels.map((count,i)=>`Lv.${i+1}：${count}件`).join(" / ")}</p><dl class="outcome-grid"><div><dt>足止め時間（延べ）</dt><dd>${clock(outcome?.blockedSeconds ?? world.metrics.blockedSeconds)}</dd></div><div><dt>影響を受けた乗客</dt><dd>${outcome?.affected ?? world.metrics.affected}人</dd></div><div><dt>起きた出来事</dt><dd>${outcome?.totalIncidents ?? world.metrics.incidents}件</dd></div><div><dt>出来事の種類</dt><dd>${outcome?.distinctTypes ?? world.incidentTypes.length}種</dd></div></dl><p class="muted">最近の出来事 ${world.incidents.length}件の分布</p><dl class="incident-distribution">${distribution.map((count, index) => `<div><dt>${['左寄り', '中央', '右寄り'][index]}</dt><dd>${count}件</dd></div>`).join('')}</dl>`;
  element('journey-record').innerHTML = world.incidents.map(event => {
    const parent = event.parentId ? world.incidents.find(source => source.id === event.parentId) ?? event.lineage?.at(-1) : undefined;
    return `<li data-record-id="${escape(event.id)}" tabindex="-1"><time>${clock(event.time)}</time><strong>${escape(event.title)}${event.special ? ` · ${stageNames[event.special.stage]}` : ''}${incidentLevel(event)>=3?` · Lv.${incidentLevel(event)}`:''}</strong><p>${escape(event.detail)}</p><small>得点 ${event.earned ?? 0} · 反応した乗客 ${event.affectedIds?.length ?? event.participants.length}人</small>${event.interventionId?`<small>介入からの変化 · ${escape(interventionName(event.interventionId))}</small>`:''}<button data-event-focus="${escape(event.id)}">車内で見る</button>${event.cause || parent ? `<small>きっかけ · ${escape(event.cause ?? parent!.title)}</small>` : ''}</li>`;
  }).join('') || '<li>まだ出来事はありません。</li>';
}
const effectsAreReduced = (): boolean => reducedEffects || motionPreference.matches;
type CutinPerson = Pick<Passenger, 'kind'|'appearance'|'luggage'|'bagMode'|'training'>;
interface CutinNotice {
  title: string;
  detail: string;
  kind: string;
  level: number;
  major?: boolean;
  people?: CutinPerson[];
  inMenu?: boolean;
}
function closeCutin(): void {
  if (activeCutinTimer) clearTimeout(activeCutinTimer);
  activeCutinTimer = undefined;
  cutinActive = false;
  document.getElementById('large-event')?.classList.remove('active');
}
function showCutin(event: CutinNotice): void {
  closeCutin();
  let cutin = document.getElementById('large-event');
  if (!cutin) {
    cutin = document.createElement('div');
    cutin.id = 'large-event';
    cutin.setAttribute('role','status');
  }
  (event.inMenu ? dialog : document.body).append(cutin);
  cutin.dataset.kind = event.kind;
  cutin.dataset.level = String(event.level);
  const reduced = effectsAreReduced();
  cutin.classList.toggle('event-spectacle',Boolean(event.major && !reduced));
  const duration = reduced ? 900 : event.major ? 1520 : 1000;
  cutin.style.setProperty('--cutin-time',`${duration}ms`);
  const effects = document.createElement('div');
  effects.className = 'event-effects';
  effects.setAttribute('aria-hidden','true');
  for (const kind of ['rays','smoke','impact','stars']) {
    const layer = document.createElement('i');
    layer.className = `event-${kind}`;
    effects.append(layer);
  }
  const title = document.createElement('strong');
  title.className = 'event-title';
  title.textContent = event.title;
  const detail = document.createElement('div');
  detail.className = 'event-detail';
  detail.textContent = `Lv.${event.level} · ${event.detail}`;
  const faces = document.createElement('div');
  faces.className = 'event-portraits';
  for (const [index, person] of (event.people ?? []).entries()) {
    if (event.kind === 'duel' && index === 1) {
      const versus = document.createElement('b');
      versus.className = 'event-versus';
      versus.textContent = 'VS';
      faces.append(versus);
    }
    const actor = document.createElement('div');
    actor.className = 'cutin-actor';
    actor.dataset.rank = String(person.training?.level ?? 1);
    portrait(actor,person,false,event.kind === 'duel' && index === 1);
    const label = document.createElement('small');
    label.textContent = `${person.kind} · Lv.${person.training?.level ?? 1}`;
    actor.append(label);
    faces.append(actor);
  }
  cutin.replaceChildren(effects,title,detail,faces);
  cutinActive = Boolean(event.major && !event.inMenu && !reduced);
  void cutin.offsetWidth;
  cutin.classList.add('active');
  activeCutinTimer = setTimeout(closeCutin,duration);
}
function announceAwakening(rider: Trainee): void {
  const level = rider.training.level;
  audio.playAwakening(level);
  showCutin({ title: level >= 5 ? '覚醒' : '乗客を強化', detail: riderName(rider), kind:'awakening', level,
    major:level >= 4, inMenu: dialog.open, people:[{...rider,luggage:false,bagMode:'none'}] });
}
function presentDepartureRewards(): void {
  const rewards = world.departureRewards ?? [];
  const fresh = rewards.slice(departureCursor);
  if (!fresh.length) return;
  departureCursor = rewards.length;
  save();
  const paid = profile.run?.departureCP ?? 0;
  const gained = paid - announcedDepartureCP;
  announcedDepartureCP = paid;
  departureBatch.push(...fresh);
  departureBatchCP += gained;
  const high = departureBatch.some(entry => entry.reward >= HIGH_DEPARTURE_REWARD);
  const notice = element('departure-notice');
  notice.hidden = false;
  notice.classList.toggle('high-value',high);
  notice.replaceChildren();
  const amount = document.createElement('strong');
  amount.textContent = `降車報酬 +${departureBatchCP} CP`;
  const count = document.createElement('span');
  count.textContent = `${departureBatch.length}人が降車 · ${STATIONS[fresh.at(-1)!.station]}`;
  notice.append(amount,count);
  const representative = fresh.find(entry => entry.reward >= HIGH_DEPARTURE_REWARD);
  if (!world.paused && !document.hidden) {
    if (gained > 0 && (representative || departureBatch.length === fresh.length)) audio.playDepartureReward(gained,Boolean(representative));
    if (representative && !cutinActive && !dialog.open && !highDepartureStations.has(representative.station)) {
      highDepartureStations.add(representative.station);
      const rider = profile.roster.find(entry => entry.id === representative.profileId);
      showCutin({ title:'高価値乗客が降車', detail:`${STATIONS[representative.station]} · 価値 ${representative.total}`, kind:'departure',
        level:rider?.training.level ?? 1, major:true, people:rider ? [{...rider,luggage:false,bagMode:'none'}] : [] });
    }
  }
  if (departureNoticeTimer) clearTimeout(departureNoticeTimer);
  departureNoticeTimer = setTimeout(() => {
    departureBatch = [];
    departureBatchCP = 0;
    notice.hidden = true;
  },1420);
}
function updateHud(): void {
  updateEconomy();
  setText('clock', clock(world.time));
  const next = Math.min(STATIONS.length - 1, world.stationIndex + 1);
  setText('route', world.phase === 'finished' ? world.stationIndex === STATIONS.length - 1 ? `${STATIONS.at(-1)} 到着` : `${STATIONS[world.stationIndex]}付近 · 運行終了` : `${STATIONS[world.stationIndex]} → ${STATIONS[next]}`);

  setText('condition', `カオス ${journeyScore(world).score}点 · ${world.passengers.length}人 · 混雑 ${Math.round(world.metrics.crowding)}% · ざわつき ${Math.round(world.metrics.noise)}%`);
  const pauseButton = element<HTMLButtonElement>('pause-toggle');
  const pauseLabel = world.paused ? '再開' : '停止';
  if (pauseButton.textContent !== pauseLabel) pauseButton.textContent = pauseLabel;
  setAttribute(pauseButton, 'aria-label', world.paused ? '運行を再開' : '一時停止');
  setAttribute(pauseButton, 'aria-pressed', String(world.paused));
  if (pauseButton.disabled !== !!world.outcome) pauseButton.disabled = !!world.outcome;
  const passenger = selected();
  if (!passenger) { selectedId = null; followId = null; }
  const passengerCard = element('passenger-card');
  if (passengerCard.hidden !== !passenger) passengerCard.hidden = !passenger;
  if (passenger) {
    setText('passenger-name', `${passenger.kind} · ${passenger.age}代 · 乗客 Lv.${passenger.training?.level ?? 1}`);
    setText('passenger-intent', `${intentNames[passenger.intent]} · ${activityNames[passenger.activity]} · 降車 ${STATIONS[passenger.destination]}`);
    const temperament = passenger.patience > .7 ? '我慢強い' : passenger.patience < .4 ? 'すぐ反応する' : passenger.sociability > .6 ? '会話好き' : '距離を取りたい';
    setText('passenger-reaction', passenger.reactionUntil > world.time && passenger.reaction ? passenger.reaction : `${temperament} · ${passenger.luggage ? '荷物あり' : '荷物なし'}`);
    const value = passengerValue(passenger);
    setText('passenger-value', `${valueText(value)} · ${valueActivityText(value)}`);
    setText('follow-passenger', followId === passenger.id ? '追従を解除' : '追う');
    setAttribute(element('follow-passenger'), 'aria-pressed', String(followId === passenger.id));
  }
  setText('tool-hint', world.outcome ? '運行が終了しました。記録を確認できます。'
    : world.paused ? '一時停止中'
    : item ? `${itemDefinition(item).label}を使う場所を選んでください。`
    : '乗客を選んで育成するか、所持品からアイテムを使えます。');
  const cancelTool = element('cancel-tool');
  const apply = element<HTMLButtonElement>('apply-selected');
  if (cancelTool.hidden !== !item) cancelTool.hidden = !item;
  if (apply.hidden !== !item) apply.hidden = !item;
  setText('apply-selected', item && itemDefinition(item).category !== 'placed' && passenger ? '選択した乗客に使用' : '中央で使用');
  if (apply.disabled !== world.paused) apply.disabled = world.paused;
  const holdActive = world.items?.some(active => active.kind === 'hold' && active.expiresAt > world.time) ?? false;
  if (holdWasActive && !holdActive && !world.paused && !document.hidden && !world.outcome) audio.playOperation('resume-train');
  holdWasActive = holdActive;
  setText('phase', holdActive ? '運転見合わせ'
    : ({ boarding: '乗降中', running: '走行中', arriving: '到着間近', finished: '運行終了' } as const)[world.phase]
      + (world.delay >= 1 ? ` · 遅れ ${clock(world.delay)}` : ''));
  const levels = new Map<Incident, number>();
  const levelOf = (event: Incident): number => {
    const known = levels.get(event);
    if (known !== undefined) return known;
    const level = incidentLevel(event);
    levels.set(event, level);
    return level;
  };
  const recent = world.incidents.filter(event => (event.status === 'active' && event.special) || world.time - event.time < 45);
  const priority = (event: (typeof recent)[number]) => event.special && event.status === 'active' ? 6 : levelOf(event);
  recent.sort((a, b) => priority(b) - priority(a) || b.time - a.time);
  const noticedTypes = new Set<string>();
  const visible = recent.filter(event => {
    if (noticedTypes.has(event.type)) return false;
    noticedTypes.add(event.type);
    return true;
  }).slice(0, 3);
  const feed = visible.map(event => `<li data-incident="${escape(event.id)}"><div><time>${clock(event.time)}</time><strong>${escape(event.title)}${event.special ? ` · ${stageNames[event.special.stage]}` : ''}${levelOf(event)>=3?` · Lv.${levelOf(event)}`:''}</strong></div><button data-event-detail="${escape(event.id)}" aria-label="${escape(event.title)}の詳細">詳細</button></li>`).join('');
  if (element('incident-feed').innerHTML !== feed) element('incident-feed').innerHTML = feed;
  const weight = (event: World['incidents'][number]) => event.special?.kind === 'brawl' ? 8 : event.special?.kind === 'chaos' ? 7 : event.special?.kind === 'duel' ? 6 : levelOf(event);
  const promotions=world.incidents.filter(event=>event.status==='active' && ((levelOf(event)>=4&&levelOf(event)>(seenPromotions.get(event.id)??0)) || (event.special && event.special.stage !== 'omen' && event.special.stage !== 'settling' && seenSpecialStages.get(event.id) !== event.special.stage))).sort((a,b)=>weight(b)-weight(a));
  if(promotions.length&&performance.now()-lastCutinAt>3200&&!world.paused&&!document.hidden){
    const event=promotions[0],level=levelOf(event);
    const count = event.affectedIds?.length ?? event.participants.length;
    const links = event.special?.links?.length ?? 0;
    const detail = links ? `${links}件が連鎖 · ${count}人が反応`
      : `${event.special ? stageNames[event.special.stage] + ' · ' : ''}${count}人に波及`;
    const involved = (event.special?.contestants ?? event.participants).slice(0, 4)
      .map(id => world.passengers.find(person => person.id === id)).filter(person => !!person);
    const kind = event.special?.kind ?? 'ordinary';
    const major = level >= 5 || kind === 'duel' || kind === 'brawl';
    showCutin({ title: event.title, detail, kind, level, major, people: involved });
    if (major && !effectsAreReduced()) scene.setCinematicIntro(1.25);
    if (!usesSceneAudio(event)) audio.playIncident(event.type, level, event.special?.kind);
    lastCutinAt=performance.now();
    for(const item of promotions){seenPromotions.set(item.id,levelOf(item));if(item.special)seenSpecialStages.set(item.id,item.special.stage);}
  }
  const settled = world.incidents.filter(event => event.special?.result && !heardSettlements.has(event.id));
  for (const event of settled) heardSettlements.add(event.id);
  if (settled.some(event => world.time - event.until <= 1 && !usesSceneAudio(event))
    && !world.paused && !document.hidden) audio.playOperation('settle-event');
  if (heardSettlements.size || seenSpecialStages.size || seenPromotions.size) {
    const retained = new Set(world.incidents.map(event => event.id));
    for (const id of heardSettlements) if (!retained.has(id)) heardSettlements.delete(id);
    for (const id of seenSpecialStages.keys()) if (!retained.has(id)) seenSpecialStages.delete(id);
    for (const id of seenPromotions.keys()) if (!retained.has(id)) seenPromotions.delete(id);
  }
  const latest = world.incidents.at(-1);
  if (latest && latest.id !== observedIncidentId) {
    const previousIndex = world.incidents.findIndex(event => event.id === observedIncidentId);
    const fresh = world.incidents.slice(previousIndex + 1);
    const audible = fresh.find(event => event.special?.stage === 'omen' && !usesSceneAudio(event))
      ?? fresh.find(event => !event.special && !usesSceneAudio(event)
        && (event.parentId || ['complaint', 'blocked', 'apart'].includes(event.type)));
    if (audible && performance.now() - lastEventSound >= 8000 && !world.paused && !document.hidden) { if (audible.special?.stage === 'omen') audio.playOmen();
      else audio.playIncident(audible.type, levelOf(audible)); lastEventSound = performance.now(); }
    observedIncidentId = latest.id;
  }
  if (noticeUntil && performance.now() > noticeUntil) { element('notice').hidden = true; noticeUntil = 0; }
}

// ===== SECTION: User actions, persistence and fixed simulation ticks =====
element('speed-select').addEventListener('change', () => {
  speed = Number(element<HTMLSelectElement>('speed-select').value);
  try { localStorage.setItem(SPEED_KEY, String(speed)); } catch { /* The selected speed still applies for this session. */ }
  operation('navigate');
});
element('incident-feed').addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-event-detail]');
  if (!button) return;
  operation('navigate');
  openMenu('record');
  const record = Array.from(element('journey-record').children).find(entry => (entry as HTMLElement).dataset.recordId === button.dataset.eventDetail) as HTMLElement | undefined;
  if (record) { record.focus({ preventScroll: true }); record.scrollIntoView({ block: 'center' }); }
});
element('journey-record').addEventListener('click', event => {
  const button=(event.target as HTMLElement).closest<HTMLButtonElement>('[data-event-focus]');
  const incident=world.incidents.find(item=>item.id===button?.dataset.eventFocus);
  if (!incident) return;
  followId = null;
  scene.focus(incident.point);
  closeMenu();
  operation('navigate');
});
element('pause-toggle').addEventListener('click', () => { operation(world.paused ? 'confirm' : 'cancel'); pause(!world.paused); save(); });
element('menu-open').addEventListener('click', () => { operation('navigate'); openMenu(); });
element('menu-close').addEventListener('click', () => { operation('cancel'); closeMenu(); });
dialog.addEventListener('cancel', event => { event.preventDefault(); operation('cancel'); closeMenu(); });
dialog.addEventListener('click', event => { const bounds = dialog.getBoundingClientRect(); if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) { operation('cancel'); closeMenu(); } });
dialog.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach(button => button.addEventListener('click', () => { operation('navigate'); setPanel(button.dataset.panel!); }));
for (const [id, panel] of [['open-shop','shop'],['open-bag','bag'],['open-training','people'],['train-selected','people'],['open-research','research']]) {
  element(id).addEventListener('click', () => {
    if (id === 'train-selected') rosterSelection = null;
    operation('navigate'); openMenu(panel);
  });
}
dialog.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
  if (!button || button.disabled) return;
  const { buy, equip, recover, train, research: study, count, confirmBuy, cancelBuy } = button.dataset;
  if (cancelBuy !== undefined) { pendingPurchase = null; element('management-status').hidden = true; updateManagement('shop'); return; }
  if (equip && Object.hasOwn(ITEMS, equip)) { equipItem(equip as ItemId); return; }
  if (button.dataset.aidPeople !== undefined) { setPanel('people'); return; }
  const action = button.dataset.formationAction;
  const riderId = button.dataset.formationRider;
  if (action || riderId) {
    const ids = formation(profile,nextSeed || world.seed).map(entry => entry.rider.id);
    const next = action === 'recommend' ? recommendFormation(profile)
      : action === 'previous' ? (previousLineup ?? recommendFormation(profile)).filter(id => profile.roster.some(rider => rider.id === id)).slice(0,deploymentLimit(profile))
      : ids.includes(riderId!) ? ids.filter(id => id !== riderId) : [...ids, riderId!];
    if (setFormation(profile,next)) { save(); updatePreparation(); }
    return;
  }
  if (button.dataset.rosterRider) {
    rosterSelection = button.dataset.rosterRider;
    pendingUnregister = null;
    setPanel('people');
    return;
  }
  if (button.dataset.unregister) {
    const id = button.dataset.unregister;
    if (pendingUnregister !== id) {
      pendingUnregister = id;
      const rider = profile.roster.find(entry => entry.id === id);
      if (rider) dialogStatus(`${riderName(rider)}の育成情報を削除します。CPは返還されません。`);
    } else if (unregisterPassenger(profile,id)) {
      rosterSelection = null;
      pendingUnregister = null;
      save();
      dialogStatus('登録を解除しました');
    }
    updateTraining(selected() ?? undefined);
    return;
  }
  const aid = button.dataset.trainingAid;
  if (aid === 'manual' || aid === 'badge' || aid === 'drink') {
    const id = button.dataset.aidTarget ?? '';
    const passenger = world.passengers.find(person => person.profileId === id);
    const result = aid === 'drink'
      ? useItem(profile,aid,() => {
          const effect = passenger ? applyItem(world,aid,passenger,passenger.id) : {applied:false,message:'乗車中の登録乗客が対象です'};
          return {applied:effect.applied,reason:effect.message};
        })
      : useTrainingAid(profile,aid,id);
    if (result.ok) {
      const record = profile.roster.find(rider => rider.id === id);
      if (record) updateRiderTraining(record);
      save();
    }
    dialogStatus(result.ok ? `${itemDefinition(aid).label}を使用しました` : result.reason);
    updateTraining(passenger);
    return;
  }
  const previous = profile.cp;
  if (buy && Object.hasOwn(ITEMS, buy)) {
    const chosen = itemDefinition(buy as ItemId);
    if (chosen.price >= 250 && (confirmBuy === undefined || pendingPurchase !== buy)) {
      pendingPurchase = buy as ItemId;
      dialogStatus(`${chosen.label}を ${chosen.price} CPで購入しますか？`);
      updateManagement('shop');
      dialog.querySelector<HTMLButtonElement>('[data-confirm-buy]')?.focus();
      return;
    }
    pendingPurchase = null;
    const purchased = buyItem(profile, buy as ItemId, Number(count));
    dialogStatus(purchased.ok ? `${itemDefinition(buy as ItemId).label}を購入 · ${previous} → ${profile.cp} CP` : purchased.reason);
    operation(purchased.ok ? 'purchase' : 'invalid');
    if (purchased.ok) save();
    updateManagement('shop');
  } else if (recover) {
    const placed = world.items?.find(entry => entry.id === recover);
    if (!placed) return;
    const recovered = refundItem(profile, placed.kind === 'can' ? 'bottle' : placed.kind, () => removeItem(world, placed.id));
    dialogStatus(recovered.ok ? `${itemDefinition(placed.kind).label}を回収しました` : recovered.reason);
    operation(recovered.ok ? 'confirm' : 'invalid');
    if (recovered.ok) save();
    updateManagement('bag');
  } else if (train && Object.hasOwn(TRAITS, train)) {
    const record = profile.roster.find(entry => entry.id === rosterSelection);
    const passenger = record ? world.passengers.find(entry => entry.profileId === record.id)
      : world.passengers.find(entry => entry.id === element<HTMLSelectElement>('passenger-list').value);
    const target = record ?? passenger;
    const currentRecord = record ?? profile.roster.find(entry => entry.id === passenger?.profileId);
    if (!target || (!currentRecord && world.outcome) || button.dataset.rider !== (currentRecord?.id ?? passenger?.id)
      || Number(button.dataset.level) !== (currentRecord?.training.level ?? 1)) return;
    const trained = trainPassenger(profile, { id: record?.id ?? passenger?.profileId, kind: target.kind, age: target.age,
      appearance: target.appearance, ...(passenger ? {temperament:{patience:passenger.patience,sociability:passenger.sociability,
        personalSpace:passenger.personalSpace}} : {}) }, train as TraitId);
    if (trained.ok) {
      if (passenger) {
        passenger.profileId = trained.value.id;
        recordRiderBoarded(world,trained.value.id);
        passenger.training = trained.value.training;
      }
      updateRiderTraining(trained.value);
      announceAwakening(trained.value);
      dialogStatus(`乗客 Lv.${trained.value.training.level} · ${TRAITS[train as TraitId].label}を強化 · ${previous} → ${profile.cp} CP`);
      save();
    } else dialogStatus(trained.reason);
    if (!trained.ok) operation('invalid');
    updateTraining(passenger);
  } else if (study && Object.hasOwn(RESEARCH, study)) {
    const unlocked = research(profile,study as ResearchId);
    dialogStatus(unlocked.ok ? `研究完了 · ${previous} → ${profile.cp} CP` : unlocked.reason);
    operation(unlocked.ok ? 'unlock' : 'invalid');
    if (unlocked.ok) save();
    updateManagement('research');
  }
  updateHud();
});
element('skip-cinematic').addEventListener('click', () => { closeCutin(); scene.skipCinematic(); updateHud(); });
element('cancel-tool').addEventListener('click', () => { clearItem(); operation('cancel'); updateHud(); });
element('apply-selected').addEventListener('click', () => {
  const passenger = selected();
  if (item && itemDefinition(item).category !== 'placed' && passenger) applySelectedItem(passenger, passenger.id);
  else {
    const point = [0,-3,3,-6,6,-9,9].map(x => ({x,z:0})).find(candidate => item && previewItem(world,item,candidate).applied);
    applySelectedItem(point ?? {x:0,z:0});
  }
});
element('cinematic-enabled').addEventListener('change', () => {
  cinematicEnabled = element<HTMLInputElement>('cinematic-enabled').checked;
  scene.setCinematicEnabled(cinematicEnabled && !reducedEffects);
  try { localStorage.setItem(CINEMATIC_KEY, cinematicEnabled ? 'on' : 'off'); } catch { /* Applies for this session. */ }
});
element('reduce-effects').addEventListener('change', () => {
  reducedEffects = element<HTMLInputElement>('reduce-effects').checked;
  document.documentElement.classList.toggle('reduced-effects',reducedEffects);
  scene.setCinematicEnabled(cinematicEnabled && !reducedEffects);
  scene.setEffectsReduced(reducedEffects);
  try { localStorage.setItem(REDUCED_KEY,reducedEffects ? 'on' : 'off'); } catch { /* Applies for this session. */ }
});
element('clear-passenger').addEventListener('click', () => { selectedId = null; followId = null; operation('cancel'); updateHud(); });
element('follow-passenger').addEventListener('click', () => { const passenger = selected(); if (passenger) { scene.skipCinematic(); followId = followId === passenger.id ? null : passenger.id; operation('navigate'); updateHud(); } });
element('zoom-in').addEventListener('click', () => { operation('navigate'); scene.zoomBy(1.2); });
element('zoom-out').addEventListener('click', () => { operation('navigate'); scene.zoomBy(1 / 1.2); });
element('view-close').addEventListener('click', () => { operation('navigate'); scene.resetView(); });
element('view-reset').addEventListener('click', () => { operation('navigate'); scene.resetView(true); });
element('passenger-list').addEventListener('change', () => { rosterSelection = null; selectedId = element<HTMLSelectElement>('passenger-list').value || null; operation('select'); updatePeople(); });
element('show-passenger').addEventListener('click', () => { selectedId = element<HTMLSelectElement>('passenger-list').value || null; const passenger = selected(); if (passenger) { scene.focus({ x: passenger.x, z: passenger.z }); operation('confirm'); closeMenu(); updateHud(); } });
element('sound-enabled').addEventListener('change', () => { audio.setMuted(!element<HTMLInputElement>('sound-enabled').checked); operation('confirm'); });
element('music-enabled').addEventListener('change', () => { audio.setMusicEnabled(element<HTMLInputElement>('music-enabled').checked); operation('confirm'); });
element('volume').addEventListener('input', () => { unlock(); audio.setVolume(Number(element<HTMLInputElement>('volume').value)); });
function prepareRun(seed: string): void {
  nextSeed = seed.trim().slice(0,80) || randomSeed();
  element<HTMLInputElement>('next-seed').value = nextSeed;
  openMenu('prepare');
}
element('new-run-form').addEventListener('submit', event => {
  event.preventDefault();
  prepareRun(element<HTMLInputElement>('seed-input').value);
});
element('fresh-run').addEventListener('click', () => prepareRun(randomSeed()));
element('next-seed').addEventListener('input', () => {
  nextSeed = element<HTMLInputElement>('next-seed').value.trim();
  updatePreparation();
});
element('prepare-run-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!nextSeed) {
    nextSeed = randomSeed();
    element<HTMLInputElement>('next-seed').value = nextSeed;
  }
  if (!world.outcome && restored && !element('resume-banner').hidden &&
      !window.confirm('中断した運行を終了して、新しい運行へ進みますか？')) return;
  newRun(nextSeed);
});
element('resume-run').addEventListener('click', () => { element('resume-banner').hidden = true; operation('confirm'); if (world.outcome) { resultShown = true; openMenu('prepare'); } else pause(false); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !dialog.open && (item || selectedId || cutinActive || scene.getCinematicActive())) { closeCutin(); scene.skipCinematic(); clearItem(); selectedId = null; followId = null; operation('cancel'); updateHud(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) { resumeAfterMenu = false; pause(true); audio.stop(); save(); } lastFrame = performance.now(); accumulator = 0; });
window.addEventListener('pagehide', () => { world.paused = true; save(); });
function frame(now: number): void {
  const delta = Math.max(0, (now - lastFrame) / 1000);
  lastFrame = now;
  if (!world.paused && !document.hidden && !world.outcome) {
    accumulator += delta * scene.cinematicSpeed(speed);
    // Keep the accumulated ticks after a slow frame and leave time for input and paint.
    const catchUpDeadline = performance.now() + 5;
    while (accumulator >= 0.1) {
      tick(world, 0.1);
      if (world.phase !== observedPhase) {
        const doorsChanged = (world.phase === 'boarding' && (observedPhase === 'arriving' || observedPhase === 'running'))
          || (observedPhase === 'boarding' && world.phase === 'running');
        observedPhase = world.phase;
        if (doorsChanged && !world.paused && !document.hidden && now - lastDoorSound >= 1000) { audio.playPlacement(); lastDoorSound = now; }
      }
      accumulator -= 0.1;
      if (performance.now() >= catchUpDeadline) break;
    }
  } else accumulator = 0;
  if (followId && !scene.getCinematicActive()) { const passenger = world.passengers.find(entry => entry.id === followId); if (passenger) scene.focus({ x: passenger.x, z: passenger.z }, false); else followId = null; }
  scene.render(world, selectedId, null, scene.cinematicSpeed(speed));
  const cinematic = scene.getCinematicActive() || cutinActive;
  if (cinematic !== displayedCinematic) {
    element('skip-cinematic').hidden = !cinematic;
    displayedCinematic = cinematic;
  }
  if (now - lastHud >= 200) { presentDepartureRewards(); updateHud(); lastHud = now; }
  if (now - lastSave >= 10000) { save(); lastSave = now; }
  if (world.outcome) presentDepartureRewards();
  if (world.outcome && !resultShown && element('resume-banner').hidden && !departureBatch.length && !cutinActive) { resultShown = true; save(); openMenu('prepare'); }
  requestAnimationFrame(frame);
}
updateHud();
if (saveBlocked) notify('既存の保存を読み込めなかったため、上書きを止めています。');
requestAnimationFrame(frame);
