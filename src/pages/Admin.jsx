import { useCallback, useEffect, useState } from 'react';
import { api, getAdminToken, setAdminToken } from '../lib/api.js';

const POLL_MS = 5000;

function describeDevice(d) {
  if (d.label) return d.label;
  const ua = d.userAgent || '';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Dispositivo';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
  return `${browser} · ${os}`;
}

function formatDate(iso) {
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

export default function Admin() {
  const [config, setConfig] = useState(null);
  const [devices, setDevices] = useState([]);
  const [listError, setListError] = useState(null);
  const [needsToken, setNeedsToken] = useState(false);

  const [form, setForm] = useState({ title: '', body: '', url: '/', target: 'all' });
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null); // { ok, text, summary?, results? }

  const loadDevices = useCallback(async () => {
    try {
      const list = await api('/api/subscriptions', { admin: true });
      setDevices(list);
      setListError(null);
      setNeedsToken(false);
    } catch (err) {
      if (err.status === 401) setNeedsToken(true);
      else setListError(err.message);
    }
  }, []);

  useEffect(() => {
    api('/api/config').then(setConfig).catch(() => {});
    loadDevices();
    const t = setInterval(loadDevices, POLL_MS);
    return () => clearInterval(t);
  }, [loadDevices]);

  // Se o dispositivo selecionado sumir (removido/expirado), volta para "todos".
  useEffect(() => {
    if (form.target !== 'all' && !devices.some((d) => d.id === form.target)) {
      setForm((f) => ({ ...f, target: 'all' }));
    }
  }, [devices, form.target]);

  function update(field) {
    return (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  }

  async function handleSend(e) {
    e.preventDefault();
    setSending(true);
    setResult(null);
    try {
      const data = await api('/api/notifications', { method: 'POST', body: form, admin: true });
      const { sent, total, removed } = data.summary;
      setResult({
        ok: sent > 0,
        text:
          sent === total
            ? `Notificação enviada para ${sent} dispositivo(s).`
            : `Enviada para ${sent} de ${total} dispositivo(s).` +
              (removed ? ` ${removed} inscrição(ões) expirada(s) removida(s).` : ''),
        ...data,
      });
      if (removed) loadDevices();
    } catch (err) {
      if (err.status === 401) setNeedsToken(true);
      setResult({ ok: false, text: err.message });
    } finally {
      setSending(false);
    }
  }

  async function handleRemove(id) {
    try {
      await api(`/api/subscriptions/${id}`, { method: 'DELETE', admin: true });
      loadDevices();
    } catch (err) {
      setListError(err.message);
    }
  }

  const optInUrl = `${window.location.origin}/`;

  return (
    <div className="min-h-dvh">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <div>
            <h1 className="text-lg font-bold tracking-tight">Web Push · Painel</h1>
            <p className="text-sm text-slate-500">
              Página de inscrição:{' '}
              <a href={optInUrl} target="_blank" rel="noreferrer" className="font-medium text-indigo-600 hover:underline">
                {optInUrl}
              </a>
            </p>
          </div>
          <span className="rounded-full bg-indigo-50 px-3 py-1 text-sm font-semibold text-indigo-700">
            {devices.length} inscrito(s)
          </span>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[1fr_1.1fr]">
        {config?.ephemeralKeys && (
          <Banner tone="warn" className="lg:col-span-2">
            O servidor está usando chaves VAPID temporárias. Elas mudam a cada reinício. Configure VAPID_PUBLIC_KEY e
            VAPID_PRIVATE_KEY (gere com <code className="font-mono">npm run vapid</code>).
          </Banner>
        )}

        {needsToken && <TokenPrompt onSaved={loadDevices} className="lg:col-span-2" />}

        {/* ---------- Formulário ---------- */}
        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <h2 className="text-base font-semibold">Disparar notificação</h2>
          <form onSubmit={handleSend} className="mt-5 space-y-4">
            <Field label="Título">
              <input required maxLength={120} value={form.title} onChange={update('title')} placeholder="Ex.: Oferta relâmpago" className={inputCls} />
            </Field>
            <Field label="Mensagem">
              <textarea rows={3} maxLength={500} value={form.body} onChange={update('body')} placeholder="Ex.: 30% de desconto só hoje." className={inputCls} />
            </Field>
            <Field label="URL de destino ao clicar" hint="URL completa (https://…) ou caminho deste site (/promo).">
              <input value={form.url} onChange={update('url')} placeholder="https://exemplo.com/promo" className={inputCls} />
            </Field>

            <fieldset>
              <legend className="text-sm font-medium text-slate-700">Destinatários</legend>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <TargetOption checked={form.target === 'all'} onChange={() => setForm((f) => ({ ...f, target: 'all' }))}>
                  Todos ({devices.length})
                </TargetOption>
                <TargetOption
                  checked={form.target !== 'all'}
                  disabled={devices.length === 0}
                  onChange={() => setForm((f) => ({ ...f, target: devices[0]?.id ?? 'all' }))}
                >
                  Dispositivo específico
                </TargetOption>
              </div>
              {form.target !== 'all' && (
                <select value={form.target} onChange={update('target')} className={`${inputCls} mt-3`}>
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {describeDevice(d)} — {formatDate(d.createdAt)}
                    </option>
                  ))}
                </select>
              )}
            </fieldset>

            <button
              type="submit"
              disabled={sending || devices.length === 0}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {sending && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
              {sending ? 'Enviando…' : 'Enviar notificação'}
            </button>
            {devices.length === 0 && (
              <p className="text-center text-sm text-slate-500">Nenhum dispositivo inscrito ainda.</p>
            )}
          </form>

          {result && <SendResult result={result} />}
        </section>

        {/* ---------- Dispositivos ---------- */}
        <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-slate-200">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Dispositivos inscritos</h2>
            <button onClick={loadDevices} className="text-sm font-medium text-indigo-600 hover:underline">
              Atualizar
            </button>
          </div>
          {listError && <Banner tone="error" className="mt-4">{listError}</Banner>}
          {devices.length === 0 ? (
            <p className="mt-6 rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
              Abra <span className="font-medium text-slate-700">{optInUrl}</span> no celular e toque em “Ativar Notificações”.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-slate-100">
              {devices.map((d) => (
                <li key={d.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{describeDevice(d)}</p>
                    <p className="truncate text-xs text-slate-500">
                      {d.pushService} · inscrito em {formatDate(d.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <button
                      onClick={() => setForm((f) => ({ ...f, target: d.id }))}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
                    >
                      Selecionar
                    </button>
                    <button
                      onClick={() => handleRemove(d.id)}
                      className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                    >
                      Remover
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}

const inputCls =
  'w-full rounded-xl border border-slate-200 px-3.5 py-2.5 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100';

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

function TargetOption({ checked, disabled, onChange, children }) {
  return (
    <label
      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
        checked ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
      } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
    >
      <input type="radio" className="accent-indigo-600" checked={checked} disabled={disabled} onChange={onChange} />
      {children}
    </label>
  );
}

function Banner({ tone, className = '', children }) {
  const tones = {
    warn: 'bg-amber-50 text-amber-900 ring-amber-200',
    error: 'bg-rose-50 text-rose-800 ring-rose-200',
  };
  return <div className={`rounded-xl px-4 py-3 text-sm ring-1 ${tones[tone]} ${className}`}>{children}</div>;
}

function SendResult({ result }) {
  const partial = result.summary && result.summary.failed > 0 && result.summary.sent > 0;
  const tone = !result.ok ? 'bg-rose-50 text-rose-800 ring-rose-200' : partial ? 'bg-amber-50 text-amber-900 ring-amber-200' : 'bg-emerald-50 text-emerald-800 ring-emerald-200';
  return (
    <div role="status" className={`mt-5 rounded-xl p-4 text-sm ring-1 ${tone}`}>
      <p className="font-semibold">{result.ok ? (partial ? '⚠️ ' : '✅ ') : '❌ '}{result.text}</p>
      {result.results?.some((r) => !r.ok) && (
        <ul className="mt-2 space-y-1">
          {result.results
            .filter((r) => !r.ok)
            .map((r) => (
              <li key={r.device.id} className="text-xs">
                <span className="font-medium">{describeDevice(r.device)}</span>: {r.statusCode ? `HTTP ${r.statusCode} — ` : ''}
                {r.removed ? 'inscrição expirada/inválida, removida automaticamente.' : r.error}
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

function TokenPrompt({ onSaved, className }) {
  const [value, setValue] = useState(getAdminToken());
  return (
    <form
      className={`flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200 sm:flex-row sm:items-center ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        setAdminToken(value.trim());
        onSaved();
      }}
    >
      <span className="text-sm font-medium text-slate-700">Token de administrador:</span>
      <input type="password" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputCls} sm:flex-1`} autoComplete="off" />
      <button className="rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white">Entrar</button>
    </form>
  );
}
