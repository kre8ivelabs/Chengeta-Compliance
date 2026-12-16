/**
 * Workflow engine: ordered, role-assigned steps for compliance work such as
 * renewals and inspection follow-ups. A workflow can be started from an
 * alert, so the alert tracks *what* is wrong and the workflow tracks *how*
 * it is being fixed. Steps complete in order, and every step is recorded.
 */
import type { ComplianceCategory } from '../types/compliance';
import type { OrganisationRole } from '../types/auth';
import type { AlertKind } from './alerts';

export interface WorkflowStepTemplate {
  id: string;
  name: string;
  description: string;
  /** Role expected to complete the step. Organisation administrators may complete any step. */
  role: OrganisationRole;
  requiresNote: boolean;
}

export interface WorkflowTemplate {
  id: string;
  name: string;
  description: string;
  /** Alert kinds this workflow can be started from. */
  startsFrom: AlertKind[];
  /** Limits the template to these categories when set. */
  categories?: ComplianceCategory[];
  /** Target days to complete, used for due dates. */
  targetDays: number;
  enabled: boolean;
  steps: WorkflowStepTemplate[];
}

export type WorkflowStatus = 'active' | 'completed' | 'cancelled';

export interface WorkflowStepState {
  stepId: string;
  status: 'pending' | 'done';
  completedBy?: string;
  completedAt?: string;
  note?: string;
}

export interface WorkflowInstance {
  id: string;
  organisationId: string;
  templateId: string;
  name: string;
  status: WorkflowStatus;
  vehicleId: string | null;
  driverId: string | null;
  recordId: string | null;
  alertId: string | null;
  subjectLabel: string;
  steps: WorkflowStepState[];
  startedBy: string;
  startedAt: string;
  dueDate: string;
  completedAt?: string;
  cancelledReason?: string;
}

const step = (id: string, name: string, role: OrganisationRole, description: string, requiresNote = false): WorkflowStepTemplate => ({ id, name, role, description, requiresNote });

export const DEFAULT_WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    id: 'wf-licence-renewal',
    name: 'Licence and road charge renewal',
    description: 'Renew a vehicle licence or road user charge with the authority, then record and verify it.',
    startsFrom: ['renewal_due', 'missing_requirement'],
    categories: ['vehicle_licence', 'road_user_charge', 'toll_card'],
    targetDays: 14,
    enabled: true,
    steps: [
      step('confirm', 'Confirm vehicle details', 'fleet_manager', 'Check registration, owner and any outstanding fines before renewing.'),
      step('approve', 'Approve payment', 'finance_officer', 'Approve the fee. Payment is made to the authority, not through CHENGETA.', true),
      step('pay', 'Record payment reference', 'finance_officer', 'Enter the receipt or payment reference issued by the authority.', true),
      step('record', 'Record new licence and upload disc', 'fleet_manager', 'Update the compliance record and upload the licence disc or receipt.'),
      step('verify', 'Verify against the original', 'compliance_manager', 'Check the uploaded document and verify the record.'),
    ],
  },
  {
    id: 'wf-insurance-renewal',
    name: 'Insurance renewal',
    description: 'Obtain a renewal quote, approve the premium and record the renewed policy.',
    startsFrom: ['renewal_due', 'missing_requirement'],
    categories: ['insurance'],
    targetDays: 21,
    enabled: true,
    steps: [
      step('quote', 'Request renewal quote', 'compliance_manager', 'Ask the insurer or broker for terms.'),
      step('approve', 'Approve premium', 'finance_officer', 'Approve the premium and payment terms.', true),
      step('record', 'Record policy and upload schedule', 'compliance_manager', 'Update the policy record and upload the cover note or schedule.'),
      step('verify', 'Verify against the original', 'compliance_manager', 'Check the uploaded document and verify the record.'),
    ],
  },
  {
    id: 'wf-roadworthiness-renewal',
    name: 'Roadworthiness renewal',
    description: 'Book the vehicle for inspection, record the outcome and verify the certificate.',
    startsFrom: ['renewal_due', 'missing_requirement'],
    categories: ['roadworthiness'],
    targetDays: 21,
    enabled: true,
    steps: [
      step('prepare', 'Pre-inspection check', 'fleet_manager', 'Check the vehicle before booking so it is ready to pass.'),
      step('book', 'Book inspection', 'operations_manager', 'Book with the testing station and record the booking on the Inspections page.'),
      step('outcome', 'Record outcome', 'operations_manager', 'Record the result and the certificate reference issued by VID.'),
      step('verify', 'Verify against the original', 'compliance_manager', 'Check the uploaded certificate and verify the record.'),
    ],
  },
  {
    id: 'wf-driver-renewal',
    name: 'Driver document renewal',
    description: 'Have the driver renew a licence or certificate, then record and verify it.',
    startsFrom: ['renewal_due', 'missing_requirement'],
    categories: ['driver_licence', 'defensive_driving', 'medical_certificate'],
    targetDays: 30,
    enabled: true,
    steps: [
      step('notify', 'Notify the driver', 'fleet_manager', 'Tell the driver what to renew and by when.', true),
      step('record', 'Record renewal and upload copy', 'fleet_manager', 'Update the driver record and upload the renewed document.'),
      step('verify', 'Verify against the original', 'compliance_manager', 'Check the document and verify the record.'),
    ],
  },
  {
    id: 'wf-inspection-followup',
    name: 'Failed inspection follow-up',
    description: 'Repair defects found at inspection and book a re-inspection.',
    startsFrom: ['failed_inspection'],
    targetDays: 21,
    enabled: true,
    steps: [
      step('assess', 'Assess defects', 'operations_manager', 'Review the defects and decide whether the vehicle may operate.', true),
      step('repair', 'Complete repairs', 'fleet_manager', 'Record the corrective actions as completed on the inspection.'),
      step('rebook', 'Book re-inspection', 'operations_manager', 'Book the re-inspection with the testing station.'),
      step('record', 'Record outcome', 'operations_manager', 'Record the re-inspection outcome and certificate reference.'),
    ],
  },
  {
    id: 'wf-document-correction',
    name: 'Rejected document correction',
    description: 'Obtain a corrected document after a rejection and resubmit it for verification.',
    startsFrom: ['rejected_document', 'missing_document'],
    targetDays: 7,
    enabled: true,
    steps: [
      step('obtain', 'Obtain correct document', 'fleet_manager', 'Request a clear, complete copy from the issuer.'),
      step('upload', 'Upload and correct the record', 'fleet_manager', 'Upload the document and correct any record details.'),
      step('verify', 'Verify against the original', 'compliance_manager', 'Check the document and verify or reject the record.'),
    ],
  },
  {
    id: 'wf-permit-renewal',
    name: 'Permit renewal',
    description: 'Apply to the issuing authority for a permit renewal and record the result.',
    startsFrom: ['renewal_due', 'missing_requirement'],
    categories: ['permit'],
    targetDays: 30,
    enabled: true,
    steps: [
      step('apply', 'Submit application to the authority', 'operations_manager', 'Apply with the issuing authority. CHENGETA does not issue permits.', true),
      step('approve', 'Approve fee', 'finance_officer', 'Approve the permit fee.', true),
      step('record', 'Record permit and upload copy', 'operations_manager', 'Update the permit record and upload the permit.'),
      step('verify', 'Verify against the original', 'compliance_manager', 'Check the document and verify the record.'),
    ],
  },
];

