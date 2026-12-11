# SAJ Solar Inverter for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) integration that reads **SAJ solar
inverters on the local network**, through their Ethernet or Wi-Fi communication module,
without the SAJ cloud.

**Developed without the hardware: feedback welcome.** It was tested against pages published
by owners of SAJ inverters (anonymized fixtures), not against a real inverter.

## What it does

- One device per inverter, keyed on its serial number: solar power, today's and total
  production, today's peak power (Ethernet), voltage and current of each PV input, grid
  voltage, inverter temperature and state.
- Handles the night: the inverter switches off at dusk; the device then shows 0 W and
  "Off", and the integration stays green unless the inverter is silent for 24 hours.
- Scene triggers: **inverter fault**, and **production of the day ended** (with the day's
  kWh and peak power).
- Scene action **read the production** (figures as scene variables).
- A dashboard widget: power, today, total, 24-hour chart, status list.
- Texts in English, French, German and Spanish.

## Requirements

- A SAJ inverter with an Ethernet module (`real_time_data.xml`) or a Wi-Fi module whose web
  page answers locally (`status/status.php`, login `admin` / `admin` by default).
- Gladys Assistant 5.1 or later.

## Installation

In Gladys: **Integrations → Install from GitHub**, then enter
`https://github.com/guim31/gladys-saj`. Fill in the IP address and the module type in the
**Configuration** tab (in daylight), then add the inverter from the **Discovery** tab.

User documentation: [English](docs/en.md), [Français](docs/fr.md), [Deutsch](docs/de.md),
[Español](docs/es.md).

## Limits

- One inverter per installation; read-only.
- The Wi-Fi page is a bare CSV line: field positions come from pysaj and from a script
  published by Paessler; the grid voltage and the PV values of the Wi-Fi module are
  unverified on real hardware.
- No grid frequency, phase currents or battery (H1 hybrids). Newer modules that only talk
  to the app or the eSolar cloud are not supported.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
```

See [CLAUDE.md](CLAUDE.md) for the architecture and the project rules.

## Credits

- [pysaj](https://github.com/fredericvl/pysaj) by fredericvl (MIT), and the
  Home Assistant [`saj`](https://www.home-assistant.io/integrations/saj) integration
  (Apache 2.0): the pages, the field positions and the scaling factors.
- The PRTG script published by Paessler for the Wi-Fi page layout.
- Owners who posted their pages on the Home Assistant forum (the fixtures).
- The SAJ logo of the cover comes from the Home Assistant
  [brands](https://github.com/home-assistant/brands/tree/master/core_integrations/saj)
  repository; it is a trademark of SAJ.

Not affiliated with SAJ (Guangzhou Sanjing Electric Co., Ltd.). Licensed under Apache-2.0.
