import { useState } from 'react';
import { Link } from 'react-router';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { StatTile } from '@/components/ui/StatTile';
import { Tabs } from '@/components/ui/Tabs';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { EmptyState } from '@/components/ui/EmptyState';
import { DemoDataBadge } from '@/components/ui/DemoDataBadge';
import { Select } from '@/components/forms/Select';
import { ScopeFilters, scopeLabel, type Scope } from '@/components/filters/ScopeFilters';
import { ChartTooltipContent } from '@/components/charts/ChartTooltip';
import { useIntelligence } from '@/hooks/useAnalyticsQueries';
import { COMPLIANCE_CATEGORY_LABEL, COMPLIANCE_STATUS_LABEL } from '@/constants/labels';
import { RISK_LABEL, RISK_TONE } from '@/constants/statusStyles';
import { COLORS } from '@/styles/tokens';
import { errorMessage } from '@/services/api/errors';
import { formatDate, formatDateTime } from '@/utils/format';
import type { CategoryImpact, GroupScore } from '@/domain/intelligence';
import type { IntelligenceOverview, RiskSubject } from '@/types/intelligence';
import type { ComplianceStatus } from '@/types/compliance';

const DRIVER_COLOR = '#C2701A';
const axisTick = { fill: COLORS.inkSecondary, fontSize: 11 };
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const monthOf = (d: string) => MONTH.format(new Date(`${d}T12:00:00Z`));
const STATUS_ORDER: ComplianceStatus[] = ['overdue', 'missing', 'rejected', 'expiring', 'pending', 'compliant'];

function scoreTone(score: number): 'success' | 'warning' | 'danger' {
  return score >= 80 ? 'success' : score >= 60 ? 'warning' : 'danger';
}

