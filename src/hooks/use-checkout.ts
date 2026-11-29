import { useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { readRef } from '@/lib/creator-ref';

export const useCheckout = () => {
  const [isCheckingOut, setIsCheckingOut] = useState(false);

  const startCheckout = async () => {
    try {
      setIsCheckingOut(true);
      const { data, error } = await supabase.functions.invoke('create-checkout', {
        // `ref` is the creator whose link brought this visitor here, if any (src/lib/creator-ref.ts).
        body: { accepted_terms: true, ref: readRef() },
      });
      if (error) throw new Error(error.message || 'Failed to start checkout');
      if (!data?.url) throw new Error('No checkout URL returned');
      window.location.href = data.url;
    } catch (error) {
      console.error('Checkout error:', error);
      toast.error(error instanceof Error ? error.message : 'Something went wrong. Please try again.');
      setIsCheckingOut(false);
    }
  };

  return { isCheckingOut, startCheckout };
};
