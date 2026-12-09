"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCommerce } from "@/lib/store";
import { customerApi } from "@/lib/customer-api";
import { LEGAL } from "@/lib/legal";

type Preview = { walletPaise: number; blockers: { code: string; message: string; count: number }[] };

/** Web version of in-app account deletion (Play Store "delete account" URL). */
export function DeleteAccount() {
  const { user, authReady, logout } = useCommerce();
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState("");
  const [acceptLoss, setAcceptLoss] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!user) return;
    let alive = true;
    customerApi.deletion.preview().then((r) => {
      if (!alive) return;
      if (r.ok) setPreview(r.data);
      else setLoadErr(r.message);
    });
    return () => { alive = false; };
  }, [user]);

  async function submit() {
    setBusy(true);
    setErr(null);
    const r = await customerApi.deletion.remove({ confirm, acceptWalletLoss: acceptLoss, reason: reason.trim() || undefined });
    setBusy(false);
    if (!r.ok) { setErr(r.message); return; }
    logout();
    setDone(true);
  }

  const box = "rounded-3xl border border-foreground/10 bg-nebula p-6 sm:p-8";

  if (done) {
    return (
      <div className={box}>
        <h2 className="text-xl font-semibold text-foreground">Your account is deleted</h2>
        <p className="mt-2 text-sm text-muted">You have been signed out on every device. Thank you for using AstroUnkle.</p>
        <button onClick={() => router.push("/")} className="mt-6 rounded-full bg-gold-500 px-5 py-2.5 text-sm font-semibold text-white">Go to home</button>
      </div>
    );
  }

  if (!authReady) return <div className={`${box} h-48 animate-pulse`} />;

  if (!user) {
    return (
      <div className={box}>
        <h2 className="text-lg font-semibold text-foreground">Sign in to continue</h2>
        <p className="mt-2 text-sm text-muted">Sign in with the mobile number or email of the account you want to delete.</p>
        <Link href={`/account?redirect=${encodeURIComponent(LEGAL.paths.deleteAccount)}`} className="mt-5 inline-block rounded-full bg-gold-500 px-5 py-2.5 text-sm font-semibold text-white">Sign in</Link>
        <p className="mt-6 text-sm text-muted">Cannot sign in? Write to {LEGAL.supportEmail} from your registered email, or with your registered mobile number, and we will delete the account within 7 days after checking it is yours.</p>
      </div>
    );
  }

  const blocked = (preview?.blockers.length ?? 0) > 0;
  const wallet = preview?.walletPaise ?? 0;
  const canSubmit = !!preview && !blocked && confirm.trim().toUpperCase() === "DELETE" && (wallet === 0 || acceptLoss) && !busy;

  return (
    <div className={box}>
      <h2 className="text-lg font-semibold text-foreground">Delete {user.name || "your account"}</h2>
      {loadErr && <p className="mt-3 text-sm text-red-500">{loadErr}</p>}
      {!preview && !loadErr && <p className="mt-3 text-sm text-muted">Checking your account…</p>}

      {blocked && (
        <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-foreground">
          <p className="font-semibold">Please finish these first</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">{preview!.blockers.map((b) => <li key={b.code}>{b.message}</li>)}</ul>
        </div>
      )}

      {preview && !blocked && (
        <>
          {wallet > 0 && (
            <label className="mt-5 flex items-start gap-3 rounded-2xl border border-red-500/30 bg-red-500/5 p-4 text-sm text-foreground">
              <input type="checkbox" checked={acceptLoss} onChange={(e) => setAcceptLoss(e.target.checked)} className="mt-0.5" />
              <span>Your wallet has <b>₹{(wallet / 100).toFixed(2)}</b>. I understand this balance is lost and cannot be refunded after deletion.</span>
            </label>
          )}
          <label className="mt-5 block text-sm text-foreground">
            Why are you leaving? (optional)
            <textarea value={reason} onChange={(e) => setReason(e.target.value.slice(0, 300))} rows={2} className="mt-1.5 w-full rounded-xl border border-foreground/15 bg-background px-3 py-2 text-sm" />
          </label>
          <label className="mt-4 block text-sm text-foreground">
            Type <b>DELETE</b> to confirm
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" className="mt-1.5 w-full rounded-xl border border-foreground/15 bg-background px-3 py-2 text-sm" />
          </label>
          {err && <p className="mt-3 text-sm text-red-500">{err}</p>}
          <button disabled={!canSubmit} onClick={submit} className="mt-5 rounded-full bg-red-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
            {busy ? "Deleting…" : "Delete my account permanently"}
          </button>
        </>
      )}
    </div>
  );
}
