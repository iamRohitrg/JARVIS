/**
 * The JARVIS core — animated 3D holographic orb, v2.
 *
 *  • Fresnel-shader atmosphere with soft rim glow
 *  • State-driven color + motion (idle / listening / thinking / speaking / offline)
 *  • Audio-reactive: the core physically pulses with your voice while listening
 *  • Wake-word flare: say "Jarvis" → the orb flashes and leans in
 *  • Orbiting particle field, gyroscopic rings, energy shards
 */
import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { useJarvis } from "@/store";
import { micLevel } from "@/engines/audio";

/* ------------------------- state → look mapping -------------------------- */

const LOOKS = {
  offline: { color: new THREE.Color("#3b4a5c"), speed: 0.3, energy: 0.3 },
  idle: { color: new THREE.Color("#22d3ee"), speed: 1.0, energy: 1.0 },
  listening: { color: new THREE.Color("#a5f3fc"), speed: 2.0, energy: 1.9 },
  thinking: { color: new THREE.Color("#818cf8"), speed: 3.2, energy: 2.4 },
  speaking: { color: new THREE.Color("#fcd34d"), speed: 1.6, energy: 1.7 },
} as const;

function currentLook() {
  const s = useJarvis.getState();
  if (s.listening) return LOOKS.listening;
  if (s.speaking) return LOOKS.speaking;
  if (s.status === "thinking") return LOOKS.thinking;
  if (s.status === "offline") return LOOKS.offline;
  return LOOKS.idle;
}

interface Look {
  color: THREE.Color;
  speed: number;
  energy: number;
  flare: number;
}

/** Smoothly-interpolated shared look, updated once per frame. */
function useLook() {
  const look = useRef<Look>({ color: new THREE.Color("#22d3ee"), speed: 1, energy: 1, flare: 0 });
  useFrame((_, delta) => {
    const target = currentLook();
    const l = look.current;
    l.color.lerp(target.color, Math.min(1, delta * 4));
    l.speed += (target.speed - l.speed) * Math.min(1, delta * 4);
    l.energy += (target.energy - l.energy) * Math.min(1, delta * 4);
    const flareTarget = useJarvis.getState().wakeFlare ? 1 : 0;
    l.flare += (flareTarget - l.flare) * Math.min(1, delta * (flareTarget ? 10 : 2.5));
  });
  return look;
}

type LookRef = React.MutableRefObject<Look>;

/* ------------------------------ fresnel glow ----------------------------- */

const FRESNEL_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const FRESNEL_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float fresnel = pow(1.0 - abs(dot(vNormal, vView)), 2.5);
    gl_FragColor = vec4(uColor, fresnel * uIntensity);
  }
