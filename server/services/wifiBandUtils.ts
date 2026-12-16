import {
  normalizeMac,
  type FreeboxRepeater,
  type RawLanHost,
} from './repeaterTopology.js';

export type WifiBandKey = '2g4' | '5g' | '6g';

export interface WifiApLike {
  id?: number;
  band?: string;
  config?: {
    band?: string;
  };
  status?: {
    band?: string;
  };
}

export interface WifiBssLike {
  id?: string;
  phy_id?: number;
  band?: string;
  config?: {
    enabled?: boolean;
    ssid?: string;
  };
  status?: {
    band?: string;
    sta_count?: number;
    authorized_sta_count?: number;
    is_main_bss?: boolean;
  };
}

export interface WifiStationWithBandLike {
  mac?: string;
  bssid?: string;
  signal?: number;
  apBand?: string;
  host?: {
    l2ident?: {
      id?: string;
    };
  };
}

const BAND_PRIORITY: Record<WifiBandKey, number> = {
  '2g4': 1,
  '5g': 2,
  '6g': 3,
};

export function normalizeWifiBandKey(band?: string | null): WifiBandKey | null {
  if (!band || typeof band !== 'string') return null;
  const lower = band.trim().toLowerCase();
  if (!lower || lower.includes('60g')) return null;
  if (lower.includes('6g') || lower.includes('6.0')) return '6g';
  if (lower.includes('5g') || lower.includes('5.0')) return '5g';
  if (
    lower.includes('2d4') ||
    lower.includes('2g4') ||
    lower.includes('2.4') ||
    lower === '2g'
  ) {
    return '2g4';
  }
  return null;
}

export function bandKeyToRawBand(key: WifiBandKey): string {
  switch (key) {
    case '2g4':
      return '2d4g';
    case '5g':
      return '5g';
    case '6g':
      return '6g';
  }
}

