// The one offer on the site: a refundable $5 reservation that unlocks $20 off at the Kickstarter launch.
// Every button, sub-line and note reads from here so the wording can't drift between pages.
// The charge itself is set in supabase/functions/create-checkout (RESERVATION_CENTS): change both together.

export const RESERVATION_PRICE = '$5';
export const LAUNCH_DISCOUNT = '$20';
/** Expected retail price, for context only. Nothing is charged at this price on the site. */
export const RETAIL_PRICE_ABOUT = 'about $130';

/** The button. */
export const RESERVE_CTA = `Reserve Mine - ${RESERVATION_PRICE}`;
/** Small text under the button. */
export const RESERVE_SUBLINE = `Save ${LAUNCH_DISCOUNT} when we launch on Kickstarter`;
/** One-line version where space is tight. */
export const RESERVE_SHORT = `${RESERVATION_PRICE} now, ${LAUNCH_DISCOUNT} off later`;
export const RESERVE_REFUND_NOTE = `Fully refundable. Your ${RESERVATION_PRICE} holds your spot and your ${LAUNCH_DISCOUNT} launch discount.`;
