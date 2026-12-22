import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ticket, Building2, FileBarChart, Banknote, Settings2, Search, Loader2, X, Plus, CheckCircle2, XCircle, Ban, Download,
  Upload, Pencil, RefreshCw, ChevronLeft, ChevronRight, Users, Send, Landmark, Wallet,
} from "lucide-react";
import toast from "react-hot-toast";

import Layout from "../containers/Layout";
import PageTitle from "../components/Typography/PageTitle";
import api from "../../lib/api";
import { friendlyError } from "../../lib/apiError";

/**
 * Vouchers & Payments
 *  - Vouchers: generated for clients (breast screening), approved by the chosen approvers, used for screening tests
 *    up to the cap; anything above the cap is paid by the client.
 *  - Organisations: retainership (e.g. NNPC pays for its staff). Clients are linked by staff picking the organisation,
 *    or by matching the organisation's uploaded list.
 *  - Reports: tests paid in a period (CSV), and invoices to retainer organisations → payment → remittance to NICRAT.
 *  - Disbursements: what each hospital is owed → payouts → pay by Paystack transfer or record a bank payment.
 *  - Settings: cap, validity, approvers, price list.
 */

type Meta = { enabled: boolean; defaultCap: number; canApprove: boolean; canManage: boolean; pending: number; organizations: { id: number; name: string }[] };
type Charge = {
  id: number; sampleId?: number | null; testType: string; test: string; facility?: string | null; date?: string | null; amount: number; covered: number;
  outOfPocket: number; oopPaid?: number | null; oopReceipt?: string | null; status: string; statusLabel: string; paidToHospital: boolean; invoiced: boolean;
};
type Voucher = {
  id: number; code: string; status: string; statusLabel: string; programme: "voucher" | "retainer"; organization?: string | null; cap: number | null;
  used: number; remaining: number | null; clientId: string; clientName?: string | null; clientPhone?: string | null; facility?: string | null;
  facilityState?: string | null; requestedBy?: string | null; decidedBy?: string | null; decidedAt?: string | null; decisionNote?: string | null;
  expiresAt?: string | null; notes?: string | null; createdAt?: string | null; outOfPocketDue: number; canApprove?: boolean; canManage?: boolean; charges?: Charge[];
};
type Tab = "vouchers" | "orgs" | "reports" | "payouts" | "settings";

const card = "rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800";
const btn = "inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed";
const btnPrimary = `${btn} bg-green-700 hover:bg-green-800 text-white`;
const btnOutline = `${btn} border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700`;
const input = "w-full rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm text-gray-900 dark:text-white";
const label = "block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1";

export const naira = (n?: number | null) => (n == null ? "No limit" : `₦${Number(n).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`);
const fmtDate = (d?: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—");
const statusChip: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800", approved: "bg-green-100 text-green-800", exhausted: "bg-blue-100 text-blue-800",
  rejected: "bg-red-100 text-red-700", expired: "bg-gray-200 text-gray-700", cancelled: "bg-gray-200 text-gray-700",
  draft: "bg-gray-200 text-gray-700", sent: "bg-blue-100 text-blue-800", paid: "bg-green-100 text-green-800", remitted: "bg-emerald-200 text-emerald-900",
  processing: "bg-amber-100 text-amber-800", failed: "bg-red-100 text-red-700",
};
const Chip = ({ s, text }: { s: string; text?: string }) => (
  <span className={`inline-block whitespace-nowrap text-[11px] font-semibold px-2 py-0.5 rounded-full ${statusChip[s] ?? "bg-gray-100 text-gray-700"}`}>{text ?? s}</span>
);

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = (offset = 0) => {
  const d = new Date();
  d.setMonth(d.getMonth() + offset, 1);
  return d.toISOString().slice(0, 10);
};
const monthEnd = (offset = 0) => {
  const d = new Date();
  d.setMonth(d.getMonth() + offset + 1, 0);
  return d.toISOString().slice(0, 10);
};

async function download(url: string, params: Record<string, any>, filename: string) {
  try {
    const res = await api.get(url, { params, responseType: "blob" });
    const href = URL.createObjectURL(res.data as Blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(href);
  } catch (e) {
    toast.error(friendlyError(e, "Download failed."));
  }
}

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 sm:p-4" onClick={onClose}>
      <div className={`w-full ${wide ? "sm:max-w-3xl" : "sm:max-w-lg"} max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-gray-800 p-5 sm:p-6`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{title}</h3>
          <button type="button" onClick={onClose} className="p-2 -m-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Close">
            <X className="w-5 h-5 text-gray-500" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Stat({ label: l, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className={`${card} p-3 sm:p-4 min-w-0`}>
      <p className="text-xs text-gray-500 truncate">{l}</p>
      <p className="mt-1 text-lg sm:text-xl font-bold text-gray-900 dark:text-white break-words">{value}</p>
      {sub ? <p className="text-xs text-gray-500 mt-0.5">{sub}</p> : null}
    </div>
  );
}

export default function VouchersPage() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [tab, setTab] = useState<Tab>("vouchers");

  const loadMeta = useCallback(() => {
    api.get("/vouchers/meta").then(({ data }) => setMeta(data)).catch((e) => toast.error(friendlyError(e, "Could not load vouchers.")));
  }, []);
  useEffect(loadMeta, [loadMeta]);

  const tabs: { key: Tab; label: string; icon: any; show: boolean }[] = [
    { key: "vouchers", label: "Vouchers", icon: Ticket, show: true },
    { key: "orgs", label: "Retainer organisations", icon: Building2, show: !!meta?.canManage },
    { key: "reports", label: "Reports & billing", icon: FileBarChart, show: !!meta?.canManage },
    { key: "payouts", label: "Pay hospitals", icon: Banknote, show: !!meta?.canManage },
    { key: "settings", label: "Settings & prices", icon: Settings2, show: !!meta?.canManage },
  ];

  return (
    <Layout>
      <div className="w-full max-w-full min-w-0 overflow-x-hidden">
        <PageTitle>Vouchers & Payments</PageTitle>
        <p className="text-sm text-gray-500 -mt-4 mb-4">
          Screening vouchers (cap {meta ? naira(meta.defaultCap) : "…"}), retainer organisations, reports, and payments to hospitals.
          {meta && !meta.enabled ? <b className="text-red-600"> The voucher programme is switched off (Settings).</b> : null}
        </p>

        <div className="flex gap-2 overflow-x-auto pb-2 mb-4 -mx-1 px-1">
          {tabs.filter((t) => t.show).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`${btn} shrink-0 ${tab === t.key ? "bg-green-700 text-white" : "bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200"}`}
            >
              <t.icon className="w-4 h-4" /> {t.label}
              {t.key === "vouchers" && meta?.canApprove && meta.pending > 0 ? (
                <span className="ml-1 rounded-full bg-amber-500 text-white text-[11px] px-1.5">{meta.pending}</span>
              ) : null}
            </button>
          ))}
        </div>

        {!meta ? (
          <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-green-700" /></div>
        ) : tab === "vouchers" ? (
          <VouchersTab meta={meta} onChanged={loadMeta} />
        ) : tab === "orgs" ? (
          <OrgsTab />
        ) : tab === "reports" ? (
          <ReportsTab meta={meta} />
        ) : tab === "payouts" ? (
          <PayoutsTab />
        ) : (
          <SettingsTab onSaved={loadMeta} />
        )}
      </div>
    </Layout>
  );
}

// ── Vouchers ───────────────────────────────────────────────────────────────────

const STATUS_TABS = [
  ["", "All"], ["pending", "Waiting for approval"], ["approved", "Approved"], ["exhausted", "Used up"], ["rejected", "Not approved"], ["expired", "Expired"], ["cancelled", "Cancelled"],
];

