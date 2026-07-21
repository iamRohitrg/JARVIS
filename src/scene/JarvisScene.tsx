/**
 * JARVIS X — cinematic 3D environment.
 *
 * The entire application lives inside this real-time scene:
 *  • Plasma AI Core — noise-displaced living energy structure with glass
 *    atmosphere, gyroscopic rings, magnetic arcs and a swirling particle nucleus
 *  • Neural reasoning visualization — while the model thinks, a knowledge
 *    graph grows around the core (never a spinner)
 *  • Cinematic camera rig — spring physics, state-driven dolly moves,
 *    micro-parallax from the cursor, module fly-throughs
 *  • Living background — procedural nebula, aurora ribbon, twinkling starfield
 *  • Voice ring — 96 instanced frequency bars reacting to the live microphone
 *  • Knowledge graph — memory facts orbit the core as glowing nodes
 *  • Theme-reactive — every light, particle and shader recolors per theme
 */
import { useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { useJarvis } from "@/store";
import { handState } from "@/engines/gestures";
import { micLevel } from "@/engines/audio";
import { getTheme } from "@/theme";

/* ------------------------------ shared state ------------------------------ */

export const pointer = { x: 0, y: 0 }; // NDC, fed from the DOM layer

interface Look {
  color: THREE.Color;
  accent2: THREE.Color;
  speed: number;
  energy: number;
  flare: number;
}

const OFFLINE = new THREE.Color("#3b4a5c");
const tmpColor = new THREE.Color();

function targetLook(out: { color: THREE.Color; speed: number; energy: number }) {
  const s = useJarvis.getState();
  const t = getTheme(s.settings.theme);
  if (s.status === "offline") {
    out.color.copy(OFFLINE);
    out.speed = 0.3;
    out.energy = 0.35;
  } else if (s.listening) {
    out.color.set(t.accent).lerp(tmpColor.set("#ffffff"), 0.45);
    out.speed = 2.0;
    out.energy = 1.9;
  } else if (s.speaking) {
    out.color.set(t.speak);
    out.speed = 1.6;
    out.energy = 1.7;
  } else if (s.status === "thinking") {
    out.color.set(t.think);
    out.speed = 3.0;
    out.energy = 2.3;
  } else {
    out.color.set(t.accent);
    out.speed = 1.0;
    out.energy = 1.0;
  }
}

function useLook() {
  const look = useRef<Look>({
    color: new THREE.Color("#22d3ee"),
    accent2: new THREE.Color("#38bdf8"),
    speed: 1,
    energy: 1,
    flare: 0,
  });
  const target = useMemo(
    () => ({ color: new THREE.Color(), speed: 1, energy: 1 }),
    [],
  );
  useFrame((_, delta) => {
    const l = look.current;
    targetLook(target);
    const k = Math.min(1, delta * 3.5);
    l.color.lerp(target.color, k);
    l.accent2.set(getTheme(useJarvis.getState().settings.theme).accent2);
    l.speed += (target.speed - l.speed) * k;
    l.energy += (target.energy - l.energy) * k;
    const flareTarget = useJarvis.getState().wakeFlare ? 1 : 0;
    l.flare += (flareTarget - l.flare) * Math.min(1, delta * (flareTarget ? 10 : 2.5));
  });
  return look;
}

type LookRef = React.MutableRefObject<Look>;

/* --------------------------------- camera --------------------------------- */

const PANEL_OFFSET: Record<string, [number, number]> = {
  chat: [0, 0],
  vision: [-1.5, 0.2],
  memory: [1.7, 0.35],
  settings: [-0.9, -0.3],
};

function CameraRig() {
  const { camera } = useThree();
  const vel = useRef(new THREE.Vector3());
  const target = useRef(new THREE.Vector3(0, 0.2, 6.4));

  useFrame(({ clock }, delta) => {
    const s = useJarvis.getState();
    const [px, py] = PANEL_OFFSET[s.activePanel] ?? [0, 0];
    const t = clock.elapsedTime;

    // state-driven dolly: speaking leans in, listening pulls back
    let z = 6.4;
    if (s.speaking) z = 5.3;
    else if (s.listening) z = 7.2;
    else if (s.status === "thinking") z = 5.9;

    // slow ambient orbit + thinking adds restless drift
    const orbit = Math.sin(t * 0.06) * 0.35 + (s.status === "thinking" ? Math.sin(t * 0.5) * 0.25 : 0);

    target.current.set(
      px + orbit + pointer.x * 0.35,
      0.2 + py + pointer.y * 0.22 + Math.sin(t * 0.11) * 0.1,
      z,
    );

    // critically-damped spring
    const stiffness = 3.2;
    const damping = 3.4;
    const disp = new THREE.Vector3().subVectors(camera.position, target.current);
    const accel = disp.multiplyScalar(-stiffness).addScaledVector(vel.current, -damping);
    vel.current.addScaledVector(accel, delta);
    camera.position.addScaledVector(vel.current, delta);
    camera.lookAt(pointer.x * 0.3, pointer.y * 0.2, 0);
  });
  return null;
}

/* ------------------------------ noise (GLSL) ------------------------------ */

const SNOISE = /* glsl */ `
vec3 mod289(vec3 x){return x - floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x - floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}
float snoise(vec3 v){
  const vec2 C = vec2(1.0/6.0, 1.0/3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i  = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0))
        + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0)*2.0 + 1.0;
  vec4 s1 = floor(b1)*2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2,p2), dot(p3,p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m*m, vec4(dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3)));
}
`;

/* ----------------------------- antigravity core --------------------------- */
/**
 * A blinding singularity holding a field of rock shards in zero gravity.
 * Each shard levitates at its own frequency, tumbles slowly, and drifts on
 * its orbit. The field breathes with state: spreads while listening (and
 * jitters with your voice), tightens and spins while thinking, pulses while
 * speaking, and bursts outward on the wake word.
 */

interface Shard {
  radius: number;
  angle: number;
  y: number;
  scale: number;
  bobFreq: number;
  bobAmp: number;
  phase: number;
  spinX: number;
  spinY: number;
  orbit: number;
  detail: 0 | 1;
}

function AntigravityCore({ look }: { look: LookRef }) {
  const COUNT = 34;
  const group = useRef<THREE.Group>(null!);
  const shardRefs = useRef<(THREE.Mesh | null)[]>([]);
  const matRefs = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const sun = useRef<THREE.Mesh>(null!);
  const sunMat = useRef<THREE.MeshBasicMaterial>(null!);
  const light = useRef<THREE.PointLight>(null!);
  const spread = useRef(1);

  const shards = useMemo<Shard[]>(
    () =>
      Array.from({ length: COUNT }, (_, i) => {
        const band = i / COUNT;
        return {
          radius: 0.95 + band * 1.5 + Math.random() * 0.35,
          angle: Math.random() * Math.PI * 2,
          y: (Math.random() - 0.5) * (0.5 + band * 1.1),
          scale: 0.05 + Math.pow(Math.random(), 2.2) * 0.24,
          bobFreq: 0.4 + Math.random() * 0.9,
          bobAmp: 0.08 + Math.random() * 0.2,
          phase: Math.random() * Math.PI * 2,
          spinX: (Math.random() - 0.5) * 0.8,
          spinY: (Math.random() - 0.5) * 1.1,
          orbit: 0.02 + Math.random() * 0.07,
          detail: Math.random() > 0.5 ? 1 : 0,
        };
      }),
    [],
  );

  useFrame(({ clock }, delta) => {
    const l = look.current;
    const s = useJarvis.getState();
    const t = clock.elapsedTime;
    const voice = s.listening ? micLevel.value : 0;

    // field spread: listening opens the field, thinking pulls it tight
    const targetSpread = s.listening ? 1.18 + voice * 0.3 : s.status === "thinking" ? 0.82 : 1;
    spread.current += (targetSpread - spread.current) * Math.min(1, delta * 3);
    const burst = 1 + l.flare * 0.45;

    // the whole field slowly counter-rotates
    group.current.rotation.y += delta * 0.06 * l.speed;

    for (let i = 0; i < COUNT; i++) {
      const mesh = shardRefs.current[i];
      const mat = matRefs.current[i];
      const sh = shards[i];
      if (!mesh || !mat) continue;

      sh.angle += delta * sh.orbit * l.speed;
      const r = sh.radius * spread.current * burst;
      const bob = Math.sin(t * sh.bobFreq * (0.7 + l.speed * 0.3) + sh.phase) * sh.bobAmp;
      const jitter = voice * 0.06 * Math.sin(t * 30 + sh.phase * 7);

      mesh.position.set(
        Math.cos(sh.angle) * r + jitter,
        sh.y * spread.current + bob + jitter,
        Math.sin(sh.angle) * r,
      );
      mesh.rotation.x += delta * sh.spinX * l.speed;
      mesh.rotation.y += delta * sh.spinY * l.speed;

      // shards closest to the singularity glow hottest
      const heat = THREE.MathUtils.clamp(1.6 - mesh.position.length() / 2.2, 0.08, 1);
      mat.emissive.copy(l.color);
      mat.emissiveIntensity = heat * (0.5 + l.energy * 0.7) + voice * 1.5 + l.flare * 2;
    }

    // singularity
    const pulse =
      1 +
      Math.sin(t * (1.4 + l.speed)) * 0.06 * l.energy +
      (s.speaking ? Math.sin(t * 11) * 0.08 : 0);
    sun.current.scale.setScalar(0.34 * pulse + l.flare * 0.1 + voice * 0.08);
    sunMat.current.color.copy(l.color).lerp(new THREE.Color("#ffffff"), 0.55);
    light.current.color.copy(l.color);
    light.current.intensity = 26 * l.energy + voice * 60 + l.flare * 90;
  });

  return (
    <group ref={group}>
      {/* the singularity */}
      <mesh ref={sun}>
        <sphereGeometry args={[1, 32, 32]} />
        <meshBasicMaterial ref={sunMat} />
      </mesh>
      <pointLight ref={light} position={[0, 0, 0]} intensity={26} distance={12} decay={1.6} />

      {/* levitating debris field */}
      {shards.map((sh, i) => (
        <mesh
          key={i}
          ref={(m) => (shardRefs.current[i] = m)}
          scale={sh.scale}
          rotation={[sh.phase, sh.phase * 2, 0]}
        >
          {sh.detail === 1 ? (
            <icosahedronGeometry args={[1, 0]} />
          ) : (
            <octahedronGeometry args={[1, 0]} />
          )}
          <meshStandardMaterial
            ref={(m) => (matRefs.current[i] = m)}
            color="#0a141f"
            roughness={0.35}
            metalness={0.75}
            flatShading
          />
        </mesh>
      ))}
    </group>
  );
}

/* ------------------------- antigravity rising dust ------------------------ */
/** Fine dust streams upward through the field — gravity in reverse. */

function RisingDust({ look, count }: { look: LookRef; count: number }) {
  const points = useRef<THREE.Points>(null!);
  const data = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const speed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 6;
      pos[i * 3 + 1] = -2.6 + Math.random() * 5.2;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 6;
      speed[i] = 0.1 + Math.random() * 0.35;
    }
    return { pos, speed };
  }, [count]);

  useFrame(({ clock }, delta) => {
    const l = look.current;
    const arr = data.pos;
    for (let i = 0; i < count; i++) {
      arr[i * 3 + 1] += delta * data.speed[i] * (0.6 + l.energy * 0.6);
      if (arr[i * 3 + 1] > 2.8) {
        arr[i * 3 + 1] = -2.8;
        arr[i * 3] = (Math.random() - 0.5) * 6;
        arr[i * 3 + 2] = (Math.random() - 0.5) * 6;
      }
    }
    const geo = points.current.geometry.attributes.position as THREE.BufferAttribute;
    geo.needsUpdate = true;
    const mat = points.current.material as THREE.PointsMaterial;
    mat.color.copy(l.color);
    mat.opacity = 0.32 + Math.sin(clock.elapsedTime * 1.1) * 0.08 + l.flare * 0.25;
  });

  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.pos, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.014} transparent opacity={0.32} sizeAttenuation depthWrite={false} />
    </points>
  );
}

