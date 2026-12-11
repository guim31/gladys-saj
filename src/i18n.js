// -----------------------------------------------------------------------------
// Every text the code shows to the user, in the four languages of the Gladys
// interface (en, fr, de, es). German says "du", Spanish says "usted".
// test/i18n.test.js checks that each one exists in all four, is not empty
// and fits where it is shown, and that no other source file writes a text.
//
// Vocabulary taken from the Gladys interface (front/src/config/i18n):
// Produktion, Tension, Spannung, Tensión. The brand (SAJ) is not translated.
// -----------------------------------------------------------------------------

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

/** The text of one language, English when it is missing. */
export function pick(text, language) {
  return text[language] ?? text.en;
}

/** A multi-language object built by one function per language. */
export function localize(build) {
  return Object.fromEntries(LANGUAGES.map((language) => [language, build(language)]));
}

/** Decimal number in the conventions of a language, without thousands separator. */
export function formatNumber(value, digits, language) {
  const text = Number(value).toFixed(digits);
  return language === 'en' ? text : text.replace('.', ',');
}

// --- Device and feature names (frozen by Gladys when the device is created) ---

export const DEVICE_NAMES = {
  inverter: {
    en: 'SAJ inverter',
    fr: 'Onduleur SAJ',
    de: 'SAJ-Wechselrichter',
    es: 'Inversor SAJ',
  },
};

export const FEATURE_NAMES = {
  power: {
    en: 'Solar production',
    fr: 'Production solaire',
    de: 'Solarproduktion',
    es: 'Producción solar',
  },
  energyToday: {
    en: 'Production today',
    fr: 'Production du jour',
    de: 'Produktion heute',
    es: 'Producción de hoy',
  },
  energyTotal: {
    en: 'Total production',
    fr: 'Production totale',
    de: 'Gesamtproduktion',
    es: 'Producción total',
  },
  maxPower: {
    en: "Today's peak power",
    fr: 'Puissance maximale du jour',
    de: 'Spitzenleistung heute',
    es: 'Potencia máxima de hoy',
  },
  temperature: {
    en: 'Inverter temperature',
    fr: "Température de l'onduleur",
    de: 'Wechselrichtertemperatur',
    es: 'Temperatura del inversor',
  },
  gridVoltage: {
    en: 'Grid voltage',
    fr: 'Tension du réseau',
    de: 'Netzspannung',
    es: 'Tensión de la red',
  },
  pvVoltage: (n) => ({
    en: `PV${n} voltage`,
    fr: `Tension PV${n}`,
    de: `PV${n}-Spannung`,
    es: `Tensión FV${n}`,
  }),
  pvCurrent: (n) => ({
    en: `PV${n} current`,
    fr: `Courant PV${n}`,
    de: `PV${n}-Strom`,
    es: `Corriente FV${n}`,
  }),
  state: {
    en: 'Inverter state',
    fr: "État de l'onduleur",
    de: 'Wechselrichterstatus',
    es: 'Estado del inversor',
  },
};

// --- Inverter states (text feature, widget status: 40 characters at most) ---

export const STATE_TEXTS = {
  normal: { en: 'Producing', fr: 'En production', de: 'Speist ein', es: 'Produciendo' },
  waiting: { en: 'Waiting', fr: 'En attente', de: 'Wartet', es: 'En espera' },
  error: { en: 'Fault', fr: 'En défaut', de: 'Störung', es: 'Avería' },
  upgrading: {
    en: 'Updating',
    fr: 'Mise à jour en cours',
    de: 'Update läuft',
    es: 'Actualizando',
  },
  not_connected: {
    en: 'Not connected to the grid',
    fr: 'Non raccordé au réseau',
    de: 'Nicht mit dem Netz verbunden',
    es: 'Sin conexión a la red',
  },
  offline: {
    en: 'Off (night or no answer)',
    fr: 'Éteint (nuit ou sans réponse)',
    de: 'Aus (Nacht oder keine Antwort)',
    es: 'Apagado (noche o sin respuesta)',
  },
};

