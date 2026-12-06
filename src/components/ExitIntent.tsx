import React, { useEffect, useState } from 'react';
import { X, Send, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useCheckout } from '@/hooks/use-checkout';
import { RESERVE_CTA, RESERVE_REFUND_NOTE, RESERVE_SHORT, RESERVE_SUBLINE } from '@/lib/offer';

const KEY = 'minny_exit_popup_seen';

const ExitIntent = () => {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const { isCheckingOut, startCheckout } = useCheckout();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (localStorage.getItem(KEY)) return;
    if (!window.matchMedia('(pointer: fine)').matches) return;

    let armed = false;
    const arm = setTimeout(() => { armed = true; }, 4000);

    const onOut = (e: MouseEvent) => {
      if (!armed) return;
      if (e.relatedTarget === null && e.clientY <= 10) {
        localStorage.setItem(KEY, '1');
        setOpen(true);
        document.removeEventListener('mouseout', onOut);
      }
    };
    document.addEventListener('mouseout', onOut);
    return () => {
      clearTimeout(arm);
      document.removeEventListener('mouseout', onOut);
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setBusy(true);
    setErr('');
    try {
      const { error } = await supabase.functions.invoke('subscribe', {
        body: { email, source: 'exit_popup' },
      });
      if (error) throw new Error(error.message);
      setDone(true);
    } catch (ex) {
      setErr((ex as Error).message || 'Something went wrong — try again.');
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  const reserve = () => {
    setOpen(false);
    startCheckout();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={() => setOpen(false)}>
      <div
        className="relative w-full max-w-md rounded-3xl bg-[#101410] border border-white/10 p-7 sm:p-8 text-center shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <button
          onClick={() => setOpen(false)}
          aria-label="Close"
          className="absolute top-3 right-3 h-9 w-9 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10"
        >
          <X className="h-5 w-5" />
        </button>

        {!done ? (
          <>
            <div className="tag inline-block mb-3">Before you go</div>
            <h3 className="font-display text-2xl sm:text-3xl text-white mb-2">
              <span className="text-primary">{RESERVE_SHORT}</span>.
            </h3>
            <p className="text-white/70 text-sm sm:text-base mb-5">
              {RESERVE_SUBLINE}. Less than a coffee.
            </p>
            <button
              type="button"
              onClick={reserve}
              disabled={isCheckingOut}
              className="inline-flex w-full items-center justify-center rounded-full bg-primary text-black font-semibold px-7 h-12 hover:bg-primary/90 disabled:cursor-wait disabled:opacity-70"
            >
              {isCheckingOut ? 'Opening checkout…' : RESERVE_CTA}
            </button>
            <div className="mt-2 text-xs text-white/50">{RESERVE_REFUND_NOTE}</div>

            <div className="mt-6 mb-2 text-sm text-white/60">Not ready? Don't get left in the cold.</div>
            <form onSubmit={submit} className="relative">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email me when it drops"
                aria-label="Email address"
                autoComplete="email"
                className="w-full h-12 rounded-md bg-black/60 border border-white/20 focus:border-primary outline-none px-4 pr-14 text-white placeholder:text-white/40"
                disabled={busy}
              />
              <button
                type="submit"
                disabled={busy}
                aria-label="Sign up for launch updates"
                className="absolute right-1 top-1 h-10 w-10 rounded-md text-primary flex items-center justify-center hover:bg-primary/15"
              >
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
              </button>
            </form>
            {err && <div className="mt-3 text-sm text-red-400">{err}</div>}
            <div className="mt-3 text-xs text-white/40">Unsubscribe any time.</div>
          </>
        ) : (
          <>
            <div className="tag inline-block mb-3">You're in</div>
            <h3 className="font-display text-2xl sm:text-3xl text-white mb-2">We'll email you the second it drops.</h3>
            <p className="text-white/70 text-sm sm:text-base mb-5">
              Want the launch discount too? {RESERVE_SHORT}. {RESERVE_REFUND_NOTE}
            </p>
            <button
              type="button"
              onClick={reserve}
              disabled={isCheckingOut}
              className="inline-flex items-center justify-center rounded-full bg-primary text-black font-semibold px-7 h-12 hover:bg-primary/90 disabled:cursor-wait disabled:opacity-70"
            >
              {isCheckingOut ? 'Opening checkout…' : RESERVE_CTA}
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default ExitIntent;
