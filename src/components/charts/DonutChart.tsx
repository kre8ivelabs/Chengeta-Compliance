import { useState } from 'react';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { ChartTooltipContent } from './ChartTooltip';
import { formatNumber } from '@/utils/format';

export interface DonutDatum {
  key: string;
  label: string;
  value: number;
  color: string;
}

interface DonutChartProps {
  data: DonutDatum[];
  centerValue: string;
  centerLabel: string;
  size?: number;
  ariaLabel: string;
}

/**
 * Part-to-whole donut. Always paired with a labelled legend (see ComplianceOverview)
 * so status is never conveyed by colour alone.
 */
export function DonutChart({ data, centerValue, centerLabel, size = 176, ariaLabel }: DonutChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="relative" style={{ width: size, height: size }} role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="label"
            innerRadius="72%"
            outerRadius="100%"
            paddingAngle={1.5}
            stroke="#FFFFFF"
            strokeWidth={2}
            startAngle={90}
            endAngle={-270}
            isAnimationActive={false}
            onMouseEnter={(_, i) => setActive(i)}
            onMouseLeave={() => setActive(null)}
          >
            {data.map((d, i) => (
              <Cell key={d.key} fill={d.color} opacity={active === null || active === i ? 1 : 0.45} />
            ))}
          </Pie>
          <Tooltip
            cursor={false}
            content={({ active: a, payload }) => {
              const p = payload?.[0];
              if (!a || !p) return null;
              const d = p.payload as DonutDatum;
              return (
                <ChartTooltipContent
                  rows={[{ label: d.label, value: `${formatNumber(d.value)} (${Math.round((d.value / total) * 100)}%)`, color: d.color }]}
                />
              );
            }}
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl font-semibold tabular-nums text-ink">{centerValue}</span>
        <span className="text-2xs text-ink-secondary">{centerLabel}</span>
      </div>
    </div>
  );
}
