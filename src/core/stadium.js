// Stadium dressing: wet reflective pitch, LED ad boards, goals + nets, terraced
// stands with a procedural crowd texture and instanced 3D fans, corner flags.
import * as THREE from 'three';
import { FIELD } from '../game/constants.js';
import { patchPitchReflection } from './reflection.js';
import { mulberry32 } from './textures.js';

function basisMesh(geo, mat, xAxis, yAxis, center) {
  const m = new THREE.Mesh(geo, mat);
  const x = xAxis.clone().normalize();
  const y = yAxis.clone().normalize();
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  x.crossVectors(y, z).normalize(); // re-orthogonalize
  m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  m.position.copy(center);
  return m;
}

function buildDeckPair(scene, opts) {
  const { type, side, crowdMat, concreteMat } = opts;
  const group = new THREE.Group();
  let width;
  let xAxis, yAxis, inner, outer, center;
  if (type === 'long') {
    width = FIELD.STAND_LONG_HALF_X * 2;
    const zIn = side * FIELD.STAND_Z_FRONT, zOut = side * FIELD.STAND_Z_BACK;
    const yIn = FIELD.STAND_Y_IN, yOut = FIELD.STAND_Y_OUT + 0.05;
    const depth = Math.abs(zOut - zIn);
    inner = new THREE.Vector3(0, yIn, zIn);
    outer = new THREE.Vector3(0, yOut, zOut);
    xAxis = new THREE.Vector3(1, 0, 0);
    yAxis = new THREE.Vector3().subVectors(outer, inner);
    center = new THREE.Vector3().addVectors(inner, outer).multiplyScalar(0.5);
    // front wall + back wall
    const front = new THREE.Mesh(new THREE.BoxGeometry(width, yIn, 0.28), concreteMat);
    front.position.set(0, yIn / 2, side * (FIELD.STAND_Z_FRONT - 0.02));
    front.castShadow = true; front.receiveShadow = true;
    group.add(front);
    const back = new THREE.Mesh(new THREE.BoxGeometry(width + 0.8, 2.6, 0.4), concreteMat);
    back.position.set(0, yOut + 0.45, side * (FIELD.STAND_Z_BACK + 0.18));
    back.castShadow = true;
    group.add(back);
    // side cheeks
    for (const s of [-1, 1]) {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.4, depth * 0.96), concreteMat);
      cheek.position.set(s * (width / 2 + 0.1), yOut - 1.4, side * (FIELD.STAND_Z_FRONT + depth * 0.45));
      cheek.rotation.x = side * Math.atan2(yOut - yIn, depth);
      group.add(cheek);
    }
  } else {
    width = FIELD.STAND_END_HALF_Z * 2;
    const xIn = side * FIELD.STAND_X_FRONT, xOut = side * FIELD.STAND_X_BACK;
    const yIn = FIELD.STAND_Y_IN, yOut = FIELD.STAND_Y_OUT - 0.2;
    inner = new THREE.Vector3(xIn, yIn, 0);
    outer = new THREE.Vector3(xOut, yOut, 0);
    xAxis = new THREE.Vector3(0, 0, 1); // width runs along Z
    yAxis = new THREE.Vector3(Math.abs(xOut - xIn), yOut - yIn, 0).multiplyScalar(side);
    center = new THREE.Vector3((xIn + xOut) / 2, (yIn + yOut) / 2, 0);
    const front = new THREE.Mesh(new THREE.BoxGeometry(0.28, yIn, width), concreteMat);
    front.position.set(side * (FIELD.STAND_X_FRONT - 0.02), yIn / 2, 0);
    front.castShadow = true; front.receiveShadow = true;
    group.add(front);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2.6, width + 0.8), concreteMat);
    back.position.set(side * (FIELD.STAND_X_BACK + 0.18), yOut + 0.45, 0);
    back.castShadow = true;
    group.add(back);
  }
  const slopeLen = inner.distanceTo(outer);
  const geo = new THREE.PlaneGeometry(width, slopeLen, 1, 1);
  const deck = basisMesh(geo, crowdMat, xAxis, yAxis, center);
  deck.receiveShadow = true;
  deck.castShadow = true;
  group.add(deck);
  group.userData = { type, side, width, slopeLen, inner, outer, center, deck };
  return group;
}

