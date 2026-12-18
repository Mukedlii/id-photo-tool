/* PhotoSpec storefront config.
   SET AT LAUNCH: paste the Polar checkout link for the "PhotoSpec — full
   export" product ($4.95 one-time) into checkoutUrl. While it is empty the
   buy button shows "Checkout opening shortly" and paid exports stay locked.
   Polar success/return URL should point to any tool page with ?paid=1
   appended (e.g. https://YOURDOMAIN/us-passport-photo/?paid=1). */
window.PHOTOSPEC_CONFIG = {
  checkoutUrl: "",
  price: "$4.95"
};
