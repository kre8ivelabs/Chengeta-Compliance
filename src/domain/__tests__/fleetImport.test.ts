import { describe, expect, it } from 'vitest';
import { applyColumnMapping, chassisProblem, failedRowsCsv, parseVehicleImport, suggestMapping } from '../fleetImport';

describe('CSV column matching', () => {
  it('recognises common spreadsheet headings and never suggests one heading twice', () => {
    const m = suggestMapping(['Fleet No', 'Reg', 'Make', 'Model', 'Year', 'Type', 'Dept', 'Chassis'], 'vehicles');
    expect(m).toMatchObject({ fleet_number: 'Fleet No', registration: 'Reg', make: 'Make', model: 'Model', year: 'Year', vehicle_type: 'Type', department: 'Dept', chassis_number: 'Chassis' });
    expect(m.fuel_type).toBeUndefined();
    const used = Object.values(m);
    expect(new Set(used).size).toBe(used.length);
  });

  it('renames mapped columns, keeps quoted values intact and refuses a heading used twice', () => {
    const csv = 'Fleet No,Reg,Notes\nF-1,AAA 1111,"a, b"\n';
    const out = applyColumnMapping(csv, 'vehicles', { fleet_number: 'Fleet No', registration: 'Reg' });
    expect(out.split('\n')[0]).toBe('fleet_number,registration,Notes');
    expect(out).toContain('"a, b"');
    expect(() => applyColumnMapping(csv, 'vehicles', { fleet_number: 'Reg', registration: 'Reg' })).toThrow(/mapped to both/);
    expect(() => applyColumnMapping(csv, 'vehicles', { fleet_number: 'Missing' })).toThrow(/no column/);
  });
});

describe('vehicle import validation', () => {
  it('checks chassis numbers and reports duplicates and invalid rows for correction', () => {
    expect(chassisProblem('JALC4B16007000001')).toBeNull();
    expect(chassisProblem('BAD*CHASSIS')).toMatch(/letters, digits or hyphens/);
    expect(chassisProblem('JALC4B16O07000001')).toMatch(/I, O or Q/);
    const csv = 'fleet_number,registration,make,model,year,vehicle_type,department,chassis_number\nA-1,AFA 1001,Isuzu,NPR,2020,Light commercial vehicle,Ops,JALC4B16007000001\nA-2,AFA 1001,Toyota,Hilux,2019,Light commercial vehicle,Ops,\nA-3,AFA 1003,Scania,R450,2018,Heavy goods vehicle,Ops,BAD*CHASSIS\n';
    const r = parseVehicleImport(csv, [], { currentYear: 2026 });
    expect(r.counts).toEqual({ valid: 1, duplicate: 1, invalid: 1 });
    const failed = failedRowsCsv('vehicles', r.rows);
    expect(failed).toContain('A-2');
    expect(failed).toContain('A-3');
    expect(failed).not.toContain('A-1,');
  });
});
