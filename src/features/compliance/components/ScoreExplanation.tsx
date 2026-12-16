import { Badge } from '@/components/ui/Badge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { COMPLIANCE_CATEGORY_LABEL, REQUIREMENT_LEVEL_LABEL } from '@/constants/labels';
import { RISK_LABEL, RISK_TONE } from '@/constants/statusStyles';
import type { SubjectEvaluation } from '@/types/fleet';

/**
 * Explains a compliance score: which requirements were scored, at what weight,
 * and why each received its status. Mirrors the shared engine exactly.
 */
export function ScoreExplanation({ evaluation }: { evaluation: SubjectEvaluation }) {
  const scored = evaluation.items.filter((i) => i.scored);
  const unscored = evaluation.items.filter((i) => !i.scored && i.level !== 'not_applicable');
  const totalWeight = scored.reduce((s, i) => s + i.weight, 0);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
        <span>
          Score <strong className="text-ink">{evaluation.score}</strong> is the weighted average of {scored.length} scored requirement{scored.length === 1 ? '' : 's'}.
        </span>
        <Badge tone={RISK_TONE[evaluation.risk]}>{RISK_LABEL[evaluation.risk]}</Badge>
      </div>
      {evaluation.riskReasons.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-ink-secondary">
          {evaluation.riskReasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-xs">
          <caption className="sr-only">Score breakdown by requirement</caption>
          <thead className="border-b border-line text-2xs uppercase tracking-[0.05em] text-ink-secondary">
            <tr>
              <th scope="col" className="py-2 pr-3 font-medium">Requirement</th>
              <th scope="col" className="py-2 pr-3 font-medium">Status</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">Points</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">Weight share</th>
              <th scope="col" className="py-2 font-medium">Why</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {scored.map((i) => (
              <tr key={i.category}>
                <th scope="row" className="py-2 pr-3 font-medium text-ink">{COMPLIANCE_CATEGORY_LABEL[i.category]}</th>
                <td className="py-2 pr-3"><StatusBadge status={i.status} /></td>
                <td className="py-2 pr-3 text-right tabular-nums">{i.score}</td>
                <td className="py-2 pr-3 text-right tabular-nums">{totalWeight ? Math.round((i.weight / totalWeight) * 100) : 0}%</td>
                <td className="py-2 text-ink-secondary">{i.reasons.join(' ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {unscored.length > 0 && (
        <p className="text-2xs text-ink-secondary">
          Not scored ({REQUIREMENT_LEVEL_LABEL.optional.toLowerCase()} and not held):{' '}
          {unscored.map((i) => COMPLIANCE_CATEGORY_LABEL[i.category]).join(', ')}.
        </p>
      )}
    </div>
  );
}