/* ------------------------------- atmosphere ------------------------------- */

const ATMO_VERT = /* glsl */ `
varying vec3 vNormal2;
varying vec3 vView;
void main() {
  vNormal2 = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;
const ATMO_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying vec3 vNormal2;
varying vec3 vView;
void main() {
  float fresnel = pow(1.0 - abs(dot(vNormal2, vView)), 2.6);
  gl_FragColor = vec4(uColor, fresnel * uIntensity);
}
`;

function Atmosphere({ look }: { look: LookRef }) {
  const uniforms = useMemo(
    () => ({ uColor: { value: new THREE.Color() }, uIntensity: { value: 0.8 } }),
    [],
  );
  useFrame(({ clock }) => {
    const l = look.current;
    uniforms.uColor.value.copy(l.color);
    uniforms.uIntensity.value =
      (0.65 + Math.sin(clock.elapsedTime * 1.7) * 0.12) * l.energy + l.flare * 1.4;
  });
  return (
    <mesh scale={1.32}>
      <sphereGeometry args={[1, 48, 48]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={ATMO_VERT}
        fragmentShader={ATMO_FRAG}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

/* ------------------------------ energy arcs ------------------------------- */

function EnergyArcs({ look }: { look: LookRef }) {
  const group = useRef<THREE.Group>(null!);
  const mats = useRef<THREE.MeshBasicMaterial[]>([]);

  const arcs = useMemo(() => {
    const out: THREE.TubeGeometry[] = [];
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.random() * Math.PI * 2;
      const start = new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.6, Math.sin(a) * 0.4).normalize();
      const end = new THREE.Vector3(Math.sin(b) * 0.5, Math.cos(b), Math.sin(b)).normalize();
      const mid = start.clone().add(end).normalize().multiplyScalar(1.5 + Math.random() * 0.4);
      const curve = new THREE.QuadraticBezierCurve3(
        start.multiplyScalar(0.95),
        mid,
        end.multiplyScalar(0.95),
      );
      out.push(new THREE.TubeGeometry(curve, 32, 0.006, 6, false));
    }
    return out;
  }, []);

  useFrame(({ clock }, delta) => {
    const l = look.current;
    group.current.rotation.y += delta * 0.25 * l.speed;
    group.current.rotation.x = Math.sin(clock.elapsedTime * 0.3) * 0.2;
    mats.current.forEach((m, i) => {
      if (!m) return;
      m.color.copy(l.color);
      // arcs flicker alive one at a time
      const phase = Math.sin(clock.elapsedTime * (0.9 + i * 0.23) + i * 2.1);
      m.opacity = Math.max(0, phase) * 0.5 * Math.min(1.5, l.energy) + l.flare * 0.3;
    });
  });

  return (
    <group ref={group}>
      {arcs.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshBasicMaterial
            ref={(m) => {
              if (m) mats.current[i] = m;
            }}
            transparent
            opacity={0}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
}

/* --------------------------------- rings ---------------------------------- */

function Ring({
  look, radius, tilt, speed, opacity,
}: { look: LookRef; radius: number; tilt: [number, number, number]; speed: number; opacity: number }) {
  const group = useRef<THREE.Group>(null!);
  const mat = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame((_, delta) => {
    const l = look.current;
    group.current.rotation.z += delta * speed * l.speed;
    mat.current.color.copy(l.color);
    mat.current.opacity = opacity * (0.55 + 0.25 * l.energy) + l.flare * 0.3;
  });
  return (
    <group ref={group} rotation={tilt}>
      <mesh>
        <torusGeometry args={[radius, 0.006, 8, 180]} />
        <meshBasicMaterial ref={mat} transparent opacity={opacity} depthWrite={false} />
      </mesh>
      <mesh position={[radius, 0, 0]}>
        <sphereGeometry args={[0.03, 10, 10]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.9} depthWrite={false} />
      </mesh>
    </group>
  );
}

/* ----------------------------- core particles ----------------------------- */

function CoreParticles({ look, count }: { look: LookRef; count: number }) {
  const points = useRef<THREE.Points>(null!);

  const positions = useMemo(() => {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 1.35 + Math.pow(Math.random(), 1.5) * 2.8;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.65;
      pos[i * 3 + 2] = r * Math.cos(phi);
    }
    return pos;
  }, [count]);

  useFrame(({ clock }, delta) => {
    const l = look.current;
    points.current.rotation.y += delta * 0.05 * l.speed;
    // particles lean away from the cursor — the field feels touchable
    points.current.rotation.x +=
      ((pointer.y * 0.25 - points.current.rotation.x) * delta) * 2;
    points.current.rotation.z +=
      ((-pointer.x * 0.2 - points.current.rotation.z) * delta) * 2;
    const mat = points.current.material as THREE.PointsMaterial;
    mat.color.copy(l.color);
    mat.opacity = 0.4 + Math.sin(clock.elapsedTime * 1.3) * 0.12 + l.flare * 0.3;
    mat.size = 0.016 + l.flare * 0.01;
  });

  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.016} transparent opacity={0.5} sizeAttenuation depthWrite={false} />
    </points>
  );
}