`;

function Atmosphere({ look }: { look: LookRef }) {
  const uniforms = useMemo(
    () => ({ uColor: { value: new THREE.Color("#22d3ee") }, uIntensity: { value: 0.9 } }),
    [],
  );
  useFrame(({ clock }) => {
    const l = look.current;
    uniforms.uColor.value.copy(l.color);
    uniforms.uIntensity.value =
      (0.75 + Math.sin(clock.elapsedTime * 1.8) * 0.15) * l.energy + l.flare * 1.6;
  });
  return (
    <mesh scale={1.45}>
      <sphereGeometry args={[1, 48, 48]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={FRESNEL_VERT}
        fragmentShader={FRESNEL_FRAG}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

/* -------------------------------- nucleus -------------------------------- */

function Nucleus({ look }: { look: LookRef }) {
  const mesh = useRef<THREE.Mesh>(null!);
  const mat = useRef<THREE.MeshStandardMaterial>(null!);

  useFrame(({ clock }) => {
    const l = look.current;
    const t = clock.elapsedTime;
    const listening = useJarvis.getState().listening;
    // audio-reactive while listening, gentle breathing otherwise
    const voice = listening ? micLevel.value * 0.35 : 0;
    const breathe = Math.sin(t * (1.1 + l.speed * 0.6)) * 0.04 * l.energy;
    mesh.current.scale.setScalar(0.6 * (1 + breathe + voice) + l.flare * 0.08);
    mat.current.emissive.copy(l.color);
    mat.current.emissiveIntensity = 1.3 * l.energy + voice * 4 + l.flare * 2.5;
  });

  return (
    <mesh ref={mesh}>
      <sphereGeometry args={[1, 48, 48]} />
      <meshStandardMaterial ref={mat} color="#020a12" roughness={0.2} metalness={0.85} />
    </mesh>
  );
}

/* ----------------------------- wireframe shell --------------------------- */

function Shell({ look }: { look: LookRef }) {
  const outer = useRef<THREE.Mesh>(null!);
  const inner = useRef<THREE.Mesh>(null!);
  const outerMat = useRef<THREE.MeshBasicMaterial>(null!);
  const innerMat = useRef<THREE.MeshBasicMaterial>(null!);

  useFrame(({ clock }, delta) => {
    const l = look.current;
    const t = clock.elapsedTime;
    outer.current.rotation.y += delta * 0.12 * l.speed;
    outer.current.rotation.x = Math.sin(t * 0.2) * 0.25;
    inner.current.rotation.y -= delta * 0.22 * l.speed;
    inner.current.rotation.z += delta * 0.06 * l.speed;
    outerMat.current.color.copy(l.color);
    innerMat.current.color.copy(l.color);
    outerMat.current.opacity = 0.16 + 0.05 * l.energy + l.flare * 0.25;
    innerMat.current.opacity = 0.22 + 0.06 * l.energy;
    const voice = useJarvis.getState().listening ? micLevel.value * 0.12 : 0;
    outer.current.scale.setScalar(1 + voice);
  });

  return (
    <>
      <mesh ref={outer}>
        <icosahedronGeometry args={[1.28, 2]} />
        <meshBasicMaterial ref={outerMat} wireframe transparent opacity={0.2} />
      </mesh>
      <mesh ref={inner}>
        <icosahedronGeometry args={[0.95, 1]} />
        <meshBasicMaterial ref={innerMat} wireframe transparent opacity={0.28} />
      </mesh>
    </>
  );
}

/* --------------------------------- rings --------------------------------- */

function Ring({
  look,
  radius,
  tilt,
  speed,
  opacity,
}: {
  look: LookRef;
  radius: number;
  tilt: [number, number, number];
  speed: number;
  opacity: number;
}) {
  const group = useRef<THREE.Group>(null!);
  const mat = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame((_, delta) => {
    const l = look.current;
    group.current.rotation.z += delta * speed * l.speed;
    mat.current.color.copy(l.color);
    mat.current.opacity = opacity * (0.6 + 0.2 * l.energy) + l.flare * 0.3;
  });
  return (
    <group ref={group} rotation={tilt}>
      <mesh>
        <torusGeometry args={[radius, 0.007, 8, 160]} />
        <meshBasicMaterial ref={mat} transparent opacity={opacity} />
      </mesh>
      {/* orbit node — small glowing bead riding the ring */}
      <mesh position={[radius, 0, 0]}>
        <sphereGeometry args={[0.035, 12, 12]} />
        <meshBasicMaterial color="#e0fbff" transparent opacity={0.9} />
      </mesh>
    </group>
  );
}

/* ------------------------------- particles ------------------------------- */

function Particles({ look }: { look: LookRef }) {
  const points = useRef<THREE.Points>(null!);
  const COUNT = 1200;

  const positions = useMemo(() => {
    const pos = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      const r = 1.7 + Math.pow(Math.random(), 1.6) * 2.6;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.7; // subtle disc flattening
      pos[i * 3 + 2] = r * Math.cos(phi);
    }
    return pos;
  }, []);

  useFrame(({ clock }, delta) => {
    const l = look.current;
    points.current.rotation.y += delta * 0.04 * l.speed;
    points.current.rotation.x = Math.sin(clock.elapsedTime * 0.1) * 0.1;
    const mat = points.current.material as THREE.PointsMaterial;
    mat.color.copy(l.color);
    mat.opacity = 0.45 + Math.sin(clock.elapsedTime * 1.4) * 0.15 + l.flare * 0.3;
    mat.size = 0.018 + l.flare * 0.012;
  });

  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial size={0.018} transparent opacity={0.55} sizeAttenuation depthWrite={false} />
    </points>
  );
}

/* ------------------------------ energy shards ---------------------------- */

function Shards({ look }: { look: LookRef }) {
  const group = useRef<THREE.Group>(null!);
  const mats = useRef<THREE.MeshBasicMaterial[]>([]);
  const shards = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        angle: (i / 14) * Math.PI * 2,
        radius: 1.5 + (i % 3) * 0.12,
        len: 0.1 + (i % 4) * 0.06,
      })),
    [],
  );

  useFrame((_, delta) => {
    const l = look.current;
    group.current.rotation.y -= delta * 0.3 * l.speed;
    mats.current.forEach((m, i) => {
      if (m) {
        m.color.copy(l.color);
        m.opacity = (0.25 + ((i * 37) % 10) / 25) * Math.min(1.4, l.energy) * 0.6 + l.flare * 0.35;
      }
    });
  });

  return (
    <group ref={group} rotation={[0.4, 0, 0.15]}>
      {shards.map((s, i) => (
        <mesh
          key={i}
          position={[Math.cos(s.angle) * s.radius, 0, Math.sin(s.angle) * s.radius]}
          rotation={[0, -s.angle, 0]}
        >
          <boxGeometry args={[s.len, 0.012, 0.012]} />
          <meshBasicMaterial
            ref={(m) => {
              if (m) mats.current[i] = m;
            }}
            transparent
            opacity={0.4}
          />
        </mesh>
      ))}
    </group>
  );
}

/* --------------------------------- scene --------------------------------- */

function Scene() {
  const look = useLook();
  return (
    <>
      <ambientLight intensity={0.35} />
      <pointLight position={[4, 4, 4]} intensity={28} color="#67e8f9" />
      <pointLight position={[-4, -2, -3]} intensity={10} color="#38bdf8" />
      <Atmosphere look={look} />
      <Nucleus look={look} />
      <Shell look={look} />
      <Ring look={look} radius={1.78} tilt={[Math.PI / 2.4, 0, 0]} speed={0.45} opacity={0.5} />
      <Ring look={look} radius={2.08} tilt={[Math.PI / 1.7, 0.6, 0]} speed={-0.28} opacity={0.32} />
      <Ring look={look} radius={2.35} tilt={[Math.PI / 3.2, -0.4, 0.3]} speed={0.18} opacity={0.18} />
      <Particles look={look} />
      <Shards look={look} />
    </>
  );
}

/* ------------------------------- component ------------------------------- */

export default function Orb({ size = 260 }: { size?: number }) {
  const listening = useJarvis((s) => s.listening);
  const speaking = useJarvis((s) => s.speaking);
  const status = useJarvis((s) => s.status);
  const wakeFlare = useJarvis((s) => s.wakeFlare);

  const label = listening
    ? "listening"
    : speaking
      ? "speaking"
      : status === "thinking"
        ? "processing"
        : "";

  return (
    <div style={{ width: size, height: size }} className="relative mx-auto">
      {/* soft halo behind the canvas */}
      <div
        className="absolute inset-0 rounded-full blur-3xl transition-all duration-700"
        style={{
          background: `radial-gradient(circle, ${
            listening
              ? "rgba(165,243,252,0.34)"
              : speaking
                ? "rgba(252,211,77,0.25)"
                : status === "thinking"
                  ? "rgba(129,140,248,0.3)"
                  : "rgba(34,211,238,0.2)"
          }, transparent 65%)`,
        }}
      />

      {/* wake / listening ripple rings */}
      {(listening || wakeFlare) && (
        <>
          <div className="orb-ripple" />
          <div className="orb-ripple" style={{ animationDelay: "0.5s" }} />
          <div className="orb-ripple" style={{ animationDelay: "1s" }} />
        </>
      )}

      <Canvas
        camera={{ position: [0, 0, 5.2], fov: 45 }}
        gl={{ antialias: true, alpha: true }}
        dpr={[1, 2]}
      >
        <Scene />
      </Canvas>

      {/* state readout under the core */}
      {label && (
        <div className="absolute -bottom-1 inset-x-0 text-center pointer-events-none">
          <span
            className={`text-[9px] uppercase tracking-[0.5em] ${
              listening ? "text-cyan-200" : speaking ? "text-amber-200" : "text-indigo-300"
            } animate-pulse`}
          >
            {label}
          </span>
        </div>
      )}
    </div>
  );
}
