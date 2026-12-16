import { Select } from '@/components/forms/Select';

export interface Scope {
  department?: string;
  vehicleType?: string;
}

/** Department and vehicle-type filters shared by the dashboard, intelligence, finance and reports. */
export function ScopeFilters({ value, onChange, options }: { value: Scope; onChange: (next: Scope) => void; options?: { departments: string[]; vehicleTypes: string[] } }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Select
        size="sm"
        aria-label="Department"
        className="w-44"
        value={value.department ?? ''}
        onChange={(e) => onChange({ ...value, department: e.target.value || undefined })}
        options={[{ value: '', label: 'All departments' }, ...(options?.departments ?? []).map((d) => ({ value: d, label: d }))]}
      />
      <Select
        size="sm"
        aria-label="Vehicle type"
        className="w-48"
        value={value.vehicleType ?? ''}
        onChange={(e) => onChange({ ...value, vehicleType: e.target.value || undefined })}
        options={[{ value: '', label: 'All vehicle types' }, ...(options?.vehicleTypes ?? []).map((d) => ({ value: d, label: d }))]}
      />
    </div>
  );
}

export const scopeLabel = (s: Scope) => [s.department, s.vehicleType].filter(Boolean).join(' · ') || 'Whole organisation';