export class WorkflowError extends Error {}

export function templatesFor(templates: WorkflowTemplate[], kind: AlertKind, category: ComplianceCategory | null): WorkflowTemplate[] {
  return templates.filter((t) => t.enabled && t.startsFrom.includes(kind) && (!t.categories || (category != null && t.categories.includes(category))));
}

export function startWorkflow(
  template: WorkflowTemplate,
  base: Pick<WorkflowInstance, 'id' | 'organisationId' | 'vehicleId' | 'driverId' | 'recordId' | 'alertId' | 'subjectLabel' | 'startedBy'>,
  now: Date,
): WorkflowInstance {
  if (!template.enabled) throw new WorkflowError('This workflow template is disabled.');
  const due = new Date(now.getTime() + template.targetDays * 86_400_000);
  return {
    ...base,
    templateId: template.id,
    name: template.name,
    status: 'active',
    steps: template.steps.map((s) => ({ stepId: s.id, status: 'pending' })),
    startedAt: now.toISOString(),
    dueDate: due.toISOString().slice(0, 10),
  };
}

/** The next step to complete, or null when all are done. */
export function nextStep(instance: WorkflowInstance): WorkflowStepState | null {
  return instance.steps.find((s) => s.status === 'pending') ?? null;
}

export function canCompleteStep(template: WorkflowTemplate, stepId: string, role: OrganisationRole): boolean {
  const t = template.steps.find((s) => s.id === stepId);
  return !!t && (role === 'organisation_admin' || role === t.role);
}

/** Completes the next step. Steps cannot be skipped or completed twice. */
export function completeStep(
  instance: WorkflowInstance,
  template: WorkflowTemplate,
  stepId: string,
  actor: { name: string; role: OrganisationRole },
  note: string | undefined,
  now: Date,
): WorkflowInstance {
  if (instance.status !== 'active') throw new WorkflowError('This workflow is not active.');
  const next = nextStep(instance);
  if (!next || next.stepId !== stepId) throw new WorkflowError('Complete the steps in order.');
  const t = template.steps.find((s) => s.id === stepId);
  if (!t) throw new WorkflowError('Unknown step.');
  if (!canCompleteStep(template, stepId, actor.role)) throw new WorkflowError('This step is assigned to another role.');
  if (t.requiresNote && !note?.trim()) throw new WorkflowError('Add a note to complete this step.');
  const at = now.toISOString();
  const steps = instance.steps.map((s) => (s.stepId === stepId ? { ...s, status: 'done' as const, completedBy: actor.name, completedAt: at, note: note?.trim() || undefined } : s));
  const done = steps.every((s) => s.status === 'done');
  return { ...instance, steps, status: done ? 'completed' : 'active', completedAt: done ? at : undefined };
}

export function cancelWorkflow(instance: WorkflowInstance, reason: string): WorkflowInstance {
  if (instance.status !== 'active') throw new WorkflowError('Only an active workflow can be cancelled.');
  if (!reason.trim()) throw new WorkflowError('Give a reason for cancelling.');
  return { ...instance, status: 'cancelled', cancelledReason: reason.trim() };
}
