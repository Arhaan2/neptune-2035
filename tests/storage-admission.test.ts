import { describe, expect, it } from 'vitest';
import { buildDesign, DEFAULT_CONFIG } from '../src/twin/assets/design';
import { advance, initialize } from '../src/twin/engine/simulation';
import { createExperimentDefinition } from '../src/twin/experiment/definition';
import type { Design, DesignConfig, OperationEvent } from '../src/twin/types';

const gridTrip: OperationEvent = {
  id: 'loss',
  timeS: 2,
  kind: 'trip',
  assetId: 'shore/grid',
};
const nodeW = 12_000;
const busJPerWh = 0.9 * 0.95 * 3600;

function singleModule(overrides: Partial<DesignConfig> = {}) {
  return buildDesign({
    ...DEFAULT_CONFIG,
    requestedAccelerators: 8,
    workload: 1,
    requireClusterNetwork: false,
    requireExternalNetwork: false,
    batteryWhPerModule: 1000,
    ...overrides,
  });
}

// Freeze both commanded pumps before the outage. A rejected dispatch must
// never turn its own unpowered motor into a smaller critical requirement.
function criticalW(design: Design) {
  return initialize(design).modules[0].pumpPowerW + 18_000;
}

function dischargedJ(wh: number | null) {
  if (wh === null) throw new Error('Missing battery discharge measurement');
  return wh * 3600;
}

// Storage mass affects draft, pipe length and therefore the pre-trip pump draw.
// Solve the capacity specification on the final design, before dispatch.
function withBusEnergy(
  requestedAccelerators: number,
  joules: (critical: number) => number,
) {
  let design = singleModule({ requestedAccelerators });
  for (let i = 0; i < 8; i++) {
    const batteryWhPerModule = joules(criticalW(design)) / busJPerWh;
    if (Math.abs(batteryWhPerModule - design.config.batteryWhPerModule) < 1e-12)
      return design;
    design = singleModule({ requestedAccelerators, batteryWhPerModule });
  }
  throw new Error('Pre-outage capacity did not converge');
}

function trip(design: Design, integrationStepS: 1 | 0.5 | 0.25 = 1) {
  const definition = createExperimentDefinition(design, {
    durationS: 60,
    integrationStepS,
    disturbances: [gridTrip],
  });
  return advance(design, initialize(design, definition), gridTrip.timeS);
}

