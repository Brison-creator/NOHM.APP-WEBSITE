// NOHM fees shown on the website. One price each, always: no launch
// pricing, no discount, no struck-through "regular" price (owner,
// 2026-10-29: "make now permantly 60 for 60 no discounts now its confusing
// and also express is 30 now standard is 48 hours out no sooner no matter
// what"). Keep these in step with the NOHM admin. The two exceptions are the
// landlord plan's founding price (rentals.regular below, owner, 2026-12-15) and
// NOHM Autopilot's (rentals.autopilotRegular, owner, 2026-12-27).
//   <span data-fee="express">$30</span>   the fee, in whole dollars
var NOHM_PRICING = {
  express: 30,             // NOHM Express: a pro today
  now: 60,                 // NOHM NOW, "60 for 60": a pro at your door within
                           // 60 minutes of booking, or no NOW fee
  standardLeadHours: 48,   // Standard: no fee, 48 hours or more after booking
  // Rentals (set in the NOHM admin; keep these in step with it).
  //   plan: the NOHM rental plan (owner, 2026-11-16: "7.99 a month to add as
  //   many rentals as you want then we keep all the other fees in place the
  //   same way ok that makes sense also first month is free"). One price per
  //   landlord account per month, however many rentals they add, with
  //   Financial Management on every enrolled rental (rent collection and
  //   tracking, ledgers and records, payment reminders, financial reporting,
  //   the Schedule E report included). The first trialDays days are free;
  //   cancel any time. Billed by the App Store or Google Play when bought in
  //   the app, or to the landlord's card on the web. The earlier
  //   founding-partner program is closed to new landlords (owner, 2026-11-16):
  //   no page offers it, and "free" attaches to the landlord plan only as
  //   "first month free".
  //   Everything below stays as it was: the tenant's bank payment fee
  //   (achFee, each bank rent payment, which the landlord may cover: about $5
  //   is the processor's cost, NOHM keeps about $2), the applicant's
  //   background check, a walkthrough (work the landlord books) and the
  //   optional NOHM Autopilot.
  //   <span data-rental="plan">$7.99</span>        the plan, a month
  //   <span data-rental-year="plan">$95.88</span>  twelve months of it
  //   <span data-rental-days="trialDays">30</span> the free days
  //   The founding price (owner, 2026-12-15: "website price says 7.99 it
  //   needs to say till the date and 14.99 crossed out"), a 24-month lock: a
  //   landlord who joins before regularFrom (March 20, 2027, the first day of
  //   spring) keeps plan ($7.99) a month for 24 months from the day they join,
  //   then pays regular ($14.99); anyone joining on or after regularFrom pays
  //   regular. Shown with the regular price struck through, and always
  //   with the line under it: "Founding price: join before March 20, 2027 and
  //   keep $7.99/mo for 24 months. Then $14.99/mo." No countdown, no "spots
  //   left". On March 20, 2027 the site's plan price becomes 14.99 (set plan to
  //   14.99) and the founding lines come off the pages.
  //   <span data-rental="regular">$14.99</span>             from regularFrom
  //   <span data-rental-date="regularFrom">March 20, 2027</span>
  rentals: {
    plan: 7.99,
    regular: 14.99,
    regularFrom: '2027-03-20',
    trialDays: 30,
    // NOHM Autopilot, optional, per rental per month, on top of the plan
    // (owner, 2026-12-27: "Make Nohm autopilot 10 bucks a month for a limited
    // time only"): a landlord who turns it on before regularFrom (the plan's
    // date, March 20, 2027; there is no second date) keeps autopilot ($10) for
    // 24 months from the day they first turn it on, then pays autopilotRegular
    // ($19.99); from regularFrom a new Autopilot landlord pays
    // autopilotRegular. Said "Autopilot: $10/month per rental when you turn it
    // on before March 20, 2027, kept for 24 months (then $19.99)." On March 20,
    // 2027 set autopilot to 19.99 and take the dated lines off the pages. Every
    // page reads it here, not from the server's one-price key
    // (RENTAL_AUTOPILOT_PER_RENTAL_MONTHLY), which can't say both prices. Its
    // share of a $1,500 rent is worked out from it (data-rental-share).
    autopilot: 10,
    autopilotRegular: 19.99,
    achFee: 7,
    walkthrough: 79,
    // Owner, 2026-10-09: one background check, paid by the applicant
    // where the law allows. Not shown on any page since 2026-11-19: they
    // are not live for renters and applying is free, so no page has a
    // span for this price. Kept for when they are.
    application: 50
  }
};

(function (p) {
  document.querySelectorAll('[data-fee]').forEach(function (el) {
    el.textContent = '$' + p[el.getAttribute('data-fee')];
  });
  document.querySelectorAll('[data-rental]').forEach(function (el) {
    el.textContent = '$' + p.rentals[el.getAttribute('data-rental')];
  });
  // A monthly price for twelve months, in dollars and cents: 7.99 → $95.88.
  document.querySelectorAll('[data-rental-year]').forEach(function (el) {
    var month = p.rentals[el.getAttribute('data-rental-year')];
    if (typeof month === 'number') el.textContent = '$' + (Math.round(month * 12 * 100) / 100).toFixed(2);
  });
  // A day, written out: '2027-03-20' → March 20, 2027 (a fixed date, never a countdown).
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  document.querySelectorAll('[data-rental-date]').forEach(function (el) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(p.rentals[el.getAttribute('data-rental-date')] || ''));
    if (m) el.textContent = MONTHS[Number(m[2]) - 1] + ' ' + Number(m[3]) + ', ' + m[1];
  });
  // A number of days, as a bare number: 30.
  document.querySelectorAll('[data-rental-days]').forEach(function (el) {
    var days = p.rentals[el.getAttribute('data-rental-days')];
    if (typeof days === 'number') el.textContent = String(days);
  });
  // <span data-rental-share="autopilot" data-share-of="1500">0.7%</span>:
  // a rental price as a share of that rent, to one decimal.
  document.querySelectorAll('[data-rental-share]').forEach(function (el) {
    var part = p.rentals[el.getAttribute('data-rental-share')];
    var whole = Number(el.getAttribute('data-share-of'));
    if (typeof part === 'number' && whole > 0) el.textContent = Math.round((part / whole) * 1000) / 10 + '%';
  });
})(NOHM_PRICING);
