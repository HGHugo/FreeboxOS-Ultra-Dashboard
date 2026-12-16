import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeMac,
  ulTwinMac,
  extractEui64Mac,
  isRepeaterHost,
  enrichHostsWithRepeaterTopology,
  type FreeboxRepeater,
  type RawLanHost,
} from '../repeaterTopology.js';

function makeHost(overrides: Partial<RawLanHost> & { id: string }): RawLanHost {
  return {
    primary_name: overrides.id,
    host_type: 'smartphone',
    vendor_name: '',
    active: true,
    reachable: true,
    ...overrides,
  };
}

describe('MAC and IPv6 EUI-64 helpers', () => {
  it('normalizes MAC addresses across separators and casing', () => {
    assert.equal(normalizeMac('20:66:cf:4a:05:93'), '2066CF4A0593');
    assert.equal(normalizeMac('20-66-CF-4A-05-93'), '2066CF4A0593');
    assert.equal(normalizeMac('invalid'), '');
    assert.equal(normalizeMac(undefined), '');
  });

  it('computes universal/local twin MAC by toggling bit 0x02', () => {
    assert.equal(ulTwinMac('2066CF4B4969'), '2266CF4B4969');
    assert.equal(ulTwinMac('2266CF4B4969'), '2066CF4B4969');
    assert.equal(ulTwinMac('bad'), null);
  });

  it('extracts EUI-64 MAC from compressed and link-local IPv6 addresses', () => {
    assert.equal(extractEui64Mac('fe80::de00:b0ff:fe52:6ef6'), 'DC00B0526EF6');
    assert.equal(extractEui64Mac('2a01:e34:eda1:eb40:de00:b0ff:fe52:6ef6'), 'DC00B0526EF6');
    assert.equal(extractEui64Mac('fe80::1'), null);
    assert.equal(extractEui64Mac('192.168.1.10'), null);
  });
});

describe('isRepeaterHost detection', () => {
  it('detects Freebox repeaters without false positives on Gateway or Switch', () => {
    const emptySet = new Set<string>();

    assert.equal(
      isRepeaterHost(
        makeHost({
          id: 'rep-1',
          primary_name: 'Repeteur Wifi Freebox',
          host_type: 'freebox_wifi',
          model: 'fbxwmr',
        }),
        emptySet,
        emptySet
      ),
      true
    );

    assert.equal(
      isRepeaterHost(
        makeHost({
          id: 'rep-2',
          primary_name: 'Salon',
          host_type: 'other',
          model: 'fbxwmr-r2',
        }),
        emptySet,
        emptySet
      ),
      true
    );

    assert.equal(
      isRepeaterHost(
        makeHost({
          id: 'rep-3',
          primary_name: 'Répéteur Chambre',
          host_type: 'other',
        }),
        emptySet,
        emptySet
      ),
      true
    );

    // Non-repeaters from user's screenshot must NOT match
    assert.equal(
      isRepeaterHost(
        makeHost({
          id: 'gw-1',
          primary_name: 'Gateway',
          host_type: 'workstation',
        }),
        emptySet,
        emptySet
      ),
      false
    );

    assert.equal(
      isRepeaterHost(
        makeHost({
          id: 'sw-1',
          primary_name: 'Switch',
          host_type: 'networking_device',
          vendor_name: 'Netgear',
        }),
        emptySet,
        emptySet
      ),
      false
    );

    // Freebox Server itself must never be marked as a repeater
    assert.equal(
      isRepeaterHost(
        makeHost({
          id: 'fbx-ultra',
          primary_name: 'Freebox Ultra',
          host_type: 'freebox_ultra',
          vendor_name: 'Freebox SAS',
        }),
        emptySet,
        emptySet
      ),
      false
    );
  });
});

