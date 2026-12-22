import React, { useCallback, useEffect, useState } from "react";
import { Ticket, Loader2, Building2, CheckCircle2, Clock, AlertTriangle, X } from "lucide-react";
import toast from "react-hot-toast";
import api from "../lib/api";
import { friendlyError } from "../lib/apiError";

/**
 * The client's screening voucher: generate one, see what's left, the tests paid from it and what the client still
 * owes; link the client to a retainer organisation (e.g. NNPC). Shown on the breast step of clinical screening.
 *
 * Usage: <ClientVoucherCard clientId={client.clientId} visitId={visitId} />
 */
const naira = (n?: number | null) => (n == null ? "no limit" : `₦${Number(n).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`);

type Data = {
  enabled: boolean; defaultCap: number; canIssue: boolean;
  voucher: null | {
    id: number; code: string; status: string; statusLabel: string; programme: string; organization?: string | null; cap: number | null; used: number;
    remaining: number | null; outOfPocketDue: number; expiresAt?: string | null; decisionNote?: string | null;
    charges?: { id: number; test: string; amount: number; covered: number; outOfPocket: number; oopPaid?: number | null; status: string; statusLabel: string; date?: string | null }[];
  };
  history: { id: number; code: string; statusLabel: string; decisionNote?: string | null }[];
  retainer: null | { organizationId: number; organization: string; staffNumber?: string | null; capPerClient?: number | null };
};

