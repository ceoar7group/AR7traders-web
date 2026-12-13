// How buying works — one guide, three lanes.
//
// 2026-12-12 (owner): "China cars and machinery detail pages also dont have all
// the function and options which are available in Japan car details page."
// The guide used to be Japan-only markup inside src/inner-page.jsx. It is the
// same five-stage story for every lane — enquire, review condition, pay on a
// proforma invoice, load, clear at your port — so it is one component with the
// lane's own facts, not three copies that drift apart.
//
// Copy policy: no numbers we cannot evidence (no promised transit days, no
// "guaranteed" anything), and nothing that claims we own the stock.
import React from 'react';
import { ArrowRight } from 'lucide-react';
import { PageLink } from './main.jsx';
import './buyer-guide.css';

const hasAuctionSheet = c => !!(c && (
  c.auction_sheet === true || c.auction_sheet === 'true' ||
  (typeof c.auction_sheet === 'string' && c.auction_sheet.trim()) ||
  (typeof c.sheet === 'string' && c.sheet.trim())
));

const LANES = {
  japan: {
    label: 'HOW BUYING THIS VEHICLE WORKS',
    heading: 'From enquiry in Japan to clearance at your port.',
    intro: 'Five clear stages from reservation to port release, with itemized paperwork at every step.',
    steps: [
      ['01', 'Enquire & confirm availability', 'Share your destination port and preferred currency. Our Japan desk confirms this vehicle is available and prepares a written quotation.'],
      ['02', 'Review condition records', null], // the auction-sheet sentence is chosen below
      ['03', 'Receive your proforma invoice & pay', 'Your invoice itemizes the vehicle price, export preparation, ocean freight and marine insurance, settled by bank transfer (T/T) in USD or JPY.'],
      ['04', 'Export de-registration & vessel loading', 'We complete Japanese de-registration (Export Certificate), arrange any mandatory pre-shipment inspection for your market, and book RoRo or container space.'],
      ['05', 'Documents by courier & port clearance', 'Original Bill of Lading, Export Certificate and commercial invoice are sent by courier ahead of arrival so your local clearing agent can release the vehicle at port.']
    ],
    fob: {
      kicker: 'FOB VS CIF EXPLAINED',
      title: 'What the CIF estimate covers',
      body: 'FOB (Free on Board) is the vehicle price in Japan. CIF (Cost, Insurance & Freight) adds estimated sea freight to your destination port, export documentation and 1.6% marine transit insurance. The CIF box above is a planning estimate — our export desk issues a firm written quote for your sailing.'
    },
    conditionSheet: 'Because this vehicle carries a Japanese auction sheet, our team provides an English translation of the inspector’s grade, panel diagram and handwritten notes alongside yard photos.',
    conditionNoSheet: 'Not every vehicle in Japan comes from an auction lane — dealer and showroom cars are documented through multi-angle photographs, chassis verification and export-yard inspection notes.',
    links: [['howbuy', 'Full step-by-step buying guide'], ['shipping', 'RoRo & container shipping'], ['faq', 'Read the import FAQ']]
  },
  china: {
    label: 'HOW BUYING A CHINA CAR WORKS',
    heading: 'From enquiry in China to clearance at your port.',
    intro: 'Five clear stages from the first quotation to port release, with the paperwork named at every step.',
    steps: [
      ['01', 'Enquire & confirm availability', 'Send your destination port and preferred currency. Our China desk confirms the car is available and sends a written FOB quotation — the figure on this page is FOB, not a landed price.'],
      ['02', 'Review condition & specification', 'We send the photographs, the specification sheet and any inspection notes for this exact car. Third-party inspection before payment is available on request; nothing is payable until you have seen the walkaround.'],
      ['03', 'Proforma invoice & payment', 'The invoice itemizes the car, inland transport to the port, export documents and ocean freight to your port, settled by bank transfer in USD.'],
      ['04', 'Export licence & vessel loading', 'Chinese export licensing and customs declaration are handled by our supplier, then the car is loaded RoRo or in a container, whichever your port suits.'],
      ['05', 'Documents by courier & port clearance', 'Bill of Lading, commercial invoice, packing list and certificate of origin are couriered ahead of arrival so your clearing agent can release the car.']
    ],
    fob: {
      kicker: 'FOB VS CIF EXPLAINED',
      title: 'What the landed-cost estimate covers',
      body: 'FOB (Free on Board) is the car price at the Chinese port — it is the figure on this page. The landed-cost estimator above adds sea freight to the port you choose, export documents and marine insurance. It is a planning estimate: the written quotation fixes the number for your sailing.'
    },
    conditionSheet: 'Left-hand-drive stock is sourced to order from vetted Chinese exporters. Ask the desk for the inspection report, the export documents and a walkaround video of this exact car — they are sent before any payment.',
    conditionNoSheet: 'Left-hand-drive stock is sourced to order from vetted Chinese exporters. Ask the desk for the inspection report, the export documents and a walkaround video of this exact car — they are sent before any payment.',
    links: [['howbuy', 'Full step-by-step buying guide'], ['shipping', 'RoRo & container shipping'], ['faq', 'Read the import FAQ']]
  },
  machinery: {
    label: 'HOW BUYING A MACHINE WORKS',
    heading: 'From enquiry in China to the machine on your site.',
    intro: 'Five clear stages from the quotation to unloading, with the paperwork named at every step.',
    steps: [
      ['01', 'Tell us the machine', 'Send the make, model and the job it has to do, plus your destination port. The machinery desk finds the unit and sends a written quotation — the figure on this page is indicative FOB, confirmed in that quotation.'],
      ['02', 'Inspect before you commit', 'You get the hour-meter close-up, a cold-start video and a walkaround of the exact unit. A third-party inspection — mechanical report or load test — can be arranged before payment.'],
      ['03', 'Proforma invoice & payment', 'The invoice itemizes the machine, inland haulage, export documents, and freight by flat-rack or container, settled by bank transfer in USD.'],
      ['04', 'Loading & lashing', 'The unit is cleaned, drained where the carrier requires it, lashed and photographed at loading, and the shipping documents are issued against the booking.'],
      ['05', 'Documents by courier & customs clearance', 'Bill of Lading, commercial invoice, packing list and certificate of origin travel by courier ahead of arrival. Your clearing agent handles duty and delivery to site.']
    ],
    fob: {
      kicker: 'FOB VS CIF EXPLAINED',
      title: 'Why machines are quoted FOB',
      body: 'Machinery freight depends on the unit’s dimensions and weight, the flat-rack or container space it needs, and the port pair — a single CIF figure on the page would be a guess. FOB is the machine price at the Chinese port; the desk quotes freight and insurance with the machine, in writing.'
    },
    conditionSheet: 'Every machine is offered with hours, year, photographs of the unit and a walkaround video before payment. Ask the desk for the inspection record and the export documents — they are sent before any money moves.',
    conditionNoSheet: 'Every machine is offered with hours, year, photographs of the unit and a walkaround video before payment. Ask the desk for the inspection record and the export documents — they are sent before any money moves.',
    links: [['howbuy', 'Full step-by-step buying guide'], ['shipping', 'RoRo & container shipping'], ['faq', 'Read the import FAQ']]
  }
};

