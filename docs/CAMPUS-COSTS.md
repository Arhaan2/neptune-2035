# What would feeder transfer cost?

For the [5,128-accelerator study](CAMPUS-COMPARE.md), the most directly relevant published comparison adds **$171,872.58** in modeled capital. A [Jacksonville utility bid](https://www.jea.com/Pdf/Download/12884937166#page=25) lists an automatic transfer assembly at $114,581.72. The difference includes Neptune's assumed installation and contingency. The original campaign uses **$120,000** for that difference and still makes the same decision.

**Full ownership cost and the price of qualified equipment remain unknown.** The model shows 61 accelerator-seconds of avoided unmet demand in one feeder event and no benefit in the shared-core outage. Neither event has a known annual frequency or dollar impact. These results cannot establish payback or justify procurement.

On `main`, run **Compare → Scenario preset → Campus · 5,128 accelerators**. Under **Equipment prices and ownership**, switch server and switchgear records. **Joint stress** changes the metered load. **Export cost study** includes every price combination. The live release predates the campus preset.

## Paired scope

The illustration uses a hypothetical shore connection at Hampton Roads, Virginia, US, dated 30 December 2026 UTC. Both designs use the same five-year horizon, 641 eight-accelerator nodes, 161 racks, two platforms, five modules, 80% utilization, 30 MW supply, required cluster network and zero storage. Only transfer adds a receiving bus, isolator and tie. This is a comparison of two simulated offshore designs. It makes no comparison with land deployment.

The six equipment records in [campus-prices-1](../src/twin/catalog/campus-prices.ts) are **price analogues**. No record replaces the reference hardware in the engineering catalog. Each economic case retains the evaluated physical identities, dimensions, power, workload, geometry and cooling model. The 8U price leaves the original 10U packing unchanged. Vendor performance, fit, electrical protection and marine qualification have not been established.

## Prices and evidence

US storefront prices were observed on 30 December 2026 UTC. The pages have no fixed effective date and can change. The following figures are nominal USD carried at their recorded values, without inflation, exchange, freight or volume adjustments. The historical bids reflect the stated destinations and quantities. There is no current single-unit offer for this campus.

| Item and primary record | Price per unit | Quantity and limits |
| --- | ---: | --- |
| Supermicro [AS-A126GS-TNBR starting price](https://store.supermicro.com/us_en/10u-gpu-superserver-as-a126gs-tnbr.html) · [specification](https://www.supermicro.com/en/products/system/gpu/10u/as-a126gs-tnbr) | $461,239.42/system | 641 systems. 10U dual AMD, HGX B200 eight-GPU family. |
| Supermicro [SYS-821GE-TNHR starting price](https://store.supermicro.com/us_en/8u-gpu-superserver-sys-821ge-tnhr.html) · [specification](https://www.supermicro.com/en/products/system/gpu/8u/sys-821ge-tnhr) | $339,668.23/system | Alternative for the same 641. 8U dual Intel, HGX H100/H200 family. Onsite service required. |
| RackSolutions [151SW-4566](https://www.racksolutions.com/server-rack-enclosure.html) | $1,700.00/cabinet | 161 required 48U enclosures, 600 × 1,200 mm. Limited stock. Accessories and load suitability unverified. |
| JEA [IFB 1411294446, award 6, SWEPA009](https://www.jea.com/Pdf/Download/12884937166#page=25), 3 August 2023 | $114,581.72/assembly | S&C 56453R1-A10C19Y2Y4Y6. Automatic transfer, 25 kV class, 600 A. Stuart C. Irby bid, $572,908.60 for five estimated units. |
| College Station [ITB 23-071, A-1, pp. 134–136](https://blog.cstx.gov/wp-content/uploads/2023/08/230810-CC-Packet.pdf#page=134), Techline response 22 June 2023 | $87,398.00 or $103,610.00/assembly | ABB ESD314-TTKK-6622, mild or 304 stainless steel. Five-unit bid. Two 600 A source and two 200 A load ways at 15 kV. Automatic transfer capability unconfirmed. |

**The largest uncertainty is compute.** The published system starting prices may omit accelerators, options or support. Store GPU metadata conflicts with product descriptions. The linked specifications identify the families only. Both systems use fans. The two server price choices shift estimated capital by about $116.9 million at the same synthetic workload. They do not establish equivalent service or a statistical interval.

The switchgear price substitutes a single assembly for all three transfer allowances. Separate tie, isolator and bus prices remain unknown. The bids cannot establish the modeled 8.8 MW duty or 2.375 s delay. [JEA's discussion on page 3](https://www.jea.com/Pdf/Download/12884937166#page=3) describes plans to replace live-front units in flood-prone areas. The three price cases imply additional capital of $171,872.58, $131,097.00 and $155,415.00 respectively. They cover different equipment.

## What enters the subtotal

The [original bill](../src/twin/analysis/reports.ts) uses [8 September 2026 assumptions](../src/twin/catalog/equipment.ts). Remove the $250,000/node and $5,000/rack entries. For transfer remove the $10,000 bus, $20,000 isolator and $50,000 tie. Add the selected systems and cabinets once, and one switchgear assembly for transfer only. Both designs retain $22,270,000 in assumed equipment.

| Retained scope | Calculation in USD |
| --- | ---: |
| Platforms and assumed hull scope | 2 × 8,000,000 |
| Cooling including duty and seawater pumps | 5 × 575,000 |
| Standby pumps | 5 × 25,000 |
| Electrical base | 5 × 600,000 |
| Network including link allowances | 1 × 120,000 + 2 × 25,000 + 5 × 20,000 |
| Storage | 0 kWh installed |

Installation is 20% of equipment. Contingency is 25% of equipment plus installation. Apply each once at year zero. The case below uses the 10U price, JEA automatic transfer and central simulated load. Cents show how to reproduce the calculation, without implying price precision.

| USD | Radial | Transfer |
| --- | ---: | ---: |
| Original assumed included capital used for ranking | 274,987,500.00 | 275,107,500.00 |
| Alternative equipment | 318,198,168.22 | 318,312,749.94 |
| Alternative capital including allowances | 477,297,252.33 | 477,469,124.91 |
| Electricity per year | 6,000,830.29 | 6,000,830.29 |
| Routine maintenance per year | 117,500.00 | 117,500.00 |
| Year-three pump replacement | 125,000.00 | 125,000.00 |
| Five-year partial subtotal | 508,013,903.78 | 508,185,776.36 |
| Present value of that subtotal | 503,894,400.28 | 504,066,272.86 |

- **Energy.** The [EIA Electric Power Annual, Table 2.10](https://www.eia.gov/electricity/annual/html/epa_02_10.html), released 21 October 2026, gives 9.49 US cents/kWh for Virginia industrial customers in 2025. Use $0.0949/kWh as a flat blended proxy. Adding a separate demand charge would risk double counting. The actual contract is unknown.
- **Load.** Use the change in grid Wh across the complete unfaulted 600 s run, multiplied by 3,600/600 and 8,760 hours, divided by 1,000 Wh/kWh. This gives 63,233,196 kWh/year centrally and 64,650,867 under joint stress, rounded for display. The latter costs $6,135,367.30/year. The model already includes utilization and auxiliary loads. Repeating a cold observation assumes continuous service and cannot establish equilibrium or actual annual availability.
- **Operations.** Assume routine maintenance at 2% per year of the $5,875,000 cooling and electrical bases only. Add one replacement of each of five standby pumps at $25,000 in year three. This is an illustrative replacement event, independent of the initial installation.
- **Timing.** Keep flat prices and use an illustrative 5% annual discount rate. Pay recurring charges at year end. Divide each year's combined payments by 1.05 raised to that year. Round each charge and each discounted year to cents before summing. The rate is independent of borrowing terms.

### Unpriced obligations

Every category below has an unknown value as of the study date. The [cost study](../src/twin/decision/campus-costs.ts) records nulls and the outstanding units. No ownership total, budget pass or economic winner is available.

- Upfront USD for qualified configuration and controls, integration, freight, site rights, permits, interconnection, shore works, cable, anchoring, mooring, vessels and commissioning beyond the allowances.
- USD per year for utility contract adjustments, leases, staffing, insurance, taxes, support and marine service.
- USD per event for refreshes, additional spares and replacement labor. Lost service also needs events per year and USD per accelerator-second.
- Financing fees in USD and borrowing terms in percent per year. End-of-life disposal, decommissioning and residual value in USD at the horizon.

## Reproduction

Use a clean checkout with locked dependencies. Use fresh output directories to retain both receipts.

```sh
npm ci
OUT="$(mktemp -d)"
npm run decision:reproduce -- --fixture=campus --out="$OUT/new"
node scripts/check-campus-costs.mjs --dir="$OUT/new"
npm run decision:reproduce -- --input="$OUT/new/campaign.json" --out="$OUT/replay"
node scripts/check-campus-costs.mjs --dir="$OUT/replay"
```

The original `campaign.json` stays portable and unchanged. Its evaluated inputs determine the separate `campus-costs.json`, with price records, retained and replaced items, meter observations, annual flows, assumptions and missing values. The Markdown report includes the comparison. Imported readings remain supplied evidence until recomputed. The [independent checker](../scripts/check-campus-costs.mjs) reconstructs inventory and uses integer cents and rational annual discount factors across 24 cases and 144 cash flows. No price request runs at application startup or during a campaign.
