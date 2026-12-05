import type { Passenger, PassengerKind } from './sim';
import type { Direction, RenderPose } from './scene-animation';

// ===== SECTION: Unified production body, physical joints and identity catalogue =====
export type Joint = { x: number; z: number; h: number };
export const BODY = Object.freeze({ thigh: .42, shin: .40, ankle: .04, standingHip: .85, seatedHip: .52, seat: .48, shoulder: .39, upperArm: .20, forearm: .21, neck: .53, head: .68 });
export const CHARACTER_KINDS: readonly PassengerKind[] = ['働人', '若人', '老人', '休人', '客人'];
export const CHARACTER_DIRECTIONS: readonly Direction[] = ['east', 'north', 'south', 'west'];
type Design = { name: string; top: string; bottom: string; hair: string; skin: string; accent: string; haircut: 'short' | 'bob' | 'part' | 'long'; detail: 'suit' | 'uniform' | 'cardigan' | 'jacket' | 'travel'; hat?: string; glasses?: boolean };
const design = (name: string, top: string, bottom: string, hair: string, accent: string, haircut: Design['haircut'], detail: Design['detail'], extra: Partial<Design> = {}): Design => ({ name, top, bottom, hair, accent, haircut, detail, skin: '#d9ab85', ...extra });
/** Stable kind/style mapping; saved appearance IDs keep their existing game meaning. */
export const CHARACTER_DESIGNS: Readonly<Record<PassengerKind, readonly Design[]>> = {
  働人: [design('C01 紺スーツ', '#34495c', '#293746', '#2d292b', '#b84c45', 'part', 'suit'), design('C02 ベージュジャケット', '#aa8866', '#514b48', '#624234', '#e3d6b5', 'bob', 'suit'), design('C12 眼鏡スーツ', '#45454d', '#31313a', '#302b29', '#c7a663', 'short', 'suit', { glasses: true }), design('C20 作業服', '#818c8c', '#4d6269', '#46413c', '#d6a052', 'short', 'jacket', { hat: '#a2abaa' })],
  若人: [design('C03 学生', '#35495b', '#2e3948', '#252b30', '#c7b78c', 'short', 'uniform'), design('C04 学生', '#3c4862', '#2b344a', '#543b31', '#c65e64', 'bob', 'uniform'), design('C19 紺パーカー', '#405e74', '#39444e', '#303138', '#d5c6a1', 'short', 'jacket', { hat: '#496b8b' }), design('C10 水色ジャケット', '#98bac6', '#394555', '#503e38', '#b64c5a', 'long', 'uniform')],
  老人: [design('C05 茶カーディガン', '#987451', '#51493e', '#c4c6bf', '#d9ceb0', 'part', 'cardigan', { glasses: true }), design('C06 紫カーディガン', '#98879c', '#554e5c', '#d6d3ce', '#e1c48c', 'bob', 'cardigan'), design('C15 帽子とコート', '#a6a18a', '#5c6258', '#aaa99e', '#514f45', 'short', 'jacket', { hat: '#525b57' }), design('C16 生成りブラウス', '#c4b697', '#716c66', '#cec9ba', '#7d9c91', 'bob', 'cardigan', { glasses: true })],
  休人: [design('C07 緑ジャケット', '#6f8b6a', '#455666', '#38322c', '#c8bf98', 'part', 'jacket'), design('C11 ピンクニット', '#bb8e91', '#5c6575', '#64483b', '#e6c6a0', 'bob', 'cardigan'), design('C14 オレンジパーカー', '#b87542', '#4c6469', '#3a2d29', '#e1c7a0', 'short', 'jacket'), design('C17 ピンクコート', '#c38e8c', '#526173', '#584137', '#b1a27a', 'long', 'jacket', { glasses: true })],
  客人: [design('C08 買い物客', '#d2c5a4', '#665a48', '#5d4031', '#7b9a77', 'bob', 'travel'), design('C09 旅行者', '#80927b', '#4d5b61', '#39332f', '#cda956', 'short', 'travel', { hat: '#416c8b' }), design('C18 旅行者', '#b77964', '#594c49', '#54392e', '#d7ba83', 'long', 'travel'), design('C13 麦わら帽子', '#c3af78', '#796956', '#624638', '#698676', 'bob', 'travel', { hat: '#d6c395' })],
};
export function characterDesign(person: Pick<Passenger, 'kind' | 'appearance'>): Design { return CHARACTER_DESIGNS[person.kind][Math.max(0, Math.min(3, Math.trunc(person.appearance.style)))]; }
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const add = (a: Joint, b: Joint): Joint => ({ x: a.x + b.x, z: a.z + b.z, h: a.h + b.h });
const mul = (a: Joint, t: number): Joint => ({ x: a.x * t, z: a.z * t, h: a.h * t });
export function projectJoint(p: Joint): { x: number; y: number } { return { x: (p.x + p.z) * 30, y: (p.x - p.z) * 13 - p.h * 27 }; }
export function heading(direction: Direction): number { return ({ east: Math.PI / 2, north: Math.PI, south: 0, west: -Math.PI / 2 })[direction]; }
export type RigPose = { joints: Record<string, Joint>; forward: Joint; right: Joint; hip: Joint; seated: number; support: Joint; phase: number };
/** Fixed-length two-link inverse kinematics. Bend is toward the passenger's forward direction. */
function kneeBetween(hip: Joint, ankle: Joint, forward: Joint): Joint {
  const dh = ankle.h - hip.h, df = (ankle.x - hip.x) * forward.x + (ankle.z - hip.z) * forward.z;
  const d = Math.hypot(df, dh), a = (BODY.thigh ** 2 - BODY.shin ** 2 + d ** 2) / (2 * d);
  const b = Math.sqrt(Math.max(0, BODY.thigh ** 2 - a ** 2));
  const f = df / d * a - dh / d * b, h = dh / d * a + df / d * b;
  return add(hip, { x: forward.x * f, z: forward.z * f, h });
}
export function animationFrequency(motion: RenderPose['motion']): number { return motion === 'walk' ? 9 : ['chat', 'yield', 'bagadjust'].includes(motion) ? 3.6 : 1.8; }
export function characterPose(pose: RenderPose, reaction = false): RigPose {
  const angle = pose.heading ?? heading(pose.direction), forward = { x: Math.sin(angle), z: Math.cos(angle), h: 0 }, right = { x: Math.cos(angle), z: -Math.sin(angle), h: 0 };
  const seated = Math.max(0, Math.min(1, pose.seated)), phase = pose.seconds * animationFrequency(pose.motion) + pose.phase * Math.PI * 2;
  const walk = pose.motion === 'walk' && !pose.transitioning ? 1 - seated : 0;
  const breath = Math.sin(phase) * .004;
  const hip = { x: 0, z: 0, h: lerp(BODY.standingHip, BODY.seatedHip, seated) - walk * .012 * (1 - Math.cos(phase * 2)) };
  const cue = pose.cue;
  const cueLean = cue === 'square-off' ? .065 : cue === 'parry' ? .06 * Math.sin(phase)
    : cue === 'retreat' ? -.11 : cue === 'stumble' ? .085 * Math.sin(phase)
    : cue === 'pick-up' ? .08 : cue === 'withdraw' ? -.095 : cue === 'complain' ? .04 : cue === 'decline' ? -.03 : 0;
  // Preserve the support and bones. Only the upper body anticipates and recoils for a few frames.
  const cartoon = pose.cartoonPhase === 1 ? { stretch: -.035, lean: -.036 }
    : pose.cartoonPhase === 2 ? { stretch: .052, lean: .055 }
    : pose.cartoonPhase === 3 ? { stretch: -.012, lean: -.019 } : { stretch: 0, lean: 0 };
  const lean = cueLean + cartoon.lean + (pose.motion === 'sleep' ? .065 + Math.sin(phase) * .015 : pose.transitioning ? Math.sin(seated * Math.PI) * .10 : reaction ? -.035 : .008);
  const joints: Record<string, Joint> = { hip, support: { x: 0, z: 0, h: lerp(0, BODY.seat, seated) } };
  for (const [label, side] of [['L', -1], ['R', 1]] as const) {
    const legHip = add(hip, mul(right, side * .085));
    const stride = Math.sin(phase + (side < 0 ? 0 : Math.PI));
    const foot = add(mul(right, side * .085), { x: forward.x * (seated * .412 + walk * stride * .15), z: forward.z * (seated * .412 + walk * stride * .15), h: BODY.ankle + walk * Math.max(0, stride) * .075 });
    joints[`hip${label}`] = legHip; joints[`knee${label}`] = kneeBetween(legHip, foot, forward); joints[`foot${label}`] = foot;
  }
  const torso = add(hip, { x: forward.x * lean, z: forward.z * lean, h: breath + cartoon.stretch });
  joints.chest = add(torso, { x: 0, z: 0, h: .24 });
  joints.neck = add(torso, { x: 0, z: 0, h: BODY.neck });
  joints.head = add(joints.neck, { x: forward.x * (pose.motion === 'sleep' ? .025 : 0), z: forward.z * (pose.motion === 'sleep' ? .025 : 0), h: .145 });
  if (cue) {
    const shift = cue === 'decline' ? Math.sin(phase) * .04 : cue === 'reply' ? .035 : 0;
    joints.head = add(joints.head, mul(right, shift));
    if (cue === 'surprise' || cue === 'wake') joints.head.h += .02;
    if (cue === 'shrug') joints.head.h -= .015;
    if (cue === 'pick-up') joints.head.h -= .055;
    if (cue === 'stumble') joints.head = add(joints.head, mul(right, .03 * Math.sin(phase)));
    if (cue === 'calm') joints.head = add(joints.head, mul(forward, .025));
  }
  for (const [label, side] of [['L', -1], ['R', 1]] as const) {
    const shoulder = add(add(torso, mul(right, side * .18)), { x: 0, z: 0, h: BODY.shoulder });
    let hand = add(add(torso, mul(right, side * .19)), { x: forward.x * (-walk * Math.sin(phase + (side < 0 ? 0 : Math.PI)) * .13), z: forward.z * (-walk * Math.sin(phase + (side < 0 ? 0 : Math.PI)) * .13), h: -.013 + seated * .16 + walk * .035 * Math.abs(Math.sin(phase)) });
    if (pose.motion === 'phone' || pose.motion === 'read') hand = add(add(torso, mul(right, side * (pose.motion === 'read' ? .13 : .055))), { x: forward.x * .23, z: forward.z * .23, h: .25 });
    else if (pose.motion === 'chat' || pose.motion === 'yield' || reaction) hand = add(add(torso, mul(right, side * .24)), { x: forward.x * .16, z: forward.z * .16, h: side < 0 ? .39 + Math.sin(phase) * .035 : .12 });
    else if (pose.motion === 'bagadjust') hand = add(add(torso, mul(right, side * .12)), { x: forward.x * .16, z: forward.z * .16, h: .17 + Math.sin(phase) * .025 });
    if (cue) {
      const gestures = {
        look: [side * .19, .04, .04], surprise: [side * .22, .12, .43],
        complain: [side * .18, side < 0 ? .29 : .12, side < 0 ? .34 : .11],
        reply: [side * .21, .20, side > 0 ? .32 + Math.sin(phase) * .025 : .09],
        calm: [side * .18, .28, .19 + Math.sin(phase) * .02],
        decline: [side * .15, .22, .29], shrug: [side * .31, .04, .27],
        bag: [side * .10, .16, .13 + Math.sin(phase) * .025],
        wake: [side * .12, .13, side < 0 ? .47 : .08], withdraw: [side * .11, .20, .23],
        'square-off': [side*.235, .18, .27],
        parry: [side*.24, .18 + .07*Math.sin(phase+side), .28 + .035*Math.cos(phase+side)],
        retreat: [side*.23, .22, .36],
        stumble: [side*.36, .065 + .09*Math.sin(phase+side), .27],
        'pick-up': [side*.13, .21, side < 0 ? .11 : .065],
      }[cue];
      hand = add(add(torso, mul(right, gestures[0])), { x: forward.x * gestures[1], z: forward.z * gestures[1], h: gestures[2] });
    }
    const delta = add(hand, mul(shoulder, -1));
    const armDistance = Math.hypot(delta.x, delta.z, delta.h);
    const axis = mul(delta, 1 / armDistance);
    const preferredBend = add(mul(right, side * .25), mul(forward, -.8));
    const along = preferredBend.x * axis.x + preferredBend.z * axis.z + preferredBend.h * axis.h;
    const perpendicular = add(preferredBend, mul(axis, -along));
    const bend = mul(perpendicular, 1 / Math.hypot(perpendicular.x, perpendicular.z, perpendicular.h));
    const reach = (BODY.upperArm ** 2 - BODY.forearm ** 2 + armDistance ** 2) / (2 * armDistance);
    const elbow = add(add(shoulder, mul(axis, reach)), mul(bend, Math.sqrt(Math.max(0, BODY.upperArm ** 2 - reach ** 2))));
    joints[`shoulder${label}`] = shoulder; joints[`elbow${label}`] = elbow; joints[`hand${label}`] = hand;
  }
  joints.back = add(torso, mul(forward, -.14)); joints.back.h += .24;
  joints.front = add(torso, mul(forward, .15)); joints.front.h += .16;
  joints.shoulder = joints.shoulderR;
  joints.feet = add(mul(forward, .30 + seated * .24), mul(right, .18));
  return { joints, forward, right, hip, seated, support: joints.support, phase };
}

