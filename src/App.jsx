import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Line } from '@react-three/drei';
import * as THREE from 'three';

// ── Configuration ───────────────────────────
const SCALE_DIV = 30;
const ROAD_WIDTH = 5.0;
const TRAIL_DURATION = 4;
let SPEED_MULTIPLIER = 1.0;  // can be changed via UI

// F1 Team and Driver Colors Mapping
const TEAM_COLORS = {
  redbull: '#3671C6',
  ferrari: '#E80020',
  mercedes: '#27F4D2',
  mclaren: '#FF8700',
  astonmartin: '#006F62',
  alpine: '#FF87BC',
  williams: '#005AFF',
  vcarb: '#6692FF',
  haas: '#B6BABD',
  sauber: '#52E252',
};

export function getDriverColor(driverCode, year = '2025', index = 0) {
  const code = (driverCode || '').toUpperCase();
  const y = String(year);
  
  // Year-based mappings for drivers who switched teams
  if (code === 'HAM') {
    return y === '2025' ? TEAM_COLORS.ferrari : TEAM_COLORS.mercedes;
  }
  if (code === 'SAI') {
    return y === '2025' ? TEAM_COLORS.williams : TEAM_COLORS.ferrari;
  }
  if (code === 'OCO') {
    return y === '2025' ? TEAM_COLORS.haas : TEAM_COLORS.alpine;
  }
  if (code === 'HUL') {
    return y === '2025' ? TEAM_COLORS.sauber : TEAM_COLORS.haas;
  }
  if (code === 'BEA') {
    return TEAM_COLORS.haas;
  }
  if (code === 'BOR') {
    return TEAM_COLORS.sauber;
  }
  if (code === 'ANT') {
    return TEAM_COLORS.mercedes;
  }
  if (code === 'HAD') {
    return TEAM_COLORS.vcarb;
  }

  // Static mappings
  const staticMap = {
    VER: TEAM_COLORS.redbull,
    PER: TEAM_COLORS.redbull,
    LEC: TEAM_COLORS.ferrari,
    RUS: TEAM_COLORS.mercedes,
    NOR: TEAM_COLORS.mclaren,
    PIA: TEAM_COLORS.mclaren,
    ALO: TEAM_COLORS.astonmartin,
    STR: TEAM_COLORS.astonmartin,
    GAS: TEAM_COLORS.alpine,
    DOO: TEAM_COLORS.alpine,
    ALB: TEAM_COLORS.williams,
    COL: TEAM_COLORS.williams,
    SAR: TEAM_COLORS.williams,
    LAT: TEAM_COLORS.williams,
    TSU: TEAM_COLORS.vcarb,
    LAW: TEAM_COLORS.vcarb,
    RIC: TEAM_COLORS.vcarb,
    DEV: TEAM_COLORS.vcarb,
    MAG: TEAM_COLORS.haas,
    MSC: TEAM_COLORS.haas,
    GRO: TEAM_COLORS.haas,
    BOT: TEAM_COLORS.sauber,
    ZHO: TEAM_COLORS.sauber,
    GIO: TEAM_COLORS.sauber,
    KUB: TEAM_COLORS.sauber,
    RAI: TEAM_COLORS.sauber,
  };

  if (staticMap[code]) {
    return staticMap[code];
  }

  // Fallback to default index-based colors
  const defaultColors = [
    '#E10600', '#00D2BE', '#F596C8', '#F0C800', '#469BFF',
    '#B8B8B8', '#FF69B4', '#FF8C00', '#7FFF00', '#FF4500'
  ];
  return defaultColors[index % defaultColors.length];
}

// Helper: rounded rectangle for name tags
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

// Global time updater (supports starting lap offset)
function TimeUpdater({ startLapOffset = 0, lapLengthSeconds = 100 }) {
  const timeRef = useRef(startLapOffset * lapLengthSeconds);
  useFrame((_, delta) => {
    timeRef.current += delta * SPEED_MULTIPLIER;
    window.__elapsedTime = timeRef.current;
  });
  return null;
}

// Camera Controller (unchanged)
function CameraController({
  view, drivers, chaseDriver, carPositions, fixView,
  chaseSubAngle, setChaseSubAngle, chaseAngleCycle,
}) {
  const { camera } = useThree();
  const orbitRef = useRef();
  const heliAngle = useRef(0);
  const tvStepRef = useRef(0);
  const tvTimerRef = useRef(0);
  const chaseTimerRef = useRef(0);

  const tvSteps = useMemo(() => [
    { type: 'heli' },
    { type: 'chase', driverIdx: 0, angle: 'rear' },
    { type: 'chase', driverIdx: 0, angle: 'front' },
    { type: 'chase', driverIdx: 1, angle: 'left' },
    { type: 'aerial' },
    { type: 'heli' },
  ], []);

  const getCarState = useCallback((key) => carPositions.current?.[key] || null, [carPositions]);
  const getPack = useCallback(() => {
    const positions = [];
    Object.values(carPositions.current || {}).forEach(s => s?.position && positions.push(s.position));
    if (!positions.length) return { center: new THREE.Vector3(), radius: 0 };
    const center = new THREE.Vector3();
    positions.forEach(p => center.add(p));
    center.divideScalar(positions.length);
    let maxDist = 0;
    positions.forEach(p => maxDist = Math.max(maxDist, center.distanceTo(p)));
    return { center, radius: maxDist };
  }, [carPositions]);

  useFrame((_, delta) => {
    if (fixView) { if (orbitRef.current) orbitRef.current.enabled = false; return; }
    if (view === 'free') { if (orbitRef.current) orbitRef.current.enabled = true; return; }
    if (orbitRef.current) orbitRef.current.enabled = false;

    if (view === 'heli') {
      const { center, radius } = getPack();
      const distance = Math.max(150, radius * 2.5);
      const height = distance * 0.6;
      heliAngle.current += delta * 0.2;
      const x = center.x + distance * Math.cos(heliAngle.current);
      const z = center.z + distance * Math.sin(heliAngle.current);
      camera.position.lerp(new THREE.Vector3(x, height, z), 0.05);
      camera.lookAt(center);
      return;
    }

    if (view === 'chase') {
      const carState = getCarState(chaseDriver);
      if (!carState) { camera.position.lerp(new THREE.Vector3(0, 120, 120), 0.1); camera.lookAt(0, 0, 0); return; }
      if (chaseAngleCycle) {
        chaseTimerRef.current += delta;
        if (chaseTimerRef.current >= 3) {
          chaseTimerRef.current = 0;
          const angles = ['rear', 'front', 'left', 'right'];
          const idx = angles.indexOf(chaseSubAngle);
          setChaseSubAngle(angles[(idx + 1) % angles.length]);
        }
      }
      const { position, forward } = carState;
      const up = new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().crossVectors(forward, up).normalize();
      const dist = 55, height = 30;
      let offset;
      switch (chaseSubAngle) {
        case 'rear': offset = forward.clone().multiplyScalar(-dist).add(new THREE.Vector3(0, height, 0)); break;
        case 'front': offset = forward.clone().multiplyScalar(dist).add(new THREE.Vector3(0, height, 0)); break;
        case 'left': offset = right.clone().multiplyScalar(-dist).add(new THREE.Vector3(0, height, 0)); break;
        case 'right': offset = right.clone().multiplyScalar(dist).add(new THREE.Vector3(0, height, 0)); break;
        default: offset = forward.clone().multiplyScalar(-dist).add(new THREE.Vector3(0, height, 0));
      }
      camera.position.lerp(position.clone().add(offset), 0.1);
      camera.lookAt(position);
      return;
    }

    if (view === 'tv') {
      tvTimerRef.current += delta;
      if (tvTimerRef.current >= 6) { tvTimerRef.current = 0; tvStepRef.current = (tvStepRef.current + 1) % tvSteps.length; }
      const step = tvSteps[tvStepRef.current];
      if (step.type === 'heli') {
        const { center, radius } = getPack();
        const distance = Math.max(150, radius * 2.5), height = distance * 0.6;
        heliAngle.current += delta * 0.2;
        camera.position.lerp(new THREE.Vector3(center.x + distance * Math.cos(heliAngle.current), height, center.z + distance * Math.sin(heliAngle.current)), 0.05);
        camera.lookAt(center);
      } else if (step.type === 'aerial') {
        const { center } = getPack();
        camera.position.lerp(new THREE.Vector3(center.x, 200, center.z), 0.05);
        camera.lookAt(center);
      } else if (step.type === 'chase') {
        const driverKey = drivers[step.driverIdx % drivers.length];
        const carState = getCarState(driverKey);
        if (!carState) return;
        const { position, forward } = carState;
        const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
        const dist = 55, height = 30;
        let offset;
        if (step.angle === 'front') offset = forward.clone().multiplyScalar(dist).add(new THREE.Vector3(0, height, 0));
        else if (step.angle === 'left') offset = right.clone().multiplyScalar(-dist).add(new THREE.Vector3(0, height, 0));
        else if (step.angle === 'right') offset = right.clone().multiplyScalar(dist).add(new THREE.Vector3(0, height, 0));
        else offset = forward.clone().multiplyScalar(-dist).add(new THREE.Vector3(0, height, 0));
        camera.position.lerp(position.clone().add(offset), 0.1);
        camera.lookAt(position);
      }
    }
  });

  return <OrbitControls ref={orbitRef} enableDamping dampingFactor={0.1} minDistance={10} maxDistance={500} enabled={view === 'free' && !fixView} />;
}

