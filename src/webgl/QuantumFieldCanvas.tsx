import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ScannerStage } from '../types';

interface StagePalette {
  colorA: THREE.Color;
  colorB: THREE.Color;
  speed: number;
}

const STAGE_PALETTES: Record<ScannerStage, StagePalette> = {
  profile: { colorA: new THREE.Color('#8B5CF6'), colorB: new THREE.Color('#C4B5FD'), speed: 0.55 },
  scanning: { colorA: new THREE.Color('#A78BFA'), colorB: new THREE.Color('#0066CC'), speed: 1.7 },
  results: { colorA: new THREE.Color('#6EE7B7'), colorB: new THREE.Color('#A78BFA'), speed: 0.8 },
  'auto-applying': { colorA: new THREE.Color('#6EE7B7'), colorB: new THREE.Color('#F0ABFC'), speed: 2.3 },
};

const WAVE_VERT = `
uniform float uTime;
uniform float uSpeed;
uniform float uIntensity;
varying vec2 vUv;
varying float vElev;
void main() {
  vUv = uv;
  vec3 pos = position;
  float t = uTime * uSpeed;
  float wave =
    sin(pos.x * 2.2 + t) * 0.35 +
    sin(pos.y * 3.1 + t * 1.3) * 0.22 +
    sin((pos.x + pos.y) * 1.4 + t * 0.7) * 0.3;
  pos.z += wave * uIntensity;
  vElev = wave;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
}
`;

const WAVE_FRAG = `
precision highp float;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uOpacity;
varying vec2 vUv;
varying float vElev;
void main() {
  float mixv = smoothstep(-0.9, 0.9, vElev);
  vec3 col = mix(uColorA, uColorB, mixv);
  float edgeFade = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x)
                 * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
  gl_FragColor = vec4(col, uOpacity * edgeFade * (0.5 + 0.5 * mixv));
}
`;

const PARTICLE_VERT = `
uniform float uTime;
uniform float uSpeed;
attribute float aSize;
attribute float aPhase;
varying float vPhase;
void main() {
  vPhase = aPhase;
  vec3 pos = position;
  float t = uTime * uSpeed;
  pos.x += sin(t * 0.6 + aPhase * 6.2831) * 0.35;
  pos.y += cos(t * 0.4 + aPhase * 4.0) * 0.3;
  pos.z += sin(t * 0.5 + aPhase * 9.0) * 0.25;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  gl_PointSize = aSize * (140.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}
`;

const PARTICLE_FRAG = `
precision highp float;
uniform vec3 uColorA;
uniform vec3 uColorB;
varying float vPhase;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float alpha = smoothstep(0.5, 0.0, d) * 0.85;
  vec3 col = mix(uColorA, uColorB, fract(vPhase * 3.7));
  gl_FragColor = vec4(col, alpha);
}
`;

const RING_FRAG = `
precision highp float;
uniform vec3 uColorA;
uniform float uTime;
uniform float uSpeed;
varying vec2 vUv;
void main() {
  float pulse = 0.55 + 0.45 * sin(uTime * uSpeed * 2.0);
  float edge = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.65, vUv.y);
  gl_FragColor = vec4(uColorA, edge * pulse * 0.5);
}
`;

