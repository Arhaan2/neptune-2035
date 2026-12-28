import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  BackSide,
  Color,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
} from 'three';
import { BLUE_HOUR } from './materials';

// Colors enter as sRGB CSS values and Color converts them to the renderer's linear
// working space. Both custom shaders use Three's tone/output chunks exactly once.
const skyRadiance = /* glsl */ `
  uniform vec3 zenith;
  uniform vec3 horizon;
  uniform vec3 lowSky;
  const vec3 twilight = vec3(-0.88, 0.035, -0.47);
  vec3 duskRadiance(vec3 direction) {
    float height = max(direction.y, 0.0);
    float haze = exp(-height * 5.5);
    vec3 sky = mix(zenith, horizon, haze);
    sky = mix(lowSky, sky, smoothstep(-0.16, 0.02, direction.y));
    // The same horizon light appears in the sky, on the water and in metal.
    float glow = pow(max(dot(direction, twilight), 0.0), 12.0);
    sky += vec3(0.41, 0.27, 0.19) * glow * haze * haze;
    return sky;
  }
`;

const skyVertex = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

function makeSkyMaterial(reflectionFill = false) {
  return new ShaderMaterial({
    name: reflectionFill ? 'BlueHourReflectionEnvironment' : 'BlueHourSky',
    side: BackSide,
    depthWrite: false,
    uniforms: {
      zenith: { value: new Color(BLUE_HOUR.skyZenith) },
      horizon: { value: new Color(BLUE_HOUR.skyHorizon) },
      lowSky: { value: new Color(BLUE_HOUR.skyLow) },
      reflectionFill: { value: reflectionFill ? 1 : 0 },
    },
    vertexShader: skyVertex,
    fragmentShader: /* glsl */ `
      varying vec3 vDirection;
      uniform float reflectionFill;
      ${skyRadiance}
      void main() {
        vec3 direction = normalize(vDirection);
        vec3 radiance = duskRadiance(direction);
        // Shallow layers of marine haze, fixed to the horizon as the view turns.
        float drift = 0.009 * sin(7.0 * direction.x + 4.0 * direction.z)
                    + 0.003 * sin(21.0 * direction.z - 13.0 * direction.x);
        float band = direction.y + drift;
        radiance *= 1.0 - 0.14 * (1.0 - smoothstep(0.0, 0.022, abs(band - 0.065)))
                        - 0.08 * (1.0 - smoothstep(0.0, 0.008, abs(band - 0.039)));
        // Wide, soft studio-like sky fill gives brushed metal a readable highlight.
        // This is prepared once in the local reflection map, never rendered per asset.
        float softbox = pow(max(dot(direction, normalize(vec3(-0.6, 0.75, 0.25))), 0.0), 10.0);
        radiance += reflectionFill * (vec3(0.12, 0.16, 0.21) + vec3(1.3, 1.38, 1.45) * softbox);
        gl_FragColor = vec4(radiance, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function ReflectionEnvironment() {
  const get = useThree((state) => state.get);
  useEffect(() => {
    const { gl, scene } = get();
    const capture = new Scene();
    const geometry = new SphereGeometry(10, 24, 12);
    const material = makeSkyMaterial(true);
    capture.add(new Mesh(geometry, material));
    const generator = new PMREMGenerator(gl);
    // One bounded local 128px capture. PMREM captures linear radiance, without
    // display tone mapping; the final standard materials apply that conversion.
    const environment = generator.fromScene(capture, 0.06, 0.1, 30, {
      size: 128,
    });
    generator.dispose();
    geometry.dispose();
    material.dispose();
    const previousEnvironment = scene.environment;
    const previousIntensity = scene.environmentIntensity;
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.95;
    return () => {
      if (scene.environment === environment.texture) {
        scene.environment = previousEnvironment;
        scene.environmentIntensity = previousIntensity;
      }
      environment.dispose();
    };
  }, [get]);
  return null;
}

function DuskSky({ radius }: { radius: number }) {
  const material = useMemo(() => makeSkyMaterial(), []);
  useEffect(() => () => material.dispose(), [material]);
  return (
    <mesh material={material} renderOrder={-100} name="blue-hour-sky">
      <sphereGeometry args={[Math.max(1800, radius * 15), 32, 16]} />
    </mesh>
  );
}

const oceanVertex = /* glsl */ `
  varying vec3 vWorldPosition;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const oceanFragment = /* glsl */ `
  uniform float time;
  uniform vec3 waterTint;
  varying vec3 vWorldPosition;
  ${skyRadiance}
  // Four lattice samples in parallel. Smoothly fade the slopes before the
  // sample spacing becomes subpixel, leaving the horizon and waterline stable.
  float ripples(vec2 p) {
    vec2 cell = floor(p);
    vec2 t = smoothstep(vec2(0.0), vec2(1.0), fract(p));
    vec4 n = fract(dot(cell, vec2(0.1031, 0.1137)) + vec4(0.0, 0.1031, 0.1137, 0.2168));
    n *= n + 33.33;
    n = fract(n * (n + n)) - 0.5;
    vec2 row = mix(n.xz, n.yw, t.x);
    vec2 width = fwidth(p);
    return mix(row.x, row.y, t.y) * (1.0 - smoothstep(0.28, 1.25, max(width.x, width.y)));
  }
  void main() {
    vec2 wind = mat2(0.96, 0.28, -0.28, 0.96) * vWorldPosition.xz;
    float swell = ripples(wind * vec2(0.22, 0.68) + vec2(0.0, time * 0.12));
    float chop = ripples(wind * vec2(0.83, 1.75) + vec2(time * 0.16, -time * 0.12));
    vec3 normal = normalize(vec3(0.10 * chop, 1.0, 0.09 * swell + 0.075 * chop));
    vec3 viewDirection = normalize(cameraPosition - vWorldPosition);
    vec3 reflected = reflect(-viewDirection, normal);
    float fresnel = 0.028 + 0.85 * pow(1.0 - max(dot(viewDirection, normal), 0.0), 4.2);
    vec3 reflection = duskRadiance(reflected);
    vec3 color = mix(waterTint * vec3(1.0, 1.65, 1.55), reflection, fresnel);
    // Restrained broad sheen, with no hard mirror or synthetic reflected campus.
    float sheen = pow(max(dot(reflected, twilight), 0.0), 72.0);
    color += vec3(0.17, 0.15, 0.13) * sheen;
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function DuskOcean({ radius, quiet }: { radius: number; quiet: boolean }) {
  const ref = useRef<Mesh>(null);
  const material = useMemo(
    () =>
      new ShaderMaterial({
        name: 'BlueHourOcean',
        uniforms: {
          time: { value: 0 },
          waterTint: { value: new Color(BLUE_HOUR.ocean) },
          zenith: { value: new Color(BLUE_HOUR.skyZenith) },
          horizon: { value: new Color(BLUE_HOUR.skyHorizon) },
          lowSky: { value: new Color(BLUE_HOUR.skyLow) },
        },
        vertexShader: oceanVertex,
        fragmentShader: oceanFragment,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame((_, dt) => {
    const current = ref.current?.material as ShaderMaterial | undefined;
    if (current && !quiet && !document.hidden)
      current.uniforms.time.value += Math.min(dt, 0.05);
  });
  return (
    <mesh
      ref={ref}
      name="blue-hour-ocean"
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0, 0]}
      material={material}
    >
      <planeGeometry
        args={[Math.max(20000, radius * 50), Math.max(20000, radius * 50)]}
      />
    </mesh>
  );
}

/** Cosmetic environment only. No resource, motion, or timing enters the solver. */
export function BlueHourEnvironment({
  radius,
  quiet,
}: {
  radius: number;
  quiet: boolean;
}) {
  return (
    <>
      <ReflectionEnvironment />
      <DuskSky radius={radius} />
      <DuskOcean radius={radius} quiet={quiet} />
      <hemisphereLight args={['#D4E3F0', '#3D5366', 1.15]} />
      <directionalLight
        position={[-80, 110, 40]}
        intensity={2.2}
        color="#EDF3F7"
      />
      <directionalLight
        position={[70, 35, -80]}
        intensity={0.9}
        color="#91ADC9"
      />
    </>
  );
}