export function createStadium({ scene, textures, reflection, sssLightDir, timeUniform, ansio = 8 }) {
  const stadium = new THREE.Group();
  scene.add(stadium);

  // dark wet asphalt / perimeter ground far below and around the stadium
  const outerMat = new THREE.MeshStandardMaterial({ color: 0x060b15, roughness: 0.32, metalness: 0.35, envMapIntensity: 0.7 });
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(210, 170), outerMat);
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.06;
  outer.receiveShadow = false;
  stadium.add(outer);

  // ------------------------------------------------------------------ pitch
  const pitchW = FIELD.GRASS_HALF_X * 2, pitchD = FIELD.GRASS_HALF_Z * 2;
  const reflectionStrength = { value: 1.0 };
  const pitchMat = new THREE.MeshStandardMaterial({
    map: textures.pitch.albedo,
    normalMap: textures.pitch.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: textures.pitch.roughnessMap,
    roughness: 1.0,
    metalness: 0.0,
    envMapIntensity: 0.72,
  });
  patchPitchReflection(pitchMat, reflection, { uReflectionStrength: reflectionStrength, uSssLightDir: sssLightDir, uTime: timeUniform });
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(pitchW, pitchD, 1, 1), pitchMat);
  pitch.rotation.x = -Math.PI / 2;
  pitch.position.y = 0;
  pitch.receiveShadow = true;
  pitch.layers.set(1); // not rendered into the planar reflection, but visible to main camera and AO
  stadium.add(pitch);

  // small ring of slightly raised, lighter runoff turf? kept simple: pitch texture handles stripes.

  // ------------------------------------------------------------------ LED boards
  const adMat = new THREE.MeshStandardMaterial({
    map: textures.ads, emissiveMap: textures.ads, emissive: 0xffffff, emissiveIntensity: 1.15,
    roughness: 0.35, metalness: 0.15,
  });
  const housingMat = new THREE.MeshStandardMaterial({ color: 0x09111f, roughness: 0.5, metalness: 0.45 });
  const addBoardPlane = (length, height, center, yaw, uvScale) => {
    const g = new THREE.PlaneGeometry(length, height);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * uvScale);
    const m = new THREE.Mesh(g, adMat);
    m.position.copy(center);
    m.rotation.y = yaw;
    stadium.add(m);
  };
  const bLen = FIELD.BOARD_X * 2, bH = 0.86, bY = 0.5;
  for (const s of [-1, 1]) {
    // housing just outside the playing enclosure
    const box = new THREE.Mesh(new THREE.BoxGeometry(bLen + 0.16, bH + 0.1, 0.16), housingMat);
    box.position.set(0, bY, s * (FIELD.BOARD_Z + 0.07));
    box.castShadow = false; box.receiveShadow = true;
    stadium.add(box);
    addBoardPlane(bLen, bH, new THREE.Vector3(0, bY, s * (FIELD.BOARD_Z - 0.012)), s > 0 ? Math.PI : 0, bLen / 15.3);
  }
  const endGap = FIELD.GOAL_HALF_Z + 0.22;
  const eLen = FIELD.BOARD_Z - endGap - 0.15;
  for (const s of [-1, 1]) {
    for (const zs of [-1, 1]) {
      const zc = zs * (endGap + eLen / 2);
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.16, bH + 0.1, eLen + 0.16), housingMat);
      box.position.set(s * (FIELD.BOARD_X + 0.07), bY, zc);
      box.receiveShadow = true;
      stadium.add(box);
      addBoardPlane(eLen, bH, new THREE.Vector3(s * (FIELD.BOARD_X - 0.012), bY, zc), s > 0 ? -Math.PI / 2 : Math.PI / 2, eLen / 15.3);
    }
    // corner return pieces between end boards and side boards
    for (const zs of [-1, 1]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.25, bH + 0.1, 0.74), housingMat);
      box.position.set(s * (FIELD.BOARD_X + 0.02), bY, zs * (FIELD.BOARD_Z - 0.0));
      stadium.add(box);
    }
  }

  // ------------------------------------------------------------------ goals + nets
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf2f5fa, roughness: 0.28, metalness: 0.35, envMapIntensity: 1.0 });
  const netMat = new THREE.LineBasicMaterial({ color: 0xd7e7ff, transparent: true, opacity: 0.42, depthWrite: false });
  const goals = new THREE.Group();
  stadium.add(goals);
  for (const sx of [-1, 1]) {
    const gx = sx * FIELD.HALF_X;
    const g = new THREE.Group();
    // posts
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(FIELD.POST_R, FIELD.POST_R, FIELD.GOAL_H, 14), postMat);
      post.position.set(gx, FIELD.GOAL_H / 2, sz * FIELD.GOAL_HALF_Z);
      post.castShadow = true; post.receiveShadow = true;
      g.add(post);
      // rear stanchions
      const rear = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, FIELD.GOAL_H, 8), postMat);
      rear.position.set(sx * FIELD.NET_X, FIELD.GOAL_H / 2, sz * FIELD.GOAL_HALF_Z);
      rear.castShadow = true;
      g.add(rear);
      // top side bars
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, FIELD.NET_X - FIELD.HALF_X, 8), postMat);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(sx * (FIELD.HALF_X + FIELD.NET_X) / 2, FIELD.GOAL_H, sz * FIELD.GOAL_HALF_Z);
      bar.castShadow = true;
      g.add(bar);
      // bottom side bars
      const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, FIELD.NET_X - FIELD.HALF_X, 8), postMat);
      bottom.rotation.z = Math.PI / 2;
      bottom.position.set(sx * (FIELD.HALF_X + FIELD.NET_X) / 2, 0.05, sz * FIELD.GOAL_HALF_Z);
      g.add(bottom);
    }
    // crossbar
    const cross = new THREE.Mesh(new THREE.CylinderGeometry(FIELD.POST_R, FIELD.POST_R, FIELD.GOAL_HALF_Z * 2 + 0.14, 14), postMat);
    cross.rotation.x = Math.PI / 2;
    cross.position.set(gx, FIELD.GOAL_H, 0);
    cross.castShadow = true; cross.receiveShadow = true;
    g.add(cross);

    // net line segments
    const pts = [];
    const addSeg = (a, b) => pts.push(a.x, a.y, a.z, b.x, b.y, b.z);
    const zHalf = FIELD.GOAL_HALF_Z, x0 = gx, x1 = sx * FIELD.NET_X, yTop = FIELD.GOAL_H, yBot = 0.03;
    // back net: verticals + horizontals
    const nBack = 26;
    for (let i = 0; i <= nBack; i++) {
      const z = -zHalf + (i / nBack) * zHalf * 2;
      addSeg(new THREE.Vector3(x1, yBot, z), new THREE.Vector3(x1, yTop, z));
    }
    for (let j = 0; j <= 10; j++) {
      const y = yBot + (j / 10) * (yTop - yBot);
      addSeg(new THREE.Vector3(x1, y, -zHalf), new THREE.Vector3(x1, y, zHalf));
    }
    // top net
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const x = x0 + (x1 - x0) * t;
      addSeg(new THREE.Vector3(x, yTop, -zHalf), new THREE.Vector3(x, yTop, zHalf));
    }
    for (let i = 0; i <= nBack; i += 2) {
      const z = -zHalf + (i / nBack) * zHalf * 2;
      addSeg(new THREE.Vector3(x0, yTop, z), new THREE.Vector3(x1, yTop, z));
    }
    // side nets
    for (const sz of [-1, 1]) {
      for (let j = 0; j <= 6; j++) {
        const t = j / 6;
        const y = yBot + (yTop - yBot) * t;
        addSeg(new THREE.Vector3(x0, y, sz * zHalf), new THREE.Vector3(x1, yTop * t + yBot * (1 - t), sz * zHalf));
      }
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const x = x0 + (x1 - x0) * t;
        addSeg(new THREE.Vector3(x, yBot + (yTop - yBot) * t, sz * zHalf), new THREE.Vector3(x, yTop, sz * zHalf));
      }
    }
    const netGeo = new THREE.BufferGeometry();
    netGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const net = new THREE.LineSegments(netGeo, netMat);
    net.userData.noAO = true;
    net.renderOrder = 3;
    g.add(net);
    goals.add(g);
  }

  // ------------------------------------------------------------------ corner flags
  const flags = [];
  const flagPoleMat = new THREE.MeshStandardMaterial({ color: 0xf0d264, roughness: 0.4, metalness: 0.3 });
  const flagMat = new THREE.MeshStandardMaterial({ map: textures.flag, side: THREE.DoubleSide, roughness: 0.8, emissive: 0x220a0a, emissiveIntensity: 0.4 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const g = new THREE.Group();
    g.position.set(sx * (FIELD.HALF_X + 0.15), 0, sz * (FIELD.HALF_Z + 0.15));
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 1.35, 6), flagPoleMat);
    pole.position.y = 0.675; pole.castShadow = true;
    g.add(pole);
    const pivot = new THREE.Group();
    pivot.position.set(0, 1.15, 0);
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.34, 4, 1), flagMat);
    cloth.position.x = 0.27; cloth.castShadow = true;
    cloth.rotation.y = Math.PI / 2; // face along touchline; waves around the pole below
    pivot.add(cloth);
    g.add(pivot);
    // orient cloth outward along touchline
    pivot.rotation.y = -Math.PI / 2; // local +x of cloth ends up along world z
    flags.push({ pivot, base: pivot.rotation.y, phase: Math.random() * 6.28 });
    stadium.add(g);
  }

  // ------------------------------------------------------------------ stands
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0x0e1626, roughness: 0.82, metalness: 0.12, envMapIntensity: 0.3 });
  const crowdAlbedo = textures.crowd.albedo.clone(); crowdAlbedo.repeat.set(10, 2.35); crowdAlbedo.needsUpdate = true;
  const crowdNormal = textures.crowd.normalMap.clone(); crowdNormal.repeat.set(10, 2.35); crowdNormal.needsUpdate = true;
  const crowdRough = textures.crowd.roughnessMap.clone(); crowdRough.repeat.set(10, 2.35); crowdRough.needsUpdate = true;
  const crowdMat = new THREE.MeshStandardMaterial({
    map: crowdAlbedo, normalMap: crowdNormal, normalScale: new THREE.Vector2(1.1, 100 / 100), roughnessMap: crowdRough,
    roughness: 1.0, metalness: 0.0, envMapIntensity: 0.35, side: THREE.DoubleSide,
  });
  const deckGroups = [];
  for (const side of [-1, 1]) {
    const g = buildDeckPair(scene, { type: 'long', side, crowdMat, concreteMat });
    stadium.add(g); deckGroups.push(g);
    const e = buildDeckPair(scene, { type: 'end', side, crowdMat, concreteMat });
    stadium.add(e); deckGroups.push(e);
  }

  // ------------------------------------------------------------------ instanced 3D fans (front tiers)
  const rng = mulberry32(777);
  const fanPositions = [];
  const pushFan = (x, y, z, shirtIdx) => fanPositions.push({ x, y, z, shirtIdx, skin: (rng() * 6) | 0, tilt: (rng() - 0.5) * 0.2 });
  const shirtPalette = [
    [0.04, 0.85, 0.76], [0.04, 0.85, 0.76], [0.04, 0.85, 0.76], [0.06, 0.4, 0.46],      // home teal fans
    [1.0, 0.3, 0.39], [1.0, 0.3, 0.39], [0.5, 0.16, 0.28],                               // away coral fans
    [0.95, 0.82, 0.4], [0.9, 0.9, 0.92], [0.2, 0.34, 0.65], [0.56, 0.36, 1.0], [0.15, 0.18, 0.28], [0.88, 0.1, 0.16],
  ].map((c) => new THREE.Color(c[0], c[1], c[2]));
  const skinPalette = [
    new THREE.Color(0.95, 0.78, 0.63), new THREE.Color(0.86, 0.65, 0.48), new THREE.Color(0.72, 0.48, 0.32),
    new THREE.Color(0.54, 0.34, 0.22), new THREE.Color(0.37, 0.23, 0.15), new THREE.Color(0.97, 0.84, 0.72),
  ];
  // long sides: 4 front rows of instanced fans, spread along the full touchline
  const longHalf = FIELD.STAND_LONG_HALF_X - 1.0, longDepth = FIELD.STAND_Z_BACK - FIELD.STAND_Z_FRONT;
  for (const side of [-1, 1]) {
    const zIn = side * FIELD.STAND_Z_FRONT, zOut = side * FIELD.STAND_Z_BACK;
    const yIn = FIELD.STAND_Y_IN, yOut = FIELD.STAND_Y_OUT;
    for (let r = 0; r < 4; r++) {
      const v = (r + 0.55) / 9.5;
      const z = zIn + (zOut - zIn) * v;
      const y = yIn + (yOut - yIn) * v;
      for (let x = -longHalf; x <= longHalf; x += 0.92) {
        // leave aisles clear
        if (Math.abs(Math.abs(x) % 15 - 0.2) < 0.65) continue;
        pushFan(x + (rng() - 0.5) * 0.24, y, z + (rng() - 0.5) * 0.2, (rng() * shirtPalette.length) | 0);
      }
    }
  }
  // end sides: 4 front rows behind the goals
  const endHalf = FIELD.STAND_END_HALF_Z - 1.2;
  for (const side of [-1, 1]) {
    const xIn = side * FIELD.STAND_X_FRONT, xOut = side * FIELD.STAND_X_BACK;
    const yIn = FIELD.STAND_Y_IN, yOut = FIELD.STAND_Y_OUT - 0.2;
    for (let r = 0; r < 4; r++) {
      const v = (r + 0.55) / 9.5;
      const x = xIn + (xOut - xIn) * v;
      const y = yIn + (yOut - yIn) * v;
      for (let z = -endHalf; z <= endHalf; z += 0.94) {
        if (Math.abs(z) < 2.2) continue; // gap behind goals for sight lines
        pushFan(x + (rng() - 0.5) * 0.2, y, z + (rng() - 0.5) * 0.22, (rng() * shirtPalette.length) | 0);
      }
    }
  }
  const N = fanPositions.length;
  const crowdGroup = new THREE.Group();
  stadium.add(crowdGroup);
  const bodyGeo = new THREE.CylinderGeometry(0.17, 0.21, 0.5, 6, 1);
  const headGeo = new THREE.SphereGeometry(0.125, 8, 6);
  const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0.0, envMapIntensity: 0.35 });
  const headMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.0, envMapIntensity: 0.4 });
  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, N);
  const heads = new THREE.InstancedMesh(headGeo, headMat, N);
  bodies.frustumCulled = false; heads.frustumCulled = false;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < N; i++) {
    const f = fanPositions[i];
    dummy.position.set(f.x, f.y + 0.28, f.z);
    dummy.rotation.set(0, f.tilt, 0);
    dummy.scale.set(0.9 + (i % 5) * 0.04, 0.92 + ((i * 7) % 4) * 0.05, 0.9 + (i % 3) * 0.06);
    dummy.updateMatrix();
    bodies.setMatrixAt(i, dummy.matrix);
    bodies.setColorAt(i, shirtPalette[f.shirtIdx]);
    dummy.position.set(f.x, f.y + 0.7, f.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(0.92 + ((i * 3) % 5) * 0.035);
    dummy.updateMatrix();
    heads.setMatrixAt(i, dummy.matrix);
    heads.setColorAt(i, skinPalette[f.skin]);
  }
  bodies.instanceMatrix.needsUpdate = true; bodies.instanceColor.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true; heads.instanceColor.needsUpdate = true;
  crowdGroup.add(bodies, heads);

  // dusty stadium volume in the distance: tall dark back walls with subtle panel lights
  const backWallMat = new THREE.MeshStandardMaterial({ color: 0x081020, roughness: 0.75, metalness: 0.25, emissive: 0x0a1830, emissiveIntensity: 0.5 });
  const wallX = FIELD.STAND_X_BACK + 5.25, wallZ = FIELD.STAND_Z_BACK + 6.0;
  for (const x of [-wallX, wallX]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.5, 15, wallZ * 2), backWallMat);
    m.position.set(x, 7.2, 0);
    stadium.add(m);
  }
  for (const z of [-wallZ, wallZ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(wallX * 2, 13.5, 1.5), backWallMat);
    m.position.set(0, 6.2, z);
    stadium.add(m);
  }

  // Winter weather swaps the pitch to snow, calms the wet reflection, frosts
  // the run-off ground and switches the LED boards to the Winter Cup ads.
  const setWeather = (snow) => {
    const maps = snow && textures.pitchSnow ? textures.pitchSnow : textures.pitch;
    pitchMat.map = maps.albedo;
    pitchMat.normalMap = maps.normalMap;
    pitchMat.roughnessMap = maps.roughnessMap;
    pitchMat.normalScale.set(snow ? 0.7 : 1.2, snow ? 0.7 : 1.2);
    pitchMat.envMapIntensity = snow ? 0.18 : 0.72;
    pitchMat.needsUpdate = true;
    reflectionStrength.value = snow ? 0.2 : 1.0;
    outerMat.color.setHex(snow ? 0x8fa3ba : 0x060b15);
    outerMat.roughness = snow ? 0.9 : 0.32;
    outerMat.metalness = snow ? 0.0 : 0.35;
    outerMat.envMapIntensity = snow ? 0.35 : 0.7;
    concreteMat.color.setHex(snow ? 0x9fb2c9 : 0x0e1626);
    concreteMat.roughness = snow ? 0.92 : 0.82;
    const adMaps = snow && textures.adsSnow ? textures.adsSnow : textures.ads;
    adMat.map = adMaps;
    adMat.emissiveMap = adMaps;
    adMat.needsUpdate = true;
  };

  const update = (time, celebrating = 0) => {
    // crowd bounces as a whole during celebrations
    crowdGroup.position.y = celebrating > 0 ? Math.abs(Math.sin(time * 11.0)) * 0.13 * celebrating : 0;
    for (const f of flags) f.pivot.rotation.y = f.base + Math.sin(time * 3.1 + f.phase) * 0.24 + Math.sin(time * 7.3 + f.phase * 2.0) * 0.08;
  };

  return {
    group: stadium, pitch, pitchMat, goals, flags, crowdGroup, crowdMeshes: [bodies, heads],
    reflectionStrength, update, setWeather, fanCount: N, deckGroups,
  };
}