/* ------------------------- neural reasoning graph ------------------------- */
/** Grows while status === "thinking" — watching intelligence reason. */

function NeuralThinking({ look }: { look: LookRef }) {
  const NODES = 42;
  const group = useRef<THREE.Group>(null!);
  const lineMat = useRef<THREE.LineBasicMaterial>(null!);
  const nodeMat = useRef<THREE.PointsMaterial>(null!);
  const progress = useRef(0);

  const { nodePos, linePos, segCount } = useMemo(() => {
    const nodes: THREE.Vector3[] = [];
    for (let i = 0; i < NODES; i++) {
      const r = 1.6 + Math.random() * 1.3;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      nodes.push(
        new THREE.Vector3(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.sin(phi) * Math.sin(theta) * 0.8,
          r * Math.cos(phi),
        ),
      );
    }
    const np = new Float32Array(NODES * 3);
    nodes.forEach((n, i) => n.toArray(np, i * 3));
    // connect each node to its 2 nearest neighbours
    const segs: number[] = [];
    nodes.forEach((n, i) => {
      const dists = nodes
        .map((m, j) => ({ j, d: n.distanceTo(m) }))
        .filter((x) => x.j !== i)
        .sort((a, b) => a.d - b.d)
        .slice(0, 2);
      dists.forEach(({ j }) => {
        segs.push(n.x, n.y, n.z, nodes[j].x, nodes[j].y, nodes[j].z);
      });
    });
    return { nodePos: np, linePos: new Float32Array(segs), segCount: segs.length / 6 };
  }, []);

  const lineGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(linePos, 3));
    g.setDrawRange(0, 0);
    return g;
  }, [linePos]);

  useFrame(({ clock }, delta) => {
    const thinking = useJarvis.getState().status === "thinking";
    progress.current += ((thinking ? 1 : 0) - progress.current) * Math.min(1, delta * (thinking ? 1.2 : 3));
    const p = progress.current;
    group.current.visible = p > 0.02;
    if (!group.current.visible) return;
    group.current.rotation.y += delta * 0.35;
    // connections form progressively — the graph "grows"
    lineGeo.setDrawRange(0, Math.floor(segCount * p) * 2);
    const l = look.current;
    lineMat.current.color.copy(l.color);
    lineMat.current.opacity = 0.35 * p * (0.7 + Math.sin(clock.elapsedTime * 3) * 0.3);
    nodeMat.current.color.copy(l.color);
    nodeMat.current.opacity = 0.9 * p;
    nodeMat.current.size = 0.045 + Math.sin(clock.elapsedTime * 4) * 0.008;
  });

  return (
    <group ref={group} visible={false}>
      <points>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[nodePos, 3]} />
        </bufferGeometry>
        <pointsMaterial ref={nodeMat} size={0.045} transparent sizeAttenuation depthWrite={false} />
      </points>
      <lineSegments geometry={lineGeo}>
        <lineBasicMaterial ref={lineMat} transparent opacity={0} depthWrite={false} />
      </lineSegments>
    </group>
  );
}