// Wheel trails (unchanged)
function WheelTrails({ driverKey }) {
  const leftBuffer = useRef([]);
  const rightBuffer = useRef([]);
  const leftLineRef = useRef();
  const rightLineRef = useRef();
  const prevDriverKey = useRef(driverKey);
  const TRAIL_POINTS = 300;

  const leftGeom = useMemo(() => {
    const arr = new Float32Array(TRAIL_POINTS * 3).fill(-9999);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geom.setDrawRange(0, 0);
    return geom;
  }, []);

  const rightGeom = useMemo(() => {
    const arr = new Float32Array(TRAIL_POINTS * 3).fill(-9999);
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    geom.setDrawRange(0, 0);
    return geom;
  }, []);

  useFrame(() => {
    if (prevDriverKey.current !== driverKey) {
      prevDriverKey.current = driverKey;
      leftBuffer.current = [];
      rightBuffer.current = [];
    }
    const now = window.__elapsedTime || 0;
    const carState = window.__carPositions?.[driverKey];
    if (!carState?.position) return;
    const { position, forward } = carState;
    if (position.x === 0 && position.z === 0) return;
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(forward, up).normalize();
    const rearOffset = forward.clone().multiplyScalar(-1.2);
    const halfTrack = 1.2;
    const lp = position.clone().add(rearOffset).add(right.clone().multiplyScalar(-halfTrack));
    const rp = position.clone().add(rearOffset).add(right.clone().multiplyScalar(halfTrack));
    leftBuffer.current.push({ time: now, x: lp.x, y: 0.05, z: lp.z });
    rightBuffer.current.push({ time: now, x: rp.x, y: 0.05, z: rp.z });
    while (leftBuffer.current.length > 0 && now - leftBuffer.current[0].time > TRAIL_DURATION) leftBuffer.current.shift();
    while (rightBuffer.current.length > 0 && now - rightBuffer.current[0].time > TRAIL_DURATION) rightBuffer.current.shift();
    if (leftBuffer.current.length > TRAIL_POINTS) leftBuffer.current.shift();
    if (rightBuffer.current.length > TRAIL_POINTS) rightBuffer.current.shift();

    const updateGeom = (lineRef, buffer) => {
      if (!lineRef.current) return;
      const positions = lineRef.current.geometry.attributes.position.array;
      for (let i = 0; i < buffer.length; i++) {
        const p = buffer[i];
        positions[i * 3] = p.x;
        positions[i * 3 + 1] = p.y;
        positions[i * 3 + 2] = p.z;
      }
      for (let i = buffer.length; i < TRAIL_POINTS; i++) {
        positions[i * 3] = 0; positions[i * 3 + 1] = -9999; positions[i * 3 + 2] = 0;
      }
      lineRef.current.geometry.attributes.position.needsUpdate = true;
      lineRef.current.geometry.setDrawRange(0, buffer.length);
    };
    updateGeom(leftLineRef, leftBuffer.current);
    updateGeom(rightLineRef, rightBuffer.current);
  });

  return (
    <>
      <line ref={leftLineRef} geometry={leftGeom}><lineBasicMaterial color="#ff8800" transparent opacity={0.5} depthWrite={false} /></line>
      <line ref={rightLineRef} geometry={rightGeom}><lineBasicMaterial color="#ff8800" transparent opacity={0.5} depthWrite={false} /></line>
    </>
  );
}

