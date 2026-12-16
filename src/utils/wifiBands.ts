import type { Device, WifiNetwork } from '../types';

export type WifiBandLabel = '2.4GHz' | '5GHz' | '6GHz';
export type WifiDevicesByBandMap = Record<WifiBandLabel, number>;

export interface WifiBandGroup {
  key: WifiBandLabel | 'unknown';
  label: string;
  count: number;
  devices: Device[];
  color: string;
}

export interface WifiBandPieSlice {
  name: string;
  value: number;
  color: string;
}

export interface WifiBandSummary {
  bands: WifiBandGroup[];
  pieData: WifiBandPieSlice[];
  totalWifiDevices: number;
  counts: WifiDevicesByBandMap;
}

export function normalizeWifiBandLabel(band?: string | null): WifiBandLabel | null {
  if (!band || typeof band !== 'string') return null;
  const lower = band.trim().toLowerCase();
  if (!lower || lower.includes('60g')) return null;
  if (lower.includes('6g') || lower.includes('6.0')) return '6GHz';
  if (lower.includes('5g') || lower.includes('5.0')) return '5GHz';
  if (
    lower.includes('2d4') ||
    lower.includes('2g4') ||
    lower.includes('2.4') ||
    lower === '2g'
  ) {
    return '2.4GHz';
  }
  return null;
}

export function buildWifiBandSummary(params: {
  devices: Device[];
  networks: WifiNetwork[];
  devicesByBand?: Partial<WifiDevicesByBandMap>;
  supports6ghz?: boolean;
}): WifiBandSummary {
  const { devices, networks, devicesByBand, supports6ghz } = params;

  const activeWifiDevices = devices.filter(
    (d) => d.active && d.connection === 'wifi'
  );

  const grouped: Record<WifiBandLabel | 'unknown', Device[]> = {
    '2.4GHz': [],
    '5GHz': [],
    '6GHz': [],
    unknown: [],
  };

  for (const device of activeWifiDevices) {
    const bandLabel = normalizeWifiBandLabel(device.accessPoint?.band);
    if (bandLabel) {
      grouped[bandLabel].push(device);
    } else {
      grouped.unknown.push(device);
    }
  }

  for (const bucket of Object.values(grouped)) {
    bucket.sort((a, b) =>
      a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' })
    );
  }

  const counts: WifiDevicesByBandMap = {
    '2.4GHz': 0,
    '5GHz': 0,
    '6GHz': 0,
  };

  const knownBands: WifiBandLabel[] = ['2.4GHz', '5GHz', '6GHz'];
  for (const band of knownBands) {
    const networkMax = Math.max(
      0,
      ...networks
        .filter((n) => n.band === band)
        .map((n) => n.connectedDevices || 0)
    );
    counts[band] = Math.max(
      grouped[band].length,
      devicesByBand?.[band] || 0,
      networkMax
    );
  }

  const show6ghz = Boolean(
    supports6ghz ||
      counts['6GHz'] > 0 ||
      networks.some((n) => n.band === '6GHz')
  );

  const bands: WifiBandGroup[] = [
    {
      key: '2.4GHz',
      label: '2.4 GHz',
      count: counts['2.4GHz'],
      devices: grouped['2.4GHz'],
      color: '#10b981',
    },
    {
      key: '5GHz',
      label: '5 GHz',
      count: counts['5GHz'],
      devices: grouped['5GHz'],
      color: '#8b5cf6',
    },
  ];

  if (show6ghz) {
    bands.push({
      key: '6GHz',
      label: '6 GHz',
      count: counts['6GHz'],
      devices: grouped['6GHz'],
      color: '#06b6d4',
    });
  }

  if (grouped.unknown.length > 0) {
    bands.push({
      key: 'unknown',
      label: 'Autre bande',
      count: grouped.unknown.length,
      devices: grouped.unknown,
      color: '#6b7280',
    });
  }

  const pieData: WifiBandPieSlice[] = bands
    .filter((b) => b.count > 0)
    .map((b) => ({
      name: b.label,
      value: b.count,
      color: b.color,
    }));

  const bandSum =
    counts['2.4GHz'] +
    counts['5GHz'] +
    (show6ghz ? counts['6GHz'] : 0) +
    grouped.unknown.length;
  const totalWifiDevices = Math.max(activeWifiDevices.length, bandSum);

  return {
    bands,
    pieData,
    totalWifiDevices,
    counts,
  };
}
