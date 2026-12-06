import React from 'react';
import { usePageMeta } from '@/hooks/use-page-meta';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

const Terms = () => {
  usePageMeta('/terms');

  return (
    <div className="min-h-[100svh] bg-background text-foreground">
      <div className="container-custom max-w-3xl py-10 sm:py-16">
        <Link to="/" className="inline-flex items-center py-2.5 -my-2.5 text-sm text-muted-foreground hover:text-primary transition-colors mb-6">
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to home
        </Link>

        <h1 className="font-display text-3xl sm:text-5xl mb-2">Reservation Terms</h1>
        <p className="text-muted-foreground mb-8">Last updated December 2026 · MinnyApparel Inc.</p>

        <div className="space-y-6 text-foreground/90 leading-relaxed">
          <section>
            <h2 className="text-xl font-semibold mb-2">1. What a reservation is</h2>
            <p>
              A reservation costs $5. It holds your spot in line for the Minny convertible purse-to-puffer jacket
              and gives you $20 off when we launch on Kickstarter. <strong>A reservation is not a purchase of the
              jacket.</strong> You pay nothing else until you choose to back the Kickstarter.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">2. Your $20 launch discount</h2>
            <p>
              When the Kickstarter goes live, we'll email the address you used at checkout with a link to a
              reward priced $20 below the standard one. That reward is limited to people with a reservation. The
              $5 is a separate reservation fee: Kickstarter can't apply it to a pledge, so it does not come off
              the price on top of the $20.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">3. Refunds</h2>
            <p>
              Your $5 is fully refundable. To get it back, email{' '}
              <a href="mailto:contact@minnyapparel.com" className="text-primary underline">contact@minnyapparel.com</a>{' '}
              from the address you paid with and we'll refund the card you used. A refund ends the reservation
              and its launch discount.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">4. No fixed launch or ship date</h2>
            <p>
              Minny is still on its way to production. <strong>We do not commit to a Kickstarter launch date or
              a delivery date.</strong> Any dates or timeframes we share are estimates and may change. Delivery of a
              jacket backed on Kickstarter is covered by the campaign's own terms and Kickstarter's rules.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">5. Updates</h2>
            <p>
              We'll email the address you used at checkout: first to confirm your reservation, then when the
              Kickstarter goes live. You can unsubscribe at any time; if you do, you may miss the launch email, so
              check our site or social pages for the launch.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">6. Changes to the product</h2>
            <p>
              Final materials, colors, details and price may differ from what is shown on our site as we
              finalize production. Minny is expected to retail for about $130.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">7. Shipping</h2>
            <p>
              We currently plan to ship within the United States only.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold mb-2">8. Contact</h2>
            <p>
              Questions about your reservation: <a href="mailto:contact@minnyapparel.com" className="text-primary underline">contact@minnyapparel.com</a>
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};

export default Terms;
