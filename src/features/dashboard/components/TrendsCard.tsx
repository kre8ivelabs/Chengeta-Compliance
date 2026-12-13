import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { TrendPoint } from '@/types/dashboard';
import { COLORS } from '@/styles/tokens';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Tabs } from '@/components/ui/Tabs';
import { Skeleton } from '@/components/ui/Skeleton';
import { ChartTooltipContent } from '@/components/charts/ChartTooltip';

type View = 'renewals' | 'rate';
const axisTick = { fill: COLORS.inkSecondary, fontSize: 11 };

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-4 text-2xs text-ink-secondary">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

export function TrendsCard({ trend }: { trend?: TrendPoint[] }) {
  const [view, setView] = useState<View>('renewals');
  return (
    <Card aria-labelledby="trends-title" className="flex min-w-0 flex-col">
      <CardHeader
        id="trends-title"
        title="Renewal trends"
        subtitle="Monthly renewals due versus completed, and compliance rate"
        actions={
          <Tabs
            label="Trend view"
            value={view}
            onChange={setView}
            items={[
              { value: 'renewals', label: 'Renewals' },
              { value: 'rate', label: 'Compliance rate' },
            ]}
          />
        }
      />
      <CardBody className="flex flex-1 flex-col gap-3">
        {!trend ? (
          <Skeleton className="h-56 w-full" />
        ) : (
          <>
            {view === 'renewals' ? (
              <Legend
                items={[
                  { label: 'Renewals due', color: COLORS.brand300 },
                  { label: 'Renewals completed', color: COLORS.brand },
                ]}
              />
            ) : (
              <Legend items={[{ label: 'Item compliance rate (%)', color: COLORS.brand }]} />
            )}
            <div className="h-56 w-full" role="img" aria-label={view === 'renewals' ? 'Bar chart of renewals due and completed by month' : 'Line chart of compliance rate by month'}>
              <ResponsiveContainer width="100%" height="100%">
                {view === 'renewals' ? (
                  <BarChart data={trend} barGap={2} barCategoryGap="28%" margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
                    <CartesianGrid vertical={false} stroke={COLORS.grid} />
                    <XAxis dataKey="month" tick={axisTick} tickLine={false} axisLine={{ stroke: COLORS.grid }} />
                    <YAxis tick={axisTick} tickLine={false} axisLine={false} allowDecimals={false} />
                    <Tooltip
                      cursor={{ fill: COLORS.brandLight, opacity: 0.6 }}
                      content={({ active, payload, label }) =>
                        active && payload?.length ? (
                          <ChartTooltipContent
                            title={String(label)}
                            rows={[
                              { label: 'Due', value: payload[0]?.value as number, color: COLORS.brand300 },
                              { label: 'Completed', value: payload[1]?.value as number, color: COLORS.brand },
                            ]}
                          />
                        ) : null
                      }
                    />
                    <Bar dataKey="renewalsDue" name="Renewals due" fill={COLORS.brand300} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                    <Bar dataKey="renewalsCompleted" name="Renewals completed" fill={COLORS.brand} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                  </BarChart>
                ) : (
                  <LineChart data={trend} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                    <CartesianGrid vertical={false} stroke={COLORS.grid} />
                    <XAxis dataKey="month" tick={axisTick} tickLine={false} axisLine={{ stroke: COLORS.grid }} />
                    <YAxis tick={axisTick} tickLine={false} axisLine={false} domain={['dataMin - 4', 100]} tickFormatter={(v: number) => `${Math.round(v)}`} />
                    <Tooltip
                      cursor={{ stroke: COLORS.brand300, strokeDasharray: '3 3' }}
                      content={({ active, payload, label }) =>
                        active && payload?.length ? (
                          <ChartTooltipContent title={String(label)} rows={[{ label: 'Compliance rate', value: `${Number(payload[0]?.value).toFixed(1)}%`, color: COLORS.brand }]} />
                        ) : null
                      }
                    />
                    <Line
                      type="monotone"
                      dataKey="complianceRate"
                      stroke={COLORS.brand}
                      strokeWidth={2}
                      dot={{ r: 3, fill: COLORS.brand, stroke: '#fff', strokeWidth: 2 }}
                      activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>
          </>
        )}
      </CardBody>
    </Card>
  );
}
