"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { AuthShell, ErrorNote, Spinner } from "@/components/auth";

export default function Login() {
  const router = useRouter();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  return (
    <AuthShell title="Bem-vindo" subtitle="Entre com o usuário e a senha que a família compartilhou com você." step="Acesso ao álbum">
      <form onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try {
          await api("/api/auth/login", { method: "POST", json: { login, password } });
          router.replace("/photos");
        } catch (e) { setErr(e instanceof ApiError ? e.message : "Falha de conexão."); setBusy(false); }
      }}>
        <label className="label" htmlFor="fl">Usuário</label>
        <input id="fl" className="input" autoComplete="username" autoCapitalize="none" required autoFocus value={login} onChange={(e) => setLogin(e.target.value)} />
        <label className="label mt-4" htmlFor="fp">Senha</label>
        <input id="fp" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <ErrorNote msg={err} />
        <button className="btn-primary w-full mt-6 h-12" disabled={busy}>{busy ? <Spinner /> : "Entrar"}</button>
      </form>
      <p className="mt-8 text-center text-sm text-muted">Seu nome só será pedido quando você for enviar suas fotos.</p>
    </AuthShell>
  );
}
