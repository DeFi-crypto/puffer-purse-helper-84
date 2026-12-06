import React, { useState, useEffect } from 'react';
import { Menu, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCheckout } from '@/hooks/use-checkout';
import { RESERVE_CTA } from '@/lib/offer';
import { PARTNER_URL } from '@/lib/site';

const Navbar = () => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { isCheckingOut, startCheckout } = useCheckout();

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 10) {
        setIsScrolled(true);
      } else {
        setIsScrolled(false);
      }
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Stop the page scrolling behind the open mobile menu; close it on Escape.
  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsMobileMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [isMobileMenuOpen]);

  const toggleMobileMenu = () => {
    setIsMobileMenuOpen(!isMobileMenuOpen);
  };

  return (
    <header
      className={cn(
        'fixed top-0 left-0 right-0 z-50 transition-all duration-300',
        isScrolled ? 'glass-nav py-2 md:py-3' : 'py-3 md:py-5 bg-transparent'
      )}
    >
      <div className="container-custom flex justify-between items-center">
        <a href="#" className="flex items-center" aria-label="Minny Apparel home">
          <img 
            src="/lovable-uploads/9575f4c8-b4b8-46cc-9487-939b865fc223.png" 
            alt="Minny Apparel logo" 
            className="h-10 md:h-12 neon-text"
          />
        </a>

        <nav className="hidden md:flex space-x-8 items-center">
          <a href="#how-it-works" className="text-primary hover:text-primary/80 transition-colors">How It Works</a>
          <a 
            href="#features" 
            className="text-primary hover:text-primary/80 transition-colors"
          >
            Features
          </a>
          <a 
            href="#use-cases" 
            className="text-primary hover:text-primary/80 transition-colors"
          >
            Nights Out
          </a>
          <a 
            href="#faq" 
            className="text-primary hover:text-primary/80 transition-colors"
          >
            FAQ
          </a>
          <a
            href={PARTNER_URL}
            target="_blank"
            rel="noopener"
            className="text-primary hover:text-primary/80 transition-colors"
          >
            Partner With Us
          </a>
          <button type="button" onClick={startCheckout} disabled={isCheckingOut} className="btn-primary disabled:cursor-wait disabled:opacity-70">
            {isCheckingOut ? 'Opening checkout…' : RESERVE_CTA}
          </button>
        </nav>

        <button 
          className="md:hidden text-primary z-50 relative -mr-2 h-11 w-11 inline-flex items-center justify-center rounded-full"
          onClick={toggleMobileMenu}
          aria-label={isMobileMenuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={isMobileMenuOpen}
        >
          {isMobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
        </button>
      </div>

      {isMobileMenuOpen && (
        <>
          {/* Backdrop overlay */}
          <div 
            className="fixed inset-0 bg-background/95 backdrop-blur-sm z-40 md:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          
          {/* Menu content */}
          <div className="fixed top-[68px] left-0 right-0 z-40 md:hidden">
            <div className="mx-4 bg-black/90 backdrop-blur-md rounded-lg border border-primary/20 shadow-xl">
              <nav className="flex flex-col space-y-2 text-lg px-6 py-6">
                <a
                  href="#how-it-works"
                  className="text-primary hover:text-primary/80 transition-colors py-2"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  How It Works
                </a>
                <a 
                  href="#features" 
                  className="text-primary hover:text-primary/80 transition-colors py-2"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  Features
                </a>
                <a 
                  href="#use-cases" 
                  className="text-primary hover:text-primary/80 transition-colors py-2"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  Nights Out
                </a>
                <a 
                  href="#faq" 
                  className="text-primary hover:text-primary/80 transition-colors py-2"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  FAQ
                </a>
                <a 
                  href="#newsletter" 
                  className="text-primary hover:text-primary/80 transition-colors py-2"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  Updates
                </a>
                <a
                  href={PARTNER_URL}
                  target="_blank"
                  rel="noopener"
                  className="text-primary hover:text-primary/80 transition-colors py-2"
                  onClick={() => setIsMobileMenuOpen(false)}
                >
                  Partner With Us
                </a>
                <button
                  type="button"
                  onClick={() => { setIsMobileMenuOpen(false); startCheckout(); }}
                  disabled={isCheckingOut}
                  className="btn-primary text-center mt-4 disabled:cursor-wait disabled:opacity-70"
                >
                  {isCheckingOut ? 'Opening checkout…' : RESERVE_CTA}
                </button>
              </nav>
            </div>
          </div>
        </>
      )}
    </header>
  );
};

export default Navbar;