/* ------------------------------- voice ring ------------------------------- */

function VoiceRing({ look }: { look: LookRef }) {
  const BARS = 96;
  const mesh = useRef<THREE.InstancedMesh>(null!);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const level = useRef(0);

  useFrame(({ clock }, delta) => {
    const s = useJarvis.getState();
    const active = s.listening || s.speaking;
    const target = s.listening
      ? micLevel.value
      : s.speaking
        ? 0.35 + Math.sin(clock.elapsedTime * 9) * 0.2 + Math.sin(clock.elapsedTime * 23) * 0.12
        : 0;
    level.current += (Math.max(0, target) - level.current) * Math.min(1, delta * 10);

    const l = look.current;
    const R = 1.55;
    for (let i = 0; i < BARS; i++) {
      const a = (i / BARS) * Math.PI * 2;
      const wob =
        Math.abs(Math.sin(a * 3 + clock.elapsedTime * 4)) * 0.6 +
        Math.abs(Math.sin(a * 7 - clock.elapsedTime * 6)) * 0.4;
      const h = 0.02 + level.current * wob * 0.5;
      dummy.position.set(Math.cos(a) * R, Math.sin(a) * R, 0);
      dummy.rotation.z = a + Math.PI / 2;
      dummy.scale.set(1, Math.max(0.01, h) * 30, 1);
      dummy.updateMatrix();
      mesh.current.setMatrixAt(i, dummy.matrix);
    }
    mesh.current.instanceMatrix.needsUpdate = true;
    const mat = mesh.current.material as THREE.MeshBasicMaterial;
    mat.color.copy(l.color);
    mat.opacity = active ? 0.75 : 0;
    mesh.current.visible = mat.opacity > 0.01;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, BARS]} rotation={[0.3, 0, 0]}>
      <boxGeometry args={[0.012, 0.01, 0.012]} />
      <meshBasicMaterial transparent opacity={0} blending={THREE.AdditiveBlending} depthWrite={false} />
    </instancedMesh>
  );
}