describe('Storage admission at the critical bus', () => {
  const critical = criticalW(singleModule());

  it.each([1, 0.5, 0.25] as const)(
    'rejects an underpowered UPS at a timestep of %s s',
    (step) => {
      const design = singleModule({ batteryMaxWPerModule: critical - 1 });
      const before = trip(design, step);
      const after = advance(design, before, 2);
      expect(after.experiment!.metrics.batteryDischargeWh).toBe(0);
      expect(after.modules[0].batteryWh).toBe(before.modules[0].batteryWh);
      expect(after.facilityEnergyWh).toBe(before.facilityEnergyWh);
      expect(after.itEnergyWh).toBe(before.itEnergyWh);
      expect(after.experiment!.metrics).toMatchObject({
        shortfallAcceleratorS: 16,
        serviceViolationS: 2,
      });
    },
  );

  it('keeps an unpowered checkpoint stable across repeated zero-time advances', () => {
    const design = singleModule({ batteryMaxWPerModule: critical - 1 });
    const before = trip(design);
    const first = advance(design, before, 0);
    expect(first).toEqual(before);
    expect(advance(design, first, 0)).toEqual(before);
  });

  it.each([-1, 0, 1])(
    'budgets the full critical circuit with an offset of %i J from one critical second',
    (offset) => {
      const design = withBusEnergy(8, (watts) => watts + offset);
      const healthyW = criticalW(design);
      const before = trip(design);
      const after = advance(design, before, 1);
      const deliveredJ = dischargedJ(
        after.experiment!.metrics.batteryDischargeWh,
      );
      expect(
        Math.abs(deliveredJ - (offset < 0 ? 0 : healthyW)),
      ).toBeLessThanOrEqual(1e-6);
      expect(after.itEnergyWh).toBe(before.itEnergyWh);
      expect(after.modules[0].batteryWh).toBeGreaterThanOrEqual(
        0.1 * design.config.batteryWhPerModule - 1e-8,
      );
    },
  );

  it.each([0.5, 0.25] as const)(
    'powers both pumps and one node during the first %s s only',
    (step) => {
      const design =
        step === 0.5
          ? singleModule({ batteryWhPerModule: 10 })
          : withBusEnergy(8, (watts) => 0.375 * (watts + nodeW));
      const fullW = criticalW(design) + nodeW;
      const before = trip(design, step);
      // The one-second display cannot admit a whole node. The actual interval can.
      expect(before.modules[0].availableAccelerators).toBe(0);
      const after = advance(design, before, 1);
      const metrics = after.experiment!.metrics;
      expect(metrics.shortfallAcceleratorS).toBe(8 * (1 - step));
      expect(metrics.firstServiceViolationS).toBe(2 + step);
      expect(
        Math.abs(
          ((after.itEnergyWh - before.itEnergyWh) * 3600) / step - nodeW,
        ),
      ).toBeLessThanOrEqual(1e-6);
      const admittedW = dischargedJ(metrics.batteryDischargeWh) / step;
      expect(Math.abs(admittedW - fullW)).toBeLessThanOrEqual(1e-6);
    },
  );

  it.each([1, 0.5, 0.25] as const)(
    'serves the last whole node until exact depletion at step %s s',
    (step) => {
      const design = withBusEnergy(1280, (watts) => 2 * (watts + 160 * nodeW));
      const exhausted = advance(design, trip(design, step), 2);
      expect(exhausted.experiment!.metrics.shortfallAcceleratorS).toBe(0);
      expect(
        Math.abs(
          exhausted.modules[0].batteryWh -
            0.1 * design.config.batteryWhPerModule,
        ),
      ).toBeLessThanOrEqual(1e-8);
      const after = advance(design, exhausted, 1);
      expect(after.experiment!.metrics).toMatchObject({
        firstServiceViolationS: 4,
        serviceViolationS: 1,
        shortfallAcceleratorS: 1280,
      });
      expect(after.modules[0].batteryWh).toBe(exhausted.modules[0].batteryWh);
    },
  );
});