function VouchersTab({ meta, onChanged }: { meta: Meta; onChanged: () => void }) {
  const [status, setStatus] = useState(meta.canApprove && meta.pending ? "pending" : "");
  const [programme, setProgramme] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Voucher[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [last, setLast] = useState(1);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [issuing, setIssuing] = useState(false);

  const load = useCallback(async (p = page) => {
    setLoading(true);
    try {
      const { data } = await api.get("/vouchers", { params: { status: status || undefined, programme: programme || undefined, search: search.trim() || undefined, page: p } });
      setRows(data.data ?? []);
      setCounts(data.counts ?? {});
      setLast(data.last_page ?? 1);
    } catch (e) {
      toast.error(friendlyError(e, "Could not load vouchers."));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, programme, search, page]);

  useEffect(() => {
    setPage(1);
    load(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, programme]);

  const refresh = () => {
    load(page);
    onChanged();
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1">
        {STATUS_TABS.map(([k, l]) => (
          <button key={k} type="button" onClick={() => setStatus(k)}
            className={`shrink-0 px-3 py-1.5 rounded-full text-sm border ${status === k ? "bg-gray-900 text-white border-gray-900 dark:bg-white dark:text-gray-900" : "border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200"}`}>
            {l}{k && counts[k] ? ` · ${counts[k]}` : ""}
          </button>
        ))}
      </div>

      <div className={`${card} p-3 flex flex-col sm:flex-row gap-2`}>
        <div className="flex gap-2 flex-1 min-w-0">
          <input className={input} placeholder="Voucher code, Client ID, name or phone" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (setPage(1), load(1))} />
          <button type="button" className={btnPrimary} onClick={() => (setPage(1), load(1))} aria-label="Search"><Search className="w-4 h-4" /></button>
        </div>
        <select className={`${input} sm:w-48`} value={programme} onChange={(e) => setProgramme(e.target.value)}>
          <option value="">Vouchers & retainers</option>
          <option value="voucher">Vouchers only</option>
          <option value="retainer">Retainers only</option>
        </select>
        <button type="button" className={btnOutline} onClick={() => setIssuing(true)}><Plus className="w-4 h-4" /> Generate voucher</button>
      </div>

      {loading && !rows.length ? (
        <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-green-700" /></div>
      ) : !rows.length ? (
        <div className={`${card} border-dashed p-10 text-center text-sm text-gray-500`}>No vouchers here.</div>
      ) : (
        <div className={loading ? "opacity-60" : ""}>
          <div className="grid gap-3 md:grid-cols-2 xl:hidden">
            {rows.map((v) => (
              <button key={v.id} type="button" onClick={() => setOpen(v.id)} className={`${card} p-4 text-left min-w-0`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white break-words">{v.clientName ?? v.clientId}</p>
                    <p className="text-xs text-gray-500"><b className="text-gray-700 dark:text-gray-200">{v.clientId}</b> · <span className="font-mono">{v.code}</span></p>
                  </div>
                  <Chip s={v.status} text={v.statusLabel} />
                </div>
                <p className="mt-2 text-sm text-gray-700 dark:text-gray-300">
                  {naira(v.used)} used of {naira(v.cap)}{v.remaining != null ? ` · ${naira(v.remaining)} left` : ""}
                </p>
                <p className="text-xs text-gray-500 mt-1">
                  {v.programme === "retainer" ? `Retainer · ${v.organization}` : "Voucher"} · {v.facility ?? "—"} · {fmtDate(v.createdAt)}
                </p>
              </button>
            ))}
          </div>
          <div className={`hidden xl:block ${card} overflow-x-auto`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-gray-500 border-b border-gray-100 dark:border-gray-700">
                  <th className="px-4 py-3">Client</th><th className="px-4 py-3">Voucher</th><th className="px-4 py-3">Facility</th>
                  <th className="px-4 py-3 text-right">Used / cap</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Requested</th><th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {rows.map((v) => (
                  <tr key={v.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/40 cursor-pointer" onClick={() => setOpen(v.id)}>
                    <td className="px-4 py-3"><p className="font-semibold text-gray-900 dark:text-white">{v.clientName ?? "—"}</p><p className="text-xs text-gray-500">{v.clientId}</p></td>
                    <td className="px-4 py-3"><p className="font-mono text-xs">{v.code}</p><p className="text-xs text-gray-500">{v.programme === "retainer" ? `Retainer · ${v.organization}` : "Voucher"}</p></td>
                    <td className="px-4 py-3 text-gray-700 dark:text-gray-300">{v.facility ?? "—"}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">{naira(v.used)} <span className="text-gray-400">/ {naira(v.cap)}</span></td>
                    <td className="px-4 py-3"><Chip s={v.status} text={v.statusLabel} /></td>
                    <td className="px-4 py-3 text-xs text-gray-600 dark:text-gray-300">{v.requestedBy ?? "—"}<br />{fmtDate(v.createdAt)}</td>
                    <td className="px-4 py-3 text-right">
                      {v.canApprove ? <span className="text-xs font-semibold text-amber-700">Review →</span> : <span className="text-xs text-green-700 font-semibold">Open</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {last > 1 ? (
            <div className="mt-3 flex items-center justify-center gap-3">
              <button type="button" className={btnOutline} disabled={page <= 1} onClick={() => { setPage(page - 1); load(page - 1); }}><ChevronLeft className="w-4 h-4" /></button>
              <span className="text-sm text-gray-600 dark:text-gray-300">Page {page} of {last}</span>
              <button type="button" className={btnOutline} disabled={page >= last} onClick={() => { setPage(page + 1); load(page + 1); }}><ChevronRight className="w-4 h-4" /></button>
            </div>
          ) : null}
        </div>
      )}

      {open != null ? <VoucherDetail id={open} onClose={() => setOpen(null)} onChanged={refresh} /> : null}
      {issuing ? <IssueModal onClose={() => setIssuing(false)} onDone={(id) => { setIssuing(false); refresh(); setOpen(id); }} /> : null}
    </div>
  );
}

function IssueModal({ onClose, onDone }: { onClose: () => void; onDone: (id: number) => void }) {
  const [clientId, setClientId] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  async function go() {
    if (!clientId.trim()) return toast.error("Enter the Client ID.");
    setBusy(true);
    try {
      const { data } = await api.post(`/clients/${encodeURIComponent(clientId.trim())}/vouchers`, { notes: notes.trim() || null });
      toast.success(data.message ?? "Voucher generated.");
      onDone(data.voucher.id);
    } catch (e) {
      toast.error(friendlyError(e, "Could not generate the voucher."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Generate a voucher" onClose={onClose}>
      <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
        For a client having breast screening. Retainer clients (their organisation pays) are recognised automatically.
      </p>
      <label className={label}>Client ID</label>
      <input className={input} value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="e.g. TKL-000123" autoFocus />
      <label className={`${label} mt-3`}>Notes (optional)</label>
      <textarea className={input} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <div className="mt-4 flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
        <button type="button" className={btnOutline} onClick={onClose}>Cancel</button>
        <button type="button" className={btnPrimary} onClick={go} disabled={busy}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ticket className="w-4 h-4" />} Generate</button>
      </div>
    </Modal>
  );
}

export function VoucherDetail({ id, onClose, onChanged }: { id: number; onClose: () => void; onChanged?: () => void }) {
  const [v, setV] = useState<Voucher | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState<"" | "reject" | "cancel" | "cap">("");
  const [cap, setCap] = useState("");
  const [paying, setPaying] = useState<Charge | null>(null);

  const load = useCallback(() => {
    api.get(`/vouchers/${id}`).then(({ data }) => setV(data.voucher)).catch((e) => toast.error(friendlyError(e, "Could not open the voucher.")));
  }, [id]);
  useEffect(load, [load]);

  async function act(path: string, body: any, ok: string) {
    setBusy(true);
    try {
      const { data } = path.endsWith("/cap") ? await api.patch(path, body) : await api.post(path, body);
      toast.success(data.message ?? ok);
      setV(data.voucher);
      setMode("");
      setReason("");
      onChanged?.();
    } catch (e) {
      toast.error(friendlyError(e, "That didn't work."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={v ? `Voucher ${v.code}` : "Voucher"} onClose={onClose} wide>
      {!v ? (
        <div className="py-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-green-700" /></div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Chip s={v.status} text={v.statusLabel} />
            <span className="text-sm text-gray-600 dark:text-gray-300">{v.programme === "retainer" ? `Retainer — paid by ${v.organization}` : "Screening voucher"}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Stat label="Cap" value={naira(v.cap)} />
            <Stat label="Used" value={naira(v.used)} />
            <Stat label="Left" value={v.remaining == null ? "No limit" : naira(v.remaining)} />
            <Stat label="Client still owes" value={naira(Math.max(0, v.outOfPocketDue))} />
          </div>
          <div className="text-sm text-gray-700 dark:text-gray-300 space-y-1">
            <p><b>{v.clientName}</b> · {v.clientId}{v.clientPhone ? ` · ${v.clientPhone}` : ""}</p>
            <p className="text-xs text-gray-500">
              {v.facility ?? "—"} · requested by {v.requestedBy ?? "—"} on {fmtDate(v.createdAt)}
              {v.decidedBy ? ` · ${v.status === "rejected" ? "declined" : "approved"} by ${v.decidedBy} on ${fmtDate(v.decidedAt)}` : ""}
              {v.expiresAt ? ` · valid until ${fmtDate(v.expiresAt)}` : ""}
            </p>
            {v.decisionNote ? <p className="text-xs text-gray-600 dark:text-gray-300">Note: {v.decisionNote}</p> : null}
            {v.notes ? <p className="text-xs text-gray-600 dark:text-gray-300">Notes: {v.notes}</p> : null}
          </div>

          <div>
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-2">Tests on this voucher</p>
            {!v.charges?.length ? (
              <p className="text-sm text-gray-500">No tests yet. Each test taken or performed for the client is charged here automatically.</p>
            ) : (
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-sm min-w-[620px]">
                  <thead>
                    <tr className="text-left text-xs uppercase text-gray-500 border-b border-gray-100 dark:border-gray-700">
                      <th className="px-2 py-2">Test</th><th className="px-2 py-2">Date</th><th className="px-2 py-2 text-right">Price</th>
                      <th className="px-2 py-2 text-right">Voucher</th><th className="px-2 py-2 text-right">Client pays</th><th className="px-2 py-2">Status</th><th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                    {v.charges.map((c) => (
                      <tr key={c.id} className={c.status === "reversed" ? "opacity-50" : ""}>
                        <td className="px-2 py-2"><p className="text-gray-900 dark:text-white">{c.test}</p><p className="text-xs text-gray-500">{c.facility}</p></td>
                        <td className="px-2 py-2 text-xs">{fmtDate(c.date)}</td>
                        <td className="px-2 py-2 text-right">{naira(c.amount)}</td>
                        <td className="px-2 py-2 text-right">{naira(c.covered)}</td>
                        <td className="px-2 py-2 text-right">
                          {c.outOfPocket > 0 ? (
                            <span className={c.oopPaid != null && c.oopPaid >= c.outOfPocket ? "text-green-700" : "text-red-700 font-semibold"}>{naira(c.outOfPocket)}</span>
                          ) : "—"}
                          {c.oopPaid ? <p className="text-[11px] text-gray-500">paid {naira(c.oopPaid)}{c.oopReceipt ? ` · ${c.oopReceipt}` : ""}</p> : null}
                        </td>
                        <td className="px-2 py-2"><span className="text-xs">{c.statusLabel}</span>{c.paidToHospital ? <p className="text-[11px] text-green-700">hospital paid</p> : null}</td>
                        <td className="px-2 py-2 text-right">
                          {c.outOfPocket > 0 && c.status !== "reversed" ? (
                            <button type="button" className="text-xs font-semibold text-green-700 underline whitespace-nowrap" onClick={() => setPaying(c)}>Record payment</button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {mode === "reject" || mode === "cancel" ? (
            <div className="rounded-xl bg-gray-50 dark:bg-gray-900 p-3 space-y-2">
              <label className={label}>{mode === "reject" ? "Why is it not approved?" : "Why cancel it?"}</label>
              <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
              <div className="flex gap-2 justify-end">
                <button type="button" className={btnOutline} onClick={() => setMode("")}>Back</button>
                <button type="button" className={`${btn} bg-red-600 hover:bg-red-700 text-white`} disabled={busy || reason.trim().length < 3}
                  onClick={() => act(`/vouchers/${v.id}/${mode}`, { reason }, "Done.")}>
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {mode === "reject" ? "Don't approve" : "Cancel voucher"}
                </button>
              </div>
            </div>
          ) : mode === "cap" ? (
            <div className="rounded-xl bg-gray-50 dark:bg-gray-900 p-3 space-y-2">
              <label className={label}>New cap for this voucher (₦) — leave empty for no limit</label>
              <input className={input} type="number" min={0} value={cap} onChange={(e) => setCap(e.target.value)} autoFocus />
              <div className="flex gap-2 justify-end">
                <button type="button" className={btnOutline} onClick={() => setMode("")}>Back</button>
                <button type="button" className={btnPrimary} disabled={busy} onClick={() => act(`/vouchers/${v.id}/cap`, { cap: cap === "" ? null : Number(cap) }, "Cap updated.")}>Save cap</button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col-reverse sm:flex-row flex-wrap gap-2 sm:justify-end">
              {v.canManage ? <button type="button" className={btnOutline} onClick={() => { setCap(v.cap == null ? "" : String(v.cap)); setMode("cap"); }}><Pencil className="w-4 h-4" /> Change cap</button> : null}
              {(v.canManage || v.canApprove) && ["pending", "approved", "exhausted"].includes(v.status) ? (
                <button type="button" className={btnOutline} onClick={() => setMode("cancel")}><Ban className="w-4 h-4" /> Cancel voucher</button>
              ) : null}
              {v.canApprove ? (
                <>
                  <button type="button" className={`${btn} border border-red-300 text-red-700 bg-white dark:bg-gray-900`} onClick={() => setMode("reject")}><XCircle className="w-4 h-4" /> Don't approve</button>
                  <button type="button" className={btnPrimary} disabled={busy} onClick={() => act(`/vouchers/${v.id}/approve`, {}, "Approved.")}>
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Approve
                  </button>
                </>
              ) : null}
            </div>
          )}
        </div>
      )}
      {paying ? <PaymentModal charge={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); load(); onChanged?.(); }} /> : null}
    </Modal>
  );
}

export function PaymentModal({ charge, onClose, onDone }: { charge: Charge; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState(String(charge.oopPaid ?? charge.outOfPocket));
  const [receipt, setReceipt] = useState(charge.oopReceipt ?? "");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api.post(`/voucher-charges/${charge.id}/payment`, { amountPaid: Number(amount), receiptNo: receipt.trim() || null });
      toast.success("Payment recorded.");
      onDone();
    } catch (e) {
      toast.error(friendlyError(e, "Could not record the payment."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title="Client's own payment" onClose={onClose}>
      <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">{charge.test}: the voucher paid {naira(charge.covered)}; the client owes {naira(charge.outOfPocket)}.</p>
      <label className={label}>Amount the client paid (₦)</label>
      <input className={input} type="number" min={0} max={charge.outOfPocket} value={amount} onChange={(e) => setAmount(e.target.value)} />
      <label className={`${label} mt-3`}>Receipt number (optional)</label>
      <input className={input} value={receipt} onChange={(e) => setReceipt(e.target.value)} />
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={btnOutline} onClick={onClose}>Cancel</button>
        <button type="button" className={btnPrimary} onClick={save} disabled={busy}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save</button>
      </div>
    </Modal>
  );
}

// ── Retainer organisations ───────────────────────────────────────────────────

type Org = {
  id: number; name: string; code?: string | null; contactName?: string | null; contactEmail?: string | null; contactPhone?: string | null; address?: string | null;
  capPerClient: number | null; commissionPercent: number; active: boolean; notes?: string | null; members: number; clients: number; vouchers: number; unbilled: number;
};

function OrgsTab() {
  const [orgs, setOrgs] = useState<Org[] | null>(null);
  const [edit, setEdit] = useState<Partial<Org> | null>(null);
  const [members, setMembers] = useState<Org | null>(null);
  const load = useCallback(() => {
    api.get("/retainer-orgs").then(({ data }) => setOrgs(data.organizations)).catch((e) => toast.error(friendlyError(e, "Could not load organisations.")));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <p className="text-sm text-gray-600 dark:text-gray-300">Organisations that pay for their staff's screening. Their clients' tests are billed to them; the money, less your commission, goes to NICRAT.</p>
        <button type="button" className={btnPrimary} onClick={() => setEdit({ commissionPercent: 10, active: true, capPerClient: null })}><Plus className="w-4 h-4" /> Add organisation</button>
      </div>
      {!orgs ? (
        <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-green-700" /></div>
      ) : !orgs.length ? (
        <div className={`${card} border-dashed p-10 text-center text-sm text-gray-500`}>No retainer organisations yet.</div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {orgs.map((o) => (
            <div key={o.id} className={`${card} p-4 min-w-0`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900 dark:text-white break-words">{o.name} {o.code ? <span className="text-xs text-gray-500">({o.code})</span> : null}</p>
                  <p className="text-xs text-gray-500">{o.contactName ?? "—"}{o.contactPhone ? ` · ${o.contactPhone}` : ""}</p>
                </div>
                {!o.active ? <Chip s="cancelled" text="Inactive" /> : null}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                <p><span className="text-gray-500 text-xs block">Cap per client</span>{naira(o.capPerClient)}</p>
                <p><span className="text-gray-500 text-xs block">Our commission</span>{o.commissionPercent}%</p>
                <p><span className="text-gray-500 text-xs block">On their list</span>{o.members} people</p>
                <p><span className="text-gray-500 text-xs block">Clients linked</span>{o.clients}</p>
              </div>
              <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">Not yet invoiced: <b>{naira(o.unbilled)}</b></p>
              <div className="mt-3 flex gap-2">
                <button type="button" className={btnOutline} onClick={() => setEdit(o)}><Pencil className="w-4 h-4" /> Edit</button>
                <button type="button" className={btnOutline} onClick={() => setMembers(o)}><Users className="w-4 h-4" /> Staff list</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {edit ? <OrgModal org={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} /> : null}
      {members ? <MembersModal org={members} onClose={() => { setMembers(null); load(); }} /> : null}
    </div>
  );
}

function OrgModal({ org, onClose, onSaved }: { org: Partial<Org>; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>({ ...org, capPerClient: org.capPerClient == null ? "" : String(org.capPerClient) });
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x: any) => ({ ...x, [k]: e.target.value }));
  async function save() {
    if (!String(f.name ?? "").trim()) return toast.error("Enter the organisation's name.");
    setBusy(true);
    const body = {
      name: f.name, code: f.code || null, contactName: f.contactName || null, contactEmail: f.contactEmail || null, contactPhone: f.contactPhone || null,
      address: f.address || null, capPerClient: f.capPerClient === "" ? null : Number(f.capPerClient), commissionPercent: Number(f.commissionPercent || 0),
      active: !!f.active, notes: f.notes || null,
    };
    try {
      if (org.id) await api.put(`/retainer-orgs/${org.id}`, body);
      else await api.post("/retainer-orgs", body);
      toast.success("Saved.");
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e, "Could not save."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={org.id ? `Edit ${org.name}` : "Add retainer organisation"} onClose={onClose}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className={label}>Name *</label><input className={input} value={f.name ?? ""} onChange={set("name")} placeholder="e.g. NNPC Limited" /></div>
        <div><label className={label}>Short code</label><input className={input} value={f.code ?? ""} onChange={set("code")} placeholder="NNPC" /></div>
        <div><label className={label}>Our commission (%)</label><input className={input} type="number" min={0} max={100} step="0.1" value={f.commissionPercent ?? 0} onChange={set("commissionPercent")} /></div>
        <div className="sm:col-span-2">
          <label className={label}>Most they pay per client (₦) — empty = no limit</label>
          <input className={input} type="number" min={0} value={f.capPerClient} onChange={set("capPerClient")} />
        </div>
        <div><label className={label}>Contact person</label><input className={input} value={f.contactName ?? ""} onChange={set("contactName")} /></div>
        <div><label className={label}>Contact phone</label><input className={input} value={f.contactPhone ?? ""} onChange={set("contactPhone")} /></div>
        <div className="sm:col-span-2"><label className={label}>Contact email (invoices)</label><input className={input} type="email" value={f.contactEmail ?? ""} onChange={set("contactEmail")} /></div>
        <div className="sm:col-span-2"><label className={label}>Address</label><input className={input} value={f.address ?? ""} onChange={set("address")} /></div>
        <div className="sm:col-span-2"><label className={label}>Notes</label><textarea className={input} rows={2} value={f.notes ?? ""} onChange={set("notes")} /></div>
        <label className="sm:col-span-2 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
          <input type="checkbox" checked={!!f.active} onChange={(e) => setF((x: any) => ({ ...x, active: e.target.checked }))} /> Active (clients can be linked and billed)
        </label>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={btnOutline} onClick={onClose}>Cancel</button>
        <button type="button" className={btnPrimary} onClick={save} disabled={busy}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save</button>
      </div>
    </Modal>
  );
}

function MembersModal({ org, onClose }: { org: Org; onClose: () => void }) {
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState({ fullName: "", staffNumber: "", phone: "", email: "" });
  const load = useCallback((s = search) => {
    api.get(`/retainer-orgs/${org.id}/members`, { params: { search: s || undefined } }).then(({ data }) => { setRows(data.data); setTotal(data.total); })
      .catch((e) => toast.error(friendlyError(e, "Could not load the list.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [org.id]);
  useEffect(() => load(""), [load]);

  async function upload(file: File) {
    const fd = new FormData();
    fd.append("file", file);
    setBusy(true);
    try {
      const { data } = await api.post(`/retainer-orgs/${org.id}/members/import`, fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success(data.message ?? "Imported.");
      load();
    } catch (e) {
      toast.error(friendlyError(e, "Could not import the file."));
    } finally {
      setBusy(false);
    }
  }
  async function addOne() {
    if (!add.fullName.trim() || (!add.staffNumber.trim() && !add.phone.trim())) return toast.error("Enter the name, and a staff number or phone.");
    try {
      await api.post(`/retainer-orgs/${org.id}/members`, add);
      setAdd({ fullName: "", staffNumber: "", phone: "", email: "" });
      load();
    } catch (e) {
      toast.error(friendlyError(e, "Could not add."));
    }
  }
  async function toggle(m: any) {
    try {
      await api.patch(`/retainer-members/${m.id}`, { active: !m.active });
      load();
    } catch (e) {
      toast.error(friendlyError(e, "Could not change it."));
    }
  }

  return (
    <Modal title={`${org.name} — staff list`} onClose={onClose} wide>
      <p className="text-sm text-gray-600 dark:text-gray-300">
        People on this list are recognised when a voucher is generated for them (matched on phone number), or staff can link a client by picking {org.name} and entering the staff number.
      </p>
      <div className="mt-3 flex flex-col sm:flex-row gap-2">
        <label className={`${btnOutline} cursor-pointer`}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Upload CSV
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
        <p className="text-xs text-gray-500 self-center">First row: <b>Name, Staff number, Phone, Email</b> (staff number or phone required). Re-uploading updates people already on the list.</p>
      </div>
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-5 gap-2">
        <input className={`${input} sm:col-span-2`} placeholder="Full name" value={add.fullName} onChange={(e) => setAdd({ ...add, fullName: e.target.value })} />
        <input className={input} placeholder="Staff number" value={add.staffNumber} onChange={(e) => setAdd({ ...add, staffNumber: e.target.value })} />
        <input className={input} placeholder="Phone" value={add.phone} onChange={(e) => setAdd({ ...add, phone: e.target.value })} />
        <button type="button" className={btnPrimary} onClick={addOne}><Plus className="w-4 h-4" /> Add</button>
      </div>
      <div className="mt-3 flex gap-2">
        <input className={input} placeholder="Search name, staff number, phone or Client ID" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === "Enter" && load(search)} />
        <button type="button" className={btnOutline} onClick={() => load(search)}><Search className="w-4 h-4" /></button>
      </div>
      <p className="mt-2 text-xs text-gray-500">{total} on the list</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm min-w-[560px]">
          <thead><tr className="text-left text-xs uppercase text-gray-500 border-b border-gray-100 dark:border-gray-700"><th className="py-2 pr-2">Name</th><th className="py-2 pr-2">Staff no.</th><th className="py-2 pr-2">Phone</th><th className="py-2 pr-2">Client ID</th><th className="py-2" /></tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {rows.map((m) => (
              <tr key={m.id} className={m.active ? "" : "opacity-50"}>
                <td className="py-2 pr-2">{m.fullName}</td><td className="py-2 pr-2">{m.staffNumber ?? "—"}</td><td className="py-2 pr-2">{m.phone ?? "—"}</td>
                <td className="py-2 pr-2 font-mono text-xs">{m.clientId ?? "—"}</td>
                <td className="py-2 text-right"><button type="button" className="text-xs font-semibold underline text-gray-600 dark:text-gray-300" onClick={() => toggle(m)}>{m.active ? "Remove" : "Restore"}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

// ── Reports & billing ────────────────────────────────────────────────────────

function PeriodPicker({ from, to, setFrom, setTo }: { from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void }) {
  return (
    <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
      <div><label className={label}>From</label><input className={input} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></div>
      <div><label className={label}>To</label><input className={input} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></div>
      <div className="flex gap-2">
        <button type="button" className={btnOutline} onClick={() => { setFrom(monthStart(0)); setTo(today()); }}>This month</button>
        <button type="button" className={btnOutline} onClick={() => { setFrom(monthStart(-1)); setTo(monthEnd(-1)); }}>Last month</button>
      </div>
    </div>
  );
}

function ReportsTab({ meta }: { meta: Meta }) {
  const [from, setFrom] = useState(monthStart(0));
  const [to, setTo] = useState(today());
  const [programme, setProgramme] = useState("");
  const [r, setR] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/vouchers/report", { params: { from, to, programme: programme || undefined } });
      setR(data);
    } catch (e) {
      toast.error(friendlyError(e, "Could not load the report."));
    } finally {
      setLoading(false);
    }
  }, [from, to, programme]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-5">
      <div className={`${card} p-4 space-y-3`}>
        <PeriodPicker from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <div className="flex flex-col sm:flex-row gap-2">
          <select className={`${input} sm:w-56`} value={programme} onChange={(e) => setProgramme(e.target.value)}>
            <option value="">Vouchers & retainers</option><option value="voucher">Vouchers only</option><option value="retainer">Retainers only</option>
          </select>
          <button type="button" className={btnOutline} onClick={load} disabled={loading}>{loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Refresh</button>
          <button type="button" className={btnOutline} onClick={() => download("/vouchers/report", { from, to, programme: programme || undefined, format: "csv" }, `voucher-report-${from}-to-${to}.csv`)}>
            <Download className="w-4 h-4" /> Download CSV (every test)
          </button>
        </div>
      </div>

      {r ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
            <Stat label="Tests" value={String(r.total.tests)} sub={`${r.total.clients} clients`} />
            <Stat label="Paid by vouchers / organisations" value={naira(r.total.covered)} />
            <Stat label="Paid by clients" value={naira(r.total.outOfPocket)} sub={`${naira(r.total.oopPaid)} received`} />
            <Stat label="Still to pay hospitals" value={naira(r.total.unpaidToHospital)} />
          </div>
          <div className={`${card} overflow-x-auto`}>
            <p className="px-4 pt-4 text-sm font-semibold text-gray-800 dark:text-gray-100">By facility (where the test was done)</p>
            <table className="w-full text-sm min-w-[640px] mt-2">
              <thead><tr className="text-left text-xs uppercase text-gray-500 border-b border-gray-100 dark:border-gray-700">
                <th className="px-4 py-2">Facility</th><th className="px-4 py-2 text-right">Tests</th><th className="px-4 py-2 text-right">Total price</th><th className="px-4 py-2 text-right">Voucher / org</th>
                <th className="px-4 py-2 text-right">Client</th><th className="px-4 py-2 text-right">Not yet paid to facility</th>
              </tr></thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                {r.byFacility.map((f: any) => (
                  <tr key={f.facilityId}><td className="px-4 py-2">{f.facility}</td><td className="px-4 py-2 text-right">{f.tests}</td><td className="px-4 py-2 text-right">{naira(f.amount)}</td>
                    <td className="px-4 py-2 text-right font-semibold">{naira(f.covered)}</td><td className="px-4 py-2 text-right">{naira(f.outOfPocket)}</td><td className="px-4 py-2 text-right">{naira(f.unpaidToHospital)}</td></tr>
                ))}
                {!r.byFacility.length ? <tr><td colSpan={6} className="px-4 py-6 text-center text-gray-500">No tests paid in this period.</td></tr> : null}
              </tbody>
            </table>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className={`${card} p-4`}>
              <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-2">By test</p>
              {r.byTest.map((t: any) => (
                <div key={t.testType} className="flex justify-between text-sm py-1 border-b border-gray-50 dark:border-gray-700"><span>{t.test} · {t.tests}</span><b>{naira(t.covered)}</b></div>
              ))}
            </div>
            <div className={`${card} p-4`}>
              <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-2">Vouchers generated in the period</p>
              {Object.entries(r.vouchersIssued ?? {}).map(([k, n]) => (
                <div key={k} className="flex justify-between text-sm py-1"><Chip s={k} text={k} /><b>{String(n)}</b></div>
              ))}
              {!Object.keys(r.vouchersIssued ?? {}).length ? <p className="text-sm text-gray-500">None.</p> : null}
            </div>
          </div>
        </>
      ) : null}

      <InvoicesSection orgs={meta.organizations} />
    </div>
  );
}

function InvoicesSection({ orgs }: { orgs: { id: number; name: string }[] }) {
  const [orgId, setOrgId] = useState<string>("");
  const [from, setFrom] = useState(monthStart(-1));
  const [to, setTo] = useState(monthEnd(-1));
  const [preview, setPreview] = useState<any>(null);
  const [list, setList] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<{ inv: any; action: "paid" | "remitted" } | null>(null);
  const [ref, setRef] = useState("");

  const load = useCallback(() => {
    api.get("/retainer-invoices").then(({ data }) => setList(data.invoices)).catch(() => undefined);
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    setPreview(null);
    if (!orgId) return;
    api.get("/retainer-invoices/preview", { params: { organizationId: orgId, from, to } }).then(({ data }) => setPreview(data)).catch(() => undefined);
  }, [orgId, from, to]);

  async function generate() {
    setBusy(true);
    try {
      const { data } = await api.post("/retainer-invoices", { organizationId: Number(orgId), from, to });
      toast.success(data.message);
      setPreview(null);
      setOrgId("");
      load();
    } catch (e) {
      toast.error(friendlyError(e, "Could not create the invoice."));
    } finally {
      setBusy(false);
    }
  }
  async function update(inv: any, action: string, reference?: string) {
    try {
      await api.patch(`/retainer-invoices/${inv.id}`, { action, reference: reference || null });
      toast.success("Saved.");
      setStep(null);
      setRef("");
      load();
    } catch (e) {
      toast.error(friendlyError(e, "Could not save."));
    }
  }

  return (
    <div className={`${card} p-4 space-y-4`}>
      <div>
        <p className="text-base font-semibold text-gray-900 dark:text-white flex items-center gap-2"><Send className="w-4 h-4 text-green-700" /> Retainer billing</p>
        <p className="text-sm text-gray-500">Bill an organisation for its clients' tests in a period → record its payment → record the remittance to NICRAT (less your commission).</p>
      </div>
      <div className="flex flex-col lg:flex-row gap-3 lg:items-end">
        <div className="lg:w-64"><label className={label}>Organisation</label>
          <select className={input} value={orgId} onChange={(e) => setOrgId(e.target.value)}>
            <option value="">Choose…</option>{orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </div>
        <PeriodPicker from={from} to={to} setFrom={setFrom} setTo={setTo} />
      </div>
      {preview ? (
        <div className="rounded-xl bg-gray-50 dark:bg-gray-900 p-3 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <p className="text-sm text-gray-700 dark:text-gray-200">
            {preview.charges} tests for {preview.clients} clients: <b>{naira(preview.amount)}</b> · commission {preview.commissionPercent}% = {naira(preview.commissionAmount)} · to NICRAT <b>{naira(preview.nicratAmount)}</b>
          </p>
          <button type="button" className={btnPrimary} disabled={busy || !preview.charges} onClick={generate}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Create invoice</button>
        </div>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[760px]">
          <thead><tr className="text-left text-xs uppercase text-gray-500 border-b border-gray-100 dark:border-gray-700">
            <th className="py-2 pr-2">Invoice</th><th className="py-2 pr-2">Organisation</th><th className="py-2 pr-2">Period</th><th className="py-2 pr-2 text-right">Amount</th>
            <th className="py-2 pr-2 text-right">Commission</th><th className="py-2 pr-2 text-right">To NICRAT</th><th className="py-2 pr-2">Status</th><th className="py-2" />
          </tr></thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {list.map((i) => (
              <tr key={i.id}>
                <td className="py-2 pr-2 font-mono text-xs">{i.reference}</td><td className="py-2 pr-2">{i.organization}</td>
                <td className="py-2 pr-2 text-xs">{fmtDate(i.periodFrom)} – {fmtDate(i.periodTo)}</td><td className="py-2 pr-2 text-right">{naira(i.amount)}</td>
                <td className="py-2 pr-2 text-right">{naira(i.commissionAmount)}</td><td className="py-2 pr-2 text-right font-semibold">{naira(i.nicratAmount)}</td>
                <td className="py-2 pr-2"><Chip s={i.status} />{i.paymentRef ? <p className="text-[11px] text-gray-500">{i.paymentRef}</p> : null}{i.remittanceRef ? <p className="text-[11px] text-gray-500">{i.remittanceRef}</p> : null}</td>
                <td className="py-2 text-right whitespace-nowrap space-x-2">
                  <button type="button" className="text-xs font-semibold underline text-green-700" onClick={() => download(`/retainer-invoices/${i.id}/export`, {}, `${i.reference}.csv`)}>CSV</button>
                  {i.status === "draft" ? <button type="button" className="text-xs font-semibold underline text-green-700" onClick={() => update(i, "sent")}>Mark sent</button> : null}
                  {["draft", "sent"].includes(i.status) ? <button type="button" className="text-xs font-semibold underline text-green-700" onClick={() => setStep({ inv: i, action: "paid" })}>Payment received</button> : null}
                  {i.status === "paid" ? <button type="button" className="text-xs font-semibold underline text-green-700" onClick={() => setStep({ inv: i, action: "remitted" })}>Remitted to NICRAT</button> : null}
                  {["draft", "sent"].includes(i.status) ? <button type="button" className="text-xs font-semibold underline text-red-600" onClick={() => update(i, "cancel")}>Cancel</button> : null}
                </td>
              </tr>
            ))}
            {!list.length ? <tr><td colSpan={8} className="py-6 text-center text-gray-500">No invoices yet.</td></tr> : null}
          </tbody>
        </table>
      </div>
      {step ? (
        <Modal title={step.action === "paid" ? `Payment from ${step.inv.organization}` : "Remittance to NICRAT"} onClose={() => setStep(null)}>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
            {step.action === "paid" ? `${step.inv.reference}: ${naira(step.inv.amount)} received from ${step.inv.organization}.` : `${step.inv.reference}: ${naira(step.inv.nicratAmount)} sent to NICRAT (your commission ${naira(step.inv.commissionAmount)} kept).`}
          </p>
          <label className={label}>Bank / transfer reference</label>
          <input className={input} value={ref} onChange={(e) => setRef(e.target.value)} autoFocus />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={btnOutline} onClick={() => setStep(null)}>Cancel</button>
            <button type="button" className={btnPrimary} onClick={() => update(step.inv, step.action, ref)}>Save</button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

// ── Pay hospitals ────────────────────────────────────────────────────────────

type Bank = { bankName: string; bankCode?: string | null; accountNumber: string; accountName?: string | null; ready: boolean } | null;

function PayoutsTab() {
  const [from, setFrom] = useState(monthStart(-1));
  const [to, setTo] = useState(monthEnd(-1));
  const [programme, setProgramme] = useState("voucher");
  const [preview, setPreview] = useState<any>(null);
  const [picked, setPicked] = useState<Record<number, boolean>>({});
  const [payouts, setPayouts] = useState<any[]>([]);
  const [paystack, setPaystack] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bankFor, setBankFor] = useState<{ facilityId: number; facility: string; bank: Bank } | null>(null);
  const [manual, setManual] = useState<any>(null);
  const [ref, setRef] = useState("");

  const loadPreview = useCallback(() => {
    api.get("/payouts/preview", { params: { from, to, programme } }).then(({ data }) => {
      setPreview(data);
      setPaystack(!!data.paystack);
      setPicked(Object.fromEntries((data.facilities ?? []).map((f: any) => [f.facilityId, true])));
    }).catch((e) => toast.error(friendlyError(e, "Could not load what hospitals are owed.")));
  }, [from, to, programme]);
  const loadPayouts = useCallback(() => {
    api.get("/payouts").then(({ data }) => { setPayouts(data.payouts); setPaystack(!!data.paystack); }).catch(() => undefined);
  }, []);
  useEffect(loadPreview, [loadPreview]);
  useEffect(loadPayouts, [loadPayouts]);

  const pickedIds = useMemo(() => Object.entries(picked).filter(([, v]) => v).map(([k]) => Number(k)), [picked]);
  const pickedTotal = useMemo(() => (preview?.facilities ?? []).filter((f: any) => picked[f.facilityId]).reduce((s: number, f: any) => s + f.amount, 0), [preview, picked]);

  async function create() {
    setBusy(true);
    try {
      const { data } = await api.post("/payouts", { from, to, programme, facilityIds: pickedIds });
      toast.success(data.message);
      loadPreview();
      loadPayouts();
    } catch (e) {
      toast.error(friendlyError(e, "Could not create the payouts."));
    } finally {
      setBusy(false);
    }
  }
  async function act(p: any, path: string, body: any = {}) {
    setBusy(true);
    try {
      const { data } = await api.post(`/payouts/${p.id}/${path}`, body);
      toast.success(data.message ?? "Done.");
      setManual(null);
      setRef("");
      loadPayouts();
      loadPreview();
    } catch (e) {
      toast.error(friendlyError(e, "That didn't work."));
      loadPayouts();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {!paystack ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm text-amber-900 dark:text-amber-200 flex gap-2">
          <Landmark className="w-4 h-4 shrink-0 mt-0.5" />
          <span>Bank transfers from here need Paystack (PAYSTACK_SECRET_KEY on the server). Until then, pay hospitals from your bank and record each payment with its reference.</span>
        </div>
      ) : null}

      <div className={`${card} p-4 space-y-3`}>
        <p className="text-base font-semibold text-gray-900 dark:text-white flex items-center gap-2"><Wallet className="w-4 h-4 text-green-700" /> What hospitals are owed</p>
        <PeriodPicker from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <select className={`${input} sm:w-64`} value={programme} onChange={(e) => setProgramme(e.target.value)}>
          <option value="voucher">Voucher tests</option><option value="retainer">Retainer tests</option><option value="all">Both</option>
        </select>
        {!preview ? null : !preview.facilities.length ? (
          <p className="text-sm text-gray-500">Nothing owed for this period (or already in a payout).</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[620px]">
                <thead><tr className="text-left text-xs uppercase text-gray-500 border-b border-gray-100 dark:border-gray-700">
                  <th className="py-2 pr-2 w-8" /><th className="py-2 pr-2">Hospital</th><th className="py-2 pr-2 text-right">Tests</th><th className="py-2 pr-2 text-right">Owed</th><th className="py-2 pr-2">Bank account</th>
                </tr></thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {preview.facilities.map((f: any) => (
                    <tr key={f.facilityId}>
                      <td className="py-2 pr-2"><input type="checkbox" checked={!!picked[f.facilityId]} onChange={(e) => setPicked({ ...picked, [f.facilityId]: e.target.checked })} /></td>
                      <td className="py-2 pr-2">{f.facility}<p className="text-xs text-gray-500">{f.facilityState}</p></td>
                      <td className="py-2 pr-2 text-right">{f.charges}</td>
                      <td className="py-2 pr-2 text-right font-semibold">{naira(f.amount)}</td>
                      <td className="py-2 pr-2">
                        <button type="button" className="text-xs font-semibold underline text-green-700" onClick={() => setBankFor({ facilityId: f.facilityId, facility: f.facility, bank: f.bank })}>
                          {f.bank ? `${f.bank.bankName} ••${String(f.bank.accountNumber).slice(-4)}` : "Add bank account"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
              <p className="text-sm text-gray-700 dark:text-gray-200">{pickedIds.length} hospital(s) · <b>{naira(pickedTotal)}</b></p>
              <button type="button" className={btnPrimary} onClick={create} disabled={busy || !pickedIds.length}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Create payouts</button>
            </div>
          </>
        )}
      </div>

      <div className={`${card} p-4`}>
        <p className="text-base font-semibold text-gray-900 dark:text-white mb-2">Payouts</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead><tr className="text-left text-xs uppercase text-gray-500 border-b border-gray-100 dark:border-gray-700">
              <th className="py-2 pr-2">Reference</th><th className="py-2 pr-2">Hospital</th><th className="py-2 pr-2">Period</th><th className="py-2 pr-2 text-right">Amount</th><th className="py-2 pr-2">Status</th><th className="py-2" />
            </tr></thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {payouts.map((p) => (
                <tr key={p.id}>
                  <td className="py-2 pr-2 font-mono text-xs">{p.reference}</td>
                  <td className="py-2 pr-2">{p.facility}<p className="text-[11px] text-gray-500">{p.bank ? `${p.bank.bankName} ••${String(p.bank.accountNumber).slice(-4)}` : "No bank account"}</p></td>
                  <td className="py-2 pr-2 text-xs">{fmtDate(p.periodFrom)} – {fmtDate(p.periodTo)}</td>
                  <td className="py-2 pr-2 text-right font-semibold">{naira(p.amount)}<p className="text-[11px] text-gray-500 font-normal">{p.charges} tests</p></td>
                  <td className="py-2 pr-2"><Chip s={p.status} />{p.transferRef ? <p className="text-[11px] text-gray-500">{p.transferRef}</p> : null}{p.failureReason ? <p className="text-[11px] text-red-600">{p.failureReason}</p> : null}</td>
                  <td className="py-2 text-right whitespace-nowrap space-x-2">
                    <button type="button" className="text-xs font-semibold underline text-green-700" onClick={() => download(`/payouts/${p.id}/export`, {}, `${p.reference}.csv`)}>CSV</button>
                    {["pending", "failed"].includes(p.status) && paystack && p.bank?.ready ? (
                      <button type="button" disabled={busy} className="text-xs font-semibold underline text-green-700" onClick={() => window.confirm(`Send ${naira(p.amount)} to ${p.facility} by bank transfer now?`) && act(p, "pay", { method: "paystack" })}>Transfer</button>
                    ) : null}
                    {["pending", "failed"].includes(p.status) ? <button type="button" className="text-xs font-semibold underline text-green-700" onClick={() => setManual(p)}>Record payment</button> : null}
                    {p.status === "processing" ? <button type="button" className="text-xs font-semibold underline text-green-700" onClick={() => act(p, "verify")}>Check status</button> : null}
                    {["pending", "failed"].includes(p.status) ? <button type="button" className="text-xs font-semibold underline text-red-600" onClick={() => act(p, "cancel")}>Cancel</button> : null}
                  </td>
                </tr>
              ))}
              {!payouts.length ? <tr><td colSpan={6} className="py-6 text-center text-gray-500">No payouts yet.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>

      {bankFor ? <BankModal target={bankFor} paystack={paystack} onClose={() => setBankFor(null)} onSaved={() => { setBankFor(null); loadPreview(); loadPayouts(); }} /> : null}
      {manual ? (
        <Modal title={`Record payment to ${manual.facility}`} onClose={() => setManual(null)}>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">{naira(manual.amount)} for {manual.charges} tests. Use this when you paid outside the system (bank transfer, cheque).</p>
          <label className={label}>Bank / transfer reference *</label>
          <input className={input} value={ref} onChange={(e) => setRef(e.target.value)} autoFocus />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={btnOutline} onClick={() => setManual(null)}>Cancel</button>
            <button type="button" className={btnPrimary} disabled={busy || !ref.trim()} onClick={() => act(manual, "pay", { method: "manual", reference: ref.trim() })}>Mark as paid</button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function BankModal({ target, paystack, onClose, onSaved }: { target: { facilityId: number; facility: string; bank: Bank }; paystack: boolean; onClose: () => void; onSaved: () => void }) {
  const [banks, setBanks] = useState<{ name: string; code: string }[]>([]);
  const [f, setF] = useState({ bankName: target.bank?.bankName ?? "", bankCode: target.bank?.bankCode ?? "", accountNumber: target.bank?.accountNumber ?? "", accountName: target.bank?.accountName ?? "" });
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (paystack) api.get("/payouts/banks").then(({ data }) => setBanks(data.banks ?? [])).catch(() => undefined);
  }, [paystack]);
  async function check() {
    setChecking(true);
    try {
      const { data } = await api.get("/payouts/resolve-account", { params: { accountNumber: f.accountNumber, bankCode: f.bankCode } });
      setF((x) => ({ ...x, accountName: data.accountName }));
    } catch (e) {
      toast.error(friendlyError(e, "Could not check the account."));
    } finally {
      setChecking(false);
    }
  }
  async function save() {
    setBusy(true);
    try {
      await api.put(`/facilities/${target.facilityId}/bank-account`, { ...f, bankCode: f.bankCode || null });
      toast.success("Bank account saved.");
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e, "Could not save."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={`Bank account — ${target.facility}`} onClose={onClose}>
      <div className="space-y-3">
        <div>
          <label className={label}>Bank</label>
          {banks.length ? (
            <select className={input} value={f.bankCode} onChange={(e) => setF({ ...f, bankCode: e.target.value, bankName: banks.find((b) => b.code === e.target.value)?.name ?? "" })}>
              <option value="">Choose the bank</option>{banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
          ) : (
            <input className={input} value={f.bankName} onChange={(e) => setF({ ...f, bankName: e.target.value })} placeholder="e.g. Zenith Bank" />
          )}
        </div>
        <div>
          <label className={label}>Account number (10 digits)</label>
          <div className="flex gap-2">
            <input className={input} inputMode="numeric" maxLength={10} value={f.accountNumber} onChange={(e) => setF({ ...f, accountNumber: e.target.value.replace(/\D/g, ""), accountName: paystack ? "" : f.accountName })} />
            {paystack ? <button type="button" className={btnOutline} disabled={checking || f.accountNumber.length !== 10 || !f.bankCode} onClick={check}>{checking ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Check</button> : null}
          </div>
        </div>
        <div>
          <label className={label}>Account name</label>
          <input className={input} value={f.accountName} onChange={(e) => setF({ ...f, accountName: e.target.value })} readOnly={paystack && !!f.accountName} />
          {paystack ? <p className="text-xs text-gray-500 mt-1">Tap Check to confirm the name with the bank before saving.</p> : null}
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={btnOutline} onClick={onClose}>Cancel</button>
        <button type="button" className={btnPrimary} onClick={save} disabled={busy || f.accountNumber.length !== 10 || !f.accountName || !f.bankName}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save</button>
      </div>
    </Modal>
  );
}

// ── Settings & prices ────────────────────────────────────────────────────────

function SettingsTab({ onSaved }: { onSaved: () => void }) {
  const [d, setD] = useState<any>(null);
  const [s, setS] = useState<any>(null);
  const [prices, setPrices] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [staffSearch, setStaffSearch] = useState("");
  const [cancerFilter, setCancerFilter] = useState("breast");

  useEffect(() => {
    api.get("/vouchers/settings").then(({ data }) => {
      setD(data);
      setS(data.settings);
      setPrices(data.prices.map((p: any) => ({ ...p, price: p.price == null ? "" : String(p.price) })));
    }).catch((e) => toast.error(friendlyError(e, "Could not load settings.")));
  }, []);

  if (!d || !s) return <div className="py-12 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-green-700" /></div>;

  const approvers: number[] = s.approverIds ?? [];
  const staff = (d.staff as any[]).filter((u) => !staffSearch.trim() || `${u.name} ${u.email} ${u.facility ?? ""} ${u.roles}`.toLowerCase().includes(staffSearch.toLowerCase()));

  async function save() {
    setBusy(true);
    try {
      await api.put("/vouchers/settings", { ...s, defaultCap: Number(s.defaultCap), validityDays: Number(s.validityDays) });
      await api.put("/vouchers/prices", { prices: prices.map((p) => ({ testType: p.testType, price: p.price === "" ? null : Number(p.price), active: !!p.active })) });
      toast.success("Settings and prices saved.");
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e, "Could not save."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className={`${card} p-4 grid grid-cols-1 md:grid-cols-2 gap-4`}>
        <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-100 md:col-span-2">
          <input type="checkbox" checked={!!s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} /> Voucher programme on
        </label>
        <div><label className={label}>Voucher cap (₦)</label><input className={input} type="number" min={0} value={s.defaultCap} onChange={(e) => setS({ ...s, defaultCap: e.target.value })} />
          <p className="text-xs text-gray-500 mt-1">The most one voucher can pay in total. Applies to vouchers generated from now on; a single voucher's cap can be changed on the voucher.</p></div>
        <div><label className={label}>Valid for (days after approval, 0 = no expiry)</label><input className={input} type="number" min={0} value={s.validityDays} onChange={(e) => setS({ ...s, validityDays: e.target.value })} /></div>
        <div className="md:col-span-2">
          <label className={label}>Cancer types vouchers pay for</label>
          <div className="flex flex-wrap gap-2">
            {d.cancerTypes.map((c: any) => {
              const on = (s.cancerTypes ?? []).includes(c.value);
              return (
                <button key={c.value} type="button" onClick={() => setS({ ...s, cancerTypes: on ? s.cancerTypes.filter((x: string) => x !== c.value) : [...(s.cancerTypes ?? []), c.value] })}
                  className={`px-3 py-1.5 rounded-full text-sm border ${on ? "bg-green-700 border-green-700 text-white" : "border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200"}`}>{c.label}</button>
              );
            })}
          </div>
          <p className="text-xs text-gray-500 mt-1">Retainer clients are covered for every test with a price, whatever the cancer type.</p>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-100 md:col-span-2">
          <input type="checkbox" checked={!!s.retainerNeedsApproval} onChange={(e) => setS({ ...s, retainerNeedsApproval: e.target.checked })} /> Retainer vouchers also need approval (off: approved automatically)
        </label>
      </div>

      <div className={`${card} p-4`}>
        <p className="text-base font-semibold text-gray-900 dark:text-white">Who approves vouchers</p>
        <p className="text-sm text-gray-500 mb-3">Only the people ticked here can approve. If nobody is ticked, super admins approve. Approvers get a notification for each new voucher.</p>
        <input className={`${input} mb-2`} placeholder="Search staff" value={staffSearch} onChange={(e) => setStaffSearch(e.target.value)} />
        <p className="text-xs text-gray-600 dark:text-gray-300 mb-2">{approvers.length} chosen</p>
        <div className="max-h-72 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-700 rounded-xl border border-gray-100 dark:border-gray-700">
          {staff.slice(0, 300).map((u: any) => {
            const on = approvers.includes(u.id);
            return (
              <label key={u.id} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer">
                <input type="checkbox" checked={on} onChange={() => setS({ ...s, approverIds: on ? approvers.filter((x) => x !== u.id) : [...approvers, u.id] })} />
                <span className="flex-1 min-w-0"><b className="text-gray-900 dark:text-white">{u.name}</b> <span className="text-xs text-gray-500">{u.roles}{u.facility ? ` · ${u.facility}` : ""}</span></span>
              </label>
            );
          })}
        </div>
      </div>

      <div className={`${card} p-4`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
          <div>
            <p className="text-base font-semibold text-gray-900 dark:text-white">Price list</p>
            <p className="text-sm text-gray-500">What each test costs when paid by a voucher or organisation. Leave a price empty if vouchers shouldn't pay for that test.</p>
          </div>
          <select className={`${input} sm:w-48`} value={cancerFilter} onChange={(e) => setCancerFilter(e.target.value)}>
            <option value="">All tests</option>{d.cancerTypes.map((c: any) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </div>
        <div className="divide-y divide-gray-100 dark:divide-gray-700">
          {prices.filter((p) => !cancerFilter || p.cancerType === cancerFilter).map((p) => (
            <div key={p.testType} className="flex items-center gap-3 py-2">
              <span className="flex-1 text-sm text-gray-800 dark:text-gray-100 min-w-0">{p.label}</span>
              <span className="text-sm text-gray-500">₦</span>
              <input className={`${input} w-32`} type="number" min={0} placeholder="not covered" value={p.price}
                onChange={(e) => setPrices(prices.map((x) => (x.testType === p.testType ? { ...x, price: e.target.value } : x)))} />
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-end">
        <button type="button" className={btnPrimary} onClick={save} disabled={busy}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Save settings & prices</button>
      </div>
    </div>
  );
}
