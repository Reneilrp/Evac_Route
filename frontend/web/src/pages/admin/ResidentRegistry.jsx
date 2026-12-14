import { useState, useEffect } from "react";
import { Search, Eye, X, Calendar, User, Phone, MapPin, Truck, History, ClipboardCheck, Download } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import api from "../../services/api";

import ResidentHistoryModal from '../../components/resident/modals/ResidentHistoryModal';
export default function ResidentRegistry() {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sexFilter, setSexFilter] = useState("");
  const [hasPwdFilter, setHasPwdFilter] = useState(false);
  const [hasSeniorFilter, setHasSeniorFilter] = useState(false);
  const [hasInfantFilter, setHasInfantFilter] = useState(false);
  const [hasPregnantFilter, setHasPregnantFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [selectedResident, setSelectedResident] = useState(null);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (selectedResident) setSelectedResident(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedResident]);

  // Debounce search input to limit API calls
  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(handler);
  }, [search]);

  // Fetch paginated residents list
  const { data: residentsData, isLoading } = useQuery({
    queryKey: [
      "residents-registry",
      page,
      debouncedSearch,
      sexFilter,
      hasPwdFilter,
      hasSeniorFilter,
      hasInfantFilter,
      hasPregnantFilter,
    ],
    queryFn: () =>
      api
        .get("/residents", {
          params: {
            page,
            search: debouncedSearch,
            ...(sexFilter ? { sex: sexFilter } : {}),
            ...(hasPwdFilter ? { has_pwd: 1 } : {}),
            ...(hasSeniorFilter ? { has_senior: 1 } : {}),
            ...(hasInfantFilter ? { has_infant: 1 } : {}),
            ...(hasPregnantFilter ? { has_pregnant: 1 } : {}),
          },
        })
        .then((res) => res.data),
    refetchInterval: 10000, // Refresh registry every 10 seconds
  });

  const residents = residentsData?.data?.data || [];
  const pagination = residentsData?.data || {};
  const demoSummary = residentsData?.demographics_summary || {};

  const today = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  const handleExportCSV = async () => {
    try {
      const res = await api.get('/residents', {
        params: {
          per_page: 1000,
          search: debouncedSearch,
          ...(sexFilter ? { sex: sexFilter } : {}),
          ...(hasPwdFilter ? { has_pwd: 1 } : {}),
          ...(hasSeniorFilter ? { has_senior: 1 } : {}),
          ...(hasInfantFilter ? { has_infant: 1 } : {}),
          ...(hasPregnantFilter ? { has_pregnant: 1 } : {}),
        },
      });
      const allResidents = res.data?.data?.data || residents;

      let csv = `ID,Family Head,Head Sex,Contact Number,Barangay,Family Size,Male,Female,PWD,Senior,Infant,Pregnant/Lactating,Total Stays,Total Rations Claimed,Current Status\n`;
      allResidents.forEach(r => {
        const id = r.id || '';
        const name = (r.name || '').replace(/"/g, '""');
        const headSex = (r.head_sex || 'unspecified').replace(/"/g, '""');
        const contact = (r.contact_number || 'N/A').replace(/"/g, '""');
        const brgy = (r.barangay || 'N/A').replace(/"/g, '""');
        const size = r.headcount ?? 1;
        const male = r.male_count ?? 0;
        const female = r.female_count ?? 0;
        const pwd = r.pwd_count ?? 0;
        const senior = r.senior_count ?? 0;
        const infant = r.infant_count ?? 0;
        const pregnant = r.pregnant_lactating_count ?? 0;
        const stays = r.total_checkins ?? 0;
        const rations = r.total_rations_claimed ?? 0;
        const status = r.current_status === 'checked_in' ? 'Checked In' : 'Checked Out';
        csv += `"${id}","${name}","${headSex}","${contact}","${brgy}","${size}","${male}","${female}","${pwd}","${senior}","${infant}","${pregnant}","${stays}","${rations}","${status}"\n`;
      });

      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.setAttribute("href", url);
      link.setAttribute("download", `EvacRoute_Resident_Registry_${new Date().toISOString().slice(0, 10)}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error("Export failed", err);
    }
  };

  return (
    <div className="p-6 h-full overflow-y-auto bg-gray-50 dark:bg-slate-950">
      {/* Detail Modal */}
      {selectedResident && (
        <ResidentHistoryModal
          resident={selectedResident}
          onClose={() => setSelectedResident(null)}
        />
      )}

      <div className="flex justify-end items-center gap-3 mb-4">
        <div className="text-sm text-gray-500 dark:text-slate-400 hidden sm:flex items-center gap-2">
          <Calendar size={16} /> {today}
        </div>
        <button
          onClick={handleExportCSV}
          disabled={!residents.length}
          className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-medium flex items-center gap-2 transition shadow-sm text-sm disabled:opacity-50 cursor-pointer"
        >
          <Download size={16} /> Export to CSV
        </button>
      </div>

      {/* Disaggregated Demographics Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
        {[
          { label: "Male", value: demoSummary.total_male ?? 0, tone: "text-sky-700 dark:text-sky-400" },
          { label: "Female", value: demoSummary.total_female ?? 0, tone: "text-rose-700 dark:text-rose-400" },
          { label: "PWD", value: demoSummary.total_pwd ?? 0, tone: "text-amber-700 dark:text-amber-400" },
          { label: "Seniors (60+)", value: demoSummary.total_senior ?? 0, tone: "text-slate-900 dark:text-slate-100" },
          { label: "Infants (0–2)", value: demoSummary.total_infant ?? 0, tone: "text-emerald-700 dark:text-emerald-400" },
          { label: "Pregnant / Lact.", value: demoSummary.total_pregnant_lactating ?? 0, tone: "text-amber-700 dark:text-amber-300" },
        ].map((card) => (
          <div key={card.label} className="bg-white dark:bg-slate-900 rounded-xl p-3 border border-slate-200 dark:border-slate-800 shadow-xs">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{card.label}</p>
            <p className={`text-xl font-black mt-0.5 ${card.tone}`}>{card.value}</p>
          </div>
        ))}
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Search & Demographic Filters Bar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-gray-50/50 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <Search
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
              size={18}
            />
            <input
              type="text"
              placeholder="Search family name, barangay, contact..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded-lg text-sm text-gray-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter by Sex"
              value={sexFilter}
              onChange={(e) => {
                setSexFilter(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 text-xs font-bold rounded-lg bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
            >
              <option value="">All Sexes</option>
              <option value="male">Has Male</option>
              <option value="female">Has Female</option>
            </select>

            {[
              { label: "PWD", active: hasPwdFilter, toggle: () => { setHasPwdFilter(v => !v); setPage(1); } },
              { label: "Senior", active: hasSeniorFilter, toggle: () => { setHasSeniorFilter(v => !v); setPage(1); } },
              { label: "Infant", active: hasInfantFilter, toggle: () => { setHasInfantFilter(v => !v); setPage(1); } },
              { label: "Pregnant", active: hasPregnantFilter, toggle: () => { setHasPregnantFilter(v => !v); setPage(1); } },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={chip.toggle}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition cursor-pointer ${
                  chip.active
                    ? "bg-amber-400 text-slate-950 border-amber-500"
                    : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {/* Table View */}
        <div className="overflow-x-auto">
          {isLoading ? (
            <div className="flex items-center justify-center h-48">
              <span className="flex h-6 w-6 relative mr-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-6 w-6 bg-blue-500"></span>
              </span>
              <p className="text-gray-500 dark:text-slate-400 font-medium">
                Loading IDP records...
              </p>
            </div>
          ) : (
            <table className="min-w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50 dark:bg-slate-950 text-gray-500 dark:text-slate-400 text-xs uppercase tracking-wider">
                  <th className="py-3.5 px-6 font-semibold">Family Head</th>
                  <th className="py-3.5 px-6 font-semibold">Barangay</th>
                  <th className="py-3.5 px-6 font-semibold">Family Size</th>
                  <th className="py-3.5 px-6 font-semibold">Demographics (M/F/PWD)</th>
                  <th className="py-3.5 px-6 font-semibold">Current Status</th>
                  <th className="py-3.5 px-6 font-semibold">Total Stays</th>
                  <th className="py-3.5 px-6 font-semibold">Rations Claimed</th>
                  <th className="py-3.5 px-6 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                {residents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="py-12 text-center text-gray-400 dark:text-slate-500 font-medium"
                    >
                      {search ? "No matching records found." : "No registered families found."}
                    </td>
                  </tr>
                ) : (
                  residents.map((res) => (
                    <tr
                      key={res.id}
                      className="hover:bg-blue-50/20 dark:hover:bg-slate-800/20 transition"
                    >
                      <td className="py-4 px-6">
                        <div className="font-semibold text-gray-800 dark:text-slate-200">
                          {res.name}
                        </div>
                        <div className="text-xs text-gray-400 dark:text-slate-500 font-mono mt-0.5">
                          QR: {res.qr_code_hash?.substring(0, 12)}...
                        </div>
                      </td>
                      <td className="py-4 px-6 text-gray-700 dark:text-slate-300">
                        {res.barangay}
                      </td>
                      <td className="py-4 px-6">
                        <span className="bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 py-1 px-3 rounded-full text-xs font-bold">
                          {res.headcount} Pax
                        </span>
                      </td>
                      <td className="py-4 px-6">
                        <div className="flex flex-wrap gap-1 text-[11px] font-bold">
                          <span className="px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800">
                            M: {res.male_count ?? 0}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                            F: {res.female_count ?? 0}
                          </span>
                          {(res.pwd_count ?? 0) > 0 && (
                            <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800">
                              PWD: {res.pwd_count}
                            </span>
                          )}
                          {(res.senior_count ?? 0) > 0 && (
                            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              Sr: {res.senior_count}
                            </span>
                          )}
                          {(res.infant_count ?? 0) > 0 && (
                            <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300">
                              Inf: {res.infant_count}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-6">
                        {res.current_status === "checked_in" ? (
                          <div className="flex flex-col">
                            <span className="inline-flex items-center w-fit bg-green-100 text-green-700 dark:bg-green-950/40 dark:text-green-400 py-0.5 px-2.5 rounded-full text-xs font-bold uppercase">
                              Checked In
                            </span>
                            <span className="text-[10px] text-gray-500 dark:text-slate-400 mt-1 max-w-[150px] truncate">
                              at {res.current_shelter}
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center bg-gray-100 text-gray-600 dark:bg-slate-800 dark:text-slate-400 py-0.5 px-2.5 rounded-full text-xs font-bold uppercase">
                            Checked Out
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-6 font-bold text-gray-750 dark:text-slate-300">
                        {res.total_checkins} stays
                      </td>
                      <td className="py-4 px-6">
                        <span className="inline-flex items-center gap-1.5 bg-purple-50 text-purple-700 dark:bg-purple-950/30 dark:text-purple-400 py-1 px-2.5 rounded-lg text-xs font-bold border border-purple-100 dark:border-purple-900/50">
                          <ClipboardCheck size={14} /> {res.total_rations_claimed} claimed
                        </span>
                      </td>
                      <td className="py-4 px-6 text-right">
                        <button
                          onClick={() => setSelectedResident(res)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 dark:bg-blue-950/50 dark:hover:bg-blue-900/70 dark:text-blue-300 dark:border-blue-800/80 rounded-xl font-bold text-xs uppercase tracking-wider transition shadow-2xs cursor-pointer"
                        >
                          <Eye size={14} /> View History
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination controls */}
        {!isLoading && pagination.last_page > 1 && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center bg-gray-50/50 dark:bg-slate-950/50">
            <p className="text-xs text-gray-500 dark:text-slate-400 font-medium">
              Showing page {page} of {pagination.last_page} (Total: {pagination.total} records)
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded text-xs font-bold text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-750 transition disabled:opacity-50"
              >
                Previous
              </button>
              <button
                onClick={() => setPage((p) => Math.min(pagination.last_page, p + 1))}
                disabled={page === pagination.last_page}
                className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 rounded text-xs font-bold text-gray-600 dark:text-slate-300 hover:bg-gray-50 dark:hover:bg-slate-750 transition disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