// Car – with reference lap length and effective time
function Car({
  telemetry, color = '#E10600', driverKey, driverName,
  carPositions, timeOffset = 0, carScale = 2.5, glowIntensity = 0.6,
  nameScale = 2.5, racePosition = 0, referenceLapLength,
}) {
  const groupRef = useRef();
  const beamGroupRef = useRef();
  const prevPos = useRef(null);
  const forwardRef = useRef(new THREE.Vector3(0, 0, 1));
  const initializedRef = useRef(false);

  const pathData = useMemo(() => {
    if (!telemetry?.x || !telemetry?.y || !telemetry?.speed) return null;
    const xs = telemetry.x, ys = telemetry.y, speeds = telemetry.speed;
    const n = xs.length;
    if (n < 2) return null;
    const worldX = xs.map(v => v / SCALE_DIV);
    const worldZ = ys.map(v => v / SCALE_DIV);
    const worldSpeeds = speeds.map(v => Math.max(v / 72, 0.001));
    const cumTime = [0];
    const cumDist = [0];
    for (let i = 0; i < n - 1; i++) {
      const dx = worldX[i + 1] - worldX[i];
      const dz = worldZ[i + 1] - worldZ[i];
      const dist = Math.sqrt(dx * dx + dz * dz);
      const avgSpeed = (worldSpeeds[i] + worldSpeeds[i + 1]) / 2;
      cumTime.push(cumTime[i] + dist / avgSpeed);
      cumDist.push(cumDist[i] + dist);
    }
    return { worldX, worldZ, cumTime, cumDist, totalTime: cumTime[n - 1], totalDist: cumDist[n - 1] };
  }, [telemetry]);

  useFrame(() => {
    if (!pathData || !groupRef.current || !referenceLapLength) return;
    const elapsed = window.__elapsedTime || 0;
    const effectiveTime = Math.max(0, elapsed - timeOffset);
    const fullLapsCompleted = Math.floor(effectiveTime / pathData.totalTime);
    const myTime = effectiveTime % pathData.totalTime;

    const { cumTime, worldX, worldZ, cumDist } = pathData;
    const n = cumTime.length;
    let lo = 0, hi = n - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cumTime[mid] <= myTime) lo = mid; else hi = mid - 1;
    }
    const i = lo;
    const t0 = cumTime[i], t1 = cumTime[i + 1];
    const frac = (t1 - t0) > 0.0001 ? (myTime - t0) / (t1 - t0) : 0;
    const px = worldX[i] + (worldX[i + 1] - worldX[i]) * frac;
    const pz = worldZ[i] + (worldZ[i + 1] - worldZ[i]) * frac;
    const currentDist = cumDist[i] + (cumDist[i + 1] - cumDist[i]) * frac;
    const pos = new THREE.Vector3(px, 0.3, pz);

    if (prevPos.current && initializedRef.current) {
      const rawForward = new THREE.Vector3().subVectors(pos, prevPos.current);
      if (rawForward.length() > 0.001) {
        rawForward.normalize();
        forwardRef.current.lerp(rawForward, 0.3).normalize();
      }
    }
    prevPos.current = pos.clone();
    initializedRef.current = true;
    groupRef.current.position.copy(pos);
    if (beamGroupRef.current) beamGroupRef.current.position.copy(pos);

    // Normalized progress: integer laps + fraction of current lap (0..1)
    const lapFraction = pathData.totalDist > 0 ? currentDist / pathData.totalDist : 0;
    const totalProgress = fullLapsCompleted + lapFraction;
    if (!window.__carPositions) window.__carPositions = {};
    window.__carPositions[driverKey] = {
      position: pos.clone(),
      forward: forwardRef.current.clone(),
      totalProgress,
      lapTime: pathData.totalTime,
    };
    if (carPositions) carPositions.current[driverKey] = window.__carPositions[driverKey];
  });

  const circleTexture = useMemo(() => {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    const glow = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    glow.addColorStop(0, 'rgba(255,255,255,0.95)');
    glow.addColorStop(0.4, color);
    glow.addColorStop(0.75, color + '99');
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }, [color]);

  const numberTexture = useMemo(() => {
    const circleDigits = ['①','②','③','④','⑤','⑥','⑦','⑧','⑨','⑩',
                         '⑪','⑫','⑬','⑭','⑮','⑯','⑰','⑱','⑲','⑳'];
    let digit = racePosition > 0 && racePosition <= 20 ? circleDigits[racePosition - 1] : String(racePosition);
    if (racePosition === 0) digit = '';
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'white';
    ctx.font = 'bold 80px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(digit, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }, [racePosition]);

  const nameTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    roundRect(ctx, 10, 10, canvas.width - 20, canvas.height - 20, 24);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'white';
    ctx.font = `bold ${Math.floor(48 * (nameScale / 2.5))}px "Segoe UI", Arial`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(driverName, canvas.width / 2, canvas.height / 2);
    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }, [driverName, nameScale, color]);

  const spriteOpacity = 0.65 + glowIntensity * 0.35;

  return (
    <>
      <group ref={groupRef}>
        <sprite scale={[carScale, carScale, 1]}>
          <spriteMaterial map={circleTexture} transparent depthWrite={false} opacity={spriteOpacity} />
        </sprite>
      </group>
      <group ref={beamGroupRef}>
        <mesh position={[0, 4, 0]}>
          <cylinderGeometry args={[0.05, 0.15, 8, 6]} />
          <meshBasicMaterial color={color} transparent opacity={0.25} />
        </mesh>
        <sprite position={[0, 1.2, 0]} scale={[1.8, 1.8, 1]}>
          <spriteMaterial map={numberTexture} transparent depthWrite={false} />
        </sprite>
        <sprite position={[0, 9.0, 0]} scale={[nameScale * 2.5, nameScale * 1.3, 1]}>
          <spriteMaterial map={nameTexture} transparent depthWrite={false} />
        </sprite>
      </group>
      <WheelTrails driverKey={driverKey} />
    </>
  );
}

// Track & environment components (unchanged)
function GrassPlane({ simple }) {
  const texture = useMemo(() => {
    if (simple) return null;
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1a3a1a';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 4000; i++) {
      const x = Math.random() * size, y = Math.random() * size;
      const len = 3 + Math.random() * 5;
      const brightness = 0.3 + Math.random() * 0.4;
      ctx.strokeStyle = `rgba(${Math.floor(30 + brightness * 60)},${Math.floor(80 + brightness * 80)},${Math.floor(20 + brightness * 30)},0.7)`;
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (Math.random() - 0.5) * 4, y - len);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(80, 80);
    return tex;
  }, [simple]);
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}>
      <planeGeometry args={[2000, 2000]} />
      {simple ? <meshStandardMaterial color="#1a3a1a" roughness={0.95} metalness={0} />
              : <meshStandardMaterial map={texture} roughness={0.95} metalness={0} />}
    </mesh>
  );
}

