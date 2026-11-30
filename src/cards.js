/* ===== Money Map: credit card finder (pure functions, no DOM) =====
   Works out what each card would be worth a year on your own spending: rewards (with each card's caps and the
   spends it doesn't reward), milestone bonuses, the lounge visits you'd use, minus the fee (unless your spending
   waives it) and the mark-up on spending abroad. Also finds the best set of cards to hold together and which to use for what.
   Card terms were checked against card-comparison sites on the date in CHECKED; banks change them often, so the
   app says to confirm on the bank's site before applying. */
const CARDS = (() => {
  const CHECKED = '2026-11-30';
  // What you spend on, per month
  const BUCKETS = [
    {k: 'amazon', n: 'Amazon', e: '📦'},
    {k: 'flipkart', n: 'Flipkart & Myntra', e: '🛍️'},
    {k: 'online', n: 'Other online shopping, cabs & apps', e: '🌐'},
    {k: 'food', n: 'Food delivery', e: '🛵'},
    {k: 'dining', n: 'Restaurants & cafés', e: '🍽️'},
    {k: 'grocApp', n: 'Groceries on apps', e: '🛒'},
    {k: 'grocShop', n: 'Groceries in shops', e: '🧺'},
    {k: 'travel', n: 'Flights & hotels', e: '✈️'},
    {k: 'rail', n: 'Train tickets (IRCTC)', e: '🚆'},
    {k: 'fuel', n: 'Fuel', e: '⛽'},
    {k: 'telecom', n: 'Mobile, broadband & DTH', e: '📱'},
    {k: 'utilities', n: 'Electricity, gas & water', e: '💡'},
    {k: 'rent', n: 'Rent (by card)', e: '🏠'},
    {k: 'insurance', n: 'Insurance premiums', e: '🛡️'},
    {k: 'education', n: 'School & college fees', e: '📚'},
    {k: 'offline', n: 'Other shops, UPI & everything else', e: '🏪'},
    {k: 'intl', n: 'Spending abroad (in foreign currency)', e: '🌍'},
  ];
  const ALL = BUCKETS.map(b => b.k);
  const ONLINE = ['amazon', 'flipkart', 'online', 'food', 'grocApp', 'travel'];
  // how a card's reward reaches you
  const PAY = {bill: {e: '💵', n: 'Off your bill'}, claim: {e: '🧾', n: 'Cash, claim it against your bill'}, store: {e: '🪙', n: 'Store credit'}, points: {e: '⭐', n: 'Points'}};
  const DEF_PREFS = {prime: true, foodApp: 'both', grocApp: 'blinkit', fuelBrand: 'other', airtel: false, redeem: 'cash',
    loungeDom: 0, loungeIntl: 0, loungeDomValue: 750, loungeIntlValue: 1500, maxFee: 'any', applyOnly: true, cashOnly: false};
  // share of food delivery / grocery apps that goes to a given brand, from your preferences
  const foodShare = (p, app) => p.foodApp === 'both' ? 0.5 : p.foodApp === app ? 1 : 0;
  const grocShare = (p, app) => p.grocApp === app ? 1 : 0;

  /* Card definitions. unit '%': rates are % back. unit 'pts': rates are points (or miles/coins) per ₹100 and caps
     are in points; pv gives ₹ per point for cash-like and travel redemptions. Rules run in order; spend a rule
     takes is not counted again. over: 'zero' if spend past a rule's cap earns nothing, else it falls to the base.
     none: what earns nothing. Caps are per month. Fees are before 18% GST. */
  const LIST = [
    {id: 'sbi-cashback', pay: 'bill', name: 'SBI Card Cashback', bank: 'SBI Card', unit: '%', type: 'cashback',
      rules: [{b: ONLINE, r: 5, cap: 'on', over: 'zero'}], caps: {on: 2000, off: 2000}, base: 1, baseCap: 'off', baseOver: 'zero',
      none: ['fuel', 'rent', 'utilities', 'telecom', 'insurance', 'education', 'rail'], fee: 999, join: 999, waiver: 200000, forex: 3.5,
      best: '5% on almost any online spend', note: 'From April 2026: 5% online capped at ₹2,000 and 1% offline capped at ₹2,000 a statement cycle; spend past a cap earns nothing. No cashback on fuel, rent, bills, insurance, education, railways, gaming, tolls or tax payments.',
      src: 'https://www.pickmycard.in/cards/sbi-cashback'},
    {id: 'hdfc-millennia', pay: 'claim', name: 'HDFC Millennia', bank: 'HDFC Bank', unit: '%', type: 'cashback',
      rules: [{b: ['amazon', 'flipkart', 'food'], r: 5, cap: 'a'}, {b: ['travel'], r: 5, cap: 't'}], caps: {a: 1000, b: 1000, t: 1000}, base: 1, baseCap: 'b', baseOver: 'zero',
      none: ['fuel', 'rent', 'education'], fee: 1000, join: 1000, waiver: 100000, forex: 3.5, milestones: [{per: 'quarter', spend: 100000, value: 1000}],
      best: '5% on Amazon, Flipkart, Myntra, Swiggy, Zomato and 5 more brands', note: '5% on ten brands (Amazon, BookMyShow, Cult.fit, Flipkart, Myntra, Sony LIV, Swiggy, Tata CLiQ, Uber rides, Zomato), capped at 1,000 CashPoints a month; 5% on flights and hotels booked through SmartBuy, with its own 1,000 cap; 1% elsewhere, also capped at 1,000. A CashPoint is ₹1 as statement credit (₹50 fee per redemption). After ₹1 lakh spend in a quarter you get either a ₹1,000 voucher or one lounge visit (counted here as the voucher). Nothing on fuel, rent, government, wallet loads, EMIs or education via apps.',
      src: 'https://www.pickmycard.in/cards/hdfc-millennia'},
    {id: 'amazon-icici', pay: 'store', payWhere: 'Amazon Pay balance', name: 'Amazon Pay ICICI', bank: 'ICICI Bank', unit: '%', type: 'cashback', invite: true,
      rules: [{b: ['amazon'], r: p => p.prime ? 5 : 3}, {b: ['telecom', 'utilities'], r: 2}], base: 1,
      none: ['fuel', 'rent', 'education'], intlR: 0, fee: 0, join: 0, forex: 1.99,
      best: '5% on Amazon for Prime members, no cap, no fee', note: 'Lifetime free. 5% on Amazon with Prime (3% without), 2% on bills paid through Amazon Pay (bills paid elsewhere earn nothing since Oct 2025), 1% elsewhere incl. insurance; nothing on spends abroad. No cap. Now offered by invitation from Amazon.',
      src: 'https://cardadvisor.in/cards/icici-amazon-pay'},
    {id: 'flipkart-axis', pay: 'bill', name: 'Flipkart Axis Bank', bank: 'Axis Bank', unit: '%', type: 'cashback',
      rules: [{b: ['flipkart'], r: 5, cap: 'fk'}, {b: ['travel'], r: 5, cap: 'ct'}], caps: {fk: 1333, ct: 1333}, base: 1,
      none: ['fuel', 'rent', 'utilities', 'telecom', 'insurance', 'education'], fee: 500, join: 500, waiver: 350000, forex: 3.5,
      best: '5% on Flipkart, 7.5% on Myntra', note: '5% on Flipkart and Cleartrip (flights and hotels booked there), 7.5% on Myntra, each capped at ₹4,000 a quarter; 1% elsewhere. Nothing on bills, fuel, insurance, rent or wallet loads.',
      src: 'https://cardadvisor.in/cards/axis-flipkart'},
    {id: 'swiggy-ornge', pay: 'bill', name: 'Swiggy HDFC ORNGE', bank: 'HDFC Bank', unit: '%', type: 'cashback',
      rules: [{b: [['food', p => foodShare(p, 'swiggy')], ['grocApp', p => grocShare(p, 'instamart')], 'online', 'amazon', 'flipkart'], r: 5, cap: 's'}],
      caps: {s: 1500, b: 1000}, base: 1, baseCap: 'b', none: ['fuel', 'rent', 'education'], fee: 500, join: 500, forex: 3.5,
      best: '5% on Swiggy and select online brands', note: '5% on the Swiggy app (orders of ₹249+) and on select online brands, sharing one ₹1,500 monthly cap; 1% elsewhere. Comes with 12 months of Swiggy One.',
      src: 'https://www.pickmycard.in/cards/hdfc-swiggy-ornge'},
    {id: 'swiggy-blck', pay: 'bill', name: 'Swiggy HDFC BLCK', bank: 'HDFC Bank', unit: '%', type: 'cashback',
      rules: [{b: [['food', p => foodShare(p, 'swiggy')], ['grocApp', p => grocShare(p, 'instamart')]], r: 10, cap: 'a'},
        {b: ['online', 'amazon', 'flipkart'], r: 5, cap: 'b'}],
      caps: {a: 1500, b: 1500, c: 500}, base: 1, baseCap: 'c', none: ['fuel', 'rent', 'education'], fee: 1000, join: 1000, forex: 3.5,
      best: '10% on Swiggy, Instamart and Dineout', note: '10% on the Swiggy app (orders of ₹249+, capped ₹1,500 a month), 5% on select online brands (own ₹1,500 cap), 1% elsewhere (₹500 cap). No lounge access.',
      src: 'https://www.pickmycard.in/cards/hdfc-swiggy-blck'},
    {id: 'tata-neu-infinity', pay: 'store', payWhere: 'Tata Neu coins', name: 'Tata Neu Infinity HDFC', bank: 'HDFC Bank', unit: '%', type: 'NeuCoins',
      rules: [{b: [['grocApp', p => grocShare(p, 'bigbasket')]], r: 10}], base: 1.5,
      none: ['fuel', 'rent'], fee: 1499, join: 1499, waiver: 300000, forex: 2,
      lounge: {dom: 8, gate: {quarter: 50000}, intl: 4},
      best: 'Up to 10% on Tata Neu app orders, 1.5% everywhere incl. UPI', note: '5% NeuCoins on Tata brands (BigBasket, Croma, Tata CLiQ, 1mg, Westside), plus another 5% through NeuPass on selected categories when you order in the Tata Neu app: counted here as 10% on BigBasket, assuming you order through the app with NeuPass. Bills on Tata Pay, Tanishq, Cult.fit, Air India and Tata Play don’t get the extra 5%. 1.5% elsewhere; UPI earns up to 500 NeuCoins a month. NeuCoins are worth ₹1 only in the Tata Neu app, and from 25 Nov 2026 you claim them in the app.',
      src: 'https://www.hdfc.bank.in/credit-cards/tata-neu-infinity-hdfc-bank-credit-card'},
    {id: 'airtel-axis', pay: 'bill', name: 'Airtel Axis Bank', bank: 'Axis Bank', unit: '%', type: 'cashback', custom: 'airtel',
      base: 1, none: ['fuel', 'rent', 'insurance', 'education'], fee: 500, join: 500, waiver: 200000, forex: 3.5,
      best: '25% on Airtel bills, 10% on bills via Airtel Thanks', note: 'Since April 2026 the 25% on Airtel bills is capped at twice the 1% cashback you earn on other spends that month, and the 10% on other bills at once that; 10% back on Zomato and Blinkit up to ₹200 each a month (as partner credits); 1% elsewhere incl. UPI.',
      src: 'https://www.pickmycard.in/cards/axis-airtel'},
    {id: 'hsbc-live-plus', pay: 'bill', name: 'HSBC Live+', bank: 'HSBC', unit: '%', type: 'cashback',
      rules: [{b: ['dining', 'food', 'grocApp', 'grocShop', 'utilities'], r: 10, cap: 'a'}], caps: {a: 1200}, base: 1.5,
      none: ['fuel', 'rent'], fee: 999, join: 999, waiver: 200000, forex: 1.99, lounge: {dom: 2, intl: 1},
      best: '10% on dining, food delivery, groceries, shopping and bills', note: 'Since 26 July 2026: 10% on dining, food delivery, groceries, shopping (by store type: Amazon and Flipkart get 1.5%) and utility bills, sharing one ₹1,200 monthly cap; 1.5% elsewhere. 2 domestic and 1 international lounge visit a year.',
      src: 'https://cardexpress.in/reviews/hsbc-live-plus'},
    {id: 'sbi-simplyclick', pay: 'points', name: 'SBI SimplyCLICK', bank: 'SBI Card', unit: 'pts', type: 'points', pv: {cash: 0.25, travel: 0.25},
      rules: [{b: ONLINE, r: 5, cap: 'b'}], caps: {b: 12500}, base: 1, none: ['fuel', 'rent'], fee: 499, join: 499, waiver: 100000, forex: 3.5, milestones: [{per: 'year', spend: 100000, value: 2000}, {per: 'year', spend: 200000, value: 2000}],
      best: '10X at partner brands, 5X on other online spends', note: '10X points at partner brands (Swiggy, Myntra, Cleartrip, BookMyShow, Apollo 24|7 and others, about 2.5%), 5X on other online spends (1.25%, used here), 1X offline; bonus points capped at 10,000 a month; 1 point = ₹0.25. ₹2,000 travel voucher each at ₹1 lakh and ₹2 lakh of yearly online spend.',
      src: 'https://cardadvisor.in/articles/best-online-shopping-credit-cards-india-2026'},
    {id: 'bpcl-octane', pay: 'points', name: 'BPCL SBI Card Octane', bank: 'SBI Card', unit: 'pts', type: 'points', pv: {cash: 0.25, travel: 0.25},
      rules: [{b: [['fuel', p => p.fuelBrand === 'bpcl' ? 1 : 0]], r: 25, cap: 'f'}, {b: ['dining', 'grocShop', 'grocApp'], r: 10, cap: 'd'}],
      caps: {f: 2500, d: 8333}, base: 1, none: ['rent'], fuelWaiver: 1, fee: 1499, join: 1499, waiver: 200000, forex: 3.5, lounge: {dom: 4},
      best: 'Up to 7.25% at BPCL pumps', note: '25 points per ₹100 at BPCL pumps (6.25%, capped 2,500 points a cycle) plus the 1% surcharge waiver; 10 points per ₹100 on dining, groceries, departmental stores and movies (bonus capped at 7,500 points a month); 1 point elsewhere; 1 point = ₹0.25. Pick “BPCL” under fuel for this to count.',
      src: 'https://cardexpress.in/best-fuel-credit-cards'},
    {id: 'idfc-select', pay: 'points', name: 'IDFC FIRST Select', bank: 'IDFC FIRST Bank', unit: 'pts', type: 'points', pv: {cash: 0.25, travel: 0.25},
      rules: [{b: ['dining', 'travel'], r: 5}, {b: ['utilities', 'telecom', 'insurance', 'rail'], r: 0.5}], base: 1.5,
      none: ['fuel', 'rent'], fee: 0, join: 0, forex: 0, intlR: 0, lounge: {dom: 4, gate: {month: 20000}},
      best: 'Lifetime free, 0% forex, more on dining and travel', note: 'Lifetime free. After the 2026 changes: 10 points per ₹200 on dining and travel from the first rupee (1.25%), 3 per ₹200 elsewhere, 1 per ₹200 on bills, insurance and railways; 1 point = ₹0.25. No points on spends abroad from 26 Oct 2026, but no mark-up either. One domestic lounge visit a quarter after ₹20,000 spend the month before. IDFC changed these rules several times in 2026, so check before relying on them.',
      src: 'https://cardexpress.in/reviews/idfc-first-select'},
    {id: 'idfc-wealth', pay: 'points', name: 'IDFC FIRST Wealth', bank: 'IDFC FIRST Bank', unit: 'pts', type: 'points', pv: {cash: 0.25, travel: 0.25},
      rules: [{b: ['dining', 'travel'], r: 5}, {b: ['utilities', 'telecom', 'insurance', 'rail'], r: 0.5}], base: 1.5,
      none: ['fuel', 'rent'], fee: 0, join: 0, forex: 0, intlR: 0, lounge: {dom: 4, intl: 4, gate: {month: 20000}},
      best: 'Lifetime free premium card, 0% forex', note: 'Lifetime free; needs a higher income than Select. Same points as Select after the 2026 changes (1.25% on dining and travel, about 0.4% elsewhere, none on spends abroad from 26 Oct 2026), plus international lounges and golf. One domestic and one international lounge visit a quarter after ₹20,000 spend the month before. Points now expire after two years.',
      src: 'https://cardexpress.in/reviews/idfc-wealth'},
    {id: 'scapia', pay: 'store', payWhere: 'Scapia travel only', name: 'Scapia (Federal Bank)', bank: 'Federal Bank', unit: '%', type: 'Scapia coins', travelOnly: true,
      rules: [{b: ['travel'], r: 4}], base: 2,
      none: ['fuel', 'rent', 'utilities', 'telecom', 'insurance', 'education'], fee: 0, join: 0, forex: 0, lounge: {dom: Infinity, gate: {month: 20000}},
      best: 'Lifetime free, 0% forex, unlimited domestic lounges', note: 'Lifetime free. 2% back in Scapia coins (5 coins = ₹1) on spends, 4% on travel booked in the Scapia app; coins only pay for travel in the app. Earns on spends abroad too, with no mark-up; nothing on bills or insurance (since Feb 2026). Unlimited domestic lounges in a month after ₹20,000 spend.',
      src: 'https://www.pickmycard.in/cards/federal-scapia'},
    {id: 'regalia-gold', pay: 'points', name: 'HDFC Regalia Gold', bank: 'HDFC Bank', unit: 'pts', type: 'points', pv: {cash: 0.35, travel: 0.5},
      rules: [{b: ['travel'], r: 12.5, cap: 'sb'}], caps: {sb: 4000}, base: 2.5,
      none: ['fuel', 'rent', 'education'], fee: 2500, join: 2500, waiver: 400000, forex: 2,
      milestones: [{per: 'quarter', spend: 150000, value: 1500}, {per: 'year', spend: 750000, value: 5000}],
      lounge: {dom: 12, gate: {quarter: 60000}, intl: 6},
      best: 'Points worth up to 6.25% on SmartBuy flights; quarterly vouchers', note: 'From May 2026: 5 points per ₹200; a point is worth ₹0.50 on SmartBuy flights and hotels, ₹0.35 on vouchers. 5X on SmartBuy flights. ₹1,500 voucher each quarter you spend ₹1.5 lakh, ₹5,000 flight voucher at ₹7.5 lakh a year. Domestic lounges need ₹60,000 spend the quarter before.',
      src: 'https://cardadvisor.in/cards/hdfc-regalia-gold'},
    {id: 'amex-mrcc', pay: 'points', name: 'Amex Membership Rewards', bank: 'American Express', unit: 'pts', type: 'points', pv: {cash: 0.3, travel: 0.5},
      base: 2, none: ['fuel', 'rent', 'insurance', 'utilities', 'telecom'], fee: 4500, join: 1000, waiver: 150000, halfWaiver: 90000, forex: 3.5,
      milestones: [{per: 'month', spend: 6000, pts: 1000}, {per: 'month', spend: 20000, pts: 1000}],
      best: '2,000 bonus points a month for steady spending', note: '1 point per ₹50; 1,000 bonus points for four ₹1,500+ payments in a month and 1,000 more at ₹20,000 in the month. Fee waived at ₹1.5 lakh a year (half at ₹90,000). Not accepted everywhere.',
      src: 'https://cardadvisor.in/cards/amex-mrcc'},
    {id: 'diners-black', pay: 'points', name: 'HDFC Diners Club Black Metal', bank: 'HDFC Bank', unit: 'pts', type: 'points', pv: {cash: 0.3, travel: 1},
      rules: [{b: ['travel'], r: 16.65, cap: 'sb'}], caps: {sb: 12500}, base: 3.33,
      none: ['fuel', 'rent', 'education'], fee: 10000, join: 10000, waiver: 800000, forex: 2,
      milestones: [{per: 'quarter', spend: 400000, pts: 10000}], lounge: {dom: Infinity, intl: Infinity},
      best: '3.3% back on everything, unlimited lounges', note: '5 points per ₹150, worth ₹1 each on SmartBuy flights and hotels (₹0.30 as cash). 5X on SmartBuy flights (10X on hotels), bonus capped at 10,000 points a month; brand vouchers capped at 3,000 from July 2026. 10,000 bonus points in a quarter you spend ₹4 lakh. Unlimited lounges worldwide. Diners isn’t accepted everywhere.',
      src: 'https://cardadvisor.in/articles/hdfc-diners-club-black-metal-review-2026'},
    {id: 'infinia', pay: 'points', name: 'HDFC Infinia Metal', bank: 'HDFC Bank', unit: 'pts', type: 'points', pv: {cash: 0.3, travel: 1}, invite: true,
      rules: [{b: ['travel'], r: 16.65, cap: 'sb'}], caps: {sb: 18750}, base: 3.33, renewalPts: 12500,
      none: ['fuel', 'rent', 'education'], fee: 12500, join: 12500, waiver: 1000000, forex: 2, lounge: {dom: Infinity, intl: Infinity},
      best: '3.3% on everything, unlimited Priority Pass', note: 'By invitation. 5 points per ₹150 worth ₹1 on SmartBuy travel; 5X on SmartBuy flights (10X on hotels), bonus capped at 15,000 points a month (vouchers 3,000); 12,500 points back each year the fee is charged. From FY 2026-27 HDFC expects ₹18 lakh a year of spend (or ₹50 lakh with the bank) to keep it.',
      src: 'https://cardadvisor.in/articles/hdfc-infinia-credit-card-review-2026'},
    {id: 'axis-atlas', pay: 'points', name: 'Axis Atlas', bank: 'Axis Bank', unit: 'pts', type: 'miles', pv: {cash: 0.5, travel: 1}, closed: true,
      rules: [{b: ['travel'], r: 5, cap: 'tr'}], caps: {tr: 10000}, base: 2,
      none: ['fuel', 'rent', 'insurance', 'utilities', 'telecom', 'education'], fee: 5000, join: 5000, forex: 3.5,
      milestones: [{per: 'year', spend: 300000, pts: 2500}, {per: 'year', spend: 750000, pts: 5000}, {per: 'year', spend: 1500000, pts: 10000}],
      lounge: {dom: Infinity, intl: 4},
      best: 'EDGE Miles for airline and hotel transfers', note: '2 EDGE Miles per ₹100, 5 on direct flight and hotel bookings; a mile is worth about ₹1 on Travel Edge. Milestone miles at ₹3, 7.5 and 15 lakh a year. No fee waiver. Reported closed to new applicants in 2026.',
      src: 'https://cardexpress.in/cards/axis-atlas'},

    {id: 'irctc-sbi', pay: 'store', payWhere: 'IRCTC tickets only', name: 'IRCTC SBI Card (RuPay / Platinum)', bank: 'SBI Card', unit: 'pts', type: 'IRCTC points', pv: {cash: 1, travel: 1},
      rules: [{b: ['rail'], r: 6}], base: 0.8, none: ['fuel', 'rent'], fee: 500, join: 500, forex: 3.5,
      best: '4–10% back on AC train tickets on IRCTC, no cap', note: 'Points on AC1, AC2, AC3, Executive and Chair Car tickets booked on the IRCTC website or app, with no monthly cap: 10% from 15 Jan to 31 Mar and 15 Jul to 15 Sep, 4% the rest of the year (about 6% averaged, used here), counted on the base fare. Sleeper and 3E earn nothing extra. 1 point per ₹125 elsewhere. A point is worth ₹1 on IRCTC tickets. 4 railway lounge visits a year and no IRCTC transaction charge. Nothing on fuel, rent or wallet loads.',
      src: 'https://www.sbicard.com/en/personal/credit-cards/travel/irctc-rupay-sbi-card.page'},
    {id: 'irctc-sbi-premier', pay: 'store', payWhere: 'IRCTC tickets only', name: 'IRCTC SBI Card Premier', bank: 'SBI Card', unit: 'pts', type: 'IRCTC points', pv: {cash: 1, travel: 1},
      rules: [{b: ['rail'], r: 8}, {b: ['dining', 'utilities'], r: 2.4}], base: 0.8, none: ['fuel', 'rent'], fee: 1499, join: 1499, waiver: 200000, forex: 3.5,
      best: 'About 8% on AC train tickets (no cap), 3X on dining and bills', note: '10 points per ₹125 on AC-class and chair car tickets on IRCTC (about 8%, on the base fare; advertised as up to 10%), no monthly cap; 5 points per ₹125 on IRCTC flights (up to 750 points a month, not counted here); 3 points per ₹125 on dining and bills set up as standing instructions, 1 per ₹125 elsewhere; 1 point = ₹1 on IRCTC. 1,500 points when you pay the first fee; 2,500 points at ₹50,000 of yearly travel spend (not counted here). 8 railway lounge visits a year. Accident cover was withdrawn in July 2025.',
      src: 'https://cardadvisor.in/articles/irctc-sbi-card-premier-credit-card-review-2026'},
    {id: 'axis-ace', pay: 'bill', name: 'Axis Ace', bank: 'Axis Bank', unit: '%', type: 'cashback', closed: true,
      rules: [{b: ['utilities', 'telecom'], r: 5, cap: 'a'}, {b: ['food'], r: 4, cap: 'a'}], caps: {a: 500}, base: 1.5,
      none: ['fuel', 'rent'], fee: 499, join: 499, waiver: 200000, forex: 3.5, lounge: {dom: 4, gate: {quarter: 50000}},
      best: '5% on bills via Google Pay, 1.5% on everything else', note: '5% on bills and recharges paid through Google Pay and 4% on Swiggy, Zomato and Ola, sharing one ₹500 cap a statement cycle; 1.5% uncapped elsewhere. Pay bills through Google Pay for the 5%. Axis has stopped taking new applications.',
      src: 'https://cardadvisor.in/cards/axis-ace'},
    {id: 'hdfc-pixel-play', pay: 'claim', name: 'HDFC Pixel Play', bank: 'HDFC Bank', unit: '%', type: 'cashback',
      rules: [{b: ['food', 'dining'], r: 5, cap: 'd'}, {b: ['amazon', 'flipkart'], r: 5, cap: 's'}], caps: {d: 500, s: 500}, base: 1,
      none: ['fuel', 'rent', 'education'], fee: 500, join: 500, waiver: 100000, forex: 3.5,
      best: '5% on two categories you pick', note: '5% on two packs you choose in PayZapp (counted here as the dining and shopping packs), each capped at 500 CashPoints a month; a separate 3% on one of PayZapp, Amazon or Flipkart and 5% on SmartBuy; 1% elsewhere. Nothing on fuel, rent, EMIs, wallet loads or government spends.',
      src: 'https://www.pickmycard.in/cards/hdfc-pixel-play'},
    {id: 'hdfc-moneyback-plus', pay: 'claim', name: 'HDFC MoneyBack+', bank: 'HDFC Bank', unit: '%', type: 'cashback',
      rules: [{b: ['amazon', 'flipkart', ['food', p => foodShare(p, 'swiggy')], ['grocApp', p => grocShare(p, 'bigbasket')]], r: 2.5, cap: 'a'}], caps: {a: 625}, base: 0.25,
      none: ['fuel', 'rent', 'education'], fee: 500, join: 500, waiver: 50000, forex: 3.5, milestones: [{per: 'quarter', spend: 50000, value: 500}],
      best: '2.5% on Amazon, Flipkart, Swiggy, BigBasket', note: 'After the May 2026 cut: 10X CashPoints (2.5%) on Amazon, Flipkart, Swiggy, BigBasket and Reliance Smart, capped; 0.25% elsewhere. ₹500 voucher each quarter you spend ₹50,000. Often issued lifetime free to HDFC customers.',
      src: 'https://cardexpress.in/reviews/hdfc-moneyback-plus'},
    {id: 'icici-coral', pay: 'points', name: 'ICICI Coral', bank: 'ICICI Bank', unit: 'pts', type: 'points', pv: {cash: 0.25, travel: 0.25},
      rules: [{b: ['utilities', 'insurance'], r: 1}], base: 2, none: ['fuel', 'rent'], fee: 500, join: 500, waiver: 150000, forex: 3.5,
      lounge: {dom: 4, gate: {quarter: 75000}},
      best: 'Simple starter card, points on bills and insurance too', note: '2 points per ₹100 (about 0.5%), 1 per ₹100 on utilities and insurance; 1 point ≈ ₹0.25. One domestic lounge visit a quarter after ₹75,000 spend the quarter before. HPCL fuel surcharge waiver.',
      src: 'https://cardadvisor.in/cards/icici-coral'},
    {id: 'idfc-millennia', pay: 'points', name: 'IDFC FIRST Millennia', bank: 'IDFC FIRST Bank', unit: 'pts', type: 'points', pv: {cash: 0.25, travel: 0.25},
      rules: [{b: ['dining', 'travel'], r: 5}, {b: ['utilities', 'telecom', 'insurance', 'rail'], r: 0.5}], base: 1.5, intlR: 5,
      none: ['fuel', 'rent'], fee: 0, join: 0, forex: 0,
      best: 'Lifetime free, 0% forex', note: 'Lifetime free. 10 points per ₹200 on dining, travel and spends abroad (1.25%), 1 per ₹200 on bills, insurance and railways, 3 per ₹200 elsewhere; 1 point = ₹0.25. No mark-up abroad. From June 2026 points expire after two years and only spends up to your credit limit earn.',
      src: 'https://cardadvisor.in/banks/idfc-first-bank-credit-cards'},
    {id: 'icici-hpcl-super-saver', pay: 'bill', name: 'ICICI HPCL Super Saver', bank: 'ICICI Bank', unit: '%', type: 'cashback',
      rules: [{b: [['fuel', p => p.fuelBrand === 'hpcl' ? 1 : 0]], r: 4, cap: 'f', over: 'zero'}], caps: {f: 200}, base: 0.5, fuelWaiver: 1,
      none: ['rent'], fee: 500, join: 500, waiver: 150000, forex: 3.5,
      best: 'Up to 5% at HPCL pumps', note: '4% cashback at HPCL pumps (up to ₹200 a month), plus the 1% surcharge waiver and extra back through the HP Pay app; 2 points per ₹100 elsewhere (about 0.5%). Also 5% as points on departmental stores and bills, with a low cap (not counted here). Pick “HPCL” under fuel for this to count.',
      src: 'https://cardexpress.in/best-fuel-credit-cards'},
    {id: 'icici-sapphiro', pay: 'points', name: 'ICICI Sapphiro', bank: 'ICICI Bank', unit: 'pts', type: 'points', pv: {cash: 0.25, travel: 0.25},
      rules: [{b: ['utilities', 'insurance'], r: 1}], base: 2, intlR: 4, none: ['fuel', 'rent'], fee: 3500, join: 6500, waiver: 600000, forex: 3.5,
      lounge: {dom: 16, gate: {quarter: 75000}, intl: 2},
      best: 'Lounges for a monthly flyer, fee waived at ₹6 lakh', note: '2 points per ₹100 at home (about 0.5%), 4 abroad, 1 on bills and insurance; 1 point ≈ ₹0.25. Four domestic lounge visits a quarter after ₹75,000 spend the quarter before, 2 international visits a year, golf. ₹6,500 to join (with welcome vouchers), ₹3,500 a year after.',
      src: 'https://cardadvisor.in/cards/icici-sapphiro'},
    {id: 'amex-plat-travel', pay: 'points', name: 'Amex Platinum Travel', bank: 'American Express', unit: 'pts', type: 'points', pv: {cash: 0.3, travel: 0.5},
      base: 2, none: ['fuel', 'rent', 'insurance', 'utilities', 'telecom'], fee: 5000, join: 3500, forex: 3.5,
      milestones: [{per: 'year', spend: 700000, pts: 40000}], lounge: {dom: 8, gate: {quarter: 100000}},
      best: 'Travel vouchers once you spend ₹7 lakh a year', note: '1 point per ₹50; points are worth about ₹0.50 on travel. From March 2026 the big yearly milestone (points plus a Taj voucher) needs ₹7 lakh of spend (was ₹4 lakh); counted here as 40,000 points. Two domestic lounge visits a quarter after ₹1 lakh spend the quarter before.',
      src: 'https://cardexpress.in/reviews/amex-plat-travel'},
    {id: 'axis-magnus', pay: 'points', name: 'Axis Magnus', bank: 'Axis Bank', unit: 'pts', type: 'EDGE points', pv: {cash: 0.2, travel: 0.4},
      tiers: [{upto: 150000, r: 6}, {r: 17.5}], low: [], lowR: 0, none: ['fuel', 'rent'], fee: 12500, join: 12500, waiver: 2500000, forex: 2,
      lounge: {dom: Infinity, gate: {quarter: 50000}, intl: Infinity},
      best: 'For ₹1.5 lakh+ a month spenders; unlimited lounges', note: '12 EDGE points per ₹200, and 35 per ₹200 on spend above ₹1.5 lakh in a calendar month; points transfer 5:2 to airline partners (about ₹0.40 each) or about ₹0.20 as vouchers. Unlimited international lounges; domestic needs ₹50,000 spend in the previous three months. Fee waived only at ₹25 lakh a year.',
      src: 'https://cardadvisor.in/articles/axis-magnus-credit-card-review-2026'},
    {id: 'tata-neu-plus', pay: 'store', payWhere: 'Tata Neu coins', name: 'Tata Neu Plus HDFC', bank: 'HDFC Bank', unit: '%', type: 'NeuCoins',
      rules: [{b: [['grocApp', p => grocShare(p, 'bigbasket')]], r: 7}], base: 1,
      none: ['fuel', 'rent'], fee: 499, join: 499, waiver: 100000, forex: 3.5, lounge: {dom: 4, gate: {quarter: 50000}},
      best: 'Up to 7% on Tata Neu app orders, 1% everywhere', note: '2% NeuCoins on Tata brands (BigBasket, Croma, Tata CLiQ, 1mg, Westside), plus another 5% through NeuPass on selected categories in the Tata Neu app: counted here as 7% on BigBasket, assuming you order through the app with NeuPass. 1% elsewhere; NeuCoins are worth ₹1 only in the Tata Neu app. One lounge visit a quarter after ₹50,000 spend.',
      src: 'https://www.pickmycard.in/cards/tata-neu-plus-hdfc'},
    {id: 'sbi-simplysave', pay: 'points', name: 'SBI SimplySAVE', bank: 'SBI Card', unit: 'pts', type: 'points', pv: {cash: 0.25, travel: 0.25},
      rules: [{b: ['dining', 'grocShop', 'grocApp'], r: 6.67, cap: 'a'}], caps: {a: 5555}, base: 0.67, none: ['fuel', 'rent'], fee: 499, join: 499, waiver: 100000, forex: 3.5,
      best: '10X on dining, groceries and movies', note: '10 points per ₹150 on dining, movies, groceries and departmental stores (about 1.67%), bonus capped at 5,000 points a month; 1 per ₹150 elsewhere (about 0.17%); 1 point = ₹0.25.',
      src: 'https://cardadvisor.in/banks/sbi-credit-cards'},
    {id: 'au-lit', pay: 'points', name: 'AU LIT', bank: 'AU Small Finance Bank', unit: 'pts', type: 'points', pv: {cash: 0.25, travel: 0.25},
      base: 1, none: ['fuel', 'rent'], fee: 0, join: 0, forex: 3.5,
      best: 'Lifetime free; extra features bought separately', note: 'Lifetime free; 1 point per ₹100 (about 0.25%), up to 10,000 points a cycle. Higher rewards and lounges are paid add-ons you switch on for 90 days at a time (not counted here).',
      src: 'https://www.pickmycard.in/cards/au-lit'},
  ];
  const BY = Object.fromEntries(LIST.map(c => [c.id, c]));

  const sumB = (m, ks) => ks.reduce((s, k) => s + (m[k] || 0), 0);
  // ₹ value of a card's reward amount (points → rupees for points cards)
  const rupees = (c, amt, p) => c.unit === 'pts' ? amt * (c.pv[p.redeem] != null ? c.pv[p.redeem] : c.pv.cash) : amt;

  // Rewards in one month on spend m (₹ per bucket). Returns {byBucket: {k: ₹}, total, capsHit: [group]}
  function monthRewards(c, m, p){
    const left = {...m}, by = {}, used = {}, hit = new Set(), none = new Set(c.none || []);
    const pay = (k, amt) => { by[k] = (by[k] || 0) + amt; };
    const capLeft = g => c.caps && c.caps[g] != null ? Math.max(0, c.caps[g] - (used[g] || 0)) : Infinity;
    const take = (g, want) => { if(!g) return want; const got = Math.min(want, capLeft(g)); used[g] = (used[g] || 0) + got; if(got < want - 1e-9) hit.add(g); return got; };
    // custom: Airtel Axis
    if(c.custom === 'airtel'){
      let base = 0;
      for(const k of ALL){ if(none.has(k) || k === 'telecom' || k === 'utilities' || k === 'intl') continue; const a = (left[k] || 0) * c.base / 100; pay(k, a); base += a; left[k] = 0; }
      const z = Math.min(200, (m.food || 0) * foodShare(p, 'zomato') * 0.10), b = Math.min(200, (m.grocApp || 0) * grocShare(p, 'blinkit') * 0.10);
      if(z) pay('food', z); if(b) pay('grocApp', b);
      if(p.airtel){ const t = Math.min((m.telecom || 0) * 0.25, 2 * base); pay('telecom', t); if(t < (m.telecom || 0) * 0.25 - 1e-9) hit.add('airtel'); }
      const u = Math.min((m.utilities || 0) * 0.10, base); pay('utilities', u); if(u < (m.utilities || 0) * 0.10 - 1e-9) hit.add('bills');
      return {by, total: Object.values(by).reduce((s, v) => s + v, 0), capsHit: [...hit]};
    }
    for(const rule of c.rules || []){
      const rate = typeof rule.r === 'function' ? rule.r(p) : rule.r;
      for(const e of rule.b){
        const [k, sh] = Array.isArray(e) ? [e[0], e[1](p)] : [e, 1];
        if(none.has(k) || !(left[k] > 0) || !(sh > 0)) continue;
        const spend = left[k] * sh, want = spend * rate / 100, got = take(rule.cap, want);
        pay(k, rupees(c, got, p));
        // past the cap: either nothing more, or the rest falls to the base rate below
        if(rule.over === 'zero' || got >= want - 1e-9) left[k] -= spend;
        else left[k] -= spend * (got / want);
      }
    }
    // base rate (with tiers on total monthly spend, for IDFC)
    const rest = ALL.filter(k => k !== 'intl' && !none.has(k) && left[k] > 0);
    if(c.tiers){
      const low = new Set(c.low || []); let cum = 0;
      for(const k of rest.filter(x => low.has(x))){ pay(k, rupees(c, left[k] * c.lowR / 100, p)); }
      for(const k of rest.filter(x => !low.has(x))){
        let amt = left[k], pts = 0;
        for(const t of c.tiers){ const room = t.upto != null ? Math.max(0, t.upto - cum) : Infinity, part = Math.min(amt, room); pts += part * t.r / 100; cum += part; amt -= part; if(amt <= 0) break; }
        pay(k, rupees(c, pts, p));
      }
    } else for(const k of rest){
      const want = left[k] * c.base / 100, got = take(c.baseCap, want); pay(k, rupees(c, got, p));
    }
    if(c.fuelWaiver && m.fuel > 0) pay('fuel', Math.min(m.fuel, 4000 * 4) * c.fuelWaiver / 100);
    // abroad: the card's international rate (or its base)
    if(m.intl > 0){ const r = c.intlR != null ? c.intlR : c.base; pay('intl', rupees(c, m.intl * r / 100, p)); }
    return {by, total: Object.values(by).reduce((s, v) => s + v, 0), capsHit: [...hit]};
  }

  // Spend that counts for fee waivers and milestones: everything the card rewards, rent and excluded spends left out
  const countable = (c, m) => ALL.filter(k => k !== 'rent' && !(c.none || []).includes(k)).reduce((s, k) => s + (m[k] || 0), 0);

  // Everything a card is worth in a year, as a breakdown. m: monthly spend by bucket.
  function value(c, m, p){
    p = {...DEF_PREFS, ...p};
    const mr = monthRewards(c, m, p), rewards = mr.total * 12;
    const monthSpend = countable(c, m), yearSpend = monthSpend * 12;
    let milestones = 0;
    for(const ms of c.milestones || []){
      const n = ms.per === 'month' ? (monthSpend >= ms.spend ? 12 : 0) : ms.per === 'quarter' ? (monthSpend * 3 >= ms.spend ? 4 : 0) : (yearSpend >= ms.spend ? 1 : 0);
      milestones += n * (ms.value != null ? ms.value : rupees(c, ms.pts, p));
    }
    // lounges you'd actually use, if the spend gate is met
    let lounges = 0; const L = c.lounge;
    if(L){
      const gate = !L.gate || (L.gate.month ? monthSpend >= L.gate.month : L.gate.quarter ? monthSpend * 3 >= L.gate.quarter : true);
      if(gate){ lounges += Math.min(p.loungeDom, L.dom || 0) * p.loungeDomValue; lounges += Math.min(p.loungeIntl, L.intl || 0) * p.loungeIntlValue; }
    }
    // fee with GST, unless waived; Infinia gives points back when it charges the fee
    let fee = 0, waived = false;
    if(c.fee > 0){
      if(c.waiver && yearSpend >= c.waiver) waived = true;
      else fee = (c.halfWaiver && yearSpend >= c.halfWaiver ? c.fee / 2 : c.fee) * 1.18;
      if(fee && c.renewalPts) fee -= rupees(c, c.renewalPts, p);
    }
    const forex = (m.intl || 0) * 12 * (c.forex || 0) / 100 * 1.18;
    const net = rewards + milestones + lounges - fee - forex;
    const byYear = {}; for(const k in mr.by) byYear[k] = mr.by[k] * 12;
    return {id: c.id, card: c, rewards, milestones, lounges, fee, waived, forex, net, byBucket: byYear, capsHit: mr.capsHit, yearSpend,
      firstYearFee: c.join > 0 ? c.join * 1.18 : 0};
  }

  // Which cards to consider, from your preferences
  function eligible(p, extra){
    p = {...DEF_PREFS, ...p};
    return LIST.concat(extra || []).filter(c => (!p.applyOnly || (!c.invite && !c.closed) || c.own) && (p.maxFee === 'any' || (c.fee || 0) <= +p.maxFee || c.own) && (!p.cashOnly || c.pay === 'bill' || c.pay === 'claim' || c.own));
  }
  function rank(m, p, extra){ return eligible(p, extra).map(c => value(c, m, p)).sort((a, b) => b.net - a.net); }

  // Best two cards together: each spend type goes to whichever card pays more on it, then fees, lounges and caps are
  // worked out on what each card ends up with (lounges count once, from the better card).
  function bestPair(m, p, extra){
    p = {...DEF_PREFS, ...p};
    const cards = eligible(p, extra), keys = ALL.filter(k => m[k] > 0);
    if(cards.length < 2 || !keys.length) return null;
    const split = (assign, A) => { const o = {}; for(const k of keys) if(assign[k] === A) o[k] = m[k]; return o; };
    const pairValue = (a, b, assign) => {
      const va = value(a, split(assign, a.id), {...p, loungeDom: 0, loungeIntl: 0}), vb = value(b, split(assign, b.id), {...p, loungeDom: 0, loungeIntl: 0});
      // lounges: the better allowance of the two, gated on each card's own spend
      const lv = c => value(c, split(assign, c.id), p).lounges;
      return {va, vb, lounges: Math.max(lv(a), lv(b)), net: va.net + vb.net + Math.max(lv(a), lv(b))};
    };
    let best = null;
    for(let i = 0; i < cards.length; i++) for(let j = i + 1; j < cards.length; j++){
      const a = cards[i], b = cards[j], assign = {};
      for(const k of keys){ const one = {[k]: m[k]}; assign[k] = monthRewards(a, one, p).total >= monthRewards(b, one, p).total ? a.id : b.id; }
      let cur = pairValue(a, b, assign);
      // a few rounds of moving one spend type across if that helps (caps and fee waivers can make it worth it)
      for(let round = 0; round < 3; round++){
        let improved = false;
        for(const k of keys){ assign[k] = assign[k] === a.id ? b.id : a.id; const t = pairValue(a, b, assign); if(t.net > cur.net + 1){ cur = t; improved = true; } else assign[k] = assign[k] === a.id ? b.id : a.id; }
        if(!improved) break;
      }
      if(!best || cur.net > best.net) best = {a, b, assign: {...assign}, ...cur};
    }
    return best;
  }

  // Cards you already hold: which card to use for each spend. Spend is handed out in small chunks to whichever card
  // gains most from the next chunk (so a card's monthly cap sends the rest to the next-best card), then whole spends
  // are moved between cards if that wins a fee waiver, milestone or lounge access. Fees of cards you hold are counted
  // either way, so the plan is compared with putting everything on your single best card.
  function plan(cards, m, p, coarse){
    p = {...DEF_PREFS, ...p};
    const p0 = {...p, loungeDom: 0, loungeIntl: 0}, keys = ALL.filter(k => m[k] > 0);
    if(!cards.length || !keys.length) return null;
    const val = (c, a) => value(c, a, p0).net;
    const lounges = alloc => {
      let dom = 0, intl = 0;
      for(const c of cards){
        const L = c.lounge; if(!L) continue;
        const ms = countable(c, alloc[c.id]);
        const ok = !L.gate || (L.gate.month ? ms >= L.gate.month : L.gate.quarter ? ms * 3 >= L.gate.quarter : true);
        if(ok){ dom += L.dom || 0; intl += L.intl || 0; }
      }
      return Math.min(p.loungeDom, dom) * p.loungeDomValue + Math.min(p.loungeIntl, intl) * p.loungeIntlValue;
    };
    const total = alloc => cards.reduce((s, c) => s + val(c, alloc[c.id]), 0) + lounges(alloc);
    const alloc = Object.fromEntries(cards.map(c => [c.id, {}]));
    for(const k of keys){
      const step = Math.max(100, Math.ceil(m[k] / (coarse ? 12 : 300) / 100) * 100);
      let left = m[k];
      while(left > 0){
        const ch = Math.min(step, left); let bc = cards[0], bg = -Infinity;
        for(const c of cards){ const a = alloc[c.id], g = val(c, {...a, [k]: (a[k] || 0) + ch}) - val(c, a); if(g > bg + 1e-9){ bg = g; bc = c; } }
        alloc[bc.id][k] = (alloc[bc.id][k] || 0) + ch; left -= ch;
      }
    }
    let cur = total(alloc);
    for(let round = 0; round < 4 && cards.length > 1; round++){
      let improved = false;
      for(const k of keys) for(const x of cards) for(const y of cards){
        const amt = alloc[x.id][k] || 0; if(x === y || !amt) continue;
        alloc[x.id][k] = 0; alloc[y.id][k] = (alloc[y.id][k] || 0) + amt;
        const t = total(alloc);
        if(t > cur + 1){ cur = t; improved = true; } else { alloc[y.id][k] -= amt; alloc[x.id][k] = amt; }
      }
      if(!improved) break;
    }
    const per = cards.map(c => ({card: c, spend: ALL.reduce((s, k) => s + (alloc[c.id][k] || 0), 0), v: value(c, alloc[c.id], p0)}));
    const buckets = keys.map(k => ({k, spend: m[k], parts: per.filter(x => alloc[x.card.id][k] > 0).map(x => {
      const amt = alloc[x.card.id][k], r = (x.v.byBucket[k] || 0) / 12;
      return {id: x.card.id, card: x.card, amt, reward: r * 12, rate: r / amt * 100};
    }).sort((a, b) => b.rate - a.rate)}));
    // the alternative: everything on one card (the others still charge their fees)
    let single = null;
    for(const c of cards){
      const a = Object.fromEntries(cards.map(o => [o.id, o === c ? {...m} : {}])), t = total(a);
      if(!single || t > single.net) single = {card: c, net: t};
    }
    return {alloc, per, buckets, lounges: lounges(alloc), net: cur, single, unrewarded: buckets.filter(b => b.parts.every(x => x.reward < 0.5)).map(b => b.k)};
  }

  // Best set of up to maxN cards to hold together: start from the best single card, keep adding the card that raises
  // the yearly total most (fees counted), then try swapping each card for another. Returns one plan per size,
  // stopping when another card adds less than minGain a year.
  function bestSet(m, p, extra, maxN, minGain){
    p = {...DEF_PREFS, ...p}; maxN = maxN || 4; minGain = minGain == null ? 500 : minGain;
    const all = eligible(p, extra), keys = ALL.filter(k => m[k] > 0);
    if(!all.length || !keys.length) return [];
    // candidates: the best cards on their own, plus the best card for each kind of spend
    const solo = all.map(c => ({c, v: value(c, m, p).net})).sort((a, b) => b.v - a.v);
    const pool = new Set(solo.slice(0, 12).map(x => x.c));
    for(const k of keys){ const one = {[k]: m[k]}; all.map(c => ({c, v: monthRewards(c, one, p).total})).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3).forEach(x => pool.add(x.c)); }   // the top three for each kind of spend
    const cand = [...pool], score = set => plan(set, m, p, true).net;
    let set = [solo[0].c], cur = score(set);
    const out = [{cards: set.slice(), plan: plan(set, m, p)}];
    while(set.length < maxN){
      let best = null, bv = cur;
      for(const c of cand){ if(set.includes(c)) continue; const v = score(set.concat(c)); if(v > bv){ bv = v; best = c; } }
      if(!best) break;
      set.push(best); cur = bv;
      for(let round = 0; round < 2; round++){
        let improved = false;
        for(let i = 0; i < set.length; i++) for(const c of cand){
          if(set.includes(c)) continue;
          const t = set.slice(); t[i] = c; const v = score(t);
          if(v > cur + 1){ set = t; cur = v; improved = true; }
        }
        if(!improved) break;
      }
      const pl = plan(set, m, p);
      if(pl.net - out[out.length - 1].plan.net < minGain) break;
      out.push({cards: set.slice(), plan: pl});
    }
    return out;
  }

  // Cards worth closing: repeatedly drop the card whose removal raises the yearly total most (its fee outweighs what it
  // adds over your other cards), while that gain is at least minGain. Free cards are never suggested.
  function prune(cards, m, p, minGain){
    minGain = minGain == null ? 200 : minGain;
    let set = cards.slice(), cur = plan(set, m, p);
    const steps = [];
    if(!cur) return {steps, plan: null};
    while(set.length > 1){
      let best = null;
      for(const c of set){
        if(!(c.fee > 0)) continue;
        const rest = set.filter(x => x !== c), pl = plan(rest, m, p), gain = pl.net - cur.net;
        if(!best || gain > best.gain) best = {card: c, gain, plan: pl, before: cur.per.find(x => x.card === c)};
      }
      if(!best || best.gain < minGain) break;
      steps.push({card: best.card, gain: best.gain, fee: best.before.v.fee, rewards: best.before.v.rewards + best.before.v.milestones, netAfter: best.plan.net});
      set = set.filter(x => x !== best.card); cur = best.plan;
    }
    return {steps, plan: cur};
  }

  // New cards worth adding to the ones you hold: greedily add the card that raises the yearly total most (its fee
  // counted), up to maxAdd cards, while each adds at least minGain a year.
  function additions(held, m, p, extra, maxAdd, minGain){
    p = {...DEF_PREFS, ...p}; maxAdd = maxAdd || 2; minGain = minGain == null ? 500 : minGain;
    const keys = ALL.filter(k => m[k] > 0), ids = new Set(held.map(c => c.id));
    const all = eligible(p, extra).filter(c => !ids.has(c.id) && !c.own);
    if(!keys.length || !all.length) return {steps: [], plan: held.length ? plan(held, m, p) : null};
    const solo = all.map(c => ({c, v: value(c, m, p).net})).sort((a, b) => b.v - a.v);
    const pool = new Set(solo.slice(0, 12).map(x => x.c));
    for(const k of keys){ const one = {[k]: m[k]}; all.map(c => ({c, v: monthRewards(c, one, p).total})).filter(x => x.v > 0).sort((a, b) => b.v - a.v).slice(0, 3).forEach(x => pool.add(x.c)); }
    const cand = [...pool];
    let set = held.slice(), cur = set.length ? plan(set, m, p, true).net : 0;
    const steps = [];
    while(steps.length < maxAdd){
      let best = null, bv = cur;
      for(const c of cand){ if(set.includes(c)) continue; const v = plan(set.concat(c), m, p, true).net; if(v > bv){ bv = v; best = c; } }
      if(!best || bv - cur < minGain) break;
      set = set.concat(best);
      const before = steps.length ? steps[steps.length - 1].netAfter : (held.length ? plan(held, m, p).net : 0);
      const pl = plan(set, m, p);
      steps.push({card: best, gain: pl.net - before, netAfter: pl.net, plan: pl});
      cur = bv;
    }
    return {steps, plan: steps.length ? steps[steps.length - 1].plan : (held.length ? plan(held, m, p) : null)};
  }

  // Monthly spend from categorised bank and card transactions: the last `months` full calendar months, clipped to the
  // days your statements actually cover, divided by that many days (so a statement starting on the 15th counts as
  // half a month, not a whole one). Refunds are taken off the spend they reverse when it's clear which one that is.
  // txns: [{date, amount (spend negative), desc, cat}]
  const DAY = 864e5, MONTH_DAYS = 30.44;
  function bucketOf(x){
    const d = String((x.desc || '') + ' ' + (x.merchant || '')).toLowerCase(), c = x.cat;
    if(c === 'Groceries') return /blinkit|blink commerce|instamart|swiggy|zepto|kiranakart|bigbasket|bbnow|bbdaily|innovative retail|jiomart|dunzo/.test(d) ? 'grocApp' : 'grocShop';
    if(c === 'Food & Dining') return /zomato|eternal|swiggy|bundl/.test(d) ? 'food' : 'dining';
    if(c === 'Shopping') return /amazon/.test(d) ? 'amazon' : /flipkart|myntra/.test(d) ? 'flipkart' : 'online';
    if(c === 'Subscriptions & Fun') return 'online';
    if(c === 'Travel') return /railway|irctc/.test(d) ? 'rail' : /bus|redbus|abhibus/.test(d) ? 'online' : 'travel';
    if(c === 'Transport & Fuel') return /petrol|fuel|bpcl|hpcl|iocl|indian oil|bharat petroleum|hindustan petroleum|filling|service station|shell/.test(d) ? 'fuel' : /uber|ola|ani technologies|rapido|roppen/.test(d) ? 'online' : 'offline';
    if(c === 'Bills & Utilities') return /jio|airtel|vodafone|vi |bsnl|broadband|dth|tata play|act fibernet|hathway/.test(d) ? 'telecom' : 'utilities';
    if(c === 'Rent & Housing') return 'rent';
    if(c === 'Insurance') return 'insurance';
    if(c === 'Education') return 'education';
    if(['Medical', 'Fitness', 'Personal Care', 'Local Shops & Merchants', 'Other'].includes(c)) return 'offline';
    return null;
  }
  // which spend a refund reverses, from its description
  function refundOf(x){
    const d = String((x.desc || '') + ' ' + (x.merchant || '')).toLowerCase();
    return /amazon/.test(d) ? 'amazon' : /flipkart|myntra/.test(d) ? 'flipkart' : /zomato|eternal|swiggy|bundl/.test(d) ? (/instamart/.test(d) ? 'grocApp' : 'food')
      : /blinkit|zepto|bigbasket|instamart/.test(d) ? 'grocApp' : /irctc|railway/.test(d) ? 'rail' : /makemytrip|goibibo|cleartrip|indigo|air india|akasa|spicejet|easemytrip|ixigo|yatra|booking|agoda|airbnb/.test(d) ? 'travel' : null;
  }
  function fromTransactions(txns, months, today){
    months = months || 6;
    const t0 = d => Date.parse(d.slice(0, 10) + 'T00:00:00Z');
    const cur = (today || new Date().toISOString().slice(0, 10)).slice(0, 7) + '-01';
    const winEnd = t0(cur) - DAY, ws = new Date(t0(cur)); ws.setUTCMonth(ws.getUTCMonth() - months);
    const m = Object.fromEntries(ALL.map(k => [k, 0]));
    const ok = txns.filter(x => isFinite(t0(x.date || '')));
    if(!ok.length) return {monthly: m, months: 0, unmapped: 0, refunds: 0, from: null, to: null, byCat: []};
    // bank and card statements can cover different stretches, so each is averaged over its own days
    const groups = {};
    for(const x of ok){ const g = x.src === 'card' ? 'card' : 'bank'; (groups[g] = groups[g] || []).push(x); }
    const cover = {}, cats = {};
    let unmapped = 0, refunds = 0, mainFrom = null, mainTo = null;
    for(const [g, L] of Object.entries(groups)){
      const ds = L.map(x => t0(x.date));
      let from = Math.max(ws.getTime(), Math.min(...ds)), to = Math.min(winEnd, Math.max(...ds));
      if(to < from){ from = Math.min(...ds); to = Math.max(...ds); }
      const mo = ((to - from) / DAY + 1) / MONTH_DAYS;
      cover[g] = {from, to, mo};
      if(mainFrom == null || from < mainFrom) mainFrom = from;
      if(mainTo == null || to > mainTo) mainTo = to;
      for(const x of L){
        const t = t0(x.date); if(!(t >= from && t <= to)) continue;
        if(x.amount < 0){
          let k = x.cash ? null : bucketOf(x);
          if(!k && !x.cash && x.custom) k = refundOf(x) || 'offline';   // spending categories you made yourself
          const c = cats[x.cat || 'Other'] = cats[x.cat || 'Other'] || {cat: x.cat || 'Other', amt: 0, ks: {}, cash: 0};
          c.amt += -x.amount / mo;
          if(k){ m[k] += -x.amount / mo; c.ks[k] = (c.ks[k] || 0) + -x.amount / mo; }
          else { unmapped += -x.amount / mo; if(x.cash) c.cash += -x.amount / mo; }
        } else if(x.amount > 0 && x.cat === 'Refunds & Cashback'){
          const k = refundOf(x); if(k){ m[k] -= x.amount / mo; refunds += x.amount / mo; }
        }
      }
    }
    for(const k of ALL) m[k] = Math.max(0, Math.round(m[k] / 100) * 100);
    const iso = v => new Date(v).toISOString().slice(0, 10);
    const byCat = Object.values(cats).map(c => ({cat: c.cat, amt: Math.round(c.amt), ks: Object.keys(c.ks).sort((a, b) => c.ks[b] - c.ks[a]), cash: Math.round(c.cash)})).sort((a, b) => b.amt - a.amt);
    const main = cover.bank || cover.card;
    return {monthly: m, months: Math.round(main.mo * 10) / 10, unmapped: Math.round(unmapped), refunds: Math.round(refunds), from: iso(mainFrom), to: iso(mainTo), byCat,
      card: cover.card && cover.bank ? {from: iso(cover.card.from), to: iso(cover.card.to), months: Math.round(cover.card.mo * 10) / 10} : null};
  }

  return {CHECKED, BUCKETS, ALL, LIST, BY, DEF_PREFS, PAY, monthRewards, value, rank, bestPair, bestSet, plan, prune, additions, fromTransactions, eligible};
})();
if(typeof module !== 'undefined') module.exports = CARDS;
