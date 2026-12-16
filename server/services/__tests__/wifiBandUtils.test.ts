import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeWifiBandKey,
  enrichHostsWithWifiBand,
  countWifiDevicesByBand,
  type WifiApLike,
  type WifiBssLike,
  type WifiStationWithBandLike,
} from '../wifiBandUtils.js';
import { enrichHostsWithRepeaterTopology, type FreeboxRepeater, type RawLanHost } from '../repeaterTopology.js';

function makeHost(
  overrides: Partial<RawLanHost> & { id: string; mac?: string }
): RawLanHost {
  const mac = overrides.mac ?? 'AA:BB:CC:DD:EE:01';
  const { mac: _ignored, ...rest } = overrides;
  return {
    primary_name: overrides.id,
    host_type: 'smartphone',
    vendor_name: '',
    active: true,
    reachable: true,
    l2ident: { id: mac, type: 'mac_address' },
    ...rest,
  };
}

describe('normalizeWifiBandKey', () => {
  it('normalizes Freebox 2.4GHz, 5GHz, and 6GHz band strings and ignores 60GHz/empty', () => {
    assert.equal(normalizeWifiBandKey('2d4g'), '2g4');
    assert.equal(normalizeWifiBandKey('2g4'), '2g4');
    assert.equal(normalizeWifiBandKey('2.4g'), '2g4');
    assert.equal(normalizeWifiBandKey('2g'), '2g4');
    assert.equal(normalizeWifiBandKey('5g'), '5g');
    assert.equal(normalizeWifiBandKey('5g_low'), '5g');
    assert.equal(normalizeWifiBandKey('5.0G'), '5g');
    assert.equal(normalizeWifiBandKey('6g'), '6g');
    assert.equal(normalizeWifiBandKey('6GHz'), '6g');
    assert.equal(normalizeWifiBandKey('60g'), null);
    assert.equal(normalizeWifiBandKey(undefined), null);
    assert.equal(normalizeWifiBandKey(''), null);
  });
});

describe('enrichHostsWithWifiBand', () => {
  it('resolves missing band from AP stations, repeater hosts, and repeater fronthauls, preferring highest band for MLO', () => {
    const hosts: RawLanHost[] = [
      // Missing band on LAN host, present via Wi-Fi station (2 stations for MLO)
      makeHost({
        id: 'wifi-mlo-phone',
        mac: '11:22:33:44:55:01',
        access_point: {
          connectivity_type: 'wifi',
          wifi_information: { ssid: 'Freebox-Home' },
        },
      }),
      // Missing band on LAN host, present on repeater host table
      makeHost({
        id: 'wifi-rep-client',
        mac: '11:22:33:44:55:02',
        access_point: {
          connectivity_type: 'wifi',
          type: 'repeater',
        },
      }),
      // Missing band on LAN host, resolved via repeater fronthaul BSSID
      makeHost({
        id: 'wifi-bssid-client',
        mac: '11:22:33:44:55:03',
        access_point: {
          connectivity_type: 'wifi',
          wifi_information: { bssid: 'DE:AD:BE:EF:00:05' },
        },
      }),
      // Ethernet host should stay untouched even without band
      makeHost({
        id: 'ether-nas',
        mac: '11:22:33:44:55:04',
        access_point: { connectivity_type: 'ethernet' },
      }),
      // Existing valid band should remain unchanged
      makeHost({
        id: 'wifi-existing',
        mac: '11:22:33:44:55:05',
        access_point: {
          connectivity_type: 'wifi',
          wifi_information: { band: '2d4g', signal: -55 },
        },
      }),
    ];

    const wifiStations: WifiStationWithBandLike[] = [
      { mac: '11:22:33:44:55:01', apBand: '5g', signal: -60 },
      { mac: '11:22:33:44:55:01', apBand: '6g', signal: -64, bssid: 'AA:AA:AA:AA:AA:06' },
    ];

    const repeaterHosts: RawLanHost[] = [
      makeHost({
        id: 'rep-c1',
        mac: '11:22:33:44:55:02',
        access_point: {
          connectivity_type: 'wifi',
          wifi_information: { band: '2d4g' },
        },
      }),
    ];

    const repeaters: FreeboxRepeater[] = [
      {
        id: 1,
        fronthaul: [{ bssid: 'DE:AD:BE:EF:00:05', band: '5g' }],
      },
    ];

    const enriched = enrichHostsWithWifiBand(hosts, {
      wifiStations,
      repeaterHosts,
      repeaters,
    });
    const byId = new Map(enriched.map((h) => [h.id, h]));

    assert.equal(byId.get('wifi-mlo-phone')?.access_point?.wifi_information?.band, '6g');
    assert.equal(byId.get('wifi-mlo-phone')?.access_point?.wifi_information?.signal, -64);
    assert.equal(byId.get('wifi-rep-client')?.access_point?.wifi_information?.band, '2d4g');
    assert.equal(byId.get('wifi-bssid-client')?.access_point?.wifi_information?.band, '5g');
    assert.equal(byId.get('ether-nas')?.access_point?.wifi_information, undefined);
    assert.equal(byId.get('wifi-existing')?.access_point?.wifi_information?.band, '2d4g');
  });
});