function TrackRoad({ telemetry, roadWidth = ROAD_WIDTH, simple }) {
  if (!telemetry?.x || !telemetry?.y) return null;
  const spline = useMemo(() => {
    const points = telemetry.x.map((x, i) => new THREE.Vector3(x / SCALE_DIV, 0, telemetry.y[i] / SCALE_DIV));
    return new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.0);
  }, [telemetry]);
  const sampledPoints = useMemo(() => spline.getPoints(3000), [spline]);
  const trackTexture = useMemo(() => {
    if (simple) return null;
    const size = 512;
    const canvas = document.createElement('canvas');
    canvas.width = size; canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 8000; i++) {
      const x = Math.random() * size, y = Math.random() * size;
      const v = Math.floor(Math.random() * 40 + 10);
      ctx.fillStyle = `rgba(${v},${v},${v},0.6)`;
      ctx.fillRect(x, y, 1, 1);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 4;
    ctx.setLineDash([40, 30]);
    ctx.beginPath();
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(8, size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(size - 8, 0); ctx.lineTo(size - 8, size); ctx.stroke();
    for (let y = 0; y < size; y += 24) {
      ctx.fillStyle = y % 48 === 0 ? 'rgba(220,20,20,0.5)' : 'rgba(255,255,255,0.3)';
      ctx.fillRect(0, y, 6, 12);
      ctx.fillRect(size - 6, y, 6, 12);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, sampledPoints.length / 80);
    return tex;
  }, [sampledPoints.length, simple]);
  const { roadGeom, kerbGeom } = useMemo(() => {
    if (sampledPoints.length < 2) return { roadGeom: new THREE.BufferGeometry(), kerbGeom: new THREE.BufferGeometry() };
    const dirs = [];
    for (let i = 0; i < sampledPoints.length - 1; i++) dirs.push(new THREE.Vector3().subVectors(sampledPoints[i + 1], sampledPoints[i]).normalize());
    dirs.push(dirs[dirs.length - 1].clone());
    const up = new THREE.Vector3(0, 1, 0);
    const rVerts = [], rIdx = [], rUV = [];
    for (let i = 0; i < sampledPoints.length; i++) {
      const perp = new THREE.Vector3().crossVectors(dirs[i], up).normalize().multiplyScalar(roadWidth / 2);
      const l = sampledPoints[i].clone().add(perp);
      const r = sampledPoints[i].clone().sub(perp);
      rVerts.push(l.x, l.y, l.z, r.x, r.y, r.z);
      rUV.push(0, i / sampledPoints.length, 1, i / sampledPoints.length);
      if (i > 0) { const b = (i - 1) * 2; rIdx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
    }
    const roadGeom = new THREE.BufferGeometry();
    roadGeom.setAttribute('position', new THREE.Float32BufferAttribute(rVerts, 3));
    roadGeom.setAttribute('uv', new THREE.Float32BufferAttribute(rUV, 2));
    roadGeom.setIndex(rIdx);
    roadGeom.computeVertexNormals();
    const kerbWidth = 1.2;
    const kVerts = [], kIdx = [], kColors = [];
    for (let i = 0; i < sampledPoints.length; i++) {
      const perp = new THREE.Vector3().crossVectors(dirs[i], up).normalize();
      const innerPerp = perp.clone().multiplyScalar(roadWidth / 2);
      const outerPerp = perp.clone().multiplyScalar(roadWidth / 2 + kerbWidth);
      const lInner = sampledPoints[i].clone().add(innerPerp);
      const lOuter = sampledPoints[i].clone().add(outerPerp);
      const rInner = sampledPoints[i].clone().sub(innerPerp);
      const rOuter = sampledPoints[i].clone().sub(outerPerp);
      const isRed = Math.floor(i / 3) % 2 === 0;
      const col = isRed ? [0.9, 0.1, 0.1] : [0.95, 0.95, 0.95];
      kVerts.push(lInner.x, 0.01, lInner.z, lOuter.x, 0.01, lOuter.z, rInner.x, 0.01, rInner.z, rOuter.x, 0.01, rOuter.z);
      kColors.push(...col, ...col, ...col, ...col);
      if (i > 0) {
        const b = (i - 1) * 4;
        kIdx.push(b, b + 1, b + 4, b + 1, b + 5, b + 4);
        kIdx.push(b + 2, b + 3, b + 6, b + 3, b + 7, b + 6);
      }
    }
    const kerbGeom = new THREE.BufferGeometry();
    kerbGeom.setAttribute('position', new THREE.Float32BufferAttribute(kVerts, 3));
    kerbGeom.setAttribute('color', new THREE.Float32BufferAttribute(kColors, 3));
    kerbGeom.setIndex(kIdx);
    kerbGeom.computeVertexNormals();
    return { roadGeom, kerbGeom };
  }, [sampledPoints, roadWidth]);
  return (
    <>
      <mesh geometry={roadGeom} position={[0, 0.01, 0]}>
        {simple ? <meshStandardMaterial color="#222222" roughness={0.85} metalness={0.05} side={THREE.DoubleSide} />
                : <meshStandardMaterial map={trackTexture} roughness={0.85} metalness={0.05} side={THREE.DoubleSide} />}
      </mesh>
      {!simple && <mesh geometry={kerbGeom}><meshStandardMaterial vertexColors roughness={0.6} side={THREE.DoubleSide} /></mesh>}
    </>
  );
}

function TrackEdgeLights({ telemetry, roadWidth = ROAD_WIDTH, color = '#44ddff' }) {
  if (!telemetry?.x || !telemetry?.y) return null;
  const spline = useMemo(() => {
    const points = telemetry.x.map((x, i) => new THREE.Vector3(x / SCALE_DIV, 0, telemetry.y[i] / SCALE_DIV));
    return new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.0);
  }, [telemetry]);
  const sampledPoints = useMemo(() => spline.getPoints(2000), [spline]);
  const { leftPoints, rightPoints } = useMemo(() => {
    if (sampledPoints.length < 2) return { leftPoints: [], rightPoints: [] };
    const dirs = [];
    for (let i = 0; i < sampledPoints.length - 1; i++) dirs.push(new THREE.Vector3().subVectors(sampledPoints[i + 1], sampledPoints[i]).normalize());
    dirs.push(dirs[dirs.length - 1].clone());
    const up = new THREE.Vector3(0, 1, 0);
    const left = [], right = [];
    for (let i = 0; i < sampledPoints.length; i++) {
      const perp = new THREE.Vector3().crossVectors(dirs[i], up).normalize().multiplyScalar(roadWidth / 2);
      left.push([sampledPoints[i].x + perp.x, 0.08, sampledPoints[i].z + perp.z]);
      right.push([sampledPoints[i].x - perp.x, 0.08, sampledPoints[i].z - perp.z]);
    }
    return { leftPoints: left, rightPoints: right };
  }, [sampledPoints, roadWidth]);
  if (!leftPoints.length) return null;
  return <><Line points={leftPoints} color={color} lineWidth={1.5} transparent opacity={0.7} /><Line points={rightPoints} color={color} lineWidth={1.5} transparent opacity={0.7} /></>;
}

