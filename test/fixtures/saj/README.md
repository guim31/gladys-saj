# SAJ fixtures

Pages of the SAJ communication module, anonymized (serial numbers invented).

- `ethernet_sununo_*.xml`: a single-phase Sununo-TL5K (Ethernet module), measurements
  posted by an owner on the Home Assistant forum (thread "SAJ Solar inverter", 2020);
  `equipment_data.xml` after a Sununo Plus 5K-M posted in the same thread, with an
  invented `SN`.
- `ethernet_suntrio_*.xml`: a three-phase Suntrio Plus (Ethernet module), one current per
  string (`i-pv11`...), same thread.
- `wifi_short_*.csv` / `wifi_long_*.csv`: Wi-Fi module. `info.php` lines as posted in the
  same thread (serials replaced). The `status/status.php` lines are **rebuilt** from the
  index maps of pysaj and of the Paessler PRTG script, with the values of the Ethernet
  pages above: no raw capture of this page was found.