export function enrichHostsWithWifiBand<T extends RawLanHost>(
  hosts: T[],
  sources: {
    wifiStations?: WifiStationWithBandLike[];
    repeaters?: FreeboxRepeater[];
    repeaterHosts?: RawLanHost[];
    bssList?: WifiBssLike[];
    aps?: WifiApLike[];
  } = {}
): T[] {
  // 1. AP ID -> Band key
  const apBandById = new Map<number, WifiBandKey>();
  for (const ap of sources.aps ?? []) {
    if (typeof ap?.id !== 'number') continue;
    const bandKey = normalizeWifiBandKey(
      ap.config?.band ?? ap.status?.band ?? ap.band
    );
    if (bandKey) {
      apBandById.set(ap.id, bandKey);
    }
  }

  // 2. BSS BSSID -> Band key
  const bssBandByBssid = new Map<string, WifiBandKey>();
  for (const bss of sources.bssList ?? []) {
    const bssid = normalizeMac(bss?.id);
    if (!bssid) continue;
    const bandKey =
      normalizeWifiBandKey(bss.status?.band ?? bss.band) ??
      (typeof bss.phy_id === 'number' ? apBandById.get(bss.phy_id) ?? null : null);
    if (bandKey) {
      bssBandByBssid.set(bssid, bandKey);
    }
  }

  // 3. Repeater fronthaul BSSID/MAC -> Band key
  const repeaterFronthaulBandByBssid = new Map<string, WifiBandKey>();
  for (const rep of sources.repeaters ?? []) {
    for (const fh of rep?.fronthaul ?? []) {
      const bandKey = normalizeWifiBandKey(fh?.band);
      if (!bandKey) continue;
      const fhBssid = normalizeMac(fh?.bssid);
      const fhMac = normalizeMac(fh?.mac);
      if (fhBssid) repeaterFronthaulBandByBssid.set(fhBssid, bandKey);
      if (fhMac) repeaterFronthaulBandByBssid.set(fhMac, bandKey);
    }
  }

  // 4. Wi-Fi Station MAC -> Band/BSSID/Signal (prefer highest band for Wi-Fi 7 MLO)
  const stationByMac = new Map<
    string,
    { band?: WifiBandKey; bssid?: string; signal?: number }
  >();
  for (const station of sources.wifiStations ?? []) {
    const mac = normalizeMac(station?.mac || station?.host?.l2ident?.id);
    if (!mac) continue;
    const stationBssidMac = normalizeMac(station?.bssid);
    const resolvedBand =
      normalizeWifiBandKey(station?.apBand) ??
      (stationBssidMac ? bssBandByBssid.get(stationBssidMac) ?? undefined : undefined) ??
      (stationBssidMac
        ? repeaterFronthaulBandByBssid.get(stationBssidMac) ?? undefined
        : undefined);
    const signal =
      typeof station?.signal === 'number' && Number.isFinite(station.signal)
        ? station.signal
        : undefined;

    const existing = stationByMac.get(mac);
    if (!existing) {
      stationByMac.set(mac, {
        band: resolvedBand,
        bssid: station.bssid,
        signal,
      });
      continue;
    }

    const existingScore = existing.band ? BAND_PRIORITY[existing.band] : 0;
    const newScore = resolvedBand ? BAND_PRIORITY[resolvedBand] : 0;
    if (newScore > existingScore) {
      stationByMac.set(mac, {
        band: resolvedBand,
        bssid: station.bssid || existing.bssid,
        signal: signal ?? existing.signal,
      });
    } else if (newScore === existingScore) {
      stationByMac.set(mac, {
        band: existing.band,
        bssid: existing.bssid || station.bssid,
        signal: existing.signal ?? signal,
      });
    }
  }

  // 5. Repeater host MAC -> Band key
  const repeaterHostBandByMac = new Map<string, WifiBandKey>();
  for (const repHost of sources.repeaterHosts ?? []) {
    const top = repHost as Record<string, unknown>;
    const mac = normalizeMac(
      repHost?.l2ident?.id ||
        (typeof top?.mac === 'string' ? top.mac : undefined)
    );
    if (!mac || repeaterHostBandByMac.has(mac)) continue;
    const bandKey = normalizeWifiBandKey(
      repHost?.access_point?.wifi_information?.band
    );
    if (bandKey) {
      repeaterHostBandByMac.set(mac, bandKey);
    }
  }

  const repeaters = new Map(sources.repeaters?.map(rep => [rep.id, rep]));
  return hosts.map((host) => {
    const mac = normalizeMac(host.l2ident?.id);
    const stationEntry = mac ? stationByMac.get(mac) : undefined;
    if (host.is_repeater) {
      const rep = repeaters.get(host.repeater_id);
      const links = (rep?.backhaul ?? []).filter(l => l.active !== false && l.connected !== false);
      const live = links.filter(l => l.active || l.connected);
      const candidates = live.length ? live : links;
      const station = candidates.map(l => stationByMac.get(normalizeMac(l.mac)))
        .find(Boolean) ?? stationEntry ?? stationByMac.get(normalizeMac(rep?.main_mac));
      const ap = host.access_point;
      const info = ap?.wifi_information;
      const wifi = candidates.find(l => /^(wi-?fi|wlan|wireless)/i.test(l.type ?? ''));
      const wired = candidates.some(l => /^(eth|ethernet)$/i.test(l.type ?? ''));
      const signal = [wifi?.signal, wifi?.rssi, station?.signal, info?.signal]
        .find(v => Number.isFinite(v) && v < 0 && v >= -127);
      // A LAN bridge may be labelled Ethernet even when its radio is associated.
      const connection = wired && !wifi && live.length ? 'ethernet'
        : wifi || station || signal != null || info?.band || info?.bssid ? 'wifi'
        : wired ? 'ethernet'
        : ap?.connectivity_type;
      if (connection === 'ethernet' || connection === 'eth') {
        return { ...host, access_point: { ...ap, connectivity_type: 'ethernet', wifi_information: undefined } };
      }
      if (connection !== 'wifi') return host;
      return {
        ...host,
        access_point: {
          ...ap, connectivity_type: 'wifi',
          wifi_information: {
            ...info, signal,
            band: wifi?.band ?? (station?.band ? bandKeyToRawBand(station.band) : info?.band),
          },
        },
      };
    }
    const isWifiHost = host.access_point?.connectivity_type === 'wifi';

    if (!isWifiHost && !stationEntry) {
      return host;
    }

    const existingBand = normalizeWifiBandKey(
      host.access_point?.wifi_information?.band
    );
    if (existingBand && isWifiHost) {
      return host;
    }

    const hostBssid = normalizeMac(
      host.access_point?.wifi_information?.bssid || host.access_point?.mac
    );

    const resolvedBand =
      existingBand ??
      stationEntry?.band ??
      (mac ? repeaterHostBandByMac.get(mac) : undefined) ??
      (hostBssid ? bssBandByBssid.get(hostBssid) : undefined) ??
      (hostBssid ? repeaterFronthaulBandByBssid.get(hostBssid) : undefined);

    if (!resolvedBand) {
      return host;
    }

    const currentAp = host.access_point;
    const currentWifiInfo = currentAp?.wifi_information;

    return {
      ...host,
      access_point: {
        ...currentAp,
        connectivity_type: currentAp?.connectivity_type || 'wifi',
        wifi_information: {
          ...currentWifiInfo,
          band: bandKeyToRawBand(resolvedBand),
          ...(currentWifiInfo?.bssid
            ? {}
            : stationEntry?.bssid
              ? { bssid: stationEntry.bssid }
              : {}),
          ...(currentWifiInfo?.signal !== undefined
            ? {}
            : stationEntry?.signal !== undefined
              ? { signal: stationEntry.signal }
              : {}),
        },
      },
    } as T;
  });
}

