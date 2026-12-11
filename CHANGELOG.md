# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-11

### Added

- SAJ solar inverters read on the local network, through their Ethernet module
  (`real_time_data.xml`) or their Wi-Fi module (`status/status.php`, basic
  authentication), without the SAJ cloud.
- One device per inverter: solar power, today's and total production, voltage and current of each PV input, grid voltage, inverter
  temperature and state.
- The night handled as normal: 0 W and "Off" while the inverter sleeps, today's
  production back to 0 at midnight, the connection status red only after 24
  hours of silence. The device is kept in `/data` across restarts.
- Scene triggers "SAJ inverter fault" and "SAJ production of the day ended"
  (today's kWh and peak power), scene action "Read the SAJ production".
- Dashboard widget: power, today, total, 24-hour chart and status list, each
  optional block hideable.
- "Test the connection" action, texts and documentation in English, French,
  German and Spanish.

[Unreleased]: https://github.com/guim31/gladys-saj/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-saj/releases/tag/v1.0.0