function TrendCard({ data }: { data: IntelligenceOverview }) {
  const [view, setView] = useState<'scores' | 'rate'>('scores');
  const [table, setTable] = useState(false);
  const points = data.trend.map((p) => ({ ...p, month: monthOf(p.date) }));
  const hasDrivers = points.some((p) => p.driverScore != null);
  return (
    <Card aria-labelledby="trend-title">
      <CardHeader
        id="trend-title"
        title="Score history"
        subtitle="Recalculated from record history at each month end"
        actions={
          <Tabs
            label="Trend view"
            value={view}
            onChange={setView}
            items={[
              { value: 'scores', label: 'Scores' },
              { value: 'rate', label: 'Item compliance' },
            ]}
          />
        }
      />
      <CardBody className="space-y-3">
        <ul className="flex flex-wrap gap-4 text-2xs text-ink-secondary">
          {view === 'scores' ? (
            <>
              <li className="flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-brand" aria-hidden /> Fleet score
              </li>
              {hasDrivers && (
                <li className="flex items-center gap-1.5">
                  <span className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: DRIVER_COLOR }} aria-hidden /> Driver score
                </li>
              )}
            </>
          ) : (
            <li className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 bg-brand" aria-hidden /> Compliant share of required items (%)
            </li>
          )}
        </ul>
        <div className="h-64 w-full" role="img" aria-label={view === 'scores' ? 'Line chart of fleet and driver scores by month' : 'Line chart of item compliance by month'}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: -18 }}>
              <CartesianGrid vertical={false} stroke={COLORS.grid} />
              <XAxis dataKey="month" tick={axisTick} tickLine={false} axisLine={{ stroke: COLORS.grid }} />
              <YAxis tick={axisTick} tickLine={false} axisLine={false} domain={[0, 100]} />
              <Tooltip
                cursor={{ stroke: COLORS.brand300, strokeDasharray: '3 3' }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0]?.payload as (typeof points)[number];
                  return (
                    <ChartTooltipContent
                      title={String(label)}
                      rows={
                        view === 'scores'
                          ? [
                              { label: 'Fleet score', value: p.fleetScore.toFixed(1), color: COLORS.brand },
                              ...(p.driverScore != null ? [{ label: 'Driver score', value: p.driverScore.toFixed(1), color: DRIVER_COLOR }] : []),
                              { label: 'Compliant vehicles', value: `${p.compliantVehicles} of ${p.vehicles}` },
                            ]
                          : [{ label: 'Item compliance', value: `${p.itemRate.toFixed(1)}%`, color: COLORS.brand }]
                      }
                    />
                  );
                }}
              />
              <Line type="monotone" dataKey={view === 'scores' ? 'fleetScore' : 'itemRate'} stroke={COLORS.brand} strokeWidth={2} dot={{ r: 3, fill: COLORS.brand, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
              {view === 'scores' && hasDrivers && (
                <Line type="monotone" dataKey="driverScore" stroke={DRIVER_COLOR} strokeWidth={2} strokeDasharray="5 3" dot={{ r: 3, fill: DRIVER_COLOR, stroke: '#fff', strokeWidth: 2 }} isAnimationActive={false} />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <Button size="sm" variant="link" onClick={() => setTable((t) => !t)} aria-expanded={table}>
          {table ? 'Hide table' : 'Show as table'}
        </Button>
        {table && (
          <div className="relative overflow-x-auto">
            <table className="w-full text-xs">
              <caption className="sr-only">Score history by month</caption>
              <thead className="text-left text-2xs uppercase tracking-wide text-ink-secondary">
                <tr>
                  <th className="py-1.5 pr-3 font-medium">As of</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Fleet score</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Driver score</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Item compliance</th>
                  <th className="py-1.5 text-right font-medium">Compliant vehicles</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line tabular-nums">
                {data.trend.map((p) => (
                  <tr key={p.date}>
                    <td className="py-1.5 pr-3">{formatDate(p.date)}</td>
                    <td className="py-1.5 pr-3 text-right">{p.fleetScore.toFixed(1)}</td>
                    <td className="py-1.5 pr-3 text-right">{p.driverScore?.toFixed(1) ?? '—'}</td>
                    <td className="py-1.5 pr-3 text-right">{p.itemRate.toFixed(1)}%</td>
                    <td className="py-1.5 text-right">
                      {p.compliantVehicles} of {p.vehicles}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function ImpactCard({ fleet, drivers, fleetScore, driverScore }: { fleet: CategoryImpact[]; drivers: CategoryImpact[]; fleetScore: number; driverScore: number | null }) {
  const [view, setView] = useState<'fleet' | 'drivers'>('fleet');
  const list = view === 'fleet' ? fleet : drivers;
  const score = view === 'fleet' ? fleetScore : (driverScore ?? 100);
  const max = Math.max(1, ...list.map((i) => i.pointsLost));
  return (
    <Card aria-labelledby="impact-title">
      <CardHeader
        id="impact-title"
        title="What is lowering the score"
        subtitle={`Average points each requirement removes. Together they explain the gap from 100 to ${score.toFixed(1)}.`}
        actions={
          driverScore != null ? (
            <Tabs
              label="Subjects"
              value={view}
              onChange={setView}
              items={[
                { value: 'fleet', label: 'Vehicles' },
                { value: 'drivers', label: 'Drivers' },
              ]}
            />
          ) : undefined
        }
      />
      <CardBody>
        {list.length === 0 ? (
          <p className="text-sm text-ink-secondary">Nothing to show for this selection.</p>
        ) : (
          <ul className="space-y-3">
            {list.map((i) => (
              <li key={i.category}>
                <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium text-ink">{COMPLIANCE_CATEGORY_LABEL[i.category]}</span>
                  <span className="tabular-nums text-ink">
                    −{i.pointsLost.toFixed(1)} pts <span className="text-2xs text-ink-secondary">· {i.affected} affected</span>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#EEF3F8]">
                  <div className="h-2 rounded-full bg-brand" style={{ width: `${(i.pointsLost / max) * 100}%` }} />
                </div>
                <p className="mt-1 text-2xs text-ink-secondary">
                  {STATUS_ORDER.filter((s) => i.counts[s] > 0)
                    .map((s) => `${i.counts[s]} ${COMPLIANCE_STATUS_LABEL[s].toLowerCase()}`)
                    .join(' · ')}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

function GroupTable({ title, subtitle, groups, noun, onSelect }: { title: string; subtitle: string; groups: GroupScore[]; noun: string; onSelect?: (key: string) => void }) {
  return (
    <Card aria-label={title}>
      <CardHeader title={title} subtitle={subtitle} />
      <div className="relative overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-y border-line bg-[#F8FAFD] text-left text-2xs uppercase tracking-wide text-ink-secondary">
            <tr>
              <th className="px-5 py-2 font-medium">{noun}</th>
              <th className="px-3 py-2 text-right font-medium">Score</th>
              <th className="px-3 py-2 text-right font-medium">Subjects</th>
              <th className="px-3 py-2 text-right font-medium">Fully compliant</th>
              <th className="px-3 py-2 font-medium">Risk</th>
              <th className="px-5 py-2 text-right font-medium">Items to act on</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {groups.map((g) => (
              <tr key={g.key}>
                <td className="px-5 py-2.5">
                  {onSelect ? (
                    <button type="button" className="font-medium text-brand hover:underline" onClick={() => onSelect(g.key)}>
                      {g.key}
                    </button>
                  ) : (
                    <span className="font-medium text-ink">{g.key}</span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right">
                  <Badge tone={scoreTone(g.score)}>{g.score.toFixed(1)}</Badge>
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums">{g.subjects}</td>
                <td className="px-3 py-2.5 text-right tabular-nums">
                  {g.fullyCompliant} <span className="text-2xs text-ink-secondary">({Math.round((g.fullyCompliant / g.subjects) * 100)}%)</span>
                </td>
                <td className="px-3 py-2.5 text-2xs text-ink-secondary">
                  {g.risk.critical > 0 && <span className="mr-2 font-medium text-danger">{g.risk.critical} critical</span>}
                  {g.risk.high > 0 && <span className="mr-2 text-warning-text">{g.risk.high} high</span>}
                  {g.risk.medium > 0 && <span className="mr-2">{g.risk.medium} medium</span>}
                  {g.risk.critical + g.risk.high + g.risk.medium === 0 && 'All low'}
                </td>
                <td className="px-5 py-2.5 text-right tabular-nums">{g.actionItems}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function RiskList({ title, items, empty }: { title: string; items: RiskSubject[]; empty: string }) {
  return (
    <Card aria-label={title}>
      <CardHeader title={title} subtitle="Highest risk first. Each entry shows why." />
      <CardBody>
        {items.length === 0 ? (
          <EmptyState title={empty} />
        ) : (
          <ul className="divide-y divide-line">
            {items.map((s) => (
              <li key={s.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Link to={s.link} className="text-sm font-semibold text-brand hover:underline">
                    {s.label}
                  </Link>
                  <span className="text-2xs text-ink-secondary">
                    {s.secondary} · {s.department}
                  </span>
                  <span className="ml-auto flex items-center gap-1.5">
                    <Badge tone={RISK_TONE[s.risk]}>{RISK_LABEL[s.risk]}</Badge>
                    <Badge tone={scoreTone(s.score)}>Score {s.score}</Badge>
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink">{s.reasons.join(' ')}</p>
                {s.issues.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-2xs text-ink-secondary">
                    {s.issues.map((i) => (
                      <li key={i}>{i}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

function Methodology({ m }: { m: IntelligenceOverview['methodology'] }) {
  const weights = Object.entries(m.categoryWeights) as [keyof typeof COMPLIANCE_CATEGORY_LABEL, number][];
  return (
    <Card aria-labelledby="method-title">
      <CardHeader id="method-title" title="How scores are calculated" subtitle="The same rules apply on every page and in every report" />
      <CardBody className="grid grid-cols-1 gap-5 text-xs text-ink-secondary lg:grid-cols-3">
        <div>
          <p className="mb-1.5 font-medium text-ink">Points by status</p>
          <ul className="space-y-1">
            {STATUS_ORDER.slice()
              .reverse()
              .map((s) => (
                <li key={s} className="flex justify-between gap-3">
                  <span>{COMPLIANCE_STATUS_LABEL[s]}</span>
                  <span className="tabular-nums text-ink">{m.statusScores[s]}</span>
                </li>
              ))}
          </ul>
          <p className="mt-2">Less {m.missingDocumentPenalty} points when a record has no supporting document. Expiring means within {m.expiringWindowDays} days.</p>
        </div>
        <div>
          <p className="mb-1.5 font-medium text-ink">Requirement weights</p>
          <ul className="space-y-1">
            {weights.map(([c, w]) => (
              <li key={c} className="flex justify-between gap-3">
                <span>{COMPLIANCE_CATEGORY_LABEL[c]}</span>
                <span className="tabular-nums text-ink">×{w}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <p>
            <span className="font-medium text-ink">Vehicle or driver score:</span> the weighted average of its required items, plus optional items that are on record. Missing required items score 0. Not-applicable items are not scored.
          </p>
          <p>
            <span className="font-medium text-ink">Fleet, department and organisation scores:</span> the plain average of the vehicle and driver scores, so each counts once.
          </p>
          <p>
            <span className="font-medium text-ink">History:</span> past points apply today’s rules to the records that were in effect, and verified, on each date.
          </p>
        </div>
      </CardBody>
    </Card>
  );
}

export default function IntelligencePage() {
  const [scope, setScope] = useState<Scope>({});
  const [months, setMonths] = useState(12);
  const q = useIntelligence({ ...scope, months });
  const d = q.data;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={<DemoDataBadge />}
        title="Compliance Intelligence"
        description="Explainable compliance scores for the organisation, its departments, vehicles and drivers, with history and risk."
      />
      <div className="flex flex-wrap items-center gap-2">
        <ScopeFilters value={scope} onChange={setScope} options={d?.options} />
        <Select
          size="sm"
          aria-label="History length"
          className="w-40"
          value={String(months)}
          onChange={(e) => setMonths(Number(e.target.value))}
          options={[
            { value: '6', label: 'Last 6 months' },
            { value: '12', label: 'Last 12 months' },
            { value: '24', label: 'Last 24 months' },
          ]}
        />
        {(scope.department || scope.vehicleType) && (
          <Button size="sm" variant="ghost" onClick={() => setScope({})}>
            Clear filters
          </Button>
        )}
        {d && <span className="ml-auto text-2xs text-ink-secondary">Calculated {formatDateTime(d.generatedAt)} · {scopeLabel(scope)}</span>}
      </div>

      {q.error ? (
        <Card>
          <ErrorState message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
        </Card>
      ) : !d ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatTile label="Organisation score" value={d.organisationScore.toFixed(1)} caption={`${d.vehicles} vehicles · ${d.drivers} drivers`} tone="brand" />
            <StatTile label="Fleet score" value={d.fleetScore.toFixed(1)} caption={`${d.vehicles} vehicles`} tone="brand" />
            <StatTile label="Driver score" value={d.driverScore?.toFixed(1) ?? '—'} caption={d.driverScore == null ? 'No drivers in scope' : `${d.drivers} active drivers`} tone="brand" />
            <StatTile label="Item compliance" value={`${d.itemRate.rate.toFixed(1)}%`} caption={`${d.itemRate.compliant} of ${d.itemRate.total} items`} tone="success" />
            <StatTile label="Critical risk" value={d.risk.critical} caption="Expired or missing required items" tone="danger" />
            <StatTile label="High risk" value={d.risk.high} caption="Rejected, due within 14 days or low score" tone="warning" />
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <div className="min-w-0 xl:col-span-7">
              <TrendCard data={d} />
            </div>
            <div className="xl:col-span-5">
              <ImpactCard fleet={d.fleetImpact} drivers={d.driverImpact} fleetScore={d.fleetScore} driverScore={d.driverScore} />
            </div>
          </div>

          <GroupTable title="Departments" subtitle="Vehicles and drivers by department. Select one to focus the page." groups={d.departments} noun="Department" onSelect={(department) => setScope((s) => ({ ...s, department }))} />
          <GroupTable title="Vehicle types" subtitle="Requirements differ by vehicle type, so compare like with like." groups={d.vehicleTypes} noun="Vehicle type" onSelect={(vehicleType) => setScope((s) => ({ ...s, vehicleType }))} />

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
            <RiskList title="Vehicles at risk" items={d.riskVehicles} empty="No vehicles above low risk" />
            <RiskList title="Drivers at risk" items={d.riskDrivers} empty={scope.vehicleType ? 'Drivers are not filtered by vehicle type' : 'No drivers above low risk'} />
          </div>

          <Methodology m={d.methodology} />
        </>
      )}
    </div>
  );
}