describe('enrichHostsWithRepeaterTopology', () => {
  it('attaches Wi-Fi and Ethernet clients to the right repeater across multiple repeaters via /repeater/', () => {
    const repeaters: FreeboxRepeater[] = [
      {
        id: 1,
        name: 'Répéteur Salon',
        main_mac: '20:66:CF:4A:05:93',
        model: 'fbxwmr-r2',
        status: 'running',
        connection: 'connected',
        backhaul: [{ type: 'eth', mac: '20:66:CF:4A:05:93' }],
        fronthaul: [{ bssid: '22:66:CF:C9:A0:52' }, { bssid: '22:66:CF:C9:A0:56' }],
      },
      {
        id: 2,
        name: 'Répéteur Garage',
        main_mac: '20:66:CF:4B:49:69',
        model: 'fbxwmr-r2',
        status: 'running',
        connection: 'connected',
        backhaul: [{ type: 'eth', mac: '20:66:CF:4B:49:69' }],
        fronthaul: [{ bssid: '22:66:CF:96:92:D2' }, { bssid: '22:66:CF:96:92:D6' }],
      },
    ];

    const hosts: RawLanHost[] = [
      makeHost({
        id: 'ether-rep-salon',
        primary_name: 'Répéteur Salon',
        host_type: 'freebox_wifi',
        l2ident: { id: '20:66:CF:4A:05:93', type: 'mac_address' },
        access_point: { mac: '34:27:92:D9:E0:30', type: 'gateway', connectivity_type: 'ethernet' },
      }),
      makeHost({
        id: 'ether-rep-garage',
        primary_name: 'Répéteur Garage',
        host_type: 'freebox_wifi',
        l2ident: { id: '20:66:CF:4B:49:69', type: 'mac_address' },
        access_point: { mac: '34:27:92:D9:E0:30', type: 'gateway', connectivity_type: 'ethernet' },
      }),
      makeHost({
        id: 'client-wifi-salon',
        primary_name: 'iPhone JF',
        l2ident: { id: 'AA:00:00:00:00:01', type: 'mac_address' },
        access_point: {
          mac: '22:66:CF:C9:A0:52',
          type: 'repeater',
          uid: 'uid-salon',
          connectivity_type: 'wifi',
          wifi_information: { bssid: '22:66:CF:C9:A0:52', band: '5g', ssid: 'Freebox', signal: -58 },
        },
      }),
      makeHost({
        id: 'client-eth-garage',
        primary_name: 'TV Garage',
        host_type: 'television',
        l2ident: { id: 'AA:00:00:00:00:02', type: 'mac_address' },
        access_point: {
          mac: '20:66:CF:4B:49:69',
          type: 'repeater',
          uid: 'uid-garage-eth',
          connectivity_type: 'ethernet',
        },
      }),
      makeHost({
        id: 'client-wifi-garage',
        primary_name: 'Shelly Garage',
        l2ident: { id: 'AA:00:00:00:00:03', type: 'mac_address' },
        access_point: {
          mac: '22:66:CF:96:92:D6',
          type: 'repeater',
          uid: 'uid-garage-wifi',
          connectivity_type: 'wifi',
        },
      }),
      makeHost({
        id: 'client-direct-gw',
        primary_name: 'MacBook Direct',
        l2ident: { id: 'AA:00:00:00:00:04', type: 'mac_address' },
        access_point: {
          mac: '34:27:92:D9:E0:30',
          type: 'gateway',
          connectivity_type: 'wifi',
        },
      }),
    ];

    const enriched = enrichHostsWithRepeaterTopology(hosts, repeaters);
    const byId = new Map(enriched.map((h) => [h.id, h]));

    assert.equal(byId.get('ether-rep-salon')?.is_repeater, true);
    assert.equal(byId.get('ether-rep-salon')?.parent_id, undefined);
    assert.equal(byId.get('ether-rep-garage')?.is_repeater, true);
    assert.equal(byId.get('client-wifi-salon')?.parent_id, 'ether-rep-salon');
    assert.equal(byId.get('client-eth-garage')?.parent_id, 'ether-rep-garage');
    assert.equal(byId.get('client-wifi-garage')?.parent_id, 'ether-rep-garage');
    assert.equal(byId.get('client-direct-gw')?.parent_id, undefined);
  });

  it('matches clients via /repeater/{id}/host even when client access_point is missing', () => {
    const repeaters: FreeboxRepeater[] = [
      {
        id: 10,
        name: 'Repeteur Wifi Freebox',
        main_mac: 'DC:00:B0:52:6E:F6',
        connection: 'connected',
      },
    ];
    const hosts: RawLanHost[] = [
      makeHost({
        id: 'ether-rep',
        primary_name: 'Repeteur Wifi Freebox',
        host_type: 'freebox_wifi',
        l2ident: { id: 'DC:00:B0:52:6E:F6', type: 'mac_address' },
      }),
      makeHost({
        id: 'wired-behind-rep',
        primary_name: 'Console Salon',
        l2ident: { id: 'BB:11:22:33:44:55', type: 'mac_address' },
      }),
      makeHost({
        id: 'roamed-to-gw',
        primary_name: 'Phone Roamed',
        l2ident: { id: 'BB:11:22:33:44:66', type: 'mac_address' },
        access_point: { mac: '34:27:92:D9:E0:30', type: 'gateway', connectivity_type: 'wifi' },
      }),
    ];
    const repeaterHosts = new Map<number, RawLanHost[]>([
      [
        10,
        [
          makeHost({ id: 'rh-1', l2ident: { id: 'BB:11:22:33:44:55', type: 'mac_address' } }),
          makeHost({ id: 'rh-2', l2ident: { id: 'BB:11:22:33:44:66', type: 'mac_address' } }),
        ],
      ],
    ]);

    const enriched = enrichHostsWithRepeaterTopology(hosts, repeaters, repeaterHosts);
    const byId = new Map(enriched.map((h) => [h.id, h]));

    assert.equal(byId.get('wired-behind-rep')?.parent_id, 'ether-rep');
    // Explicit access_point.type === 'gateway' wins over stale /repeater/{id}/host entry
    assert.equal(byId.get('roamed-to-gw')?.parent_id, undefined);
  });

  it('uses single-repeater fallback when /repeater/ is empty and fronthaul BSSID differs from main_mac', () => {
    const hosts: RawLanHost[] = [
      makeHost({
        id: 'ether-rep-single',
        primary_name: 'Repeteur Wifi Freebox',
        host_type: 'freebox_wifi',
        model: 'fbxwmr',
        l2ident: { id: 'DC:00:B0:11:22:33', type: 'mac_address' },
        access_point: { mac: '34:27:92:D9:E0:30', type: 'gateway', connectivity_type: 'ethernet' },
      }),
      makeHost({
        id: 'camera-1',
        primary_name: 'Camera-E1-0BEB',
        l2ident: { id: 'CC:00:00:00:00:01', type: 'mac_address' },
        access_point: {
          mac: 'DE:00:B0:99:88:77',
          type: 'repeater',
          uid: 'rep-ap-1',
          connectivity_type: 'wifi',
          wifi_information: { bssid: 'DE:00:B0:99:88:77', band: '2d4g', ssid: 'Freebox', signal: -61 },
        },
      }),
    ];

    const enriched = enrichHostsWithRepeaterTopology(hosts, []);
    const byId = new Map(enriched.map((h) => [h.id, h]));

    assert.equal(byId.get('ether-rep-single')?.is_repeater, true);
    assert.equal(byId.get('camera-1')?.parent_id, 'ether-rep-single');
  });

  it('propagates access_point.uid and U/L twin without merging two distinct repeaters', () => {
    // Two distinct repeaters whose MACs happen to be U/L twins (edge case) must stay separate
    const hosts: RawLanHost[] = [
      makeHost({
        id: 'rep-a',
        primary_name: 'Répéteur A',
        host_type: 'freebox_wifi',
        l2ident: { id: '20:66:CF:4B:49:69', type: 'mac_address' },
      }),
      makeHost({
        id: 'rep-b',
        primary_name: 'Répéteur B',
        host_type: 'freebox_wifi',
        l2ident: { id: '22:66:CF:4B:49:69', type: 'mac_address' },
      }),
      makeHost({
        id: 'client-a1',
        primary_name: 'Client A1',
        l2ident: { id: 'DD:00:00:00:00:01', type: 'mac_address' },
        access_point: {
          mac: '20:66:CF:4B:49:69',
          type: 'repeater',
          uid: 'uid-rep-a',
          connectivity_type: 'wifi',
        },
      }),
      makeHost({
        id: 'client-a2',
        primary_name: 'Client A2 (via uid)',
        l2ident: { id: 'DD:00:00:00:00:02', type: 'mac_address' },
        access_point: {
          mac: 'FE:EE:DD:CC:BB:AA',
          type: 'repeater',
          uid: 'uid-rep-a',
          connectivity_type: 'wifi',
        },
      }),
      makeHost({
        id: 'client-b1',
        primary_name: 'Client B1',
        l2ident: { id: 'DD:00:00:00:00:03', type: 'mac_address' },
        access_point: {
          mac: '22:66:CF:4B:49:69',
          type: 'repeater',
          uid: 'uid-rep-b',
          connectivity_type: 'wifi',
        },
      }),
    ];

    const enriched = enrichHostsWithRepeaterTopology(hosts, []);
    const byId = new Map(enriched.map((h) => [h.id, h]));

    assert.equal(byId.get('client-a1')?.parent_id, 'rep-a');
    assert.equal(byId.get('client-a2')?.parent_id, 'rep-a');
    assert.equal(byId.get('client-b1')?.parent_id, 'rep-b');
  });

  it('supports daisy-chained repeaters and prevents cycles', () => {
    const hosts: RawLanHost[] = [
      makeHost({
        id: 'rep-root',
        primary_name: 'Répéteur Root',
        host_type: 'freebox_wifi',
        l2ident: { id: '20:66:CF:11:11:11', type: 'mac_address' },
        access_point: { mac: '34:27:92:D9:E0:30', type: 'gateway', connectivity_type: 'ethernet' },
      }),
      makeHost({
        id: 'rep-mesh',
        primary_name: 'Répéteur Mesh',
        host_type: 'freebox_wifi',
        l2ident: { id: '20:66:CF:22:22:22', type: 'mac_address' },
        access_point: { mac: '22:66:CF:11:11:11', type: 'repeater', connectivity_type: 'wifi' },
      }),
      makeHost({
        id: 'client-leaf',
        primary_name: 'Capteur Jardin',
        l2ident: { id: 'EE:00:00:00:00:01', type: 'mac_address' },
        access_point: { mac: '22:66:CF:22:22:22', type: 'repeater', connectivity_type: 'wifi' },
      }),
    ];

    const enriched = enrichHostsWithRepeaterTopology(hosts, []);
    const byId = new Map(enriched.map((h) => [h.id, h]));

    assert.equal(byId.get('rep-root')?.parent_id, undefined);
    assert.equal(byId.get('rep-mesh')?.parent_id, 'rep-root');
    assert.equal(byId.get('client-leaf')?.parent_id, 'rep-mesh');

    // Mutual cycle scenario: two repeaters pointing to each other via U/L twins
    const cyclicHosts: RawLanHost[] = [
      makeHost({
        id: 'cyc-1',
        primary_name: 'Répéteur C1',
        host_type: 'freebox_wifi',
        l2ident: { id: '20:66:CF:33:33:33', type: 'mac_address' },
        access_point: { mac: '20:66:CF:44:44:44', type: 'repeater', connectivity_type: 'wifi' },
      }),
      makeHost({
        id: 'cyc-2',
        primary_name: 'Répéteur C2',
        host_type: 'freebox_wifi',
        l2ident: { id: '20:66:CF:44:44:44', type: 'mac_address' },
        access_point: { mac: '20:66:CF:33:33:33', type: 'repeater', connectivity_type: 'wifi' },
      }),
    ];

    const enrichedCyclic = enrichHostsWithRepeaterTopology(cyclicHosts, []);
    const cycMap = new Map(enrichedCyclic.map((h) => [h.id, h]));
    // At least one cycle link must be broken so no infinite loop exists
    const p1 = cycMap.get('cyc-1')?.parent_id;
    const p2 = cycMap.get('cyc-2')?.parent_id;
    assert.ok(!(p1 === 'cyc-2' && p2 === 'cyc-1'));
  });

  it('synthesizes a connected /repeater/ entry missing from LAN hosts', () => {
    const repeaters: FreeboxRepeater[] = [
      {
        id: 7,
        name: 'Répéteur Grenier',
        main_mac: '20:66:CF:77:77:77',
        connection: 'connected',
        status: 'running',
        fronthaul: [{ bssid: '22:66:CF:88:88:88' }],
      },
    ];
    const hosts: RawLanHost[] = [
      makeHost({
        id: 'client-grenier',
        primary_name: 'PC Grenier',
        l2ident: { id: 'FF:00:00:00:00:01', type: 'mac_address' },
        access_point: { mac: '22:66:CF:88:88:88', type: 'repeater', connectivity_type: 'wifi' },
      }),
    ];

    const enriched = enrichHostsWithRepeaterTopology(hosts, repeaters);
    const rep = enriched.find((h) => h.is_repeater);
    const client = enriched.find((h) => h.id === 'client-grenier');

    assert.ok(rep);
    assert.equal(rep.id, 'repeater-7');
    assert.equal(client?.parent_id, 'repeater-7');
  });

  it('filters Freebox gateway self-entries and collapses unnamed Freebox SAS repeater interface aliases while keeping distinct Freebox Players', () => {
    const repeaters: FreeboxRepeater[] = [
      {
        id: 1,
        name: 'Repeteur Wifi Freebox',
        main_mac: '20:66:CF:4A:05:93',
        connection: 'ethernet',
        status: 'running',
        backhaul: [{ type: 'ethernet', mac: '20:66:CF:4A:05:93' }],
        fronthaul: [{ bssid: '20:66:CF:4A:05:94', band: '5g' }],
      },
    ];

    const hosts: RawLanHost[] = [
      // 1. Freebox gateway host_type itself -> must be filtered
      makeHost({
        id: 'gw-host-type',
        primary_name: '',
        vendor_name: 'Freebox SAS',
        host_type: 'freebox_ultra',
        l2ident: { id: '34:27:92:D9:E0:30', type: 'mac_address' },
      }),
      // 2. Unnamed Freebox SAS gateway AP interface (no IPv4, shares gateway 5-byte prefix) -> must be filtered
      makeHost({
        id: 'gw-ap-alias',
        primary_name: '',
        vendor_name: 'Freebox SAS',
        host_type: 'other',
        l2ident: { id: '34:27:92:D9:E0:35', type: 'mac_address' },
      }),
      // 3. Gateway IP match -> must be filtered
      makeHost({
        id: 'gw-ip-entry',
        primary_name: '',
        vendor_name: 'Freebox SAS',
        host_type: 'other',
        l2ident: { id: '36:27:92:D9:E0:30', type: 'mac_address' },
        l3connectivities: [{ af: 'ipv4', active: true, addr: '192.168.1.254' }],
      }),
      // 4. Primary canonical repeater
      makeHost({
        id: 'ether-repeater',
        primary_name: 'Repeteur Wifi Freebox',
        host_type: 'freebox_wifi',
        vendor_name: 'Freebox SAS',
        l2ident: { id: '20:66:CF:4A:05:93', type: 'mac_address' },
        l3connectivities: [{ af: 'ipv4', active: true, addr: '192.168.1.5' }],
        access_point: { mac: '34:27:92:D9:E0:30', type: 'gateway', connectivity_type: 'ethernet' },
      }),
      // 5. Unnamed Freebox SAS secondary repeater radio alias (same prefix, no IPv4) -> must collapse into ether-repeater!
      makeHost({
        id: 'rep-radio-alias',
        primary_name: '',
        vendor_name: 'Freebox SAS',
        host_type: 'networking_device',
        l2ident: { id: '20:66:CF:4A:05:96', type: 'mac_address' },
      }),
      // 6. Client connected to that repeater radio alias MAC -> must still attach to ether-repeater!
      makeHost({
        id: 'client-via-alias',
        primary_name: 'Camera Salon',
        host_type: 'ip_camera',
        l2ident: { id: 'AA:11:22:33:44:55', type: 'mac_address' },
        access_point: {
          mac: '20:66:CF:4A:05:96',
          type: 'repeater',
          connectivity_type: 'wifi',
          wifi_information: { bssid: '20:66:CF:4A:05:96', band: '2d4g' },
        },
      }),
      // 7. Genuine distinct Freebox Player with its own IPv4 -> must be preserved!
      makeHost({
        id: 'player-1',
        primary_name: '',
        vendor_name: 'Freebox SAS',
        host_type: 'freebox_player',
        l2ident: { id: '68:A3:78:11:22:33', type: 'mac_address' },
        l3connectivities: [{ af: 'ipv4', active: true, addr: '192.168.1.40' }],
        access_point: { mac: '34:27:92:D9:E0:30', type: 'gateway', connectivity_type: 'ethernet' },
      }),
    ];

    const enriched = enrichHostsWithRepeaterTopology(
      hosts,
      repeaters,
      new Map(),
      { mac: '34:27:92:D9:E0:30', ip: '192.168.1.254' }
    );
    const ids = new Set(enriched.map((h) => h.id));

    assert.equal(ids.has('gw-host-type'), false);
    assert.equal(ids.has('gw-ap-alias'), false);
    assert.equal(ids.has('gw-ip-entry'), false);
    assert.equal(ids.has('rep-radio-alias'), false);
    assert.equal(ids.has('ether-repeater'), true);
    assert.equal(ids.has('client-via-alias'), true);
    assert.equal(ids.has('player-1'), true);

    const byId = new Map(enriched.map((h) => [h.id, h]));
    assert.equal(byId.get('ether-repeater')?.is_repeater, true);
    assert.equal(byId.get('client-via-alias')?.parent_id, 'ether-repeater');
    assert.equal(byId.get('player-1')?.is_repeater, undefined);
  });
});
