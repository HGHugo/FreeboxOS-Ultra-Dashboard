import type { DeviceType } from '../types';

export const DEVICE_TYPE_LABELS: Record<DeviceType, string> = {
  phone: 'Téléphone',
  tablet: 'Tablette',
  laptop: 'Ordinateur portable',
  desktop: 'Ordinateur',
  tv: 'TV / Multimédia',
  console: 'Console',
  speaker: 'Enceinte',
  camera: 'Caméra',
  shutter: 'Volet',
  printer: 'Imprimante',
  vacuum: 'Aspirateur',
  energy: 'Énergie',
  light: 'Éclairage',
  plug: 'Prise connectée',
  thermostat: 'Thermostat',
  nas: 'NAS / Serveur',
  network: 'Équipement réseau',
  repeater: 'Répéteur',
  car: 'Voiture',
  iot: 'Objet connecté',
  other: 'Autre',
};

function normalizeText(value?: string): string {
  if (!value) return '';
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function inferDeviceTypeFromNameAndVendor(
  name?: string,
  vendor?: string
): DeviceType | null {
  const normName = normalizeText(name);
  const normVendor = normalizeText(vendor);

  if (!normName && !normVendor) {
    return null;
  }

  // 1. Camera / Doorbell
  if (
    /camera|\bcam\b|\bipcam\b|\bcctv\b|\bdoorbell\b|sonnette|visiophone|\bg5pro\b|\be1-|\bg100\b/.test(
      normName
    ) ||
    /hikvision|dahua|reolink|foscam|ezviz|axis communications|\bring\b|\barlo\b|\beufy\b|\bwyze\b/.test(
      normVendor
    )
  ) {
    return 'camera';
  }

  // 2. Shutter / Blinds / Gate
  if (
    /\bvolets?\b|\bshutter|\bblinds?\b|\bstores?\b|\bportail\b|\bvelux\b|\brideaux?\b|\bsomfy\b/.test(
      normName
    ) ||
    /somfy/.test(normVendor)
  ) {
    return 'shutter';
  }

  // 3. Printer / Scanner
  if (
    /\bprint(er)?\b|\bimprimante\b|epson|brother|deskjet|officejet|laserjet|pixma|\bmfc-|\bdcp-/.test(
      normName
    ) ||
    /epson|brother industries|canon|lexmark|kyocera|xerox|ricoh/.test(normVendor)
  ) {
    return 'printer';
  }

  // 4. Robot Vacuum
  if (
    /vacuum|aspirateur|roborock|roomba|irobot|dreame|ecovacs|deebot/.test(normName) ||
    /roborock|irobot|dreame|ecovacs/.test(normVendor)
  ) {
    return 'vacuum';
  }

  // 5. Energy / Linky / Solar / EV charger
  if (
    /linky|\benedis\b|\becowatt\b|\bcompteur\b|\benergie\b|\benergy\b|\bsolar\b|\bonduleur\b|\binverter\b|\bwallbox\b|\bborne\b|\blixee\b|\bteleinfo\b|\bshellyem\b/.test(
      normName
    )
  ) {
    return 'energy';
  }

  // 6. Smart Speaker / Audio
  if (
    /nest[-_\s]?(mini|audio|hub)|google[-_\s]?home|homepod|\becho\b|\balexa\b|\bsonos\b|\benceinte\b|\bspeaker\b|\bsoundbar\b|barre[-_\s]?de[-_\s]?son|\bbose\b/.test(
      normName
    ) ||
    /sonos|\bbose\b/.test(normVendor)
  ) {
    return 'speaker';
  }

  // 7. Gaming Console
  if (
    /playstation|\bps[345]\b|\bxbox\b|nintendo|steam[-_\s]?deck/.test(normName) ||
    /nintendo|sony interactive/.test(normVendor)
  ) {
    return 'console';
  }

  // 8. Lighting
  if (
    /\blampes?\b|\blights?\b|\bampoules?\b|\bbulbs?\b|\bhue\b|\bled\b|\blustre\b|\bplafonnier\b|\bspots?\b|yeelight|\bwiz\b|nanoleaf|\bwled\b/.test(
      normName
    ) ||
    /signify|philips lighting|lifx|nanoleaf/.test(normVendor)
  ) {
    return 'light';
  }

  // 9. Smart Plug / Outlet
  if (/\bprises?\b|\bplugs?\b|\bmultiprise\b|\bsocket\b|\boutlet\b/.test(normName)) {
    return 'plug';
  }

  // 10. Thermostat / Climate / Sensor
  if (
    /thermostat|radiateur|chauffage|\bclim\b|climatisation|netatmo|\btado\b|daikin|meteo|temperature|hygro|\bcapteur\b|\bsonde\b|\bsensor\b/.test(
      normName
    ) ||
    /netatmo|\btado\b|daikin/.test(normVendor)
  ) {
    return 'thermostat';
  }

  // 11. TV / Media Player
  if (
    /\btele\b|\btv\b|chromecast|apple[-_\s]?tv|fire[-_\s]?tv|\bshield\b|android[-_\s]?tv|mi[-_\s]?box|\broku\b|\bkodi\b|freebox[-_\s]?player|bravia|webos/.test(
      normName
    )
  ) {
    return 'tv';
  }

  // 12. NAS / Server
  if (
    /\bnas\b|synology|qnap|truenas|unraid|proxmox|diskstation|rackstation/.test(normName) ||
    /synology|qnap/.test(normVendor)
  ) {
    return 'nas';
  }

  // 13. Network Infrastructure / Hub / Switch / Gateway
  if (
    /\bgateway\b|\bpasserelle\b|\bhub\b|\bbridge\b|\bzigbee\b|\baqara\b|\brouteur\b|\brouter\b|\bswitch\b|unifi|ubiquiti|\bdeco\b|\borbi\b/.test(
      normName
    )
  ) {
    return 'network';
  }

  // 14. Phone
  if (/iphone|smartphone|galaxy[-_\s]?[szam]\d|pixel[-_\s]?\d|redmi|oneplus/.test(normName)) {
    return 'phone';
  }

  // 15. Tablet
  if (/ipad|tablette|\btablet\b|\bpad[-_\s]?\d|galaxy[-_\s]?tab/.test(normName)) {
    return 'tablet';
  }

  // 16. Laptop
  if (/macbook|laptop|thinkpad|zenbook|surface|chromebook|portable/.test(normName)) {
    return 'laptop';
  }

  // 17. Car
  if (/tesla|\bcar\b|\bvoiture\b/.test(normName)) {
    return 'car';
  }

  // 18. Generic IoT
  if (
    /espressif|tuya|shelly|allterco|sonoff|itead|meross|aqara|lumi/.test(normVendor) ||
    /esp32|esp8266|shelly|tuya|sonoff|tasmota|zigbee|mqtt|domotique|alarme|\balarm\b/.test(
      normName
    )
  ) {
    return 'iot';
  }

  return null;
}

const EXPLICIT_HOST_TYPE_MAP: Record<string, DeviceType> = {
  smartphone: 'phone',
  phone: 'phone',
  ip_phone: 'phone',
  mobile: 'phone',
  tablet: 'tablet',
  laptop: 'laptop',
  workstation: 'desktop',
  computer: 'desktop',
  desktop: 'desktop',
  server: 'desktop',
  nas: 'nas',
  television: 'tv',
  tv: 'tv',
  freebox_player: 'tv',
  freebox_mini: 'tv',
  set_top_box: 'tv',
  vg_console: 'console',
  gaming_console: 'console',
  console: 'console',
  ip_camera: 'camera',
  camera: 'camera',
  webcam: 'camera',
  cctv: 'camera',
  printer: 'printer',
  scanner: 'printer',
  shutter: 'shutter',
  blinds: 'shutter',
  cover: 'shutter',
  volet: 'shutter',
  speaker: 'speaker',
  audio: 'speaker',
  vacuum: 'vacuum',
  robot: 'vacuum',
  light: 'light',
  lamp: 'light',
  bulb: 'light',
  plug: 'plug',
  outlet: 'plug',
  socket: 'plug',
  thermostat: 'thermostat',
  climate: 'thermostat',
  heating: 'thermostat',
  energy: 'energy',
  meter: 'energy',
  linky: 'energy',
  freebox_wifi: 'repeater',
  repeater: 'repeater',
  wifi_repeater: 'repeater',
  freebox_repeater: 'repeater',
  car: 'car',
  vehicle: 'car',
};

export function classifyDeviceType(params: {
  hostType?: string;
  name?: string;
  vendor?: string;
  isRepeater?: boolean;
}): DeviceType {
  if (params.isRepeater) {
    return 'repeater';
  }

  const hostType = (params.hostType || '').toLowerCase().trim();
  const explicit = EXPLICIT_HOST_TYPE_MAP[hostType];
  if (explicit) {
    return explicit;
  }

  if (hostType === 'multimedia_device' || hostType === 'multimedia') {
    const inferred = inferDeviceTypeFromNameAndVendor(params.name, params.vendor);
    if (
      inferred === 'speaker' ||
      inferred === 'console' ||
      inferred === 'camera' ||
      inferred === 'tv'
    ) {
      return inferred;
    }
    return 'tv';
  }

  if (hostType === 'networking_device') {
    const inferred = inferDeviceTypeFromNameAndVendor(params.name, params.vendor);
    if (inferred) {
      return inferred;
    }
    return 'network';
  }

  const inferred = inferDeviceTypeFromNameAndVendor(params.name, params.vendor);
  if (inferred) {
    return inferred;
  }

  return hostType === 'iot' ? 'iot' : 'other';
}
