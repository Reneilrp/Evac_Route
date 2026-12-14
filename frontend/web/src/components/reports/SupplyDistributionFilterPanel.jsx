import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Filter, Package, RotateCcw } from 'lucide-react';
import api from '../../services/api';

const CATEGORIES = [
  { value: 'all', label: 'All Categories' },
  { value: 'food', label: 'Food Packs' },
  { value: 'water', label: 'Drinking Water' },
  { value: 'hygiene', label: 'Hygiene & Dignity Kits' },
  { value: 'medical', label: 'Medical Supplies' },
  { value: 'nfi', label: 'Non-Food Items (NFI)' },
];

const SOURCES = [
  { value: 'all', label: 'All Sources (Rations + Dispatches)' },
  { value: 'ration_claims', label: 'Family QR Ration Claims Only' },
  { value: 'dispatches', label: 'Delivered Bulk Dispatches Only' },
];

export default function SupplyDistributionFilterPanel({
  title = 'Supplies Distributed per Evacuation Center',
  compact = false,
}) {
  const [shelterId, setShelterId] = useState('');
  const [barangay, setBarangay] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [category, setCategory] = useState('all');
  const [source, setSource] = useState('all');

  const { data: sheltersRaw } = useQuery({
    queryKey: ['supply-report-shelters'],
    queryFn: () => api.get('/shelters').then((res) => res.data?.data || res.data || []),
    staleTime: 60000,
  });

  const shelters = Array.isArray(sheltersRaw) ? sheltersRaw : (sheltersRaw?.data || []);

  const barangays = useMemo(() => {
    const set = new Set();
    shelters.forEach((s) => {
      if (s?.barangay) set.add(s.barangay);
    });
    return Array.from(set).sort();
  }, [shelters]);

  const { data: report, isLoading, isError } = useQuery({
    queryKey: ['supplies-distributed-report', shelterId, barangay, dateFrom, dateTo, category, source],
    queryFn: () =>
      api
        .get('/reports/supplies-distributed', {
          params: {
            ...(shelterId ? { shelter_id: shelterId } : {}),
            ...(barangay ? { barangay } : {}),
            ...(dateFrom ? { date_from: dateFrom } : {}),
            ...(dateTo ? { date_to: dateTo } : {}),
            ...(category && category !== 'all' ? { category } : {}),
            ...(source && source !== 'all' ? { source } : {}),
          },
        })
        .then((res) => res.data?.data),
  });

  const totals = report?.totals || {};
  const byShelter = report?.by_shelter || [];
  const byItem = report?.by_item || [];

  const hasActiveFilters = Boolean(
    shelterId || barangay || dateFrom || dateTo || category !== 'all' || source !== 'all'
  );

  const resetFilters = () => {
    setShelterId('');
    setBarangay('');
    setDateFrom('');
    setDateTo('');
    setCategory('all');
    setSource('all');
  };

  const handleExportCsv = () => {
    const rows = [
      ['Evacuation Center', 'Barangay', 'Families Served', 'IDPs Served', 'Item Name', 'Category', 'Unit', 'QR Ration Qty', 'Bulk Dispatch Qty', 'Total Distributed'],
    ];
    byShelter.forEach((s) => {
      if (!s.items || s.items.length === 0) {
        rows.push([
          s.shelter_name,
          s.barangay,
          s.families_served,
          s.idps_served,
          'N/A',
          '',
          '',
          0,
          0,
          0,
        ]);
      } else {
        s.items.forEach((item) => {
          rows.push([
            s.shelter_name,
            s.barangay,
            s.families_served,
            s.idps_served,
            item.item_name,
            item.category,
            item.unit_type || 'units',
            item.ration_qty,
            item.dispatch_qty,
            item.total_qty,
          ]);
        });
      }
    });

    const csv = rows
      .map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `EvacRoute_Supplies_Distributed_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className={compact ? 'bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-4 mb-4 shadow-xs' : 'mb-8'}>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-xs font-black text-slate-900 dark:text-white print:text-gray-900 uppercase tracking-wider flex items-center gap-2">
          <Package size={16} className="text-emerald-600 dark:text-emerald-400" />
          {title}
        </h3>
        <div className="flex items-center gap-2 print:hidden">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
            >
              <RotateCcw size={13} />
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={byShelter.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 cursor-pointer"
          >
            <Download size={13} />
            Export Supply CSV
          </button>
        </div>
      </div>

      {/* Filter Bar (Hidden during print) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 mb-4 print:hidden">
        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
            Evacuation Center
          </label>
          <select
            aria-label="Filter by evacuation center"
            value={shelterId}
            onChange={(e) => setShelterId(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
          >
            <option value="">All Evacuation Centers</option>
            {shelters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
            Barangay
          </label>
          <select
            aria-label="Filter by barangay"
            value={barangay}
            onChange={(e) => setBarangay(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
          >
            <option value="">All Barangays</option>
            {barangays.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
            Evacuation From
          </label>
          <input
            type="date"
            aria-label="Evacuation start date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
            Evacuation To
          </label>
          <input
            type="date"
            aria-label="Evacuation end date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
          />
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
            Supply Category
          </label>
          <select
            aria-label="Filter by supply category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 mb-1">
            Distribution Channel
          </label>
          <select
            aria-label="Filter by distribution channel"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200"
          >
            {SOURCES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Totals KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
        <div className="p-3 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 print:bg-gray-50 border border-emerald-200 dark:border-emerald-900/60 print:border-gray-300">
          <p className="text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300 print:text-gray-600">
            Total Supplies Distributed
          </p>
          <p className="text-xl font-black text-emerald-700 dark:text-emerald-400 print:text-gray-900">
            {totals.total_units_distributed ?? 0} units
          </p>
        </div>
        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/50 print:bg-gray-50 border border-slate-200 dark:border-slate-800 print:border-gray-300">
          <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 print:text-gray-600">
            Family QR Ration Claims
          </p>
          <p className="text-xl font-black text-slate-900 dark:text-white print:text-gray-900">
            {totals.ration_units_distributed ?? 0} units
          </p>
        </div>
        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/50 print:bg-gray-50 border border-slate-200 dark:border-slate-800 print:border-gray-300">
          <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 print:text-gray-600">
            Delivered Bulk Dispatches
          </p>
          <p className="text-xl font-black text-sky-700 dark:text-sky-400 print:text-gray-900">
            {totals.dispatch_units_distributed ?? 0} units
          </p>
        </div>
        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950/50 print:bg-gray-50 border border-slate-200 dark:border-slate-800 print:border-gray-300">
          <p className="text-[10px] font-bold uppercase text-slate-500 dark:text-slate-400 print:text-gray-600">
            Families / IDPs Served
          </p>
          <p className="text-xl font-black text-slate-900 dark:text-white print:text-gray-900">
            {totals.total_families_served ?? 0}{' '}
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              ({totals.total_idps_served ?? 0} IDPs)
            </span>
          </p>
        </div>
      </div>

      {/* Results Table */}
      {isError ? (
        <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs font-semibold text-rose-700 dark:text-rose-300">
          Unable to load per-evacuation supply distribution data.
        </div>
      ) : isLoading ? (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Loading supply distribution breakdown...
        </div>
      ) : byShelter.length === 0 ? (
        <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
          No relief supplies distributed for the selected evacuation filters.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 print:border-gray-300 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-950/80 print:bg-gray-100 text-slate-600 dark:text-slate-400 print:text-gray-700 uppercase font-bold border-b border-slate-200 dark:border-slate-800 print:border-gray-300">
                <tr>
                  <th className="p-3">Evacuation Center</th>
                  <th className="p-3">Barangay</th>
                  <th className="p-3 text-center">Families / IDPs</th>
                  <th className="p-3">Itemized Supplies Given</th>
                  <th className="p-3 text-right">Total Units</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 print:divide-gray-200">
                {byShelter.map((row) => (
                  <tr key={row.shelter_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 print:hover:bg-transparent">
                    <td className="p-3 font-bold text-slate-900 dark:text-white print:text-gray-900">
                      {row.shelter_name}
                    </td>
                    <td className="p-3 text-slate-700 dark:text-slate-300 print:text-gray-800">
                      {row.barangay}
                    </td>
                    <td className="p-3 text-center text-slate-700 dark:text-slate-300 print:text-gray-800">
                      <span className="font-bold">{row.families_served}</span> fam /{' '}
                      <span className="font-bold">{row.idps_served}</span> IDPs
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1.5">
                        {row.items.map((item, idx) => (
                          <span
                            key={idx}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                          >
                            <span>{item.item_name}:</span>
                            <strong className="text-emerald-700 dark:text-emerald-400 print:text-gray-900">
                              {item.total_qty} {item.unit_type || 'units'}
                            </strong>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="p-3 text-right font-black text-emerald-700 dark:text-emerald-400 print:text-gray-900">
                      {row.total_units_distributed}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {byItem.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
              <span className="font-bold uppercase inline-flex items-center gap-1">
                <Filter size={11} /> Commodity Totals:
              </span>
              {byItem.map((item, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 font-bold"
                >
                  {item.item_name}: {item.total_qty} {item.unit_type || 'units'}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
