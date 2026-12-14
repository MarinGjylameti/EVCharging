"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { Language } from "../../../../contracts/account";

export function DeleteAccountForm({ language }: { language: Language }) {
  const sq = language === "sq";
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const data = new FormData(event.currentTarget);
    if (!data.has("confirm")) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    const unavailable = sq ? "Fshirja nuk u konfirmua. Provo përsëri." : "Deletion could not be confirmed. Try again.";
    try {
      const response = await fetch("/api/account/deletion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: data.get("currentPassword") }),
      });
      if (response.status === 204) {
        setDeleted(true);
        return;
      }
      if (response.status === 401) {
        window.location.assign("/account-deletion");
        return;
      }
      const failure = await response.json().catch(() => null);
      setError(failure?.code === "incorrect_password"
        ? (sq ? "Fjalëkalimi aktual nuk është i saktë." : "The current password is incorrect.")
        : failure?.code === "active_charge"
          ? (sq ? "Përfundo karikimin aktiv para se të fshish llogarinë." : "Finish the active charge before deleting your account.")
          : unavailable);
    } catch {
      setError(unavailable);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (deleted) return <section className="settings-card">
    <h2 role="status">{sq ? "Llogaria u fshi" : "Account deleted"}</h2>
    <Link href="/">{sq ? "Kthehu në faqen kryesore" : "Return to the home page"}</Link>
  </section>;

  return <form className="settings-card" onSubmit={submit}>
    <h2>{sq ? "Fshi llogarinë" : "Delete account"}</h2>
    <p>{sq ? "Fshirja është e pakthyeshme. Rrjeti ruan matjet dhe tarifat e historikut të karikimit pa lidhje me profilin tënd." : "Deletion is permanent. The network keeps charging measurements and tariff history without a link to your profile."}</p>
    {error && <p role="alert">{error}</p>}
    <fieldset disabled={busy}>
      <label>{sq ? "Fjalëkalimi aktual" : "Current password"}<input name="currentPassword" type="password" required maxLength={128} autoComplete="current-password"/></label>
      <label><span><input name="confirm" type="checkbox" required/> {sq ? "Konfirmoj fshirjen e përhershme të llogarisë." : "I confirm permanent account deletion."}</span></label>
      <button className="button-primary">{busy ? (sq ? "Duke fshirë…" : "Deleting…") : (sq ? "Fshi llogarinë" : "Delete account")}</button>
    </fieldset>
  </form>;
}