const RING_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export function QuantumFieldCanvas({ stage, intensity = 1 }: { stage: ScannerStage; intensity?: number }) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const stageRef = useRef(stage);
  stageRef.current = stage;

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let renderer: THREE.WebGLRenderer | null = null;
    let raf = 0;
    let disposed = false;

    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      setWebglFailed(true);
      return;
    }

    try {
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(55, mount.clientWidth / Math.max(1, mount.clientHeight), 0.1, 100);
      camera.position.set(0, 0.6, 5.2);
      camera.lookAt(0, 0, 0);

      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(mount.clientWidth, mount.clientHeight);
      mount.appendChild(renderer.domElement);

      const palette = STAGE_PALETTES[stageRef.current];
      const shared = {
        uTime: { value: 0 },
        uSpeed: { value: palette.speed },
        uIntensity: { value: intensity },
      };
      const colorA = { value: palette.colorA.clone() };
      const colorB = { value: palette.colorB.clone() };

      // Wave field mesh
      const waveGeo = new THREE.PlaneGeometry(14, 9, 90, 56);
      const waveMat = new THREE.ShaderMaterial({
        vertexShader: WAVE_VERT,
        fragmentShader: WAVE_FRAG,
        wireframe: true,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: shared.uTime,
          uSpeed: shared.uSpeed,
          uIntensity: shared.uIntensity,
          uColorA: colorA,
          uColorB: colorB,
          uOpacity: { value: 0.10 },
        },
      });
      const wave = new THREE.Mesh(waveGeo, waveMat);
      wave.rotation.x = -Math.PI / 3.4;
      wave.position.y = -1.1;
      scene.add(wave);

      // Orbital particles
      const COUNT = 340;
      const positions = new Float32Array(COUNT * 3);
      const sizes = new Float32Array(COUNT);
      const phases = new Float32Array(COUNT);
      for (let i = 0; i < COUNT; i++) {
        const r = 1.6 + Math.random() * 3.4;
        const theta = Math.random() * Math.PI * 2;
        positions[i * 3] = Math.cos(theta) * r;
        positions[i * 3 + 1] = (Math.random() - 0.4) * 2.4;
        positions[i * 3 + 2] = Math.sin(theta) * r * 0.7 - 0.5;
        sizes[i] = 2 + Math.random() * 5;
        phases[i] = Math.random();
      }
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      pGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
      pGeo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
      const pMat = new THREE.ShaderMaterial({
        vertexShader: PARTICLE_VERT,
        fragmentShader: PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uTime: shared.uTime, uSpeed: shared.uSpeed, uColorA: colorA, uColorB: colorB },
      });
      const particles = new THREE.Points(pGeo, pMat);
      scene.add(particles);

      // Scanner sweep ring
      const ringGeo = new THREE.RingGeometry(1.9, 2.35, 96);
      const ringMat = new THREE.ShaderMaterial({
        vertexShader: RING_VERT,
        fragmentShader: RING_FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uColorA: colorA, uTime: shared.uTime, uSpeed: shared.uSpeed },
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(0, 0.35, -0.8);
      scene.add(ring);

      const clock = new THREE.Clock();
      const targetA = new THREE.Color();
      const targetB = new THREE.Color();
      let currentStage = stageRef.current;

      const animate = () => {
        if (disposed) return;
        raf = requestAnimationFrame(animate);

        if (stageRef.current !== currentStage) {
          currentStage = stageRef.current;
        }
        const p = STAGE_PALETTES[currentStage];
        targetA.copy(p.colorA);
        targetB.copy(p.colorB);
        colorA.value.lerp(targetA, 0.03);
        colorB.value.lerp(targetB, 0.03);
        shared.uSpeed.value += (p.speed - shared.uSpeed.value) * 0.03;

        shared.uTime.value = clock.getElapsedTime();
        ring.rotation.z += 0.002 * shared.uSpeed.value;
        particles.rotation.y += 0.0006 * shared.uSpeed.value;
        renderer!.render(scene, camera);
      };
      animate();

      const onResize = () => {
        if (!mount || !renderer) return;
        camera.aspect = mount.clientWidth / Math.max(1, mount.clientHeight);
        camera.updateProjectionMatrix();
        renderer.setSize(mount.clientWidth, mount.clientHeight);
      };
      window.addEventListener('resize', onResize);

      return () => {
        disposed = true;
        cancelAnimationFrame(raf);
        window.removeEventListener('resize', onResize);
        waveGeo.dispose();
        waveMat.dispose();
        pGeo.dispose();
        pMat.dispose();
        ringGeo.dispose();
        ringMat.dispose();
        renderer?.dispose();
        if (renderer?.domElement.parentElement === mount) {
          mount.removeChild(renderer.domElement);
        }
      };
    } catch {
      setWebglFailed(true);
      renderer?.dispose();
      return;
    }
  }, [intensity]);

  if (webglFailed) {
    return (
      <div
        className="absolute inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse 80% 60% at 30% 20%, rgba(99,102,241,0.14), transparent), ' +
            'radial-gradient(ellipse 70% 50% at 75% 80%, rgba(34,211,238,0.1), transparent), #F8F9FA',
        }}
      />
    );
  }

  return (
    <div className="absolute inset-0 -z-10 overflow-hidden">
      <div ref={mountRef} className="absolute inset-0" />
      <div className="absolute inset-0 grid-overlay pointer-events-none" />
    </div>
  );
}