/**
 * The text of a state.
 * @param {string|null} state one of STATE_TEXTS' keys, null when unknown
 * @param {string|null} raw what the inverter said
 */
export function stateText(state, raw) {
  if (state && STATE_TEXTS[state]) {
    return STATE_TEXTS[state];
  }
  const said = String(raw ?? '?').slice(0, 25);
  return { en: `State ${said}`, fr: `État ${said}`, de: `Status ${said}`, es: `Estado ${said}` };
}

// --- Connection status and action messages (300 characters at most) ---

export const MESSAGES = {
  notConfigured: {
    en: 'Enter the IP address of the SAJ inverter in the configuration.',
    fr: "Saisissez l'adresse IP de l'onduleur SAJ dans la configuration.",
    de: 'Gib die IP-Adresse des SAJ-Wechselrichters in der Konfiguration ein.',
    es: 'Introduzca la dirección IP del inversor SAJ en la configuración.',
  },
  invalidHost: {
    en: 'The address of the inverter is not valid: type an IP address or a host name, such as 192.168.1.50.',
    fr: "L'adresse de l'onduleur n'est pas valide : saisissez une adresse IP ou un nom d'hôte, par exemple 192.168.1.50.",
    de: 'Die Adresse des Wechselrichters ist ungültig: Gib eine IP-Adresse oder einen Hostnamen ein, z. B. 192.168.1.50.',
    es: 'La dirección del inversor no es válida: introduzca una dirección IP o un nombre de host, por ejemplo 192.168.1.50.',
  },
  authFailed: {
    en: 'The Wi-Fi module of the inverter refused the user name or the password (admin / admin unless changed).',
    fr: "Le module Wi-Fi de l'onduleur refuse l'identifiant ou le mot de passe (admin / admin s'il n'a pas été changé).",
    de: 'Das WLAN-Modul des Wechselrichters lehnt Benutzernamen oder Passwort ab (admin / admin, falls nicht geändert).',
    es: 'El módulo Wi-Fi del inversor rechaza el usuario o la contraseña (admin / admin si no se ha cambiado).',
  },
  badAnswer: (detail) => ({
    en: `The inverter answers, but not with the expected page (${detail}). Check the connection type: Ethernet or Wi-Fi.`,
    fr: `L'onduleur répond, mais pas avec la page attendue (${detail}). Vérifiez le type de connexion : Ethernet ou Wi-Fi.`,
    de: `Der Wechselrichter antwortet, aber nicht mit der erwarteten Seite (${detail}). Prüfe den Verbindungstyp: Ethernet oder WLAN.`,
    es: `El inversor responde, pero no con la página esperada (${detail}). Compruebe el tipo de conexión: Ethernet o Wi-Fi.`,
  }),
  unreachable: (detail) => ({
    en: `The inverter does not answer (${detail}). It is off at night: after dark, it will be found at sunrise. Otherwise, check its address.`,
    fr: `L'onduleur ne répond pas (${detail}). Il s'éteint la nuit : s'il fait nuit, il sera trouvé au lever du soleil. Sinon, vérifiez son adresse.`,
    de: `Der Wechselrichter antwortet nicht (${detail}). Nachts ist er aus: Wenn es dunkel ist, wird er bei Sonnenaufgang gefunden. Sonst prüfe seine Adresse.`,
    es: `El inversor no responde (${detail}). Se apaga por la noche: si es de noche, se encontrará al amanecer. Si no, compruebe su dirección.`,
  }),
  offlineLong: {
    en: 'The inverter has not answered for more than 24 hours. Check that it is on and that its address has not changed.',
    fr: "L'onduleur ne répond plus depuis plus de 24 heures. Vérifiez qu'il est allumé et que son adresse n'a pas changé.",
    de: 'Der Wechselrichter antwortet seit über 24 Stunden nicht. Prüfe, ob er eingeschaltet ist und seine Adresse sich nicht geändert hat.',
    es: 'El inversor no responde desde hace más de 24 horas. Compruebe que está encendido y que su dirección no ha cambiado.',
  },
  publishFailed: (detail) => ({
    en: `Gladys refused the inverter device (${detail}).`,
    fr: `Gladys a refusé l'appareil de l'onduleur (${detail}).`,
    de: `Gladys hat das Gerät des Wechselrichters abgelehnt (${detail}).`,
    es: `Gladys ha rechazado el dispositivo del inversor (${detail}).`,
  }),
  /** The answer of "Test the connection" when the inverter answers. */
  found: ({ name, serial, power, state }) =>
    localize((language) => {
      const watts = power === null ? '?' : String(Math.round(power));
      const said = pick(state, language);
      return {
        en: `${name} found (serial number ${serial}): ${watts} W, ${said}.`,
        fr: `${name} trouvé (numéro de série ${serial}) : ${watts} W, ${said}.`,
        de: `${name} gefunden (Seriennummer ${serial}): ${watts} W, ${said}.`,
        es: `${name} encontrado (número de serie ${serial}): ${watts} W, ${said}.`,
      }[language];
    }),
};

