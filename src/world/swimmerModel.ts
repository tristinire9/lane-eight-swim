import * as THREE from 'three';
import type { HairStyle, ISwimmerModel, SwimmerLook, SwimmerPhase, SwimmerState } from '../types';
import { acquire, B, buildBody, buildGoggles, buildHair, release } from './swimmer/geometry';
import { createMaterials } from './swimmer/materials';
import { blockPose, finishedPose, flightPose, MARKS, standing, swimPose, turnPose, type Face, type Motion } from './swimmer/poses';
import { Pose, Rig } from './swimmer/rig';
import { J, smooth } from './swimmer/shape';

type Stage = SwimmerPhase | 'marks' | 'standing';

/** Seconds to blend into each stage: [body, arms]. */
const BLEND: Record<Stage, readonly [number, number]> = {
  standing: [0.3, 0.3],
  block: [0.3, 0.3],
  marks: [0.55, 0.55],
  flight: [0.26, 0.24],
  swim: [0.22, 0.1],
  turn: [0.16, 0.28],
  finished: [0.6, 0.45],
};

/**
 * A procedurally built swimmer: one skinned body mesh, hair or cap, and goggles.
 * Only `root.position` is ever written on the root; its rotation and scale are free for the caller.
 */
export class SwimmerModel implements ISwimmerModel {
  readonly root = new THREE.Group();
  private readonly rig = new Rig();
  private readonly materials = createMaterials();
  private readonly body: THREE.SkinnedMesh;
  private hair: THREE.SkinnedMesh | null = null;
  private goggles: THREE.SkinnedMesh | null = null;
  private hairStyle: HairStyle | null = null;
  private height = 1;

  private readonly target = new Pose();
  private readonly from = new Pose();
  private readonly shown = new Pose();
  private stage: Stage | null = null;
  private blend = Infinity;
  private readonly motion: Motion = { kick: Math.random() * 6, together: 1, glide: 0, time: Math.random() * 20 };
  private readonly face: Face = { mouth: 0, eyes: 1 };

  constructor(look: SwimmerLook) {
    this.root.name = 'swimmer';
    this.root.add(this.rig.group);
    this.body = this.mesh(acquire('body', buildBody)!, this.materials.body);
    this.body.name = 'body';
    this.setLook(look);
    this.poseStanding(0);
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.SkinnedMesh {
    const mesh = new THREE.SkinnedMesh(geometry, material);
    mesh.bind(this.rig.skeleton, new THREE.Matrix4());
    // A fixed sphere that holds every pose, so three.js needn't work one out from the bones.
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.8);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    return mesh;
  }

  setLook(look: SwimmerLook): void {
    this.materials.apply(look);
    this.height = look.height;
    this.rig.setProportions(look.height, look.build);
    this.body.morphTargetInfluences![0] = (look.build - 1) / 0.2;
    if (look.hairStyle !== this.hairStyle) {
      this.dropHead();
      this.hairStyle = look.hairStyle;
      const hair = acquire(`hair-${look.hairStyle}`, () => buildHair(look.hairStyle));
      if (hair) this.hair = this.mesh(hair, this.materials.hair);
      this.goggles = this.mesh(acquire(`goggles-${look.hairStyle}`, () => buildGoggles(look.hairStyle))!, this.materials.goggles);
    }
    this.goggles!.visible = look.goggles;
  }

  /** Let go of the hair and goggles; their geometry is shared, so it's only released. */
  private dropHead(): void {
    if (!this.hairStyle) return;
    if (this.hair) this.root.remove(this.hair);
    this.root.remove(this.goggles!);
    this.hair = this.goggles = null;
    release(`hair-${this.hairStyle}`);
    release(`goggles-${this.hairStyle}`);
    this.hairStyle = null;
  }

  pose(s: SwimmerState, dt: number): void {
    const m = this.motion;
    const position = this.root.position;
    const jumped = position.distanceToSquared(new THREE.Vector3(s.x, s.y, s.z)) > 2.25;
    position.set(s.x, s.y, s.z);

    const ready = s.left.phase === 'ready' && s.right.phase === 'ready';
    const ease = (from: number, to: number, seconds: number) => to + (from - to) * Math.exp(-dt / seconds);
    const swimming = s.phase === 'swim';
    m.time += dt;
    m.together = ease(m.together, !swimming || ready ? 1 : 0, 0.1);
    m.glide = ease(m.glide, swimming && ready ? smooth(0.28, 0.5, -s.y) : 0, 0.18);
    m.kick += dt * Math.PI * 2 * (1.3 + 0.55 * Math.min(3, s.speed));

    const p = this.target, face = this.face;
    p.reset();
    face.mouth = 0;
    face.eyes = 1;
    let stage: Stage = s.phase;
    switch (s.phase) {
      case 'block':
        if (s.phaseTime >= MARKS) stage = 'marks';
        blockPose(this.rig, p, s, m, this.height);
        break;
      case 'flight': flightPose(this.rig, p, s); break;
      case 'swim': swimPose(this.rig, p, s, m, face, this.height); break;
      case 'turn': turnPose(this.rig, p, s, m, face, this.height); break;
      case 'finished': finishedPose(this.rig, p, s, m, face, this.height); break;
    }
    if (face.eyes === 1) face.eyes = this.blink();
    this.show(stage, dt, jumped);
  }

  poseStanding(time: number): void {
    const dt = Math.max(0, Math.min(0.1, time - this.motion.time));
    this.motion.time = time;
    const p = this.target;
    p.reset();
    standing(this.rig, p, time);
    this.face.mouth = 0;
    this.face.eyes = this.blink();
    this.root.position.y = J.centreY * this.height;
    this.show('standing', dt, this.stage !== 'standing');
  }

  private blink(): number {
    const t = this.motion.time % 3.7;
    return t < 0.16 ? Math.abs(t - 0.08) / 0.08 : 1;
  }

  /** Put the target pose on screen, blending out of whatever was shown when the stage changed. */
  private show(stage: Stage, dt: number, cut: boolean): void {
    const { shown, from, target } = this;
    if (stage !== this.stage) {
      this.blend = cut || this.stage === null ? Infinity : 0;
      from.copy(shown);
      this.stage = stage;
    } else if (cut) this.blend = Infinity;
    this.blend += dt;
    const [bodyTime, armTime] = BLEND[stage];
    const body = smooth(0, 1, Math.min(1, this.blend / bodyTime));
    const arms = smooth(0, 1, Math.min(1, this.blend / armTime));
    shown.copy(target);
    if (body < 1 || arms < 1) {
      for (let i = 0; i < shown.q.length; i++) {
        const limb = i >= B.clav + 13 ? i - 13 : i;
        const w = limb >= B.clav && limb <= B.finger2 ? arms : body;
        if (w < 1) shown.q[i]!.copy(from.q[i]!).slerp(target.q[i]!, w);
      }
      shown.orient.copy(from.orient).slerp(target.orient, body);
      shown.offset.copy(from.offset).lerp(target.offset, body);
      shown.hips.copy(from.hips).lerp(target.hips, body);
    }
    this.rig.apply(shown);
    this.materials.mouth.value = this.face.mouth;
    this.materials.eyes.value = this.face.eyes;
    this.body.morphTargetInfluences![1] = this.face.mouth;
  }

  dispose(): void {
    this.dropHead();
    release('body');
    this.materials.dispose();
    this.rig.skeleton.dispose();
    this.root.removeFromParent();
    this.root.clear();
  }
}