export function luggageGeometry(kind: PassengerKind): { width: number; depth: number; height: number; floorCenter: number; floorBottom: number } {
  const suitcase = kind === '客人', briefcase = kind === '働人';
  const height = suitcase ? .36 : briefcase ? .20 : .29;
  const floorCenter = height / 2 + (suitcase ? .04 : 0);
  return { width: suitcase ? .23 : briefcase ? .29 : .24, depth: suitcase ? .17 : .14, height, floorCenter,
    floorBottom: floorCenter - height / 2 - (suitcase ? .04 : 0) };
}

// ===== SECTION: Faceted pixel renderer; no simulation reads beyond the provided snapshot =====
type Face = { vertices: Joint[]; color: string; order: number };
// The rig uses authored palettes. Reuse the same color strings across every pose.
const tints = new Map<string, Map<number, string>>();
function tint(hex: string, delta: number): string {
  let shades = tints.get(hex);
  if (!shades) tints.set(hex, shades = new Map());
  let shade = shades.get(delta);
  if (!shade) {
    shade = '#' + [1, 3, 5].map(i => Math.max(0, Math.min(255, parseInt(hex.slice(i, i + 2), 16) + delta)).toString(16).padStart(2, '0')).join('');
    shades.set(delta, shade);
  }
  return shade;
}
const octagon = Array.from({ length: 8 }, (_, i) => ({
  x: Math.cos(i * Math.PI / 4), z: Math.sin(i * Math.PI / 4), shade: Math.round(Math.cos(i * Math.PI / 4 + .8) * 16),
}));
const hairOpen = Array.from({ length: 8 }, (_, i) => Math.sin(i * Math.PI / 4) > .1 || Math.sin((i + 1) * Math.PI / 4) > .1);
const ellipsoidShades = Array.from({ length: 4 }, (_, row) =>
  Array.from({ length: 8 }, (_, i) => Math.round(Math.cos(i * .785 + .8) * 12 + row * 5 - 5)));