// --- Scene action errors (shown in red in the scene logs) ---

export const SCENE_ERRORS = {
  noData: {
    en: 'No reading of the SAJ inverter yet: check the configuration, or wait for sunrise.',
    fr: "Aucune lecture de l'onduleur SAJ pour l'instant : vérifiez la configuration, ou attendez le lever du soleil.",
    de: 'Noch keine Messung des SAJ-Wechselrichters: Prüfe die Konfiguration oder warte auf den Sonnenaufgang.',
    es: 'Todavía no hay lectura del inversor SAJ: compruebe la configuración o espere al amanecer.',
  },
};

// --- Widget (tile labels: 24 characters at most) ---

export const WIDGET_TEXT = {
  power: { en: 'Production', fr: 'Production', de: 'Produktion', es: 'Producción' },
  today: { en: 'Today', fr: "Aujourd'hui", de: 'Heute', es: 'Hoy' },
  total: { en: 'Total', fr: 'Total', de: 'Gesamt', es: 'Total' },
  chartTitle: {
    en: 'Production, last 24 hours',
    fr: 'Production, dernières 24 heures',
    de: 'Produktion, letzte 24 Stunden',
    es: 'Producción, últimas 24 horas',
  },
  inverter: { en: 'Inverter', fr: 'Onduleur', de: 'Wechselrichter', es: 'Inversor' },
  temperature: { en: 'Temperature', fr: 'Température', de: 'Temperatur', es: 'Temperatura' },
  peak: { en: "Today's peak", fr: 'Pic du jour', de: 'Spitze heute', es: 'Pico de hoy' },
  grid: { en: 'Grid voltage', fr: 'Tension réseau', de: 'Netzspannung', es: 'Tensión de red' },
  pv: (n) => ({ en: `PV${n}`, fr: `PV${n}`, de: `PV${n}`, es: `FV${n}` }),
  updated: {
    en: 'Last answer',
    fr: 'Dernière réponse',
    de: 'Letzte Antwort',
    es: 'Última respuesta',
  },
};

export const WIDGET_MESSAGES = {
  notConfigured: MESSAGES.notConfigured,
  noData: {
    en: 'No reading of the inverter yet. It is off at night: it will be read at sunrise.',
    fr: "Pas encore de lecture de l'onduleur. Il s'éteint la nuit : il sera lu au lever du soleil.",
    de: 'Noch keine Messung des Wechselrichters. Nachts ist er aus: Er wird bei Sonnenaufgang gelesen.',
    es: 'Todavía no hay lectura del inversor. Se apaga por la noche: se leerá al amanecer.',
  },
};
