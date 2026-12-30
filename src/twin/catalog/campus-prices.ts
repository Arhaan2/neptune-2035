/** Point-in-time comparators for the economic study only. None is a physical
 * ComponentSpecification or an override to a saved design. */
export const STUDY_DATE = '2026-12-30'; // UTC
export const PRICE_VERSION = 'campus-prices-1';

interface PriceRecord {
  id: string;
  version: string;
  type: 'server' | 'cabinet' | 'switchgear';
  publisher: string;
  model: string;
  configuration: string;
  unit: string;
  unitUSD: number;
  currency: 'USD';
  url: string;
  specificationUrl?: string;
  locator: string;
  priceDate: string;
  checked: string;
  basis: string;
  limitations: string;
}

const store = {
  version: PRICE_VERSION, currency: 'USD', priceDate: STUDY_DATE, checked: STUDY_DATE,
  publisher: 'Supermicro US eStore', type: 'server', unit: 'system',
  locator: 'System Starting Price', basis: 'Undated US starting price observed on the study date.',
  limitations: 'Exact installed options, accelerator inclusion, support and volume terms are unconfirmed. Store GPU tags conflict with the product description. Fan cooling cannot establish liquid capture, power, fit or delivered performance.',
} as const;

const switchgear = {
  version: PRICE_VERSION, currency: 'USD', checked: STUDY_DATE, priceDate: '2023-06-22',
  publisher: 'City of College Station, Texas', model: 'ABB ESD314-TTKK-6622',
  type: 'switchgear', unit: 'assembly',
  url: 'https://blog.cstx.gov/wp-content/uploads/2023/08/230810-CC-Packet.pdf#page=134',
  locator: '10 August 2023 council packet, ITB 23-071, A-1, pp. 134–136, Techline response',
  basis: 'Historical unit bid for five pad-mounted 15 kV units with two 600 A source ways and two 200 A load ways.',
  limitations: 'One package stands in for the tie, isolator and bus together. No individual prices, single-unit terms, controls, 2.375 s timing, 8.8 MW duty, marine rating or installed compatibility established.',
} as const;

export const CAMPUS_PRICES = [
  {
    ...store, id: 'server-10u', model: 'AS-A126GS-TNBR', unitUSD: 461_239.42,
    configuration: '10U dual AMD, eight-GPU HGX B200 family',
    url: 'https://store.supermicro.com/us_en/10u-gpu-superserver-as-a126gs-tnbr.html',
    specificationUrl: 'https://www.supermicro.com/en/products/system/gpu/10u/as-a126gs-tnbr',
  },
  {
    ...store, id: 'server-8u', model: 'SYS-821GE-TNHR', unitUSD: 339_668.23,
    configuration: '8U dual Intel, eight-GPU HGX H100/H200 family, onsite service required',
    url: 'https://store.supermicro.com/us_en/8u-gpu-superserver-sys-821ge-tnhr.html',
    specificationUrl: 'https://www.supermicro.com/en/products/system/gpu/8u/sys-821ge-tnhr',
  },
  {
    id: 'cabinet', version: PRICE_VERSION, type: 'cabinet', publisher: 'RackSolutions US',
    model: '151SW-4566', configuration: '48U 151SW enclosure, 600 × 1,200 mm',
    unit: 'cabinet', currency: 'USD', unitUSD: 1_700, priceDate: STUDY_DATE, checked: STUDY_DATE,
    url: 'https://www.racksolutions.com/server-rack-enclosure.html',
    locator: 'Required rack option, SKU 151SW-4566',
    basis: 'Undated single cabinet price observed on the study date. Limited stock.',
    limitations: 'Freight, accessories, volume availability, load, cooling clearances and marine suitability unverified.',
  },
  {
    id: 'automatic', version: PRICE_VERSION, type: 'switchgear', publisher: 'JEA, Jacksonville, Florida',
    model: 'S&C 56453R1-A10C19Y2Y4Y6', configuration: 'PMH-9 automatic transfer, 25 kV class, 600 A',
    unit: 'assembly', currency: 'USD', unitUSD: 114_581.72, priceDate: '2023-08-03', checked: STUDY_DATE,
    url: 'https://www.jea.com/Pdf/Download/12884937166#page=25',
    locator: 'Awards agenda, IFB 1411294446, p. 25, SWEPA009, Stuart C. Irby Co.',
    basis: 'Bid per assembly for five estimated units in Jacksonville. JEA plans to replace this live-front gear in flood-prone areas (p. 3).',
    limitations: 'One package replaces the three transfer allowances. Single-unit terms, separate component prices, 2.375 s timing, 8.8 MW duty, controls integration and maritime qualification are unknown.',
  },
  { ...switchgear, id: 'mild', configuration: 'Mild steel', unitUSD: 87_398 },
  { ...switchgear, id: 'stainless', configuration: '304 stainless steel', unitUSD: 103_610 },
] as const satisfies readonly PriceRecord[];

export const ELECTRICITY = {
  id: 'eia-va-industrial-2025', version: PRICE_VERSION, publisher: 'US Energy Information Administration',
  url: 'https://www.eia.gov/electricity/annual/html/epa_02_10.html',
  locator: 'Electric Power Annual, Table 2.10, Virginia, Industrial, 2025',
  priceDate: '2025', published: '2026-10-21', checked: STUDY_DATE,
  currency: 'USD', unit: 'US cents/kWh', centsPerKWh: 9.49,
  basis: 'Statewide annual average retail price used as a flat blended proxy.',
  limitations: 'The site tariff, demand charges and service class are unverified. No separate demand charge is added to this average.',
} as const;