export function countWifiDevicesByBand(
  hosts: RawLanHost[],
  sources: {
    wifiStations?: WifiStationWithBandLike[];
    bssList?: WifiBssLike[];
    aps?: WifiApLike[];
    supports6ghz: boolean;
  }
): { wifiDeviceCount: number; devicesByBand: Record<WifiBandKey, number> } {
  const activeHosts = hosts.filter((h) => Boolean(h.active && h.reachable));
  const bandEnriched = enrichHostsWithWifiBand(activeHosts, {
    wifiStations: sources.wifiStations,
    bssList: sources.bssList,
    aps: sources.aps,
  });

  // Deduplicate active Wi-Fi hosts by MAC
  const wifiHostByKey = new Map<string, RawLanHost>();
  for (const host of bandEnriched) {
    if (host.access_point?.connectivity_type !== 'wifi') continue;
    const mac = normalizeMac(host.l2ident?.id);
    const key = mac || host.id;
    const existing = wifiHostByKey.get(key);
    if (!existing) {
      wifiHostByKey.set(key, host);
    } else {
      const existingHasBand = Boolean(
        normalizeWifiBandKey(existing.access_point?.wifi_information?.band)
      );
      const newHasBand = Boolean(
        normalizeWifiBandKey(host.access_point?.wifi_information?.band)
      );
      if (newHasBand && !existingHasBand) {
        wifiHostByKey.set(key, host);
      }
    }
  }

  const dedupedWifiHosts = Array.from(wifiHostByKey.values());
  const lanCounts: Record<WifiBandKey, number> = { '2g4': 0, '5g': 0, '6g': 0 };
  for (const host of dedupedWifiHosts) {
    const bandKey = normalizeWifiBandKey(
      host.access_point?.wifi_information?.band
    );
    if (bandKey) {
      lanCounts[bandKey]++;
    }
  }

  // Fallback / cross-check from enabled BSS sta_count
  const apBandById = new Map<number, WifiBandKey>();
  for (const ap of sources.aps ?? []) {
    if (typeof ap?.id !== 'number') continue;
    const bandKey = normalizeWifiBandKey(
      ap.config?.band ?? ap.status?.band ?? ap.band
    );
    if (bandKey) {
      apBandById.set(ap.id, bandKey);
    }
  }

  const physWithMainBss = new Set<number>();
  for (const bss of sources.bssList ?? []) {
    if (
      bss?.config?.enabled &&
      bss.status?.is_main_bss === true &&
      typeof bss.phy_id === 'number'
    ) {
      physWithMainBss.add(bss.phy_id);
    }
  }

  const bssStaCounts: Record<WifiBandKey, number> = {
    '2g4': 0,
    '5g': 0,
    '6g': 0,
  };
  for (const bss of sources.bssList ?? []) {
    if (!bss?.config?.enabled) continue;
    if (
      bss.status?.is_main_bss === false &&
      typeof bss.phy_id === 'number' &&
      physWithMainBss.has(bss.phy_id)
    ) {
      continue;
    }

    const bandKey =
      normalizeWifiBandKey(bss.status?.band ?? bss.band) ??
      (typeof bss.phy_id === 'number' ? apBandById.get(bss.phy_id) ?? null : null);
    if (!bandKey) continue;

    const staCount = Math.max(
      bss.status?.sta_count || 0,
      bss.status?.authorized_sta_count || 0
    );
    bssStaCounts[bandKey] += staCount;
  }

  const devicesByBand: Record<WifiBandKey, number> = {
    '2g4': Math.max(lanCounts['2g4'], bssStaCounts['2g4']),
    '5g': Math.max(lanCounts['5g'], bssStaCounts['5g']),
    '6g': sources.supports6ghz ? Math.max(lanCounts['6g'], bssStaCounts['6g']) : 0,
  };

  const sumBands =
    devicesByBand['2g4'] + devicesByBand['5g'] + devicesByBand['6g'];
  const filteredLanTotal = sources.supports6ghz
    ? dedupedWifiHosts.length
    : Math.max(0, dedupedWifiHosts.length - lanCounts['6g']);
  const wifiDeviceCount = Math.max(filteredLanTotal, sumBands);

  return {
    wifiDeviceCount,
    devicesByBand,
  };
}