/* ----------------------------- knowledge graph ---------------------------- */
/** Memory facts orbit the core as glowing nodes when the Memory module is open. */

/**
 * Memory Palace — a navigable constellation of what JARVIS knows.
 * Entities extracted from memory facts become labeled hub stars; each fact
 * orbits its hub. Hover a node to read it, click to have JARVIS recall it.
 * Visible while the Memory panel is open.
 */

const ENTITY_STOP = new Set([
  "The", "A", "An", "I", "My", "He", "She", "They", "We", "You", "It", "His", "Her",
  "This", "That", "These", "Those", "Jarvis", "JARVIS", "User", "Is", "Are", "Was",
  "On", "In", "At", "And", "Or", "Of", "To", "For", "With", "From", "Has", "Have",
  "Their", "Its", "When", "Where", "What", "Who", "Not", "Also", "But",
]);

function extractPalace(facts: Array<{ text: string }>) {
  const counts = new Map<string, number>();
  const factEntities: string[][] = facts.map((f) => {
    const found = [...f.text.matchAll(/\b[A-Z][a-zA-Z]{2,}(?:\s[A-Z][a-zA-Z]{2,})?\b/g)]
      .map((m) => m[0])
      .filter((w) => !ENTITY_STOP.has(w.split(" ")[0]));
    for (const e of new Set(found)) counts.set(e, (counts.get(e) ?? 0) + 1);
    return found;
  });
  const hubs = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name]) => name);
  const hubIndex = new Map(hubs.map((h, i) => [h, i]));
  const assign = factEntities.map((es) => {
    for (const e of es) {
      const i = hubIndex.get(e);
      if (i !== undefined) return i;
    }
    return -1;
  });
  return { hubs, assign };
}

function makeLabelTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const g = c.getContext("2d")!;
  g.font = "600 44px ui-monospace, monospace";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.shadowColor = "#7dd3fc";
  g.shadowBlur = 16;
  g.fillStyle = "#c9ecff";
  g.fillText(text.slice(0, 20), 256, 64);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

let palaceTip: HTMLDivElement | null = null;
function showPalaceTip(text: string, x: number, y: number) {
  if (!palaceTip) {
    palaceTip = document.createElement("div");
    palaceTip.style.cssText =
      "position:fixed;z-index:60;max-width:320px;padding:8px 12px;border-radius:10px;" +
      "background:rgba(4,12,20,.92);border:1px solid rgba(125,211,252,.4);color:#c9ecff;" +
      "font:11px/1.5 ui-monospace,monospace;pointer-events:none;box-shadow:0 0 20px rgba(56,189,248,.25);";
    document.body.appendChild(palaceTip);
  }
  palaceTip.textContent = text;
  palaceTip.style.left = `${Math.min(x + 14, window.innerWidth - 340)}px`;
  palaceTip.style.top = `${Math.min(y + 14, window.innerHeight - 90)}px`;
  palaceTip.style.display = "block";
}
function hidePalaceTip() {
  if (palaceTip) palaceTip.style.display = "none";
  document.body.style.cursor = "";
}

