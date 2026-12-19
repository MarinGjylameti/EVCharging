import { useState } from "react";
import type { Driver } from "../../../../contracts/operations";
import { failure, mutate } from "./api";

export function DriverCardForm({ driver, sq, onSaved }: {
  driver: Driver; sq: boolean; onSaved: (value: Driver) => void;
}) {
  const [edit, setEdit] = useState<{ value: string; version: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [savedVersion, setSavedVersion] = useState<number | null>(null);
  const value = edit?.value ?? driver.cardId ?? "";
  const conflict = edit && edit.version !== driver.version;
  async function save() {
    if (busy || !edit || conflict) return;
    setBusy(true);
    setError("");
    try {
      const result = await mutate<Driver>("drivers", "card", { version: edit.version, cardId: value.trim() || null }, driver.id);
      onSaved(result);
      setSavedVersion(result.version);
      setEdit(null);
    } catch (err) { setError(failure(err, sq)); }
    finally { setBusy(false); }
  }
  return <form onSubmit={event => { event.preventDefault(); void save(); }} style={{ display: "grid", minWidth: 165, gap: 6 }}>
    <input type="text" maxLength={20} autoComplete="off" spellCheck={false} disabled={busy}
      aria-label={`${sq ? "ID e kartës" : "Card ID"} · ${driver.email}`}
      placeholder={sq ? "Pa kartë" : "No card"} value={value}
      onChange={e => { setEdit({ value: e.target.value, version: edit?.version ?? driver.version }); setError(""); }}/>
    {edit && <div className="operations-actions">
      <button className="button-primary" disabled={busy || !!conflict || value.trim() === (driver.cardId ?? "")}>
        {value.trim() ? (sq ? "Ruaj" : "Save") : (sq ? "Hiq kartën" : "Unlink card")}
      </button>
      <button type="button" className="button-outline" disabled={busy} onClick={() => { setEdit(null); setError(""); }}>
        {sq ? "Anulo" : "Cancel"}
      </button>
    </div>}
    {(conflict || error) && <small role="alert">{conflict ? failure(new Error("version_conflict"), sq) : error}</small>}
    {!edit && savedVersion === driver.version && <small role="status">{sq ? "U ruajt" : "Saved"}</small>}
  </form>;
}
