import { describe, expect, it } from 'vitest';
import { solveElectrical, type ElectricalInput } from '../src/twin/solvers/electrical';

// One receiving node in the Gen III transfer study. Keep the original
// precharge value so the reserve correction cannot mask the charge regression.
const capacityWh = 28.04988216318045;
const beforeChargeWh = 2.8049882163180406;
const input: ElectricalInput = {
  desiredNodes: 1,
  workload: 0.8,
  idleFraction: 0.3,
  networkAvailable: true,
  criticalLoadW: 47_238.35819884628,
  gridAvailableW: 1e6,
  batteryWh: beforeChargeWh,
  batteryCapacityWh: capacityWh,
  batteryMaxW: 2.2e6,
  batteryAvailable: true,
  isolated: false,
  dtS: 0.5,
};

describe('Storage endpoint roundoff', () => {
  it('keeps a full recharge within the exact checkpoint capacity', () => {
    const result = solveElectrical(input);
    const chargeWh = result.batteryChargeW * input.dtS / 3600;
    expect(chargeWh).toBeCloseTo(26.573572575644643, 12);
    expect(result.batteryDischargeW).toBe(0);
    expect(result.batteryWh).toBe(capacityWh);
    expect(Math.abs(result.batteryWh - beforeChargeWh - 0.95 * chargeWh)).toBeLessThan(1e-8);
  });

  it('stops exactly at reserve on the last admitted half-second', () => {
    const batteryWh = 11.219952865272177;
    const result = solveElectrical({ ...input, batteryWh, gridAvailableW: 0 });
    expect(result.energizedNodes).toBe(1);
    expect(result.batteryChargeW).toBe(0);
    expect(result.batteryWh).toBe(capacityWh * 0.1);
    const usedWh = result.batteryDischargeW * input.dtS / (0.95 * 3600);
    expect(Math.abs(batteryWh - result.batteryWh - usedWh)).toBeLessThan(1e-8);
  });

  it('does not create energy in an initially sub-reserve battery', () => {
    const result = solveElectrical({ ...input, batteryWh: 1, gridAvailableW: 0 });
    expect(result.batteryWh).toBe(1);
    expect(result.batteryDischargeW).toBe(0);
    expect(result.criticalPowered).toBe(false);
  });

  it('preserves stored energy at a zero-duration display boundary', () => {
    const charging = solveElectrical({ ...input, dtS: 0 });
    expect(charging.batteryChargeW).toBeGreaterThan(0);
    expect(charging.batteryWh).toBe(beforeChargeWh);
    const discharging = solveElectrical({ ...input, dtS: 0, batteryWh: capacityWh, gridAvailableW: 0 });
    expect(discharging.batteryDischargeW).toBeGreaterThan(0);
    expect(discharging.batteryWh).toBe(capacityWh);
  });
});
