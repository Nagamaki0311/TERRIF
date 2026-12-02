import './style.css';
import { GameAudio } from './audio.ts';
import type { AudioOperation } from './audio.ts';
import { createWorld, tick, intervene, serializeWorld, restoreWorld, STATIONS, journeyScore, incidentLevel } from './sim.ts';
import type { World, Passenger, Tool, Vec } from './sim.ts';
import { TrainScene } from './scene.ts';

// ===== SECTION: Session and stable interface =====
const SAVE_KEY = 'manin-densha.sim.v1';
const SPEED_KEY = 'manin-densha.speed';
let speed = 1;
try { const storedSpeed = Number(localStorage.getItem(SPEED_KEY)); if ([1, 2, 3, 4].includes(storedSpeed)) speed = storedSpeed; } catch { /* Speed remains available without storage. */ }
const audio = new GameAudio();
const app = document.querySelector<HTMLDivElement>('#app')!;
const randomSeed = (): string => `TRAIN-${crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase()}`;
const readSave = (): string | null => { try { return localStorage.getItem(SAVE_KEY); } catch { return null; } };
let restored: World | null = null;
try { const raw = readSave(); restored = raw ? restoreWorld(raw) : null; } catch { /* An incompatible save starts a fresh journey. */ }
let world = restored ?? createWorld(randomSeed());
if (restored) world.paused = true;
let selectedId: string | null = null;
let followId: string | null = null;
let tool: Tool | null = null;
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
let activeCutinTimer: ReturnType<typeof setTimeout> | undefined;
let lastCutinAt=0;
let observedIncidentId = world.incidents.at(-1)?.id ?? '';
let observedPhase = world.phase;
let noticeUntil = 0;
const activityNames: Record<Passenger['activity'], string> = { idle: '周囲を見ている', phone: 'スマホを見る', read: '読書', chat: '会話', sleep: '居眠り', bagadjust: '荷物を直す', yield: '道を譲る' };
const intentNames: Record<Passenger['intent'], string> = { seat: '座れる場所を探す', stand: '立つ場所を探す', exit: '出口へ向かう', friend: '同行者へ向かう', avoid: '居心地のよい場所を探す' };
const toolNames: Record<Tool, string> = { guide: '誘導', spark: '話題', draft: '空調', attention: '注目' };
const stageNames: Record<string,string> = {omen:'予兆',developing:'展開中',peak:'最高潮',settling:'収束へ'};
const toolHints: Record<Tool, string> = { guide: '人を向かわせたい場所を選択', spark: '話題を広げたい場所や乗客を選択', draft: '風を当てる場所や乗客を選択', attention: '見つけた出来事や、その周囲を選択' };
const escape = (value: string | number): string => String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!));
const clock = (time: number): string => `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(Math.floor(time % 60)).padStart(2, '0')}`;
app.innerHTML = `<main class="sim-app">
  <header class="topbar"><h1><span aria-hidden="true">満</span>満員電車</h1><div class="toolbar"><span class="run-clock"><b id="clock">00:00</b><small> / 35:00</small></span><select id="speed-select" aria-label="運行速度">${[1, 2, 3, 4].map(rate => `<option value="${rate}" ${rate === speed ? 'selected' : ''}>${rate}倍</option>`).join('')}</select><button id="pause-toggle" aria-label="一時停止">停止</button><button id="menu-open" aria-label="メニューを開く">メニュー</button></div></header>
  <section class="journey" aria-label="運行状況"><strong id="route"></strong><span id="phase"></span><span id="condition"></span></section>
  <div id="resume-banner" class="resume-banner" ${restored ? '' : 'hidden'}><span>中断した運行があります</span><button id="resume-run">再開</button><button id="fresh-run">新規</button></div>
  <section class="carriage" aria-label="リアルタイムの車内"><canvas id="train-scene" tabindex="0" aria-label="車内。ドラッグで移動、乗客をタップして選択。キーボード操作はメニューの乗客一覧から利用できます。">車内の乗客を観察します。メニューから乗客一覧を開けます。</canvas>
    <div class="view-controls" role="group" aria-label="表示倍率"><button id="zoom-in" aria-label="拡大">＋</button><button id="zoom-out" aria-label="縮小">−</button><button id="view-close" aria-pressed="false">近く</button><button id="view-reset" aria-pressed="false">全体</button></div>
    <ol id="incident-feed" class="incident-feed" aria-label="最近の出来事"></ol>
    <section id="passenger-card" class="passenger-card" aria-label="選択した乗客" hidden><div class="passenger-heading"><strong id="passenger-name"></strong><button id="clear-passenger" aria-label="乗客の選択を解除">×</button></div><p id="passenger-intent"></p><p id="passenger-reaction"></p><button id="follow-passenger" aria-pressed="false">追う</button></section>
    <p id="notice" class="notice" role="status" hidden></p>
  </section>
  <footer class="intervention-panel"><div class="intervention-hint"><span id="tool-hint">車内を観察し、気になる乗客を選べます</span><button id="apply-selected" hidden>選択した乗客に実行</button><button id="cancel-tool" hidden>解除</button></div><div class="tools" role="group" aria-label="車内への介入"><button id="tool-guide" data-tool="guide" aria-pressed="false"><b>誘導</b><small>移動のきっかけ</small></button><button id="tool-spark" data-tool="spark" aria-pressed="false"><b>話題</b><small>会話のきっかけ</small></button><button id="tool-draft" data-tool="draft" aria-pressed="false"><b>空調</b><small>居心地を変える</small></button><button id="tool-attention" data-tool="attention" aria-pressed="false"><b>注目</b><small>視線を集める</small></button></div></footer>
</main>
<dialog id="menu-dialog" aria-labelledby="menu-title"><header class="dialog-header"><h2 id="menu-title">メニュー</h2><button id="menu-close" aria-label="メニューを閉じる">×</button></header><nav class="menu-tabs" aria-label="メニュー項目"><button data-panel="help">使い方</button><button data-panel="people">乗客</button><button data-panel="settings">設定</button><button data-panel="record">記録</button></nav>
  <section data-content="help"><p>乗客は自分で歩き、座席を探し、周囲に反応します。介入する場所を変えると、人の流れや会話も変わります。</p><dl class="help-tools"><div><dt>誘導</dt><dd>その場所を移動先の候補として目立たせます。降車や着席を優先する人は向かわないこともあります。</dd></div><div><dt>話題</dt><dd>近くの乗客の注意を引き、会話のきっかけを作ります。同じ人への繰り返しは慣れで効きにくくなります。</dd></div><div><dt>空調</dt><dd>局所的に不快な風を当てます。気づいた人は姿勢や荷物を直し、別の場所へ移ろうとします。</dd></div><div><dt>注目</dt><dd>見えている出来事へ注意を向けます。近くの乗客が状況を認識し、関心・驚き・回避へつながります。</dd></div></dl><p>介入を選んだら床か乗客をタップ。キーボードでは「乗客」一覧で対象を選び、車内へ戻って介入を選択し「選択した乗客に実行」を押します。</p><p>一時停止中は介入できません。画面を離れると自動停止し、中断内容を保存します。定時35分、遅れを含め最大40分で運行終了です。</p></section>
  <section data-content="people" hidden><label for="passenger-list">乗客を選択</label><select id="passenger-list" size="7"></select><p id="list-detail"></p><button id="show-passenger" class="primary">車内で見る</button></section>
  <section data-content="settings" hidden><p class="muted">定時35分、混雑による遅れを含め最大40分。運行速度は画面上部の1〜4倍から選べます。</p><div class="settings-grid"><label>音を有効にする<input id="sound-enabled" type="checkbox" ${audio.muted ? '' : 'checked'}></label><label>BGM<input id="music-enabled" type="checkbox" ${audio.musicEnabled ? 'checked' : ''}></label><label>音量<input id="volume" type="range" min="0" max="1" step="0.01" value="${audio.volume}"></label></div><form id="new-run-form"><label class="seed-label" for="seed-input">新しい運行のシード</label><input id="seed-input" maxlength="80" value="${escape(world.seed)}"><button id="new-run" class="primary" type="submit">新しい運行を始める</button></form><p class="muted">同じシードで乗客や初期条件を再現できます。再開中の運行は置き換わります。</p></section>
  <section data-content="record" hidden><div id="outcome"></div><ol id="journey-record" class="journey-record"></ol></section>
</dialog>`;
const element = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const dialog = element<HTMLDialogElement>('menu-dialog');
const canvas = element<HTMLCanvasElement>('train-scene');
const scene = new TrainScene(canvas, {
  onSelect(id) { selectedId = id; if (id) operation('select'); else operation('cancel'); updateHud(); },
  onPoint(point, id) { applyTool(point, id); },
  onViewChange() { followId = null; updateViewControls(); },
});
void scene.loadAtlas('art/passengers/atlas.json');
function updateViewControls(): void {
  element('view-close').setAttribute('aria-pressed', String(scene.getViewMode() === 'close'));
  element('view-reset').setAttribute('aria-pressed', String(scene.getViewMode() === 'overview'));
}
updateViewControls();
function unlock(): void { void audio.unlock().catch(() => notify('音を読み込めませんでした。設定から再度お試しください。')); }
function operation(kind: AudioOperation): void { unlock(); audio.playOperation(kind); }
function notify(message: string): void { element('notice').textContent = message; element('notice').hidden = false; noticeUntil = performance.now() + 3500; }
function save(): void { try { localStorage.setItem(SAVE_KEY, serializeWorld(world)); } catch { /* The journey remains playable if storage is unavailable. */ } }
function pause(paused: boolean): void {
  world.paused = paused || !!world.outcome;
  if (!world.paused) element('resume-banner').hidden = true;
  accumulator = 0;
  lastFrame = performance.now();
  tool = null;
  updateHud();
}
function selected(): Passenger | undefined { return world.passengers.find(passenger => passenger.id === selectedId); }
function applyTool(point: Vec, targetId?: string): void {
  if (!tool || world.paused || world.outcome || dialog.open) { operation('invalid'); notify('再開してから介入できます。'); return; }
  const result = intervene(world, tool, point, targetId);
  operation(result.applied ? 'confirm' : 'invalid');
  notify(result.message);
  if (result.applied) { tool = null; save(); }
  updateHud();
}
function setPanel(panel: string): void {
  dialog.querySelectorAll<HTMLElement>('[data-content]').forEach(section => { section.hidden = section.dataset.content !== panel; });
  dialog.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.panel === panel)));
  if (panel === 'people') updatePeople();
  if (panel === 'record') updateRecord();
}
function openMenu(panel = 'help'): void {
  if (!dialog.open) { resumeAfterMenu = !world.paused && !world.outcome; pause(true); dialog.showModal(); }
  setPanel(panel);
}
function closeMenu(): void {
  dialog.close();
  if (resumeAfterMenu && !document.hidden && !world.outcome) pause(false);
  resumeAfterMenu = false;
  element('menu-open').focus();
}
function newRun(seed: string): void {
  world = createWorld(seed.trim().slice(0, 80) || randomSeed());
  selectedId = null; followId = null; tool = null; resultShown = false;
  seenPromotions.clear(); seenSpecialStages.clear(); if(activeCutinTimer)clearTimeout(activeCutinTimer); document.getElementById('large-event')?.classList.remove('active');
  observedIncidentId = ''; observedPhase = world.phase; lastEventSound = -8000; lastDoorSound = -1000;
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
}
function interventionName(id: string): string {
  const activeField = world.fields.find(field => field.id === id);
  if (activeField) return toolNames[activeField.tool];
  if (id.startsWith('spark-')) return toolNames.spark;
  if (id.startsWith('attention-')) return toolNames.attention;
  return '周囲への働きかけ';
}
function updateRecord(): void {
  const outcome = world.outcome;
  const score=journeyScore(world);
  const highlights=[...new Map([...world.incidents,...world.highlights??[]].map(event=>[event.id,event])).values()].sort((a,b)=>(b.earned??0)-(a.earned??0)).slice(0,3);
  const distribution = [0, 0, 0];
  world.incidents.forEach(event => distribution[event.point.x < -4 ? 0 : event.point.x > 4 ? 2 : 1]++);
  element('outcome').innerHTML = `<h3>${escape(outcome?.label ?? '運行中の記録')}</h3><p>${escape(outcome?.summary ?? '人の動きと車内の変化を記録しています。')}</p><p>カオス ${score.score}点 · トラブル ${score.troubles}件 · 最大${score.maxAffected}人 · ${score.chain}連鎖</p><p>特殊 ${score.specials}件・${score.specialTypes}種類 · Lv.4 ${score.levels[3]}件 / Lv.5 ${score.levels[4]}件</p><p>得点内訳：特殊 ${score.specialScore}点 / 通常 ${score.normalScore}点</p><p>介入関連 ${score.interventionScore}点 / 自然発生 ${Math.max(0,score.score-score.interventionScore)}点</p>${world.scoreHistoryStartsAt!==undefined?`<p>旧保存の採点は、残っていた${clock(world.scoreHistoryStartsAt)}以降の記録から再集計しています。</p>`:''}<p>主な出来事 ${highlights.map(e=>`${clock(e.time)} ${escape(e.title)} (${e.earned??0}点)${e.lineage?.length?` ← ${e.lineage.map(p=>`${clock(p.time)} ${escape(p.title)}`).join(' → ')}`:''}`).join(' · ')}</p><p>規模別 ${score.levels.map((count,i)=>`Lv.${i+1}：${count}件`).join(" / ")}</p><dl class="outcome-grid"><div><dt>足止め時間（延べ）</dt><dd>${clock(outcome?.blockedSeconds ?? world.metrics.blockedSeconds)}</dd></div><div><dt>影響を受けた乗客</dt><dd>${outcome?.affected ?? world.metrics.affected}人</dd></div><div><dt>起きた出来事</dt><dd>${outcome?.totalIncidents ?? world.metrics.incidents}件</dd></div><div><dt>出来事の種類</dt><dd>${outcome?.distinctTypes ?? world.incidentTypes.length}種</dd></div></dl><p class="muted">最近の出来事 ${world.incidents.length}件の分布</p><dl class="incident-distribution">${distribution.map((count, index) => `<div><dt>${['左寄り', '中央', '右寄り'][index]}</dt><dd>${count}件</dd></div>`).join('')}</dl>`;
  element('journey-record').innerHTML = world.incidents.map(event => {
    const parent = event.parentId ? world.incidents.find(source => source.id === event.parentId) ?? event.lineage?.at(-1) : undefined;
    return `<li data-record-id="${escape(event.id)}" tabindex="-1"><time>${clock(event.time)}</time><strong>${escape(event.title)}${event.special ? ` · ${stageNames[event.special.stage]}` : ''}${incidentLevel(event)>=3?` · Lv.${incidentLevel(event)}`:''}</strong><p>${escape(event.detail)}</p>${event.interventionId?`<small>介入からの変化 · ${escape(interventionName(event.interventionId))}</small>`:''}<button data-event-focus="${escape(event.id)}">車内で見る</button>${event.cause || parent ? `<small>きっかけ · ${escape(event.cause ?? parent!.title)}</small>` : ''}</li>`;
  }).join('') || '<li>まだ出来事はありません。</li>';
}
function updateHud(): void {
  element('clock').textContent = clock(world.time);
  const next = Math.min(STATIONS.length - 1, world.stationIndex + 1);
  element('route').textContent = world.phase === 'finished' ? world.stationIndex === STATIONS.length - 1 ? `${STATIONS.at(-1)} 到着` : `${STATIONS[world.stationIndex]}付近 · 運行終了` : `${STATIONS[world.stationIndex]} → ${STATIONS[next]}`;
  element('phase').textContent = ({ boarding: '乗降中', running: '走行中', arriving: '到着間近', finished: '運行終了' } as const)[world.phase] + (world.delay >= 1 ? ` · 遅れ ${clock(world.delay)}` : '');
  element('condition').textContent = `カオス ${journeyScore(world).score}点 · ${world.passengers.length}人 · 混雑 ${Math.round(world.metrics.crowding)}% · ざわつき ${Math.round(world.metrics.noise)}%`;
  const pauseButton = element<HTMLButtonElement>('pause-toggle');
  pauseButton.textContent = world.paused ? '再開' : '停止'; pauseButton.setAttribute('aria-label', world.paused ? '運行を再開' : '一時停止'); pauseButton.setAttribute('aria-pressed', String(world.paused)); pauseButton.disabled = !!world.outcome;
  const passenger = selected();
  if (!passenger) { selectedId = null; followId = null; }
  element('passenger-card').hidden = !passenger;
  if (passenger) {
    element('passenger-name').textContent = `${passenger.kind} · ${passenger.age}代`;
    element('passenger-intent').textContent = `${intentNames[passenger.intent]} · ${activityNames[passenger.activity]}`;
    const temperament = passenger.patience > .7 ? '我慢強い' : passenger.patience < .4 ? 'すぐ反応する' : passenger.sociability > .6 ? '会話好き' : '距離を取りたい';
    element('passenger-reaction').textContent = passenger.reactionUntil > world.time && passenger.reaction ? passenger.reaction : `${temperament} · ${passenger.luggage ? '荷物あり' : '荷物なし'}`;
    element('follow-passenger').textContent = followId === passenger.id ? '追従を解除' : '追う';
    element('follow-passenger').setAttribute('aria-pressed', String(followId === passenger.id));
  }
  const cooldown = Math.max(0, Math.ceil(world.nextInterventionAt - world.time));
  document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(button => { button.disabled = world.paused || !!world.outcome || cooldown > 0; button.setAttribute('aria-pressed', String(button.dataset.tool === tool)); });
  element('tool-hint').textContent = world.outcome ? '運行が終了しました。メニューの記録を確認できます' : world.paused ? '一時停止中 · 再開すると介入できます' : cooldown ? `次の介入まで ${cooldown}秒` : tool ? toolHints[tool] : '車内を観察し、気になる乗客を選べます';
  element('cancel-tool').hidden = !tool;
  element('apply-selected').hidden = !tool || !passenger;
  element<HTMLButtonElement>('apply-selected').disabled = world.paused || cooldown > 0;
  const recent = world.incidents.filter(event => (event.status === 'active' && event.special) || world.time - event.time < 45);
  const priority = (event: (typeof recent)[number]) => event.special && event.status === 'active' ? 6 : incidentLevel(event);
  recent.sort((a, b) => priority(b) - priority(a) || b.time - a.time);
  const noticedTypes = new Set<string>();
  const visible = recent.filter(event => {
    if (noticedTypes.has(event.type)) return false;
    noticedTypes.add(event.type);
    return true;
  }).slice(0, 3);
  const feed = visible.map(event => `<li data-incident="${escape(event.id)}"><div><time>${clock(event.time)}</time><strong>${escape(event.title)}${event.special ? ` · ${stageNames[event.special.stage]}` : ''}${incidentLevel(event)>=3?` · Lv.${incidentLevel(event)}`:''}</strong></div><button data-event-detail="${escape(event.id)}" aria-label="${escape(event.title)}の詳細">詳細</button></li>`).join('');
  if (element('incident-feed').innerHTML !== feed) element('incident-feed').innerHTML = feed;
  const promotions=world.incidents.filter(event=>event.status==='active' && ((incidentLevel(event)>=4&&incidentLevel(event)>(seenPromotions.get(event.id)??0)) || (event.special && event.special.stage !== 'omen' && event.special.stage !== 'settling' && seenSpecialStages.get(event.id) !== event.special.stage))).sort((a,b)=>incidentLevel(b)-incidentLevel(a));
  if(promotions.length&&performance.now()-lastCutinAt>5000&&!world.paused&&!document.hidden){
    const event=promotions[0],level=incidentLevel(event);
    let cutin=document.getElementById('large-event');if(!cutin){cutin=document.createElement('div');cutin.id='large-event';cutin.setAttribute('role','status');document.body.append(cutin);}
    cutin.dataset.level=String(level); cutin.dataset.kind=event.special?.kind ?? 'ordinary';
    const title = document.createElement('strong');
    title.textContent = event.title;
    const detail = document.createElement('div');
    const count = event.affectedIds?.length ?? event.participants.length;
    const links = event.special?.links?.length ?? 0;
    detail.textContent = links ? `${links}件が連鎖 · ${count}人が反応` : `${event.special ? stageNames[event.special.stage] + ' · ' : ''}${count}人に波及`;
    if (promotions.length > 1) {
      const extra = document.createElement('span');
      extra.textContent = `ほか${promotions.length - 1}件`;
      detail.append(' ', extra);
    }
    cutin.replaceChildren(title, detail);
    cutin.classList.remove('active');void cutin.offsetWidth;cutin.classList.add('active');if(activeCutinTimer)clearTimeout(activeCutinTimer);activeCutinTimer=setTimeout(()=>cutin?.classList.remove('active'),level>=5?5200:4000);
    audio.playIncident(event.type, level, event.special?.kind);lastCutinAt=performance.now();
    for(const item of promotions){seenPromotions.set(item.id,incidentLevel(item));if(item.special)seenSpecialStages.set(item.id,item.special.stage);}
  }
  for(const id of seenSpecialStages.keys())if(!world.incidents.some(e=>e.id===id))seenSpecialStages.delete(id);
  for(const id of seenPromotions.keys())if(!world.incidents.some(e=>e.id===id))seenPromotions.delete(id);
  const latest = world.incidents.at(-1);
  if (latest && latest.id !== observedIncidentId) {
    const previousIndex = world.incidents.findIndex(event => event.id === observedIncidentId);
    const fresh = world.incidents.slice(previousIndex + 1);
    const audible = fresh.find(event => event.special?.stage === 'omen')
      ?? fresh.find(event => !event.special && (event.parentId || ['complaint', 'blocked', 'apart'].includes(event.type)));
    if (audible && performance.now() - lastEventSound >= 8000 && !world.paused && !document.hidden) { if (audible.special?.stage === 'omen') audio.playOmen();
      else audio.playIncident(audible.type, incidentLevel(audible)); lastEventSound = performance.now(); }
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
document.querySelectorAll<HTMLButtonElement>('[data-tool]').forEach(button => button.addEventListener('click', () => { if (world.paused || world.outcome) return; const chosen = button.dataset.tool as Tool; tool = tool === chosen ? null : chosen; operation(tool ? 'select' : 'cancel'); updateHud(); }));
element('cancel-tool').addEventListener('click', () => { tool = null; operation('cancel'); updateHud(); });
element('apply-selected').addEventListener('click', () => { const passenger = selected(); if (passenger) applyTool({ x: passenger.x, z: passenger.z }, passenger.id); });
element('clear-passenger').addEventListener('click', () => { selectedId = null; followId = null; operation('cancel'); updateHud(); });
element('follow-passenger').addEventListener('click', () => { const passenger = selected(); if (passenger) { followId = followId === passenger.id ? null : passenger.id; operation('navigate'); updateHud(); } });
element('zoom-in').addEventListener('click', () => { operation('navigate'); scene.zoomBy(1.2); });
element('zoom-out').addEventListener('click', () => { operation('navigate'); scene.zoomBy(1 / 1.2); });
element('view-close').addEventListener('click', () => { operation('navigate'); scene.resetView(); });
element('view-reset').addEventListener('click', () => { operation('navigate'); scene.resetView(true); });
element('passenger-list').addEventListener('change', () => { selectedId = element<HTMLSelectElement>('passenger-list').value || null; operation('select'); updatePeople(); });
element('show-passenger').addEventListener('click', () => { selectedId = element<HTMLSelectElement>('passenger-list').value || null; const passenger = selected(); if (passenger) { scene.focus({ x: passenger.x, z: passenger.z }); operation('confirm'); closeMenu(); updateHud(); } });
element('sound-enabled').addEventListener('change', () => { audio.setMuted(!element<HTMLInputElement>('sound-enabled').checked); operation('confirm'); });
element('music-enabled').addEventListener('change', () => { audio.setMusicEnabled(element<HTMLInputElement>('music-enabled').checked); operation('confirm'); });
element('volume').addEventListener('input', () => { unlock(); audio.setVolume(Number(element<HTMLInputElement>('volume').value)); });
element('new-run-form').addEventListener('submit', event => { event.preventDefault(); newRun(element<HTMLInputElement>('seed-input').value); });
element('fresh-run').addEventListener('click', () => newRun(randomSeed()));
element('resume-run').addEventListener('click', () => { element('resume-banner').hidden = true; operation('confirm'); if (world.outcome) { resultShown = true; openMenu('record'); } else pause(false); });
document.addEventListener('keydown', event => { if (event.key === 'Escape' && !dialog.open && (tool || selectedId)) { tool = null; selectedId = null; followId = null; operation('cancel'); updateHud(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) { resumeAfterMenu = false; pause(true); audio.stop(); save(); } lastFrame = performance.now(); accumulator = 0; });
window.addEventListener('pagehide', () => { world.paused = true; save(); });
function frame(now: number): void {
  const delta = Math.min(0.25, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (!world.paused && !document.hidden && !world.outcome) {
    accumulator += delta * speed;
    while (accumulator >= 0.1) {
      tick(world, 0.1);
      if (world.phase !== observedPhase) {
        const doorsChanged = (world.phase === 'boarding' && (observedPhase === 'arriving' || observedPhase === 'running'))
          || (observedPhase === 'boarding' && world.phase === 'running');
        observedPhase = world.phase;
        if (doorsChanged && !world.paused && !document.hidden && now - lastDoorSound >= 1000) { audio.playPlacement(); lastDoorSound = now; }
      }
      accumulator -= 0.1;
    }
  } else accumulator = 0;
  if (followId) { const passenger = world.passengers.find(entry => entry.id === followId); if (passenger) scene.focus({ x: passenger.x, z: passenger.z }); else followId = null; }
  scene.render(world, selectedId, tool, speed);
  if (now - lastHud >= 200) { updateHud(); lastHud = now; }
  if (now - lastSave >= 10000) { save(); lastSave = now; }
  if (world.outcome && !resultShown && element('resume-banner').hidden) { resultShown = true; save(); openMenu('record'); }
  requestAnimationFrame(frame);
}
updateHud();
requestAnimationFrame(frame);
