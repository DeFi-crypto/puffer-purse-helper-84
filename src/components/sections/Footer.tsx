
import React from 'react';
import { Instagram } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PARTNER_URL } from '@/lib/site';

const TikTokIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    width="20"
    height="20"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z"/>
  </svg>
);

const Footer = () => {
  return (
    <footer className="bg-black text-white py-12 md:py-16 pb-[max(3rem,env(safe-area-inset-bottom))]">
      <div className="container-custom">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-12">
          <div className="md:col-span-2">
            <h2 className="text-2xl font-bold mb-4 text-primary neon-text">Minny Apparel</h2>
            <p className="text-gray-300 max-w-md">
              Revolutionizing winter wear with our innovative transformable jacket to purse design.
              Never worry about coat check again.
            </p>
            <div className="flex gap-6 mt-6">
              <a 
                href="https://www.instagram.com/minnyapparel/" 
                className="text-primary hover:text-primary/80 transition-colors -m-3 p-3 inline-flex" 
                aria-label="Follow us on Instagram"
                target="_blank"
                rel="noopener noreferrer"
              >
                <Instagram size={20} />
              </a>
              <a 
                href="https://www.tiktok.com/@minnyapparel" 
                className="text-primary hover:text-primary/80 transition-colors -m-3 p-3 inline-flex" 
                aria-label="Follow us on TikTok"
                target="_blank"
                rel="noopener noreferrer"
              >
                <TikTokIcon />
              </a>
            </div>
          </div>
          
          <div>
            <h3 className="text-lg font-semibold mb-4 text-secondary">Quick Links</h3>
            <ul className="space-y-1">
              <li><a href="#" className="inline-block py-1.5 text-gray-300 hover:text-primary transition-colors">Home</a></li>
              <li><a href="#features" className="inline-block py-1.5 text-gray-300 hover:text-primary transition-colors">Features</a></li>
              <li><a href="#use-cases" className="inline-block py-1.5 text-gray-300 hover:text-primary transition-colors">Nights Out</a></li>
              <li><a href="#newsletter" className="inline-block py-1.5 text-gray-300 hover:text-primary transition-colors">Updates</a></li>
              <li><a href={PARTNER_URL} target="_blank" rel="noopener" className="inline-block py-1.5 text-gray-300 hover:text-primary transition-colors">Partner With Us</a></li>
              <li><Link to="/about" className="inline-block py-1.5 text-gray-300 hover:text-primary transition-colors">About Minny Apparel</Link></li>
              <li><Link to="/founder" className="inline-block py-1.5 text-gray-300 hover:text-primary transition-colors">Founder</Link></li>
              <li><Link to="/terms" className="inline-block py-1.5 text-gray-300 hover:text-primary transition-colors">Reservation Terms</Link></li>
            </ul>
          </div>
          
          <div>
            <h3 className="text-lg font-semibold mb-4 text-accent">Contact</h3>
            <ul className="space-y-2">
              <li><a href="mailto:contact@minnyapparel.com" className="inline-block py-1.5 text-gray-300 hover:text-primary transition-colors break-all">contact@minnyapparel.com</a></li>
            </ul>
          </div>
        </div>
        
        <div className="pt-8 border-t border-gray-800 flex flex-col md:flex-row justify-between items-center">
          <div className="text-gray-400 text-sm mb-4 md:mb-0">
            &copy; {new Date().getFullYear()} Minny Apparel. All rights reserved.
          </div>
          <div>
            <a 
              href="https://www.linkedin.com/in/veeraj-chimanpure/" 
              target="_blank" 
              rel="noopener noreferrer"
              aria-label="Minnesota Cup 2025 Semifinalist"
            >
              <img 
                src="/lovable-uploads/bd4c449a-9276-43e2-b2ef-de88c03e2a85.png" 
                alt="Minnesota Cup 2025 Semifinalist" 
                className="h-16 md:h-16 hover:opacity-90 transition-opacity" 
              />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