function KnowledgeGraph({ look }: { look: LookRef }) {
  void look;
  const facts = useJarvis((s) => s.memoryFacts);
  const group = useRef<THREE.Group>(null!);
  const visible = useRef(0);

  const shown = useMemo(() => facts.slice(0, 60), [facts]);
  const { hubs, assign } = useMemo(() => extractPalace(shown), [shown]);

  const layout = useMemo(() => {
    const hubPos = hubs.map((_, i) => {
      const a = (i / Math.max(1, hubs.length)) * Math.PI * 2;
      return new THREE.Vector3(Math.cos(a) * 2.8, Math.sin(a * 2.3) * 0.9, Math.sin(a) * 2.8);
    });
    const factPos = shown.map((_, i) => {
      const h = assign[i];
      const base = h >= 0 ? hubPos[h] : new THREE.Vector3(0, 0.2, 0);
      const a = i * 2.399963; // golden angle — even spread
      const r = h >= 0 ? 0.72 + (i % 3) * 0.2 : 1.7 + (i % 5) * 0.28;
      return base
        .clone()
        .add(new THREE.Vector3(Math.cos(a) * r, Math.sin(a * 1.7) * 0.45, Math.sin(a) * r));
    });
    return { hubPos, factPos };
  }, [hubs, assign, shown]);

  const linePositions = useMemo(() => {
    const arr: number[] = [];
    layout.hubPos.forEach((p) => arr.push(0, 0, 0, p.x, p.y, p.z));
    layout.factPos.forEach((p, i) => {
      const h = assign[i];
      const b = h >= 0 ? layout.hubPos[h] : new THREE.Vector3(0, 0.2, 0);
      arr.push(b.x, b.y, b.z, p.x, p.y, p.z);
    });
    return new Float32Array(arr);
  }, [layout, assign]);

  const lineGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(linePositions, 3));
    return g;
  }, [linePositions]);

  const labelTextures = useMemo(() => hubs.map((h) => makeLabelTexture(h)), [hubs]);

  const recall = (prompt: string) => {
    hidePalaceTip();
    const st = useJarvis.getState();
    st.setActivePanel("chat");
    st.sendMessage(prompt);
  };

  useFrame((_, delta) => {
    const s = useJarvis.getState();
    const open = s.activePanel === "memory";
    visible.current += ((open ? 1 : 0) - visible.current) * Math.min(1, delta * 3);
    const v = visible.current;
    group.current.visible = v > 0.02;
    if (!group.current.visible) {
      if (!open) hidePalaceTip();
      return;
    }
    group.current.rotation.y += delta * 0.08;
    group.current.scale.setScalar(v);
  });

  return (
    <group ref={group} visible={false}>
      <lineSegments geometry={lineGeo}>
        <lineBasicMaterial color="#67d8f7" transparent opacity={0.2} depthWrite={false} />
      </lineSegments>

      {/* entity hub stars with labels */}
      {layout.hubPos.map((p, i) => (
        <group key={`hub-${hubs[i]}`} position={p.toArray()}>
          <mesh
            onClick={(e) => {
              e.stopPropagation();
              recall(`Tell me everything you remember about ${hubs[i]}.`);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              document.body.style.cursor = "pointer";
              showPalaceTip(`★ ${hubs[i]} — click to recall`, e.nativeEvent.clientX, e.nativeEvent.clientY);
            }}
            onPointerOut={hidePalaceTip}
          >
            <sphereGeometry args={[0.12, 16, 16]} />
            <meshBasicMaterial color="#9adcff" transparent opacity={0.95} depthWrite={false} />
          </mesh>
          <sprite position={[0, 0.3, 0]} scale={[1.5, 0.38, 1]}>
            <spriteMaterial map={labelTextures[i]} transparent depthWrite={false} opacity={0.9} />
          </sprite>
        </group>
      ))}

      {/* fact nodes orbiting their hubs */}
      {layout.factPos.map((p, i) => (
        <mesh
          key={shown[i].text.slice(0, 40) + i}
          position={p.toArray()}
          onClick={(e) => {
            e.stopPropagation();
            recall(`Recall this memory and tell me anything related: "${shown[i].text}"`);
          }}
          onPointerOver={(e) => {
            e.stopPropagation();
            document.body.style.cursor = "pointer";
            showPalaceTip(shown[i].text, e.nativeEvent.clientX, e.nativeEvent.clientY);
          }}
          onPointerOut={hidePalaceTip}
        >
          <sphereGeometry args={[0.055, 10, 10]} />
          <meshBasicMaterial color="#67d8f7" transparent opacity={0.8} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

/* -------------------------------- starfield ------------------------------- */

function Starfield({ count }: { count: number }) {
  const points = useRef<THREE.Points>(null!);
  /** immutable home positions — displaced copies are what render */
  const base = useMemo(() => {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 18 + Math.random() * 30;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = r * Math.cos(phi);
    }
    return pos;
  }, [count]);
  const positions = useMemo(() => base.slice(), [base]);
  /** per-star pull weight so the vortex has texture, not uniformity */
  const weights = useMemo(() => {
    const w = new Float32Array(count);
    for (let i = 0; i < count; i++) w[i] = 0.35 + Math.random() * 0.65;
    return w;
  }, [count]);

  const swirl = useRef(0); // extra rotation velocity from palm stirring
  const gather = useRef(0); // 0..1 — how far stars have converged to the hand
  const flare = useRef(0);

  useFrame(({ clock }, delta) => {
    const st = useJarvis.getState();
    const mat = points.current.material as THREE.PointsMaterial;

    // --- palm stir: open hand's horizontal motion swirls the whole sky
    if (handState.present && handState.open > 0.7 && !handState.pinch) {
      swirl.current += handState.vx * delta * 0.55;
    }
    swirl.current *= Math.pow(0.25, delta); // friction
    points.current.rotation.y += delta * 0.004 + swirl.current * delta;

    // --- pinch gather: stars converge toward the hand into a vortex
    const targetGather = handState.present && handState.pinch ? 1 : 0;
    gather.current += (targetGather - gather.current) * Math.min(1, delta * (targetGather ? 2.2 : 1.4));

    // --- summon flare: sky glints when JARVIS wakes
    flare.current += ((st.wakeFlare ? 1 : 0) - flare.current) * Math.min(1, delta * 4);

    const g = gather.current;
    if (g > 0.003) {
      // hand position → a point in front of the camera the stars stream toward
      const hx = (handState.x - 0.5) * 2;
      const hy = (0.5 - handState.y) * 2;
      const tx = hx * 14;
      const ty = 0.2 + hy * 8;
      const tz = -6;
      for (let i = 0; i < count; i++) {
        const k = g * weights[i] * 0.85;
        const j = i * 3;
        positions[j] = base[j] + (tx - base[j]) * k;
        positions[j + 1] = base[j + 1] + (ty - base[j + 1]) * k;
        positions[j + 2] = base[j + 2] + (tz - base[j + 2]) * k;
      }
      (points.current.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    } else if (positions[0] !== base[0]) {
      positions.set(base);
      (points.current.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }

    mat.size = 0.06 + g * 0.05 + flare.current * 0.06;
    mat.opacity =
      0.55 + Math.sin(clock.elapsedTime * 0.7) * 0.12 + g * 0.3 + flare.current * 0.35;
    mat.color.set(getTheme(st.settings.theme).star);
  });

  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.06} transparent opacity={0.55} sizeAttenuation depthWrite={false} />
    </points>
  );
}

/* --------------------------------- nebula --------------------------------- */

const NEBULA_FRAG = /* glsl */ `
${SNOISE}
uniform float uTime;
uniform vec3 uColor;
uniform vec3 uColor2;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 3.0;
  float n = snoise(vec3(p, uTime * 0.05)) * 0.5
          + snoise(vec3(p * 2.3, uTime * 0.08)) * 0.25
          + snoise(vec3(p * 5.1, uTime * 0.03)) * 0.125;
  n = smoothstep(-0.2, 0.9, n);
  float edge = smoothstep(0.5, 0.12, distance(vUv, vec2(0.5)));
  vec3 col = mix(uColor, uColor2, n);
  gl_FragColor = vec4(col, n * edge * uOpacity);
}
`;
const NEBULA_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

function NebulaPlane({
  position, scale, speed, opacity,
}: { position: [number, number, number]; scale: number; speed: number; opacity: number }) {
  const uniforms = useMemo(
    () => ({
      uTime: { value: Math.random() * 100 },
      uOpacity: { value: opacity },
      uColor: { value: new THREE.Color() },
      uColor2: { value: new THREE.Color() },
    }),
    [opacity],
  );
  useFrame((_, delta) => {
    uniforms.uTime.value += delta * speed;
    const t = getTheme(useJarvis.getState().settings.theme);
    uniforms.uColor.value.set(t.accent).multiplyScalar(0.5);
    uniforms.uColor2.value.set(t.accent2).multiplyScalar(0.5);
  });
  return (
    <mesh position={position} scale={scale}>
      <planeGeometry args={[1, 1]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={NEBULA_VERT}
        fragmentShader={NEBULA_FRAG}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

/* --------------------------------- aurora --------------------------------- */

const AURORA_VERT = /* glsl */ `
${SNOISE}
uniform float uTime;
varying vec2 vUv;
varying float vWave;
void main() {
  vUv = uv;
  vec3 p = position;
  float w = snoise(vec3(uv.x * 2.5, uTime * 0.12, 0.0));
  p.y += w * 1.4;
  p.z += snoise(vec3(uv.x * 1.5, uTime * 0.07, 5.0)) * 0.8;
  vWave = w;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;
const AURORA_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uColor2;
varying vec2 vUv;
varying float vWave;
void main() {
  float band = smoothstep(0.0, 0.5, vUv.y) * smoothstep(1.0, 0.5, vUv.y);
  vec3 col = mix(uColor, uColor2, vUv.x + vWave * 0.3);
  gl_FragColor = vec4(col, band * 0.16);
}
`;

function Aurora() {
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uColor: { value: new THREE.Color() },
      uColor2: { value: new THREE.Color() },
    }),
    [],
  );
  useFrame((_, delta) => {
    uniforms.uTime.value += delta;
    const t = getTheme(useJarvis.getState().settings.theme);
    uniforms.uColor.value.set(t.accent);
    uniforms.uColor2.value.set(t.accent2);
  });
  return (
    <mesh position={[0, 5, -16]} rotation={[0.3, 0, -0.08]}>
      <planeGeometry args={[46, 7, 96, 8]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={AURORA_VERT}
        fragmentShader={AURORA_FRAG}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

/* --------------------------------- scene ---------------------------------- */

function World({ quality }: { quality: "high" | "low" }) {
  const look = useLook();
  const coreStyle = useJarvis((s) => s.settings.coreStyle);
  const particleCount = quality === "high" ? 14000 : 4000;
  const starCount = quality === "high" ? 5000 : 1500;

  return (
    <>
      <ambientLight intensity={0.3} />
      <pointLight position={[5, 4, 5]} intensity={24} color="#ffffff" />

      {/* environment */}
      <Starfield count={starCount} />
      <NebulaPlane position={[-7, 3, -12]} scale={22} speed={1} opacity={0.5} />
      <NebulaPlane position={[8, -4, -14]} scale={26} speed={0.7} opacity={0.4} />
      <Aurora />

      {/* the AI core */}
      <group position={[0, 0.15, 0]}>
        {coreStyle === "antigravity" && (
          <>
            <AntigravityCore look={look} />
            <RisingDust look={look} count={quality === "high" ? 1600 : 500} />
            <Atmosphere look={look} />
            <EnergyArcs look={look} />
            <Ring look={look} radius={1.75} tilt={[Math.PI / 2.4, 0, 0]} speed={0.45} opacity={0.5} />
            <Ring look={look} radius={2.05} tilt={[Math.PI / 1.7, 0.6, 0]} speed={-0.28} opacity={0.32} />
            <Ring look={look} radius={2.35} tilt={[Math.PI / 3.2, -0.4, 0.3]} speed={0.18} opacity={0.18} />
            <VoiceRing look={look} />
          </>
        )}
        <CoreParticles look={look} count={particleCount} />
        <NeuralThinking look={look} />
        <KnowledgeGraph look={look} />
      </group>

      <CameraRig />
    </>
  );
}

export default function JarvisScene() {
  const quality = useJarvis((s) => s.settings.quality);
  // Auto now maps to the light profile — the full-fat scene competes with
  // local model inference for the GPU. Pick "High" in Settings to opt in.
  const q: "high" | "low" = quality === "high" ? "high" : "low";

  return (
    <div className="fixed inset-0 z-0">
      <Canvas
        camera={{ position: [0, 0.2, 6.4], fov: 42 }}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        dpr={q === "high" ? [1, 1.75] : 1}
      >
        <World quality={q} />
      </Canvas>
    </div>
  );
}