describe('Commanded pump demand during storage operation', () => {
  it.each(['trip', 'maintenance'] as const)(
    'respects a duty pump %s',
    (kind) => {
      const design = singleModule({ standbyPumps: 0 });
      const assetId = design.modules[0].id + '/pump-duty';
      const before = advance(design, initialize(design), 2, [
        { id: 'stop', kind, timeS: 1, assetId },
        gridTrip,
      ]);
      const after = advance(design, before, 1);
      const module = after.modules[0];
      expect(module.states[assetId]).toBe(
        kind === 'trip' ? 'failed' : 'maintenance',
      );
      expect(module.technicalFlowM3S).toBe(0);
      expect(module.seawaterFlowM3S).toBeGreaterThan(0);
      expect(module.energizedNodes).toBe(1);
      const drawnW =
        (before.modules[0].batteryWh - module.batteryWh) * 0.95 * 3600;
      expect(
        Math.abs(drawnW - (18_000 + module.pumpPowerW + nodeW)),
      ).toBeLessThanOrEqual(1e-6);
    },
  );

  it('honors the three-second duty restart delay on battery power', () => {
    const design = singleModule({ standbyPumps: 0 });
    const assetId = design.modules[0].id + '/pump-duty';
    const before = advance(design, initialize(design), 2, [
      { id: 'stop', kind: 'trip', timeS: 0, assetId },
      { id: 'restart', kind: 'restore', timeS: 1, assetId },
      gridTrip,
    ]);
    const waiting = advance(design, before, 1);
    expect(waiting.modules[0].states[assetId]).toBe('starting');
    expect(waiting.modules[0].technicalFlowM3S).toBe(0);
    const running = advance(design, waiting, 1);
    expect(running.modules[0].states[assetId]).toBe('running');
    expect(running.modules[0].technicalFlowM3S).toBeGreaterThan(0);
  });

  it('preserves a pending duty restart through critical power loss', () => {
    const design = singleModule({ standbyPumps: 0, batteryMaxWPerModule: 0 });
    const assetId = design.modules[0].id + '/pump-duty';
    const lost = advance(design, initialize(design), 2, [
      { id: 'stop', kind: 'trip', timeS: 0, assetId },
      { id: 'restart', kind: 'restore', timeS: 1, assetId },
      gridTrip,
      { id: 'power', kind: 'restore', timeS: 3, assetId: 'shore/grid' },
    ]);
    expect(advance(design, lost, 0)).toEqual(lost);
    const pending = advance(design, lost, 1);
    expect(pending.modules[0].states[assetId]).toBe('starting');
    expect(pending.modules[0].technicalFlowM3S).toBe(0);
    expect(advance(design, pending, 0)).toEqual(pending);
    const started = advance(design, pending, 1);
    expect(started.modules[0].states[assetId]).toBe('running');
    expect(started.modules[0].technicalFlowM3S).toBeGreaterThan(0);
  });

  it('keeps a commanded standby in the power budget throughout a denied outage', () => {
    const design = singleModule({
      batteryMaxWPerModule: criticalW(singleModule()) - 1,
    });
    const duty = design.modules[0].id + '/pump-duty';
    const standby = design.modules[0].id + '/pump-standby';
    const started = advance(design, initialize(design), 8, [
      { id: 'stop', kind: 'trip', timeS: 0, assetId: duty },
      { ...gridTrip, timeS: 9 },
      { id: 'power', kind: 'restore', timeS: 20, assetId: 'shore/grid' },
    ]);
    expect(started.modules[0].states[standby]).toBe('running');
    const lost = advance(design, started, 1);
    expect(lost.modules[0].pumpPowerW).toBe(0);
    expect(advance(design, lost, 0)).toEqual(lost);
    // Span more than the startup delay. A fresh delay would silently remove
    // the standby motor from the required load and cycle power back on.
    const restored = advance(design, lost, 11);
    expect(restored.modules[0].batteryWh).toBe(lost.modules[0].batteryWh);
    expect(restored.itEnergyWh).toBe(lost.itEnergyWh);
    expect(restored.facilityEnergyWh).toBe(lost.facilityEnergyWh);
    expect(restored.modules[0].states[duty]).toBe('failed');
    expect(restored.modules[0].states[standby]).toBe('running');
    expect(restored.modules[0].technicalFlowM3S).toBeGreaterThan(0);
  });

  it('excludes pumps explicitly commanded to zero speed', () => {
    const design = singleModule({ pumpSpeed: 0 });
    const before = trip(design);
    const after = advance(design, before, 1);
    expect(after.modules[0].pumpPowerW).toBe(0);
    expect(
      dischargedJ(after.experiment!.metrics.batteryDischargeWh),
    ).toBeCloseTo(18_000 + nodeW, 6);
  });
});

it('does not log motor cycling at a boundary while fractional intervals can still supply both pumps', () => {
  const design = singleModule({ batteryWhPerModule: 10 });
  const before = trip(design, 0.25);
  expect(before.modules[0].availableAccelerators).toBe(0);
  expect(before.modules[0].batteryWh).toBe(10);
  const after = advance(design, before, 1);
  for (const pump of ['pump-duty', 'pump-sea']) {
    const events = after.log.filter(row => row.kind === 'controller' && row.assetId.endsWith('/' + pump));
    expect(events.map(row => row.timeS)).toEqual([2.5]);
  }
});

it.each([0, 5_000])('applies the half-second interval before the initial pump check with %i W of grid power', supplyW => {
  const design = singleModule({ batteryWhPerModule: 10, supplyW });
  const definition = createExperimentDefinition(design, { durationS: 60, integrationStepS: 0.5, disturbances: [] });
  const start = initialize(design, definition);
  const expected = criticalW(singleModule({ batteryWhPerModule: 10 })) - 18_000;
  expect(start.modules[0].pumpPowerW).toBeCloseTo(expected, 6);
  expect(start.experiment!.initialState.modules[0].pumpPowerW).toBeCloseTo(expected, 6);
  expect(start.modules[0].batteryWh).toBe(10);
  expect(start.log.filter(entry => entry.kind === 'controller')).toEqual([]);
  expect(advance(design, start, 0)).toEqual(start);
});
