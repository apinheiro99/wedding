"use client";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { ErrorNote, Spinner } from "./auth";

/** Pedido único de nome, exibido quando o convidado vai enviar fotos pela primeira vez. */
export function NameDialog({ onDone, onCancel }: { onDone: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api("/api/me", { method: "PATCH", json: { displayName: name } });
      onDone(name.trim().replace(/\s+/g, " "));
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Falha de conexão."); setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 px-4 backdrop-blur-sm">
      <form role="dialog" aria-modal="true" aria-labelledby="nd-title" onSubmit={save} className="card w-full max-w-sm p-6 fade-up">
        <h2 id="nd-title" className="font-serif text-2xl">Como você se chama?</h2>
        <p className="mt-2 text-sm text-muted leading-relaxed">Seu nome aparece junto das fotos que você enviar, para a família saber de quem são.</p>
        <label className="label mt-5" htmlFor="nd-name">Seu nome</label>
        <input id="nd-name" className="input" autoComplete="name" required maxLength={60} autoFocus
          value={name} onChange={(e) => setName(e.target.value)} placeholder="Como a família te chama" />
        <ErrorNote msg={err} />
        <div className="mt-6 flex justify-end gap-2">
          <button type="button" className="btn-ghost" disabled={busy} onClick={onCancel}>Agora não</button>
          <button className="btn-primary" disabled={busy || !name.trim()}>{busy ? <Spinner /> : "Continuar"}</button>
        </div>
      </form>
    </div>
  );
}