export function BuyerGuide({ car, navigate, lane = 'japan' }) {
  const config = LANES[lane] || LANES.japan;
  const sheet = lane === 'japan' && hasAuctionSheet(car);
  const steps = config.steps.map(([num, title, desc]) => [
    num,
    title,
    desc === null
      ? (sheet
        ? 'This listing includes a Japanese auction inspection sheet — we translate the grade, panel marks and inspector notes into plain English before you commit.'
        : 'Condition for this vehicle is reviewed from its photographs and dealer or export-yard inspection notes — ask our Japan team for the full condition summary before you commit.')
      : desc
  ]);
  return <section className="buyer-guide" aria-label={config.label}>
    <div className="buyer-guide-head">
      <div className="kicker">{config.label}</div>
      <h2>{config.heading}</h2>
      <p>{config.intro}</p>
    </div>
    <ol className="buyer-guide-steps">
      {steps.map(([num, title, desc]) => <li key={num} className="buyer-guide-step"><span>{num}</span><div><b>{title}</b><p>{desc}</p></div></li>)}
    </ol>
    <div className="buyer-guide-notes">
      <article className="buyer-guide-card">
        <div className="kicker">{config.fob.kicker}</div>
        <h3>{config.fob.title}</h3>
        <p>{config.fob.body}</p>
      </article>
      <article className="buyer-guide-card">
        <div className="kicker">CONDITION TRANSPARENCY</div>
        <h3>{sheet ? 'Translated auction inspection sheet' : (lane === 'japan' ? 'Inspection photos & condition records' : 'Inspection & documentation')}</h3>
        <p>{sheet ? config.conditionSheet : config.conditionNoSheet}</p>
      </article>
      <article className="buyer-guide-card">
        <div className="kicker">DESTINATION CUSTOMS</div>
        <h3>Import duty &amp; local clearance</h3>
        <p>Import duty, local taxes and registration fees are your own customs authority’s decision at the destination port and are never bundled into {lane === 'japan' ? 'a Japan CIF' : lane === 'china' ? 'a China FOB' : 'a machinery'} invoice. Your licensed clearing agent calculates the exact payable duty against the original documents we courier to you.</p>
      </article>
    </div>
    <div className="buyer-guide-links">
      {config.links.map(([to, label]) => <PageLink key={to} className="outline-btn" to={to} navigate={navigate}>{label} <ArrowRight/></PageLink>)}
    </div>
  </section>;
}
