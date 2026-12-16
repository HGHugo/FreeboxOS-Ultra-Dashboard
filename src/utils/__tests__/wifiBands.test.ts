import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeWifiBandLabel,
  buildWifiBandSummary,
} from '../wifiBands.js';
import type { Device, WifiNetwork } from '../../types/index.js';

function makeDevice(overrides: Partial<Device> & { id: string }): Device {
  return {
    name: overrides.id,
    type: 'other',
    connection: 'wifi',
    speedDown: 0,
    speedUp: 0,
    active: true,
    ...overrides,
  };
}

describe('normalizeWifiBandLabel', () => {
  it('normalizes Freebox Wi-Fi band values across API versions', () => {
    assert.equal(normalizeWifiBandLabel('2d4g'), '2.4GHz');
    assert.equal(normalizeWifiBandLabel('2g4'), '2.4GHz');
    assert.equal(normalizeWifiBandLabel('2.4GHz'), '2.4GHz');
    assert.equal(normalizeWifiBandLabel('5g'), '5GHz');
    assert.equal(normalizeWifiBandLabel('5GHz'), '5GHz');
    assert.equal(normalizeWifiBandLabel('6g'), '6GHz');
    assert.equal(normalizeWifiBandLabel('6GHz'), '6GHz');
    assert.equal(normalizeWifiBandLabel('60g'), null);
    assert.equal(normalizeWifiBandLabel(undefined), null);
  });
});

describe('buildWifiBandSummary', () => {
  it('groups active Wi-Fi devices per band and excludes Ethernet and offline devices', () => {
    const devices: Device[] = [
      makeDevice({
        id: 'cam',
        name: 'Caméra',
        accessPoint: { band: '2d4g', signal: -62 },
      }),
      makeDevice({
        id: 'phone',
        name: 'iPhone',
        accessPoint: { band: '5g', signal: -50 },
      }),
      makeDevice({
        id: 'laptop',
        name: 'MacBook',
        accessPoint: { band: '6g', signal: -48 },
      }),
      makeDevice({
        id: 'offline-wifi',
        name: 'Old Tablet',
        active: false,
        accessPoint: { band: '5g' },
      }),
      makeDevice({
        id: 'nas',
        name: 'NAS',
        connection: 'ethernet',
      }),
    ];

    const summary = buildWifiBandSummary({
      devices,
      networks: [],
      supports6ghz: true,
    });

    assert.equal(summary.counts['2.4GHz'], 1);
    assert.equal(summary.counts['5GHz'], 1);
    assert.equal(summary.counts['6GHz'], 1);
    assert.equal(summary.totalWifiDevices, 3);
    assert.deepEqual(
      summary.bands.map((b) => [b.key, b.devices.map((d) => d.id)]),
      [
        ['2.4GHz', ['cam']],
        ['5GHz', ['phone']],
        ['6GHz', ['laptop']],
      ]
    );
    assert.deepEqual(
      summary.pieData.map((s) => [s.name, s.value]),
      [
        ['2.4 GHz', 1],
        ['5 GHz', 1],
        ['6 GHz', 1],
      ]
    );
  });

  it('does not double-count Freebox Ultra dual 5GHz radios and falls back cleanly when devices lack band', () => {
    const networks: WifiNetwork[] = [
      {
        id: 'bss-5a',
        ssid: 'Freebox',
        band: '5GHz',
        channelWidth: 80,
        channel: 36,
        active: true,
        connectedDevices: 5,
        load: 40,
      },
      {
        id: 'bss-5b',
        ssid: 'Freebox',
        band: '5GHz',
        channelWidth: 160,
        channel: 100,
        active: true,
        connectedDevices: 5,
        load: 40,
      },
      {
        id: 'bss-2',
        ssid: 'Freebox',
        band: '2.4GHz',
        channelWidth: 20,
        channel: 1,
        active: true,
        connectedDevices: 2,
        load: 16,
      },
    ];

    const summary = buildWifiBandSummary({
      devices: [],
      networks,
      devicesByBand: { '2.4GHz': 2, '5GHz': 5, '6GHz': 0 },
      supports6ghz: true,
    });

    assert.equal(summary.counts['5GHz'], 5);
    assert.equal(summary.counts['2.4GHz'], 2);
    assert.equal(summary.counts['6GHz'], 0);
    assert.equal(summary.totalWifiDevices, 7);
    // Zero-count 6 GHz must be excluded from pieData
    assert.deepEqual(
      summary.pieData.map((s) => [s.name, s.value]),
      [
        ['2.4 GHz', 2],
        ['5 GHz', 5],
      ]
    );
  });

  it('reveals 6GHz automatically when 6GHz devices exist and includes unknown bucket only when needed', () => {
    const devices: Device[] = [
      makeDevice({
        id: 'wifi6e',
        name: 'Pixel',
        accessPoint: { band: '6g' },
      }),
      makeDevice({
        id: 'mystery',
        name: 'IoT Plug',
        accessPoint: {},
      }),
    ];

    const summary = buildWifiBandSummary({
      devices,
      networks: [],
      supports6ghz: false,
    });

    assert.equal(summary.bands.some((b) => b.key === '6GHz'), true);
    const unknownGroup = summary.bands.find((b) => b.key === 'unknown');
    assert.ok(unknownGroup);
    assert.equal(unknownGroup.count, 1);
    assert.equal(summary.totalWifiDevices, 2);
  });
});