function TrackWalls({ telemetry, roadWidth = ROAD_WIDTH, wallHeight = 1.8 }) {
  if (!telemetry?.x || !telemetry?.y) return null;
  const spline = useMemo(() => {
    const points = telemetry.x.map((x, i) => new THREE.Vector3(x / SCALE_DIV, 0, telemetry.y[i] / SCALE_DIV));
    return new THREE.CatmullRomCurve3(points, true, 'catmullrom', 0.0);
  }, [telemetry]);
  const sampledPoints = useMemo(() => spline.getPoints(2000), [spline]);
  const wallGeom = useMemo(() => {
    if (sampledPoints.length < 2) return new THREE.BufferGeometry();
    const dirs = [];
    for (let i = 0; i < sampledPoints.length - 1; i++) dirs.push(new THREE.Vector3().subVectors(sampledPoints[i + 1], sampledPoints[i]).normalize());
    dirs.push(dirs[dirs.length - 1].clone());
    const up = new THREE.Vector3(0, 1, 0);
    const verts = [], idx = [], colors = [];
    const wallOffset = roadWidth / 2 + 1.4;
    for (let i = 0; i < sampledPoints.length - 1; i++) {
      const p = sampledPoints[i], pNext = sampledPoints[i + 1];
      const perp = new THREE.Vector3().crossVectors(dirs[i], up).normalize();
      const isBarrier = Math.floor(i / 5) % 2 === 0;
      const col = isBarrier ? [0.9, 0.1, 0.1] : [0.95, 0.95, 0.95];
      for (const side of [1, -1]) {
        const lBase = p.clone().add(perp.clone().multiplyScalar(side * wallOffset));
        const lBaseNext = pNext.clone().add(perp.clone().multiplyScalar(side * wallOffset));
        const lTop = lBase.clone().add(new THREE.Vector3(0, wallHeight, 0));
        const lTopNext = lBaseNext.clone().add(new THREE.Vector3(0, wallHeight, 0));
        const b = verts.length / 3;
        verts.push(lBase.x, lBase.y, lBase.z, lTop.x, lTop.y, lTop.z, lBaseNext.x, lBaseNext.y, lBaseNext.z, lTopNext.x, lTopNext.y, lTopNext.z);
        colors.push(...col, ...col, ...col, ...col);
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geom.setIndex(idx);
    geom.computeVertexNormals();
    return geom;
  }, [sampledPoints, roadWidth, wallHeight]);
  return <mesh geometry={wallGeom}><meshStandardMaterial vertexColors roughness={0.5} side={THREE.DoubleSide} /></mesh>;
}

function Stars() {
  const geom = useMemo(() => {
    const positions = [];
    for (let i = 0; i < 2000; i++) positions.push((Math.random() - 0.5) * 2000, 100 + Math.random() * 400, (Math.random() - 0.5) * 2000);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return g;
  }, []);
  return <points geometry={geom}><pointsMaterial color="#ffffff" size={0.8} transparent opacity={0.6} sizeAttenuation /></points>;
}

// Live Leaderboard with real time gaps
function LiveLeaderboard({ driverKeys, selectedYear, pathDatas, minimized, onToggle, fontSize = 12 }) {
  const [liveOrder, setLiveOrder] = useState([]);
  const [liveGaps, setLiveGaps] = useState({});
  const [liveTyres, setLiveTyres] = useState({});
  const [overtakes, setOvertakes] = useState({});  // key -> timestamp of recent overtake
  const prevOrderRef = useRef([]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (!window.__carPositions) return;
      const progresses = [];
      driverKeys.forEach(key => {
        const state = window.__carPositions[key];
        if (!state) return;
        progresses.push({
          key,
          totalProgress: state.totalProgress || 0,
          lapTime: state.lapTime || 100,
        });
      });
      if (!progresses.length) return;
      // Sort by totalProgress descending - driver furthest around the track is P1
      progresses.sort((a, b) => b.totalProgress - a.totalProgress);
      const leader = progresses[0];
      const gapObj = {};
      progresses.forEach(({ key, totalProgress, lapTime }) => {
        if (key === leader.key) {
          gapObj[key] = 'LEADER';
        } else {
          const lapsDiff = leader.totalProgress - totalProgress;
          if (lapsDiff >= 1) {
            const lapsDown = Math.floor(lapsDiff);
            gapObj[key] = `+${lapsDown} LAP${lapsDown > 1 ? 'S' : ''}`;
          } else {
            // Convert fraction-of-lap gap to seconds using this driver's lap time
            const gapSec = lapsDiff * lapTime;
            gapObj[key] = `+${gapSec.toFixed(1)}s`;
          }
        }
      });
      const newOrder = progresses.map(p => p.key);

      // Detect overtakes: compare with previous order
      const now = Date.now();
      const prevOrder = prevOrderRef.current;
      if (prevOrder.length > 0 && prevOrder.length === newOrder.length) {
        const newOvertakes = { ...overtakes };
        newOrder.forEach((key, newIdx) => {
          const oldIdx = prevOrder.indexOf(key);
          if (oldIdx > newIdx) {
            // This driver gained positions = overtake
            newOvertakes[key] = now;
          }
        });
        // Clean old overtakes (older than 3 seconds)
        Object.keys(newOvertakes).forEach(k => {
          if (now - newOvertakes[k] > 3000) delete newOvertakes[k];
        });
        setOvertakes(newOvertakes);
      }
      prevOrderRef.current = newOrder;

      setLiveOrder(newOrder);
      setLiveGaps(gapObj);
    }, 150);
    return () => clearInterval(interval);
  }, [driverKeys]);

  useEffect(() => {
    const t = {};
    driverKeys.forEach(key => { t[key] = pathDatas?.[key]?.tyre || '?'; });
    setLiveTyres(t);
  }, [driverKeys, pathDatas]);

  const displayOrder = liveOrder.length ? liveOrder : driverKeys;
  const tyreColor = (t) => {
    if (t === 'S') return '#ff2222';
    if (t === 'M') return '#ffcc00';
    if (t === 'H') return '#eeeeee';
    if (t === 'I') return '#22aaff';
    if (t === 'W') return '#2255ff';
    return '#999';
  };

  return (
    <div style={{
      position: 'absolute', left: 20, top: 110, zIndex: 20,
      background: 'rgba(8,8,20,0.85)', backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)',
      borderRadius: 12, border: '1px solid rgba(255,255,255,0.12)',
      padding: minimized ? '8px 12px' : '12px 14px', color: 'white', fontFamily: '"SF Mono", "Consolas", monospace',
      minWidth: minimized ? 40 : 260, transition: 'all 0.3s ease', boxShadow: '0 4px 30px rgba(0,0,0,0.5)', fontSize,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: minimized ? 0 : 8 }}>
        {!minimized && <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span style={{ color: '#ff2222', fontSize: 10 }}>●</span><strong style={{ fontSize: fontSize + 1, letterSpacing: 1, color: '#ddd' }}>LIVE ORDER</strong></div>}
        <button onClick={onToggle} style={{ background: 'transparent', border: 'none', color: 'white', fontSize: 16, cursor: 'pointer', padding: 0, lineHeight: 1, opacity: 0.7 }}>{minimized ? '▶' : '◀'}</button>
      </div>
      {!minimized && (
        <div>
          {displayOrder.map((driver, idx) => {
            const dColor = getDriverColor(driver, selectedYear, driverKeys.indexOf(driver));
            const tyre = liveTyres[driver] || '?';
            const gap = liveGaps[driver] || '-';
            const isOvertake = overtakes[driver] && (Date.now() - overtakes[driver] < 3000);
            return (
              <div key={driver} style={{
                display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4, padding: '3px 6px', borderRadius: 6,
                background: isOvertake ? 'rgba(34,255,102,0.15)' : idx === 0 ? 'rgba(255,255,255,0.06)' : 'transparent',
                borderLeft: isOvertake ? '3px solid #22ff66' : '3px solid transparent',
                transition: 'background 0.3s ease, border-left 0.3s ease',
              }}>
                <span style={{ color: isOvertake ? '#22ff66' : '#666', width: 18, fontWeight: 'bold', fontSize: fontSize - 1 }}>{idx + 1}</span>
                <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', backgroundColor: dColor, boxShadow: `0 0 8px ${dColor}`, flexShrink: 0 }} />
                <span style={{ flex: 1, fontWeight: idx === 0 ? 'bold' : 'normal', color: isOvertake ? '#22ff66' : idx === 0 ? 'white' : '#ccc' }}>{driver}</span>
                <span style={{ color: tyreColor(tyre), fontWeight: 'bold', fontSize: fontSize - 1, background: 'rgba(255,255,255,0.08)', borderRadius: 4, padding: '1px 5px' }}>{tyre}</span>
                <span style={{ color: gap === 'LEADER' ? '#22ff66' : '#ffdd00', fontWeight: 'bold', minWidth: 58, textAlign: 'right', fontSize: fontSize - 1 }}>{gap}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Settings Panel (unchanged)
function SettingsPanel({ settings, setSettings, isOpen, onClose }) {
  if (!isOpen) return null;
  return (
    <div style={{ position: 'absolute', top: 55, right: 55, zIndex: 30, background: 'rgba(12,12,28,0.95)', backdropFilter: 'blur(16px)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.15)', padding: 18, color: 'white', fontFamily: 'Arial', minWidth: 230, boxShadow: '0 8px 40px rgba(0,0,0,0.6)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}><strong style={{ fontSize: 14 }}>⚙️ Visual Settings</strong><button onClick={onClose} style={{ background: 'none', border: 'none', color: '#aaa', fontSize: 16, cursor: 'pointer' }}>✕</button></div>
      {[{ label: 'Car circle size', key: 'carScale', min: 0.5, max: 5, step: 0.1 }, { label: 'Glow intensity', key: 'glowIntensity', min: 0, max: 1, step: 0.05 }, { label: 'Name tag size', key: 'nameScale', min: 0.5, max: 4, step: 0.1 }, { label: 'UI font size', key: 'uiFontSize', min: 10, max: 20, step: 1 }].map(({ label, key, min, max, step }) => (
        <div key={key} style={{ marginBottom: 12 }}><label style={{ display: 'block', marginBottom: 4, fontSize: 12, color: '#bbb' }}>{label} <span style={{ color: '#c084fc' }}>({settings[key]})</span></label><input type="range" min={min} max={max} step={step} value={settings[key]} onChange={e => setSettings(prev => ({ ...prev, [key]: +e.target.value }))} style={{ width: '100%' }} /></div>
      ))}
      <div style={{ marginBottom: 12 }}><label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#bbb', cursor: 'pointer' }}><input type="checkbox" checked={settings.simpleGraphics} onChange={e => setSettings(prev => ({ ...prev, simpleGraphics: e.target.checked }))} />Simple graphics (no textures)</label></div>
      <div style={{ marginBottom: 12 }}><label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#bbb', cursor: 'pointer' }}>Speed multiplier: <input type="number" step="0.1" value={SPEED_MULTIPLIER} onChange={e => { SPEED_MULTIPLIER = parseFloat(e.target.value); }} style={{ width: 60, background: '#333', color: 'white', border: 'none', borderRadius: 4, padding: 2 }} /></label></div>
    </div>
  );
}

// Race Selector (unchanged)
function RaceSelector({ selectedYear, setSelectedYear, selectedTrack, setSelectedTrack, selectedSession, setSelectedSession, loadingRace, onLoadRace, onLive, uiFontSize = 12 }) {
  const tracks = ['Abu Dhabi', 'Australia', 'Austria', 'Azerbaijan', 'Bahrain', 'Belgium', 'Brazil', 'Canada', 'China', 'Dutch', 'Emilia Romagna', 'French', 'Great Britain', 'Hungary', 'Italian', 'Japanese', 'Las Vegas', 'Mexico', 'Miami', 'Monaco', 'Qatar', 'Saudi Arabia', 'Singapore', 'Spanish', 'United States'];
  return (
    <div style={{ position: 'absolute', top: 10, left: 10, zIndex: 20, background: 'rgba(8,8,24,0.85)', padding: '8px 10px', borderRadius: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: uiFontSize, border: '1px solid rgba(255,255,255,0.1)' }}>
      <select value={selectedYear} onChange={e => setSelectedYear(e.target.value)} style={{ padding: '5px 8px', borderRadius: 4, background: '#1a1a2e', color: 'white', border: '1px solid #444', fontSize: uiFontSize }}>{['2021', '2022', '2023', '2024', '2025'].map(y => <option key={y}>{y}</option>)}</select>
      <select value={selectedTrack} onChange={e => setSelectedTrack(e.target.value)} style={{ padding: '5px 8px', borderRadius: 4, background: '#1a1a2e', color: 'white', border: '1px solid #444', fontSize: uiFontSize }}>{tracks.map(t => <option key={t}>{t}</option>)}</select>
      <select value={selectedSession} onChange={e => setSelectedSession(e.target.value)} style={{ padding: '5px 8px', borderRadius: 4, background: '#1a1a2e', color: 'white', border: '1px solid #444', fontSize: uiFontSize }}><option value="R">Race</option><option value="Q">Qualifying</option><option value="FP1">FP1</option><option value="FP2">FP2</option><option value="FP3">FP3</option></select>
      <button onClick={onLoadRace} disabled={loadingRace} style={{ padding: '5px 12px', background: loadingRace ? '#555' : '#7c3aed', color: 'white', border: 'none', borderRadius: 4, cursor: loadingRace ? 'not-allowed' : 'pointer', fontWeight: 'bold', fontSize: uiFontSize }}>{loadingRace ? '⟳ Loading…' : '▶ Load Race'}</button>
      <button onClick={onLive} style={{ padding: '5px 12px', background: '#cc0000', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer', fontWeight: 'bold', fontSize: uiFontSize, animation: 'pulse 1.5s infinite' }}>● LIVE</button>
    </div>
  );
}

// Live polling via OpenF1 API
function useLiveData() {
  const [liveData, setLiveData] = useState(null);
  const [isLive, setIsLive] = useState(false);
  const [liveStatus, setLiveStatus] = useState('');
  const pollRef = useRef(null);
  const startLive = useCallback(async () => {
    setIsLive(true);
    setLiveStatus('Connecting to OpenF1 live feed...');
    const poll = async () => {
      try {
        const sessionRes = await fetch('https://api.openf1.org/v1/sessions?session_key=latest');
        const sessions = await sessionRes.json();
        if (!sessions?.length) { setLiveStatus('No active session found'); return; }
        const sessionKey = sessions[0].session_key;
        setLiveStatus(`Live: ${sessions[0].session_name} @ ${sessions[0].circuit_short_name}`);
        const posRes = await fetch(`https://api.openf1.org/v1/position?session_key=${sessionKey}&date>${new Date(Date.now() - 10000).toISOString()}`);
        const positions = await posRes.json();
        const carRes = await fetch(`https://api.openf1.org/v1/car_data?session_key=${sessionKey}&date>${new Date(Date.now() - 10000).toISOString()}`);
        const carDataRaw = await carRes.json();
        if (!positions?.length) { setLiveStatus('Waiting for position data...'); return; }
        const driverMap = {};
        positions.forEach(p => {
          if (!driverMap[p.driver_number]) driverMap[p.driver_number] = { x: [], y: [], z: [], t: [], speed: [], tyre: '?' };
          driverMap[p.driver_number].x.push(p.x);
          driverMap[p.driver_number].y.push(p.y);
          driverMap[p.driver_number].z.push(p.z || 0);
          driverMap[p.driver_number].speed.push(100);
          driverMap[p.driver_number].t.push(new Date(p.date).getTime() / 1000);
        });
        carDataRaw?.forEach(c => { if (driverMap[c.driver_number] && c.speed != null) { const arr = driverMap[c.driver_number].speed; if (arr.length > 0) arr[arr.length - 1] = c.speed; } });
        const driverInfoRes = await fetch(`https://api.openf1.org/v1/drivers?session_key=${sessionKey}`);
        const driverInfo = await driverInfoRes.json();
        const codeMap = {};
        driverInfo?.forEach(d => { codeMap[d.driver_number] = d.name_acronym || String(d.driver_number); });
        const exportData = {};
        Object.entries(driverMap).forEach(([num, d]) => { if (d.x.length > 1) exportData[codeMap[num] || num] = d; });
        if (Object.keys(exportData).length) setLiveData(exportData);
      } catch (e) { setLiveStatus(`Error: ${e.message}`); }
    };
    poll();
    pollRef.current = setInterval(poll, 5000);
  }, []);
  const stopLive = useCallback(() => { setIsLive(false); setLiveStatus(''); if (pollRef.current) clearInterval(pollRef.current); pollRef.current = null; }, []);
  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);
  return { liveData, isLive, liveStatus, startLive, stopLive };
}

// Main App
export default function App() {
  const [data, setData] = useState(null);
  const [view, setView] = useState('tv');
  const [chaseDriver, setChaseDriver] = useState('');
  const [fixView, setFixView] = useState(false);
  const [chaseSubAngle, setChaseSubAngle] = useState('rear');
  const [chaseAngleCycle, setChaseAngleCycle] = useState(true);
  const carPositions = useRef({});
  const [leaderboardMin, setLeaderboardMin] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [raceError, setRaceError] = useState(null);
  const [settings, setSettings] = useState({ carScale: 2.5, glowIntensity: 0.6, nameScale: 2.5, uiFontSize: 12, simpleGraphics: false });
  const [selectedYear, setSelectedYear] = useState('2025');
  const [selectedTrack, setSelectedTrack] = useState('Monaco');
  const [selectedSession, setSelectedSession] = useState('R');
  const [loadingRace, setLoadingRace] = useState(false);
  const [trackKey, setTrackKey] = useState(0);
  const [startLap, setStartLap] = useState(0); // offline replay start lap
  const [maxLaps, setMaxLaps] = useState(57);
  const { liveData, isLive, liveStatus, startLive, stopLive } = useLiveData();
  const activeData = liveData || data;

  // ── Define driverKeys FIRST ──
  const driverKeys = activeData ? Object.keys(activeData) : [];

  // Compute reference lap length from first driver
  const referenceLapLength = useMemo(() => {
    if (!activeData || !driverKeys[0]) return 1000;
    const d = activeData[driverKeys[0]];
    const xs = d.x.map(v => v / SCALE_DIV);
    const zs = d.y.map(v => v / SCALE_DIV);
    let len = 0;
    for (let i = 0; i < xs.length - 1; i++) {
      const dx = xs[i+1] - xs[i];
      const dz = zs[i+1] - zs[i];
      len += Math.sqrt(dx*dx + dz*dz);
    }
    return len;
  }, [activeData, driverKeys]);

  // Compute lap time (for offset and max lap bound)
  const lapTimeSeconds = useMemo(() => {
    if (!activeData || !driverKeys[0]) return 100;
    const d = activeData[driverKeys[0]];
    const speeds = d.speed.map(v => Math.max(v / 72, 0.001));
    const xs = d.x.map(v => v / SCALE_DIV);
    const zs = d.y.map(v => v / SCALE_DIV);
    let t = 0;
    for (let i = 0; i < speeds.length - 1; i++) {
      const dx = xs[i+1] - xs[i];
      const dz = zs[i+1] - zs[i];
      const dist = Math.sqrt(dx*dx + dz*dz);
      const avgSpd = (speeds[i] + speeds[i+1]) / 2 || 0.001;
      t += dist / avgSpd;
    }
    return t;
  }, [activeData, driverKeys]);

  // Compute offsets based on lap-time differences
  const offsets = useMemo(() => {
    if (!activeData || driverKeys.length === 0) return {};
    const times = {};
    driverKeys.forEach(key => {
      const d = activeData[key];
      if (!d?.speed) { times[key] = 0; return; }
      const speeds = d.speed.map(v => v / 72);
      const xs = d.x.map(v => v / SCALE_DIV);
      const zs = d.y.map(v => v / SCALE_DIV);
      let t = 0;
      for (let i = 0; i < speeds.length - 1; i++) {
        const dx = xs[i+1] - xs[i];
        const dz = zs[i+1] - zs[i];
        const dist = Math.sqrt(dx*dx + dz*dz);
        const avgSpd = (speeds[i] + speeds[i+1]) / 2 || 0.001;
        t += dist / avgSpd;
      }
      times[key] = t;
    });
    const leaderTime = Math.min(...Object.values(times));
    const offsetMap = {};
    driverKeys.forEach(key => { offsetMap[key] = Math.max(0, times[key] - leaderTime); });
    return offsetMap;
  }, [activeData, driverKeys]);

  // Update start lap offset in global time
  useEffect(() => {
    if (!isLive && lapTimeSeconds && startLap > 0) {
      window.__elapsedTime = startLap * lapTimeSeconds;
    }
  }, [startLap, lapTimeSeconds, isLive]);

  // Track car progress for ordering (use totalProgress for position-accurate ranking)
  const [carProgresses, setCarProgresses] = useState({});
  const [currentLap, setCurrentLap] = useState(1);
  const [raceElapsed, setRaceElapsed] = useState('00:00');
  useEffect(() => {
    const interval = setInterval(() => {
      if (!window.__carPositions) return;
      const newProgresses = {};
      Object.keys(window.__carPositions).forEach(key => {
        newProgresses[key] = window.__carPositions[key].totalProgress || 0;
      });
      setCarProgresses(newProgresses);
      // Update lap counter and race clock from elapsed time
      const elapsed = window.__elapsedTime || 0;
      setCurrentLap(Math.min(Math.floor(elapsed / lapTimeSeconds) + 1, maxLaps));
      const mins = Math.floor(elapsed / 60);
      const secs = Math.floor(elapsed % 60);
      setRaceElapsed(`${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`);
    }, 100);
    return () => clearInterval(interval);
  }, [lapTimeSeconds, maxLaps]);

  useEffect(() => {
    window.__carPositions = {};
    if (activeData) { const keys = Object.keys(activeData); if (keys.length) setChaseDriver(keys[0]); }
  }, [activeData]);

  useEffect(() => { fetch('/monaco_3d_data.json').then(res => res.json()).then(setData).catch(() => console.log('No pre-existing data')); }, []);

  const loadRace = async () => {
    setLoadingRace(true);
    setRaceError(null);
    try {
      const backendUrl = 'http://100.112.3.73:3001';
      const res = await fetch(`${backendUrl}/api/extract?year=${selectedYear}&track=${encodeURIComponent(selectedTrack)}&session_type=${selectedSession}`, { signal: AbortSignal.timeout(120000) });
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const newData = await res.json();
      setData(newData);
      setTrackKey(k => k + 1);
      setMaxLaps(newData.totalLaps || 57);
    } catch (err) {
      console.error(err);
      setRaceError(err.message.includes('NetworkError') ? `Backend server not reachable at ${backendUrl}` : `Failed to load: ${err.message}`);
    } finally { setLoadingRace(false); }
  };
  const handleLive = () => { if (isLive) stopLive(); else startLive(); };
  const sortedDrivers = useMemo(() => [...driverKeys].sort((a, b) => (carProgresses[b] || 0) - (carProgresses[a] || 0)), [driverKeys, carProgresses]);
  const leaderProgress = carProgresses[sortedDrivers[0]] || 0;
  const racePositions = useMemo(() => { const map = {}; sortedDrivers.forEach((key, idx) => { map[key] = idx + 1; }); return map; }, [sortedDrivers]);
  const drawOrder = [...sortedDrivers].reverse();

  if (!activeData) return (
    <div style={{ color: 'white', padding: '2rem', background: '#050518', minHeight: '100vh', fontFamily: 'Arial' }}>
      <h2 style={{ color: '#c084fc' }}>🏎 F1 3D Race Visualiser</h2>
      <p style={{ color: '#aaa', maxWidth: 500 }}>Select a race and click <strong>Load Race</strong> (requires backend server), or place a <code>monaco_3d_data.json</code> in the <code>/public</code> folder.</p>
      {isLive && liveStatus && <p style={{ color: '#ff2222' }}>● {liveStatus}</p>}
      <RaceSelector selectedYear={selectedYear} setSelectedYear={setSelectedYear} selectedTrack={selectedTrack} setSelectedTrack={setSelectedTrack} selectedSession={selectedSession} setSelectedSession={setSelectedSession} loadingRace={loadingRace} onLoadRace={loadRace} onLive={handleLive} uiFontSize={settings.uiFontSize} />
    </div>
  );

  return (
    <div style={{ width: '100vw', height: '100vh', background: 'radial-gradient(circle at 50% 40%, #0d0d2b, #030310)', position: 'relative', overflow: 'hidden' }}>
      <style>{`@keyframes pulse { 0%,100% { opacity:1 } 50% { opacity:0.6 } }`}</style>
      {/* Lap counter & replay control */}
      <div style={{ position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 20, background: 'rgba(0,0,0,0.6)', color: 'white', padding: '8px 16px', borderRadius: 12, fontFamily: '"SF Mono", "Consolas", monospace', fontSize: 18, fontWeight: 'bold', display: 'flex', gap: 20, alignItems: 'center' }}>
        <span>LAP {currentLap} / {maxLaps}</span>
        {!isLive && (
          <div style={{ fontSize: 14, display: 'flex', gap: 8, alignItems: 'center' }}>
            <span>⏩ Start Lap:</span>
            <input type="range" min={0} max={maxLaps-1} value={startLap} onChange={e => setStartLap(parseInt(e.target.value))} style={{ width: 120 }} />
            <span>{startLap}</span>
          </div>
        )}
      </div>
      <div style={{ position: 'absolute', top: 10, left: 10, zIndex: 20, color: 'white', fontFamily: '"SF Mono", "Consolas", monospace', fontSize: 14, lineHeight: '1.4', textShadow: '1px 1px 2px black' }}><div style={{ opacity: 0.8 }}>RACE {raceElapsed}</div><div style={{ opacity: 0.8 }}>TRACK: {selectedTrack.toUpperCase()}</div></div>
      <div style={{ position: 'absolute', top: 10, right: 50, zIndex: 20, color: 'white', fontFamily: '"SF Mono", "Consolas", monospace', fontSize: 14, display: 'flex', gap: 10 }}><div>▶ {SPEED_MULTIPLIER}×</div><div style={{ color: '#22ff66' }}>🟢 GREEN</div></div>
      {sortedDrivers[0] && <div style={{ position: 'absolute', bottom: 20, left: 20, zIndex: 20, color: 'white', fontFamily: '"SF Mono", "Consolas", monospace', fontSize: 16, lineHeight: '1.3' }}><div style={{ fontWeight: 'bold', fontSize: 22, color: '#ff2222' }}>P1 {sortedDrivers[0]}</div><div>Gap +0.0</div><div>Tyre {activeData[sortedDrivers[0]]?.tyre || '?'}</div></div>}
      <div style={{ position: 'absolute', bottom: 20, right: 20, zIndex: 20, color: 'white', fontFamily: '"SF Mono", "Consolas", monospace', fontSize: 14, textAlign: 'right', lineHeight: '1.4' }}>{sortedDrivers.slice(1, 4).map((driver, idx) => { const lapsDiff = leaderProgress - (carProgresses[driver] || 0); const driverLapTime = window.__carPositions?.[driver]?.lapTime || 100; const gapSec = (lapsDiff * driverLapTime).toFixed(1); return <div key={driver}>P{idx + 2} {driver} <span style={{ color: '#ffdd00' }}>+{gapSec}s</span></div>; })}</div>
      <button onClick={() => setSettingsOpen(!settingsOpen)} style={{ position: 'absolute', top: 10, right: 10, zIndex: 30, background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', color: 'white', fontSize: 18, width: 36, height: 36, borderRadius: '50%', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>⚙️</button>
      <SettingsPanel settings={settings} setSettings={setSettings} isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <RaceSelector selectedYear={selectedYear} setSelectedYear={setSelectedYear} selectedTrack={selectedTrack} setSelectedTrack={setSelectedTrack} selectedSession={selectedSession} setSelectedSession={setSelectedSession} loadingRace={loadingRace} onLoadRace={loadRace} onLive={handleLive} uiFontSize={settings.uiFontSize} />
      {raceError && <div style={{ position: 'absolute', top: 90, left: 10, zIndex: 25, background: 'rgba(180,30,30,0.9)', color: 'white', padding: '6px 12px', borderRadius: 6, fontSize: settings.uiFontSize, maxWidth: 320 }}>⚠ {raceError}<button onClick={() => setRaceError(null)} style={{ marginLeft: 8, background: 'none', border: 'none', color: 'white', cursor: 'pointer' }}>✕</button></div>}
      <div style={{ position: 'absolute', top: 58, left: 10, zIndex: 10, display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center', background: 'rgba(8,8,24,0.8)', padding: '6px 8px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.08)', fontSize: settings.uiFontSize }}>
        {['free', 'heli', 'chase', 'tv'].map(mode => <button key={mode} onClick={() => setView(mode)} style={{ padding: '5px 10px', background: view === mode ? '#7c3aed' : '#222', color: 'white', border: view === mode ? '1px solid #a855f7' : '1px solid transparent', borderRadius: 4, cursor: 'pointer', textTransform: 'capitalize', fontSize: settings.uiFontSize }}>{mode}</button>)}
        <button onClick={() => setFixView(!fixView)} style={{ padding: '5px 10px', background: fixView ? '#991b1b' : '#374151', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer', marginLeft: 6, fontSize: settings.uiFontSize }}>{fixView ? '🔒 Fixed' : '🔓 Free'}</button>
        {view === 'chase' && (<><select value={chaseDriver} onChange={e => setChaseDriver(e.target.value)} style={{ padding: '4px 7px', borderRadius: 4, background: '#1a1a2e', color: 'white', border: '1px solid #444', marginLeft: 5, fontSize: settings.uiFontSize }}>{driverKeys.map(d => <option key={d} value={d}>{d}</option>)}</select>{['rear', 'front', 'left', 'right'].map(angle => <button key={angle} onClick={() => { setChaseSubAngle(angle); setChaseAngleCycle(false); }} style={{ padding: '4px 7px', background: chaseSubAngle === angle && !chaseAngleCycle ? '#7c3aed' : '#333', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: settings.uiFontSize, textTransform: 'capitalize' }}>{angle}</button>)}<button onClick={() => setChaseAngleCycle(p => !p)} style={{ padding: '4px 7px', background: chaseAngleCycle ? '#065f46' : '#4b5563', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: settings.uiFontSize }}>{chaseAngleCycle ? '⟳ Auto' : '⟳ Manual'}</button></>)}
      </div>
      <LiveLeaderboard driverKeys={driverKeys} selectedYear={selectedYear} pathDatas={activeData} minimized={leaderboardMin} onToggle={() => setLeaderboardMin(!leaderboardMin)} fontSize={settings.uiFontSize} />
      <div style={{ position: 'absolute', bottom: 100, right: 20, zIndex: 20, background: 'rgba(5,5,18,0.88)', backdropFilter: 'blur(8px)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.12)', padding: '12px 14px', color: 'white', fontFamily: 'Arial', minWidth: 220, maxWidth: 280, fontSize: settings.uiFontSize }}><div style={{ marginBottom: 8 }}><strong style={{ fontSize: settings.uiFontSize + 1 }}>📻 TEAM RADIO</strong></div><div style={{ fontSize: settings.uiFontSize }}>{['LEC: Box, box.', 'VER: Tyres are gone.'].map((msg, i) => (<div key={i} style={{ marginBottom: 7, paddingLeft: 8, borderLeft: '2px solid rgba(255,255,255,0.3)' }}><span style={{ color: '#f59e0b', fontWeight: 'bold' }}>{msg.split(':')[0]}</span><span style={{ marginLeft: 6, opacity: 0.88, color: '#ddd' }}>{msg.split(':').slice(1).join(':')}</span></div>))}</div></div>
      <Canvas key={trackKey} camera={{ position: [0, 180, 180] }} style={{ position: 'absolute', top: 0, left: 0 }}>
        <color attach="background" args={['#030310']} />
        <ambientLight intensity={0.8} />
        <directionalLight position={[100, 200, 100]} intensity={1.2} castShadow />
        <pointLight position={[0, 50, 0]} intensity={0.5} color="#4466ff" />
        <TimeUpdater startLapOffset={startLap} lapLengthSeconds={lapTimeSeconds} />
        <Stars />
        <GrassPlane simple={settings.simpleGraphics} />
        {driverKeys[0] && (<><TrackRoad key={`road-${trackKey}`} telemetry={activeData[driverKeys[0]]} roadWidth={ROAD_WIDTH} simple={settings.simpleGraphics} />{!settings.simpleGraphics && (<TrackWalls key={`walls-${trackKey}`} telemetry={activeData[driverKeys[0]]} roadWidth={ROAD_WIDTH} wallHeight={1.8} />)}<TrackEdgeLights key={`lights-${trackKey}`} telemetry={activeData[driverKeys[0]]} roadWidth={ROAD_WIDTH} color="#44ddff" /></>)}
        {drawOrder.map((key) => (<Car key={`${key}-${trackKey}`} telemetry={activeData[key]} color={getDriverColor(key, selectedYear, driverKeys.indexOf(key))} driverKey={key} driverName={key} carPositions={carPositions} timeOffset={offsets[key] || 0} carScale={settings.carScale} glowIntensity={settings.glowIntensity} nameScale={settings.nameScale} racePosition={racePositions[key] || 0} referenceLapLength={referenceLapLength} />))}
        <CameraController view={view} drivers={driverKeys} chaseDriver={chaseDriver} carPositions={carPositions} fixView={fixView} chaseSubAngle={chaseSubAngle} setChaseSubAngle={setChaseSubAngle} chaseAngleCycle={chaseAngleCycle} />
      </Canvas>
    </div>
  );
}
