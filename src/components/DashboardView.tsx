import React, { useEffect, useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import { RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  formatCompactCurrency,
  formatCurrency,
  getApplicationStatusTone,
} from '../lib/formatters';
import type { DashboardMetrics, OfficeSettings } from '../types/lending';
import { ChartCanvas } from './ChartCanvas';

interface DashboardViewProps {
  settings: OfficeSettings;
  onNavigate: (section: string) => void;
  onUnauthorized: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  settings,
  onNavigate,
  onUnauthorized,
}) => {
  const [data, setData] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<DashboardMetrics>('/api/dashboard', { onUnauthorized });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  const sym = settings.currencySymbol || '₹';

  const monthlyConfig = useMemo<ChartConfiguration>(() => {
    const items = data?.monthlyPerformance || [];
    return {
      type: 'bar',
      data: {
        labels: items.map((m) => m.month),
        datasets: [
          {
            label: 'Sanctioned (Lakhs)',
            data: items.map((m) => Number((m.sanctionedAmount / 100000).toFixed(2))),
            backgroundColor: '#1D4ED8',
            borderRadius: 3,
          },
          {
            label: 'Disbursed (Lakhs)',
            data: items.map((m) => Number((m.disbursedAmount / 100000).toFixed(2))),
            backgroundColor: '#0F766E',
            borderRadius: 3,
          },
        ],
      },
      options: {
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        },
        scales: {
          y: {
            beginAtZero: true,
            grid: { color: '#F1F5F9' },
            ticks: { font: { size: 11 } },
          },
          x: {
            grid: { display: false },
            ticks: { font: { size: 11 } },
          },
        },
      },
    };
  }, [data]);

  const yearlyConfig = useMemo<ChartConfiguration>(() => {
    const items = data?.yearlyPerformance || [];
    return {
      type: 'bar',
      data: {
        labels: items.map((y) => y.year),
        datasets: [
          {
            label: 'Sanctioned (Crores)',
            data: items.map((y) => Number((y.sanctionedAmount / 10000000).toFixed(2))),
            backgroundColor: '#0F172A',
            borderRadius: 3,
          },
          {
            label: 'Disbursed (Crores)',
            data: items.map((y) => Number((y.disbursedAmount / 10000000).toFixed(2))),
            backgroundColor: '#2563EB',
            borderRadius: 3,
          },
        ],
      },
      options: {
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        },
        scales: {
          y: {
            beginAtZero: true,
            grid: { color: '#F1F5F9' },
            ticks: { font: { size: 11 } },
          },
          x: { grid: { display: false } },
        },
      },
    };
  }, [data]);

  const productConfig = useMemo<ChartConfiguration>(() => {
    const items = data?.productPerformance || [];
    return {
      type: 'doughnut',
      data: {
        labels: items.map((p) => p.product),
        datasets: [
          {
            label: 'Sanctioned Volume',
            data: items.map((p) => Number((p.sanctionedAmount / 100000).toFixed(2))),
            backgroundColor: ['#1D4ED8', '#0F766E', '#475569', '#D97706'],
            borderWidth: 2,
            borderColor: '#FFFFFF',
          },
        ],
      },
      options: {
        cutout: '62%',
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        },
      },
    };
  }, [data]);

  const officerConfig = useMemo<ChartConfiguration>(() => {
    const items = data?.officerPerformance || [];
    return {
      type: 'bar',
      data: {
        labels: items.map((o) => o.officer),
        datasets: [
          {
            label: 'Sanctioned (Lakhs)',
            data: items.map((o) => Number((o.sanctionedAmount / 100000).toFixed(2))),
            backgroundColor: '#1E40AF',
            borderRadius: 3,
          },
          {
            label: 'Disbursed (Lakhs)',
            data: items.map((o) => Number((o.disbursedAmount / 100000).toFixed(2))),
            backgroundColor: '#0D9488',
            borderRadius: 3,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
        },
        scales: {
          x: { beginAtZero: true, grid: { color: '#F1F5F9' } },
          y: { grid: { display: false } },
        },
      },
    };
  }, [data]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          {Array.from({ length: 10 }).map((_, idx) => (
            <div key={idx} className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white p-4" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        <p className="font-semibold">Unable to load dashboard analytics</p>
        <p className="mt-1">{error || 'Unexpected error.'}</p>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="mt-3 rounded-md bg-red-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-800"
        >
          Retry
        </button>
      </div>
    );
  }

  const { kpis } = data;

  const volumeCards = [
    {
      label: 'Sanctioned Loan Volume',
      value: formatCompactCurrency(kpis.sanctionedAmount, sym),
      sub: formatCurrency(kpis.sanctionedAmount, sym),
      tone: 'text-slate-900',
    },
    {
      label: 'Disbursed Loan Volume',
      value: formatCompactCurrency(kpis.disbursedAmount, sym),
      sub: formatCurrency(kpis.disbursedAmount, sym),
      tone: 'text-emerald-700',
    },
    {
      label: 'Pending Disbursement',
      value: formatCompactCurrency(kpis.pendingDisbursementAmount, sym),
      sub: formatCurrency(kpis.pendingDisbursementAmount, sym),
      tone: 'text-amber-700',
    },
    {
      label: 'Total Customers',
      value: String(kpis.totalCustomers),
      sub: `${kpis.totalApplications} total loan files`,
      tone: 'text-slate-900',
    },
  ];

  const countStrip = [
    { label: 'Total Applications', value: kpis.totalApplications, tone: 'text-slate-900' },
    { label: 'Pending Files', value: kpis.pendingApplications, tone: 'text-amber-700' },
    { label: 'Approved / Disbursed', value: kpis.approvedApplications, tone: 'text-emerald-700' },
    { label: 'Rejected', value: kpis.rejectedApplications, tone: 'text-red-700' },
    { label: "Today's Applications", value: kpis.todaysApplications, tone: 'text-blue-700' },
    { label: "Today's Sanctions", value: kpis.todaysSanctions, tone: 'text-emerald-700' },
  ];

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            Lending Portfolio Dashboard
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Live portfolio figures aggregated automatically from local CSV registers.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadDashboard()}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Refresh Data
          </button>
          <button
            type="button"
            onClick={() => onNavigate('applications')}
            className="whitespace-nowrap rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            New Loan Application
          </button>
        </div>
      </div>

      {/* Primary Financial Volume KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {volumeCards.map((card) => (
          <div key={card.label} className="rounded-lg border border-slate-200 bg-white p-5">
            <p className="text-xs font-medium text-slate-500">{card.label}</p>
            <p className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${card.tone}`}>
              {card.value}
            </p>
            <p className="mt-1 font-mono text-xs text-slate-500 tabular-nums">{card.sub}</p>
          </div>
        ))}
      </div>

      {/* Operational Count Strip (6 Key Metrics) */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        {countStrip.map((metric) => (
          <div key={metric.label} className="px-4 py-3.5">
            <p className="text-xs text-slate-500">{metric.label}</p>
            <p className={`mt-1 font-mono text-xl font-semibold tabular-nums ${metric.tone}`}>
              {metric.value}
            </p>
          </div>
        ))}
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7">
          <div className="mb-4 flex items-baseline justify-between">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Monthly Business Performance
              </h2>
              <p className="text-xs text-slate-500">Sanctioned vs. Disbursed volume in {sym} Lakhs</p>
            </div>
          </div>
          <ChartCanvas
            config={monthlyConfig}
            height={250}
            ariaLabel="Monthly sanctioned and disbursed loan volume bar chart"
          />
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Loan Product-Wise Mix
            </h2>
            <p className="text-xs text-slate-500">Sanctioned volume by product ({sym} Lakhs)</p>
          </div>
          <ChartCanvas
            config={productConfig}
            height={250}
            ariaLabel="Loan product sanctioned volume doughnut chart"
          />
        </section>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Yearly Business Performance
            </h2>
            <p className="text-xs text-slate-500">Annual sanctioned vs. disbursed volume ({sym} Crores)</p>
          </div>
          <ChartCanvas
            config={yearlyConfig}
            height={230}
            ariaLabel="Yearly business performance bar chart"
          />
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7">
          <div className="mb-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Sales Officer-Wise Performance
            </h2>
            <p className="text-xs text-slate-500">Sanctioned & disbursed volume by sales officer ({sym} Lakhs)</p>
          </div>
          <ChartCanvas
            config={officerConfig}
            height={230}
            ariaLabel="Sales officer performance horizontal bar chart"
          />
        </section>
      </div>

      {/* Recent Applications Register */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Recent Loan Applications
            </h2>
            <p className="text-xs text-slate-500">Latest files logged across branches</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('applications')}
            className="text-sm font-medium text-blue-700 hover:text-blue-800"
          >
            View All Applications
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-5 py-3">Application ID</th>
                <th className="px-4 py-3">Applicant</th>
                <th className="px-4 py-3">Product</th>
                <th className="px-4 py-3 text-right">Requested</th>
                <th className="px-4 py-3 text-right">Sanctioned</th>
                <th className="px-4 py-3">Sales Officer</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {data.recentApplications.map((app) => (
                <tr key={app.applicationId} className="hover:bg-slate-50">
                  <td className="px-5 py-3 font-mono text-xs font-medium text-slate-900">
                    {app.applicationId}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{app.customerName}</div>
                    <div className="font-mono text-xs text-slate-500">{app.applicationDate}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{app.loanProduct}</td>
                  <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">
                    {formatCurrency(app.requestedLoanAmount, sym)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-slate-900 tabular-nums">
                    {app.sanctionedLoanAmount > 0
                      ? formatCurrency(app.sanctionedLoanAmount, sym)
                      : '—'}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{app.salesOfficerName}</td>
                  <td className={`px-4 py-3 text-xs ${getApplicationStatusTone(app.applicationStatus)}`}>
                    {app.applicationStatus}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
