import { expect, it } from 'vitest';
import { buildDesign, DEFAULT_CONFIG, replaceEquipment, withNetworkPreset } from '../src/twin/assets/design';
import { advance, initialize } from '../src/twin/engine/simulation';
import { createExperimentDefinition } from '../src/twin/experiment/definition';
import { parseProject, projectFile, restoreProject, serializeProject } from '../src/twin/persistence/project';
import { withTransferPreset } from '../src/twin/transfer/design';

it.each([2, 2.375])('reserves the running standby during an unpowered duty restart with %s s transfer', delayS => {
  // A less efficient standby needs more power than the duty pump. Neither
  // pump can run during the open feeder interval, but both deadlines survive.
  const network = withNetworkPreset(buildDesign({
    ...DEFAULT_CONFIG, generation: 3, requestedAccelerators: 5128, batteryWhPerModule: 0,
    requireClusterNetwork: false, requireExternalNetwork: false,
  }), 'scalable-reference');
  const recipient = network.modules.at(-1)!.id;
  const duty = recipient + '/pump-duty', standby = recipient + '/pump-standby';
  const design = withTransferPreset(replaceEquipment(network, duty, 'pump-efficient'), { delayS });
  const feeder = design.transfer!.routes[0].originalFeederId;
  const definition = createExperimentDefinition(design, {
    durationS: 15,
    disturbances: [
      { id: 'duty-trip', assetId: duty, kind: 'trip', timeS: 0 },
      { id: 'power-loss', assetId: feeder, kind: 'trip', timeS: 9 },
      { id: 'duty-restore', assetId: duty, kind: 'restore', timeS: 10 },
    ],
  });
  const initial = initialize(design, definition);
  const before = advance(design, initial, 8);
  const standbyW = before.transfer!.attempts[0].requestedW;
  expect(before.modules.at(-1)!.states[standby]).toBe('running');
  const waiting = advance(design, before, 2);
  const stopped = waiting.modules.at(-1)!;
  expect(stopped.states).toMatchObject({ [duty]: 'available', [standby]: 'available' });
  expect(stopped.startAtS).toMatchObject({ [duty]: 13, [standby]: 8 });
  expect(waiting.transfer!.attempts[0].requestedW).toBe(standbyW);

  // Saving at tie closure used to fail validation because allocation used
  // the smaller duty load while dispatch had already restarted the standby.
  const checkpoint = advance(design, waiting, Math.ceil(9 + delayS) - waiting.timeS);
  const saved = serializeProject(projectFile(design, checkpoint));
  const { design: restored, state } = restoreProject(parseProject(saved));
  const closed = state.transfer!.transitions.find(t => t.reason === 'TRANSFERRED');
  expect(closed).toMatchObject({ timeS: 9 + delayS, requestedW: standbyW, admittedW: standbyW });
  expect(state.modules.at(-1)!.states).toMatchObject({ [duty]: 'starting', [standby]: 'running' });
  const restarted = advance(restored, state, 13 - state.timeS);
  expect(restarted.modules.at(-1)!.states).toMatchObject({ [duty]: 'running', [standby]: 'standby' });
  expect(restarted.modules.at(-1)!.startAtS[standby]).toBeUndefined();
  expect(restarted.transfer!.attempts[0].requestedW).toBeLessThan(standbyW);
  const resumed = advance(restored, restarted, 2);
  expect(projectFile(restored, resumed)).toEqual(projectFile(design, advance(design, initial, 15)));
});