describe('countWifiDevicesByBand', () => {
  it('combines LAN host resolution, station bands, and BSS sta_count fallback while guarding is_main_bss and 6GHz support', () => {
    const aps: WifiApLike[] = [
      { id: 0, config: { band: '2d4g' } },
      { id: 1, config: { band: '5g' } },
      { id: 2, config: { band: '5g' } },
      { id: 3, config: { band: '6g' } },
    ];

    // phy_id 0 exposes ONLY is_main_bss: false -> MUST still be kept!
    // phy_id 1 exposes both main (true) and guest (false) -> skip false on phy_id 1!
    const bssList: WifiBssLike[] = [
      {
        id: '00:00:00:00:00:01',
        phy_id: 0,
        config: { enabled: true, ssid: 'Home' },
        status: { band: '2G4', sta_count: 3, is_main_bss: false },
      },
      {
        id: '00:00:00:00:00:02',
        phy_id: 1,
        config: { enabled: true, ssid: 'Home' },
        status: { band: '5G', sta_count: 2, is_main_bss: true },
      },
      {
        id: '00:00:00:00:00:03',
        phy_id: 1,
        config: { enabled: true, ssid: 'Guest' },
        status: { band: '5G', sta_count: 99, is_main_bss: false },
      },
      {
        id: '00:00:00:00:00:04',
        phy_id: 2,
        config: { enabled: true, ssid: 'Home' },
        status: { band: '5G', sta_count: 1, is_main_bss: true },
      },
      {
        id: '00:00:00:00:00:05',
        phy_id: 3,
        config: { enabled: true, ssid: 'Home' },
        status: { band: '6G', sta_count: 2, is_main_bss: true },
      },
    ];

    const hosts: RawLanHost[] = [
      // 2.4GHz camera (duplicated in LAN hosts, deduplicated by MAC)
      makeHost({
        id: 'cam-1-pub',
        mac: 'AA:AA:AA:AA:00:01',
        access_point: { connectivity_type: 'wifi', wifi_information: { band: '2d4g' } },
      }),
      makeHost({
        id: 'cam-1-dup',
        mac: 'AA:AA:AA:AA:00:01',
        access_point: { connectivity_type: 'wifi' },
      }),
      // Offline device shouldn't be counted
      makeHost({
        id: 'offline-dev',
        mac: 'AA:AA:AA:AA:00:99',
        active: false,
        reachable: false,
        access_point: { connectivity_type: 'wifi', wifi_information: { band: '5g' } },
      }),
      // 6GHz phone with missing band resolved via stations
      makeHost({
        id: 'phone-6g',
        mac: 'AA:AA:AA:AA:00:06',
        access_point: { connectivity_type: 'wifi' },
      }),
    ];

    const wifiStations: WifiStationWithBandLike[] = [
      { mac: 'AA:AA:AA:AA:00:06', apBand: '6g' },
    ];

    const ultra = countWifiDevicesByBand(hosts, {
      wifiStations,
      bssList,
      aps,
      supports6ghz: true,
    });
    assert.deepEqual(ultra.devicesByBand, { '2g4': 3, '5g': 3, '6g': 2 });
    assert.equal(ultra.wifiDeviceCount, 8);

    const non6ghz = countWifiDevicesByBand(hosts, {
      wifiStations,
      bssList,
      aps,
      supports6ghz: false,
    });
    assert.deepEqual(non6ghz.devicesByBand, { '2g4': 3, '5g': 3, '6g': 0 });
    assert.equal(non6ghz.wifiDeviceCount, 6);
  });
});

describe('Repeater uplink', () => {
  const main_mac = 'AA:BB:CC:DD:EE:01';
  const mac = 'AA:BB:CC:DD:EE:02';
  const host = makeHost({ id: 'rep', access_point: { connectivity_type: 'ethernet' } });
  const rep = { id: 0, main_mac, connection: 'connected' };

  it('uses the Wi-Fi radio MAC even if LAN reports Ethernet', () => {
    const repeaters = [{ ...rep, backhaul: [{ type: 'eth', mac: main_mac }, { type: 'wifi', mac }] }];
    const [result] = enrichHostsWithWifiBand(enrichHostsWithRepeaterTopology([host], repeaters), {
      repeaters, wifiStations: [{ mac, signal: -57, apBand: '5g' }],
    });
    assert.equal(result.repeater_id, 0);
    assert.equal(result.access_point?.connectivity_type, 'wifi');
    assert.equal(result.access_point?.wifi_information?.signal, -57);
    assert.equal(result.access_point?.wifi_information?.band, '5g');
  });

  it('preserves a wired uplink when the radio is inactive', () => {
    const repeaters = [{ ...rep, backhaul: [{ type: 'eth' }, { type: 'wifi', active: false, signal: -55 }] }];
    const [result] = enrichHostsWithWifiBand(enrichHostsWithRepeaterTopology([host], repeaters), { repeaters });
    assert.equal(result.access_point?.connectivity_type, 'ethernet');
    assert.equal(result.access_point?.wifi_information, undefined);
  });

  it('handles a synthetic repeater with no LAN record or station band', () => {
    const repeaters = [{ ...rep, backhaul: [{ type: 'wifi', rssi: -63 }] }];
    const [result] = enrichHostsWithWifiBand(enrichHostsWithRepeaterTopology<RawLanHost>([], repeaters), { repeaters });
    assert.equal(result.repeater_id, 0);
    assert.equal(result.access_point?.wifi_information?.signal, -63);
  });

  it('does not infer a cable or invent a signal for missing data', () => {
    const [result] = enrichHostsWithWifiBand(enrichHostsWithRepeaterTopology<RawLanHost>([], [rep]), { repeaters: [rep] });
    assert.equal(result.access_point, undefined);
  });
});
