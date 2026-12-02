import { useEffect, useState } from 'react';
import { disablePush, enablePush, pushSupport, syncExistingSubscription } from '../lib/push.js';

const LABEL_KEY = 'wpd.deviceLabel';

function readLabel() {
  try {
    return localStorage.getItem(LABEL_KEY) || '';
  } catch {
    return '';
  }
}

function saveLabel(v) {
  try {
    localStorage.setItem(LABEL_KEY, v);
  } catch {
    /* ignore */
  }
}

export default function OptIn() {
  const support = pushSupport();
  const [status, setStatus] = useState('checking'); // checking | off | on | busy
  const [message, setMessage] = useState(null); // { type: 'ok' | 'error', text }
  const [label, setLabel] = useState(readLabel);

  useEffect(() => {
    if (!support.supported || !support.secure) return setStatus('off');
    syncExistingSubscription(readLabel())
      .then((sub) => setStatus(sub ? 'on' : 'off'))
      .catch((err) => {
        setStatus('off');
        setMessage({ type: 'error', text: `Não foi possível sincronizar: ${err.message}` });
      });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleEnable() {
    setStatus('busy');
    setMessage(null);
    try {
      saveLabel(label.trim());
      await enablePush(label.trim());
      setStatus('on');
      setMessage({ type: 'ok', text: 'Pronto! Este dispositivo vai receber notificações.' });
    } catch (err) {
      setStatus('off');
      setMessage({ type: 'error', text: err.message });
    }
  }

  async function handleDisable() {
    setStatus('busy');
    setMessage(null);
    try {
      await disablePush();
      setStatus('off');
      setMessage({ type: 'ok', text: 'Notificações desativadas neste dispositivo.' });
    } catch (err) {
      setStatus('on');
      setMessage({ type: 'error', text: err.message });
    }
  }

  const blocked = typeof Notification !== 'undefined' && Notification.permission === 'denied';

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <div className="rounded-3xl bg-white p-7 shadow-xl shadow-slate-200/70 ring-1 ring-slate-100">
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600 text-white">
          <BellIcon />
        </div>
        <h1 className="text-2xl font-bold tracking-tight">Receba nossas notificações</h1>
        <p className="mt-2 text-slate-600">
          Ative para receber avisos direto no seu navegador, mesmo com o site fechado.
        </p>

        {!support.secure && (
          <Alert type="error">Esta página precisa ser aberta via HTTPS para ativar notificações.</Alert>
        )}
        {support.secure && !support.supported && (
          <Alert type="error">
            {support.iosNeedsInstall
              ? 'No iPhone/iPad, adicione este site à Tela de Início e abra por lá para ativar.'
              : 'Seu navegador não suporta Web Push. Use o Google Chrome atualizado.'}
          </Alert>
        )}

        {support.supported && support.secure && (
          <>
            {status !== 'on' && (
              <label className="mt-6 block">
                <span className="text-sm font-medium text-slate-700">Nome do dispositivo (opcional)</span>
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  maxLength={80}
                  placeholder="Ex.: Celular da equipe de vendas"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-4 py-3 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
                />
              </label>
            )}

            {status === 'on' ? (
              <div className="mt-6 space-y-3">
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 font-medium text-emerald-700">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Notificações ativas
                </div>
                <button
                  onClick={handleDisable}
                  className="w-full rounded-xl px-4 py-3 text-sm font-medium text-slate-500 hover:bg-slate-100"
                >
                  Desativar neste dispositivo
                </button>
              </div>
            ) : (
              <button
                onClick={handleEnable}
                disabled={status === 'busy' || status === 'checking' || blocked}
                className="mt-6 w-full rounded-xl bg-indigo-600 px-4 py-4 text-lg font-semibold text-white shadow-lg shadow-indigo-600/30 transition hover:bg-indigo-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {status === 'busy' ? 'Ativando…' : status === 'checking' ? 'Verificando…' : 'Ativar Notificações'}
              </button>
            )}

            {blocked && status !== 'on' && (
              <Alert type="error">
                As notificações estão bloqueadas. Toque no cadeado da barra de endereço → Permissões → Notificações →
                Permitir, e recarregue a página.
              </Alert>
            )}
          </>
        )}

        {message && <Alert type={message.type}>{message.text}</Alert>}
      </div>
    </main>
  );
}

function Alert({ type, children }) {
  const styles = type === 'ok' ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-800';
  return <p className={`mt-4 rounded-xl px-4 py-3 text-sm ${styles}`}>{children}</p>;
}

function BellIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-7 w-7" aria-hidden>
      <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