export default function ClientVoucherCard({ clientId, visitId, compact }: { clientId: string; visitId?: number | null; compact?: boolean }) {
  const [d, setD] = useState<Data | null>(null);
  const [busy, setBusy] = useState(false);
  const [linking, setLinking] = useState(false);
  const [orgs, setOrgs] = useState<{ id: number; name: string }[]>([]);
  const [orgId, setOrgId] = useState("");
  const [staffNo, setStaffNo] = useState("");
  const [pay, setPay] = useState<{ id: number; max: number } | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [receipt, setReceipt] = useState("");

  const load = useCallback(() => {
    if (!clientId || clientId.startsWith("OFFLINE-")) return;
    api.get(`/clients/${encodeURIComponent(clientId)}/voucher`).then(({ data }) => setD(data)).catch(() => setD(null));
  }, [clientId]);
  useEffect(load, [load]);

  async function issue() {
    setBusy(true);
    try {
      const { data } = await api.post(`/clients/${encodeURIComponent(clientId)}/vouchers`, { visitId: visitId || null });
      toast.success(data.message ?? "Voucher generated.");
      load();
    } catch (e) {
      toast.error(friendlyError(e, "Could not generate the voucher."));
    } finally {
      setBusy(false);
    }
  }

  async function openLink() {
    setLinking(true);
    setOrgId(d?.retainer ? String(d.retainer.organizationId) : "");
    setStaffNo(d?.retainer?.staffNumber ?? "");
    if (!orgs.length) api.get("/retainer-orgs/options").then(({ data }) => setOrgs(data.organizations ?? [])).catch(() => undefined);
  }
  async function saveLink() {
    try {
      const { data } = await api.patch(`/clients/${encodeURIComponent(clientId)}/retainer`, { organizationId: orgId ? Number(orgId) : null, staffNumber: staffNo.trim() || null });
      toast.success(data.message);
      if (data.note) toast(data.note, { icon: "ℹ️", duration: 8000 });
      setLinking(false);
      load();
    } catch (e) {
      toast.error(friendlyError(e, "Could not save."));
    }
  }
  async function savePay() {
    if (!pay) return;
    try {
      await api.post(`/voucher-charges/${pay.id}/payment`, { amountPaid: Number(payAmount), receiptNo: receipt.trim() || null });
      toast.success("Payment recorded.");
      setPay(null);
      load();
    } catch (e) {
      toast.error(friendlyError(e, "Could not record the payment."));
    }
  }

  if (!d || (!d.enabled && !d.voucher)) return null;
  const v = d.voucher;
  const tone = !v ? "border-gray-200" : v.status === "pending" ? "border-amber-300 bg-amber-50/60 dark:bg-amber-900/10" : v.status === "approved" ? "border-green-300 bg-green-50/60 dark:bg-green-900/10" : "border-blue-200 bg-blue-50/50 dark:bg-blue-900/10";
  const inputCls = "w-full rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 px-3 py-2 text-sm";

  return (
    <section className={`rounded-2xl border ${tone} bg-white dark:bg-gray-800 p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Ticket className="w-4 h-4 text-green-700" />
          <h4 className="text-sm font-semibold text-gray-800 dark:text-white">Screening voucher</h4>
          {v ? <span className="text-xs font-mono text-gray-600 dark:text-gray-300">{v.code}</span> : null}
        </div>
        <button type="button" onClick={openLink} className="inline-flex items-center gap-1 text-xs font-semibold text-green-700 hover:underline">
          <Building2 className="w-3.5 h-3.5" /> {d.retainer ? `Retainer: ${d.retainer.organization}` : "Paid by an organisation?"}
        </button>
      </div>

      {!v ? (
        <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {d.retainer
              ? `${d.retainer.organization} pays for this client's screening${d.retainer.capPerClient ? ` (up to ${naira(d.retainer.capPerClient)})` : ""}. Generate the retainer voucher to bill them.`
              : `No voucher. A voucher pays for this client's breast screening tests, up to ${naira(d.defaultCap)}, once approved.`}
            {d.history?.[0] ? <span className="block text-xs text-gray-500 mt-1">Last: {d.history[0].code} — {d.history[0].statusLabel}{d.history[0].decisionNote ? ` (${d.history[0].decisionNote})` : ""}</span> : null}
          </p>
          {d.canIssue ? (
            <button type="button" onClick={issue} disabled={busy} className="inline-flex items-center justify-center gap-2 rounded-xl bg-green-700 hover:bg-green-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 shrink-0">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Ticket className="w-4 h-4" />} Generate voucher
            </button>
          ) : null}
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          <p className="text-sm flex items-center gap-1.5 font-semibold">
            {v.status === "pending" ? <Clock className="w-4 h-4 text-amber-600" /> : v.status === "approved" ? <CheckCircle2 className="w-4 h-4 text-green-700" /> : <AlertTriangle className="w-4 h-4 text-blue-700" />}
            <span className="text-gray-900 dark:text-white">{v.statusLabel}</span>
            <span className="font-normal text-gray-600 dark:text-gray-300">
              · {naira(v.used)} used of {naira(v.cap)}{v.remaining != null ? ` · ${naira(v.remaining)} left` : ""}
              {v.programme === "retainer" ? ` · paid by ${v.organization}` : ""}
            </span>
          </p>
          {v.status === "pending" ? <p className="text-xs text-amber-800 dark:text-amber-200">Tests done now are held and paid from the voucher once it's approved.</p> : null}
          {v.outOfPocketDue > 0 ? <p className="text-sm font-semibold text-red-700">Client still owes {naira(v.outOfPocketDue)} (above the voucher cap).</p> : null}
          {!compact && v.charges?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs min-w-[480px]">
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {v.charges.filter((c) => c.status !== "reversed").map((c) => (
                    <tr key={c.id}>
                      <td className="py-1.5 pr-2 text-gray-800 dark:text-gray-100">{c.test}</td>
                      <td className="py-1.5 pr-2 text-right">{naira(c.amount)}</td>
                      <td className="py-1.5 pr-2 text-right text-green-700">voucher {naira(c.covered)}</td>
                      <td className="py-1.5 pr-2 text-right">
                        {c.outOfPocket > 0 ? (
                          <>
                            <span className="text-red-700">client {naira(c.outOfPocket)}</span>
                            {c.oopPaid != null ? <span className="text-gray-500"> · paid {naira(c.oopPaid)}</span> : (
                              <button type="button" className="ml-2 underline font-semibold text-green-700" onClick={() => { setPay({ id: c.id, max: c.outOfPocket }); setPayAmount(String(c.outOfPocket)); setReceipt(""); }}>record payment</button>
                            )}
                          </>
                        ) : <span className="text-gray-400">{c.statusLabel}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      )}

      {pay ? (
        <div className="mt-3 rounded-xl bg-gray-50 dark:bg-gray-900 p-3 grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
          <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300">Amount paid (₦)<input className={inputCls} type="number" min={0} max={pay.max} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} /></label>
          <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300">Receipt no.<input className={inputCls} value={receipt} onChange={(e) => setReceipt(e.target.value)} /></label>
          <div className="flex gap-2">
            <button type="button" className="rounded-xl border border-gray-300 px-3 py-2 text-sm" onClick={() => setPay(null)}>Cancel</button>
            <button type="button" className="rounded-xl bg-green-700 px-3 py-2 text-sm font-semibold text-white" onClick={savePay}>Save</button>
          </div>
        </div>
      ) : null}

      {linking ? (
        <div className="mt-3 rounded-xl bg-gray-50 dark:bg-gray-900 p-3 space-y-2">
          <div className="flex items-start justify-between">
            <p className="text-sm font-semibold text-gray-800 dark:text-white">Retainership — organisation pays</p>
            <button type="button" onClick={() => setLinking(false)} aria-label="Close"><X className="w-4 h-4 text-gray-500" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select className={`${inputCls} sm:col-span-2`} value={orgId} onChange={(e) => setOrgId(e.target.value)}>
              <option value="">Not a retainer client</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <input className={inputCls} placeholder="Staff number" value={staffNo} onChange={(e) => setStaffNo(e.target.value)} disabled={!orgId} />
          </div>
          <div className="flex justify-end"><button type="button" className="rounded-xl bg-green-700 px-4 py-2 text-sm font-semibold text-white" onClick={saveLink}>Save</button></div>
        </div>
      ) : null}
    </section>
  );
}

/** One line before taking a sample: what the voucher pays for this test and what the client pays. */
export function VoucherQuote({ clientId, testType }: { clientId: string; testType: string }) {
  const [q, setQ] = useState<any>(null);
  useEffect(() => {
    setQ(null);
    if (!clientId || !testType || clientId.startsWith("OFFLINE-")) return;
    api.get("/vouchers/quote", { params: { clientId, testType } }).then(({ data }) => setQ(data)).catch(() => undefined);
  }, [clientId, testType]);
  if (!q || !q.voucher || q.price == null) return null;
  return (
    <div className={`rounded-xl px-3 py-2 text-sm ${q.voucher.status !== "pending" && q.outOfPocket > 0 ? "bg-amber-50 text-amber-900 dark:bg-amber-900/20 dark:text-amber-200" : "bg-green-50 text-green-900 dark:bg-green-900/20 dark:text-green-200"}`}>
      <b>Voucher {q.voucher.code}:</b>{" "}
      {q.voucher.status === "pending" ? <>price {naira(q.price)}</> : <>pays {naira(q.covered)} of {naira(q.price)}</>}
      {q.voucher.status !== "pending" && q.outOfPocket > 0 ? <> · <b>client pays {naira(q.outOfPocket)}</b></> : null}
      {q.note ? <span className="block text-xs opacity-80">{q.note}</span> : null}
    </div>
  );
}
