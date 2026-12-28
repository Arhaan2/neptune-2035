import type { Asset, EquipmentState } from '../../twin/types';
import type { MeshStandardMaterial } from 'three';

/** Art-direction values only: these are not measured material properties. */
export const BLUE_HOUR = Object.freeze({
  pearl: '#E8EEF0',
  silver: '#AEBBC4',
  structure: '#273541',
  ocean: '#102735',
  deck: '#65747E',
  cabinet: '#BBC7CD',
  rack: '#23313D',
  insert: '#15232E',
  selection: '#83D5E8',
  warning: '#F0BE72',
  failure: '#F27B79',
  maintenance: '#BCA786',
  isolated: '#687C8B',
  starting: '#F0BE72',
  standby: '#8BA8B7',
  unknown: '#AD9FC5',
  skyZenith: '#233A55',
  skyHorizon: '#647F99',
  skyLow: '#455D73',
  practical: '#E7F1F4',
});

export interface SurfacePreset {
  color: string;
  roughness: number;
  metalness: number;
}

export const MATERIALS = Object.freeze({
  paint: Object.freeze({
    color: BLUE_HOUR.pearl,
    roughness: 0.43,
    metalness: 0,
  }),
  metal: Object.freeze({
    color: BLUE_HOUR.silver,
    roughness: 0.32,
    metalness: 1,
  }),
  structure: Object.freeze({
    color: BLUE_HOUR.structure,
    roughness: 0.57,
    metalness: 0.2,
  }),
  deck: Object.freeze({
    color: BLUE_HOUR.deck,
    roughness: 0.84,
    metalness: 0.05,
  }),
  cabinet: Object.freeze({
    color: BLUE_HOUR.cabinet,
    roughness: 0.46,
    metalness: 0.12,
  }),
  rack: Object.freeze({
    color: BLUE_HOUR.rack,
    roughness: 0.48,
    metalness: 0.3,
  }),
  insert: Object.freeze({
    color: BLUE_HOUR.insert,
    roughness: 0.27,
    metalness: 0.25,
  }),
}) satisfies Record<string, Readonly<SurfacePreset>>;

const ASSET_FAMILIES: Record<Asset['type'], keyof typeof MATERIALS> = {
  platform: 'deck',
  hull: 'structure',
  module: 'paint',
  rack: 'rack',
  compute: 'insert',
  cdu: 'metal',
  exchanger: 'metal',
  pump: 'metal',
  valve: 'metal',
  pipe: 'metal',
  transformer: 'cabinet',
  switchboard: 'cabinet',
  battery: 'cabinet',
  network: 'cabinet',
  external: 'structure',
};

/** Return values, never shared Three materials: an instance cannot recolor its peers. */
export function assetSurface(type: Asset['type']): SurfacePreset {
  return { ...MATERIALS[ASSET_FAMILIES[type]] };
}

// Local shading on the existing skin. Preserve the state tint, X-ray
// opacity, intersections and geometry inventory, even for a full campus.
type Finish = MeshStandardMaterial['onBeforeCompile'];
function shadeSurface(shader: Parameters<Finish>[0], shading: string) {
  shader.vertexShader = `varying vec3 vSkin;\n` + shader.vertexShader.replace(
    '#include <begin_vertex>',
    '#include <begin_vertex>\nvSkin = vec3(uv, normal.y);',
  );
  shader.fragmentShader = `varying vec3 vSkin;\n` + shader.fragmentShader.replace(
    '#include <color_fragment>',
    `#include <color_fragment>\n${shading}`,
  );
}

export const marineFinish: Finish = (shader) => {
  shadeSurface(shader, /* glsl */ `
      // Grazing light around the deck edge and falloff down to the water.
      vec2 inset = min(vSkin.xy, 1.0 - vSkin.xy) * vec2(2.0, 1.0);
      float rim = 1.0 - smoothstep(0.0, 0.028, min(inset.x, inset.y));
      float deck = 0.75 + 0.50 * rim + 0.15 * vSkin.y;
      float side = mix(0.35, 1.5, smoothstep(0.1, 1.0, vSkin.y));
      diffuseColor.rgb *= mix(side, deck, step(0.5, vSkin.z));`);
};

export const moduleFinish: Finish = (shader) => {
  shadeSurface(shader, /* glsl */ `
      // Eight bays coincide with the existing roof strips. Fade the narrow
      // joints when a bay projects to fewer than two pixels.
      float bay = vSkin.x * 8.0;
      float footprint = max(0.001, fwidth(bay));
      float seam = 1.0 - smoothstep(0.0, 0.055 + footprint, abs(fract(bay + 0.5) - 0.5));
      seam *= 1.0 - smoothstep(0.10, 0.50, footprint);
      float edge = min(vSkin.y, 1.0 - vSkin.y);
      float roof = (1.0 - 0.50 * seam) * mix(0.45, 1.0, smoothstep(0.02, 0.09, edge));
      float wall = (1.0 - 0.24 * seam) * mix(0.36, 0.82, vSkin.y);
      wall *= mix(0.36, 1.0, smoothstep(0.05, 0.14, edge));
      diffuseColor.rgb *= mix(wall, roof, smoothstep(0.3, 0.9, vSkin.z));`);
};

/** Selection has its own outline and never replaces equipment-state color. */
export function stateColor(
  state: EquipmentState | undefined,
  fallback: string,
): string {
  switch (state) {
    case 'failed':
      return BLUE_HOUR.failure;
    case 'maintenance':
      return BLUE_HOUR.maintenance;
    case 'isolated':
      return BLUE_HOUR.isolated;
    case 'starting':
      return BLUE_HOUR.starting;
    case 'standby':
      return BLUE_HOUR.standby;
    case 'unknown':
      return BLUE_HOUR.unknown;
    default:
      return fallback;
  }
}