const ellipsoidBands = [-.85, -.5, 0, .5, .85].map(v => ({ height: v, radius: Math.sqrt(1 - v * v) }));
const boxFaces = [
  [[0, 1, 3, 2], -14], [[4, 6, 7, 5], 28], [[0, 4, 5, 1], -20],
  [[2, 3, 7, 6], 7], [[0, 2, 6, 4], 14], [[1, 5, 7, 3], -7],
] as const;
const INK = '#26313a';
/** Independent runtime-generated art. Existing source pixels are not claimed as its provenance. */
function paintCharacter(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, person: Pick<Passenger, 'kind' | 'appearance' | 'luggage' | 'bagMode'>, pose: RenderPose, reaction = false): void {
  const rig = characterPose(pose, reaction), { joints: j, forward: f, right: r } = rig, look = characterDesign(person);
  const faces: Face[] = [];
  const face = (vertices: Joint[], color: string, bias = 0) => faces.push({ vertices, color, order: vertices.reduce((sum, p) => sum + p.x - p.z, 0) / vertices.length + bias });
  let rightAxis = r;
  let forwardAxis = f;
  // Keep the projection's order of additions, including half-pixel boundaries.
  const local = (origin: Joint, x: number, z: number, h: number): Joint => ({
    x: (origin.x + rightAxis.x * x) + forwardAxis.x * z + 0,
    z: (origin.z + rightAxis.z * x) + forwardAxis.z * z + 0,
    h: (origin.h + rightAxis.h * x) + forwardAxis.h * z + h,
  });
  const box = (origin: Joint, width: number, depth: number, height: number, color: string) => {
    const points: Joint[] = [];
    for (const h of [-1, 1]) for (const z of [-1, 1]) for (const x of [-1, 1])
      points.push(local(origin, x * width / 2, z * depth / 2, h * height / 2));
    for (const [[a, b, c, d], shade] of boxFaces) face([points[a], points[b], points[c], points[d]], tint(color, shade));
  };
  // Octagonal bands create bevelled sleeves, trousers and soft body silhouettes.
  const limb = (a: Joint, b: Joint, radius: number, color: string, lower = radius) => {
    const rings = [a, b].map((p, k) => octagon.map(unit => local(p, unit.x * (k ? lower : radius), unit.z * (k ? lower : radius), 0)));
    for (let i = 0; i < 8; i++) face([rings[0][i], rings[0][(i + 1) % 8], rings[1][(i + 1) % 8], rings[1][i]], tint(color, octagon[i].shade));
    face(rings[1], tint(color, 7));
  };
  const ellipsoid = (origin: Joint, width: number, depth: number, height: number, color: string, cap = false) => {
    const rings = ellipsoidBands.map(band => octagon.map(unit => local(origin, unit.x * width * band.radius, unit.z * depth * band.radius, band.height * height)));
    for (let row = 0; row < rings.length - 1; row++) for (let i = 0; i < 8; i++) {
      // Hair is a crown and rear shell, not a full helmet covering the face.
      if (cap && row < 2 && hairOpen[i]) continue;
      face([rings[row][i], rings[row][(i + 1) % 8], rings[row + 1][(i + 1) % 8], rings[row + 1][i]], tint(color, ellipsoidShades[row][i]));
    }
    face(rings[4], tint(color, 24));
    if (!cap) face(rings[0], tint(color, -12));
  };
  for (const label of ['L', 'R']) {
    limb(j[`hip${label}`], j[`knee${label}`], .078, look.bottom, .066);
    limb(j[`knee${label}`], j[`foot${label}`], .065, look.bottom, .052);
    const shoe = add(j[`foot${label}`], mul(f, .035)); shoe.h = j[`foot${label}`].h - .005;
    box(shoe, .12, .20, .06, '#394149');
    const sole = { ...shoe, h: j[`foot${label}`].h - .031 }; box(sole, .124, .205, .018, '#222d36');
  }
  // Tapered jacket, separate collar, hem, lapels, pockets and sleeve cuffs.
  const bottom = add(rig.hip, { x: 0, z: 0, h: .035 });
  const top = add(j.chest, { x: 0, z: 0, h: .15 });
  limb(bottom, top, .145, look.top, .18);
  box(add(rig.hip, { x: 0, z: 0, h: -.005 }), .285, .245, .07, tint(look.top, -12));
  const frontPanel = (x: number, h: number, w: number, hh: number, color: string) => {
    face([local(rig.hip, x - w / 2, .185, h), local(rig.hip, x + w / 2, .185, h), local(rig.hip, x + w / 2, .185, h + hh), local(rig.hip, x - w / 2, .185, h + hh)], color, .003);
  };
  frontPanel(0, .07, .012, .28, tint(look.top, -35));
  frontPanel(-.10, .14, .06, .015, tint(look.top, 26)); frontPanel(.10, .14, .06, .015, tint(look.top, -20));
  if (look.detail === 'suit' || look.detail === 'uniform') {
    frontPanel(0, .25, .11, .12, '#ded8bf'); frontPanel(0, .16, .027, .17, look.accent);
    for (const side of [-1, 1]) face([local(rig.hip, side * .13, .187, .38), local(rig.hip, side * .04, .187, .25), local(rig.hip, side * .10, .187, .18)], tint(look.top, 20), .005);
  } else {
    frontPanel(0, .29, .10, .08, look.accent);
    for (const h of [.12, .21, .30]) frontPanel(.022, h, .013, .013, '#c8b898');
  }
  // Back seam and shoulder yoke are genuine rear features, never reflected faces.
  face([local(rig.hip, -.12, -.187, .33), local(rig.hip, .12, -.187, .33), local(rig.hip, .12, -.187, .35), local(rig.hip, -.12, -.187, .35)], tint(look.top, 18));
  limb(add(j.neck, { x: 0, z: 0, h: -.06 }), j.neck, .063, look.skin);
  for (const label of ['L', 'R']) {
    limb(j[`shoulder${label}`], j[`elbow${label}`], .065, look.top, .055);
    limb(j[`elbow${label}`], j[`hand${label}`], .052, look.top, .040);
    ellipsoid(j[`hand${label}`], .045, .042, .048, look.skin);
  }
  const headAngle = (pose.headTurn ?? 0) * Math.PI / 4;
  const headForward = add(mul(f, Math.cos(headAngle)), mul(r, Math.sin(headAngle)));
  const headRight = add(mul(r, Math.cos(headAngle)), mul(f, -Math.sin(headAngle)));
  rightAxis = headRight;
  forwardAxis = headForward;
  // Hair wraps the skull; eyes/nose live exclusively on the forward face.
  ellipsoid(j.head, .145, .13, .175, look.skin);
  const hairCenter = add(j.head, { x: 0, z: 0, h: .055 });
  ellipsoid(hairCenter, .157, .145, .15, look.hair, true);
  // Open face sits in front of the hair volume; rear views naturally occlude it.
  const faceCenter = add(j.head, mul(headForward, .153));
  face([local(faceCenter, -.095, 0, -.12), local(faceCenter, .095, 0, -.12), local(faceCenter, .105, 0, .045), local(faceCenter, .06, 0, .087), local(faceCenter, -.105, 0, .055)], look.skin, .005);
  for (const side of [-1, 1]) {
    const eye = local(faceCenter, side * .051, .006, -.005);
    box(eye, .018, .012, pose.motion === 'sleep' ? .009 : .024, '#26313b');
    if (look.glasses) { box(local(faceCenter, side * .052, .016, .014), .069, .012, .009, '#53616a'); box(local(faceCenter, side * .087, .016, -.004), .008, .012, .040, '#53616a'); }
  }
  box(local(faceCenter, 0, .014, -.045), .027, .026, .026, tint(look.skin, 8));
  // Sideburns/fringe and asymmetric part remain fixed to the rig in every direction.
  for (const [x, h] of [[-.10, .075], [-.055, .10], [0, .095], [.05, .073]] as const) box(local(j.head, x, .164, h), .06, .022, .045, look.hair);
  if (look.haircut === 'bob' || look.haircut === 'long') for (const side of [-1, 1]) {
    const p = local(j.head, side * .13, -.025, look.haircut === 'long' ? -.13 : -.065);
    ellipsoid(p, .043, .12, look.haircut === 'long' ? .21 : .12, look.hair);
  }
  face([local(j.head, -.08, -.142, .06), local(j.head, .04, -.142, .09), local(j.head, .07, -.142, .11)], tint(look.hair, 24));
  if (look.hat) { box(add(j.head, { x: 0, z: 0, h: .17 }), .35, .34, .045, look.hat); ellipsoid(add(j.head, { x: 0, z: 0, h: .215 }), .145, .13, .08, look.hat); box(local(j.head, 0, .02, .18), .29, .25, .027, tint(look.hat, -30)); }
  rightAxis = r;
  forwardAxis = f;
  // Small objects are attached to hands and do not belong to the body texture.
  if (!pose.cue && pose.motion === 'phone') box(add(mul(add(j.handL, j.handR), .5), mul(f, .015)), .09, .035, .14, '#466d7b');
  if (!pose.cue && pose.motion === 'read') { const p = mul(add(j.handL, j.handR), .5); box(p, .31, .14, .035, '#b9a478'); box(add(p, { x: 0, z: 0, h: .023 }), .28, .12, .012, '#e1dbc3'); }
  if (person.luggage && person.bagMode !== 'none') {
    const p = { ...j[person.bagMode] };
    const suitcase = person.kind === '客人', briefcase = person.kind === '働人';
    const bagColor = suitcase ? look.accent : briefcase ? '#705a47' : tint(look.accent, -22);
    const { width: w, depth: d, height: h, floorCenter } = luggageGeometry(person.kind);
    if (person.bagMode === 'feet') p.h = floorCenter;
    box(p, w, d, h, bagColor); box(add(p, { x: 0, z: 0, h: h * .51 }), w * .45, d * .48, .025, '#494d48');
    box(local(p, 0, d / 2 + .006, -.025), w * .72, .018, .025, tint(bagColor, 35));
    if (person.bagMode !== 'feet') for (const side of [-1, 1]) limb(local(p, side * w * .32, 0, h / 2), local(j[side < 0 ? 'shoulderL' : 'shoulderR'], 0, 0, -.04), .012, '#6e6555');
    if (suitcase && person.bagMode === 'feet') for (const side of [-1, 1]) box(local(p, side * .08, 0, -h / 2 - .02), .035, .06, .04, '#28323c');
  }
  faces.sort((a, b) => a.order - b.order);
  ctx.lineWidth = .65; ctx.lineJoin = 'round'; ctx.strokeStyle = INK;
  for (const item of faces) {
    ctx.beginPath(); item.vertices.forEach((p, i) => { const s = projectJoint(p); const x = Math.round(s.x * 2) / 2, y = Math.round(s.y * 2) / 2; if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.closePath(); ctx.fillStyle = item.color; ctx.fill();
    // Internal facet edges stay clean; only coarse volumes carry thin contours.
    if (item.vertices.length > 4) ctx.stroke();
  }
  // Eyes are native pixels on the visible facial plane, never buried by a hair facet.
  // Rear hemispheres retain the unbroken hair shell and cannot receive these features.
  rightAxis = headRight;
  forwardAxis = headForward;
  if (headForward.x - headForward.z > .25) {
    for (const side of [-1, 1]) {
      const eye = projectJoint(local(faceCenter, side * .051, .014, -.016));
      ctx.fillStyle = '#25313b'; ctx.fillRect(Math.round(eye.x), Math.round(eye.y), 1, pose.motion === 'sleep' ? 1 : 2);
      if (look.glasses) { ctx.strokeStyle = '#61717a'; ctx.lineWidth = .55; ctx.strokeRect(Math.round(eye.x) - .5, Math.round(eye.y) - .5, 2, 2); }
    }
  }
}

// One native pixel surface per quantized pose; model state and timing remain continuous.
// LRU pixel storage: at most 50 MiB (2048 primary + 512 prior poses, 64×80 RGBA).
type Sprite = { surface: CanvasImageSource; x: number; y: number; width: number; height: number; references: number };
const releaseSprite = (sprite: Sprite) => { if (--sprite.references === 0 && typeof ImageBitmap === 'function' && sprite.surface instanceof ImageBitmap) sprite.surface.close(); };
const sprites = new Map<string, Sprite>();
const priorPoses = new Map<string, Sprite>();
const blit = (ctx: CanvasRenderingContext2D, sprite: Sprite) => ctx.drawImage(sprite.surface, sprite.x, sprite.y, sprite.width, sprite.height, sprite.x - 32, sprite.y - 64, sprite.width, sprite.height);
let rasterBudget = Infinity;
let rasterSpent = 0;
/** Limit only repeated phase rasterization; exact identity/direction/posture changes remain immediate. */
export function beginCharacterFrame(): void { rasterBudget = 3; rasterSpent = 0; }
export function drawCharacter(ctx: CanvasRenderingContext2D, person: Pick<Passenger, 'kind' | 'appearance' | 'luggage' | 'bagMode'>, pose: RenderPose, reaction = false): void {
  const phase = Math.round((pose.seconds * animationFrequency(pose.motion) + pose.phase * Math.PI * 2) / (Math.PI * 2) * 12);
  const seated = Math.round(pose.seated * 16) / 16;
  const rawAngle = pose.heading ?? heading(pose.direction);
  const angle = Math.round(Math.atan2(Math.sin(rawAngle), Math.cos(rawAngle)) / (Math.PI / 12)) * (Math.PI / 12);
  const cycle = ((phase % 12) + 12) % 12;
  const semanticKey = `${person.kind}/${person.appearance.style}/${pose.motion}/${seated}/${angle}/${person.luggage ? person.bagMode : 'none'}/${Number(reaction)}/${pose.cue ?? ''}/${pose.headTurn ?? 0}/${pose.cartoonPhase ?? 0}`;
  const key = `${semanticKey}/${cycle}`;
  let sprite = sprites.get(key);
  if (!sprite && rasterSpent >= rasterBudget) {
    // A skipped visual phase never substitutes another identity, direction, pose, action or bag state.
    const previous = priorPoses.get(semanticKey);
    if (previous) { blit(ctx, previous); return; }
  }
  if (!sprite) {
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(64, 80) : document.createElement('canvas'); canvas.width = 64; canvas.height = 80;
    const surface = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D; surface.translate(32, 64);
    const rasterStarted = performance.now();
    paintCharacter(surface, person, { ...pose, heading: angle, seated, seconds: cycle * Math.PI * 2 / (12 * animationFrequency(pose.motion)), phase: 0 }, reaction);
    const pixels = surface.getImageData(0, 0, 64, 80).data;
    let x0 = 63, y0 = 79, x1 = 0, y1 = 0;
    for (let y = 0; y < 80; y++) for (let x = 0; x < 64; x++) if (pixels[(y * 64 + x) * 4 + 3]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    sprite = { surface: typeof OffscreenCanvas === 'function' && canvas instanceof OffscreenCanvas ? canvas.transferToImageBitmap() : canvas, x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1, references: 1 };
    rasterSpent += performance.now() - rasterStarted;
    if (sprites.size >= 2048) { const oldest = sprites.keys().next().value!; releaseSprite(sprites.get(oldest)!); sprites.delete(oldest); }
  } else sprites.delete(key);
  sprites.set(key, sprite);
  const prior = priorPoses.get(semanticKey);
  if (prior !== sprite) { if (prior) releaseSprite(prior); sprite.references++; }
  priorPoses.delete(semanticKey); priorPoses.set(semanticKey, sprite);
  if (priorPoses.size > 512) { const oldest = priorPoses.keys().next().value!; releaseSprite(priorPoses.get(oldest)!); priorPoses.delete(oldest); }
  blit(ctx, sprite);
}
export function characterSpriteCacheSize(): number { return sprites.size; }
