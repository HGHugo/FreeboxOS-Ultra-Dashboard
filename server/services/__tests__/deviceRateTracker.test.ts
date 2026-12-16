import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DeviceRateTracker,
  matchSwitchPortsToHosts,
  type SwitchPortStatsLike,
  type SwitchPortStatusLike,
  type WifiStationRateLike,
} from '../deviceRateTracker.js';
import type { RawLanHost } from '../repeaterTopology.js';

function makeHost(
  overrides: Partial<RawLanHost> & { id: string; mac?: string }
): RawLanHost {
  const mac = overrides.mac ?? 'AA:BB:CC:DD:EE:01';
  const { mac: _ignored, ...rest } = overrides;
  return {
    primary_name: overrides.id,
    host_type: 'workstation',
    vendor_name: '',
    active: true,
    reachable: true,
    l2ident: { id: mac, type: 'mac_address' },
    ...rest,
  };
}

describe('DeviceRateTracker & switch-port rate attribution', () => {
  it('maps Freebox tx_rate to client rate_down (download) and rx_rate to client rate_up (upload)', () => {
    const tracker = new DeviceRateTracker();
    const host = makeHost({
      id: 'ether-pc',
      access_point: {
        connectivity_type: 'wifi',
        tx_rate: 45_000, // Freebox -> client = Download
        rx_rate: 12_500, // client -> Freebox = Upload
      },
    });

    const [enriched] = tracker.enrichHosts([host], {}, 10_000);
    assert.equal(enriched.rate_down, 45_000);
    assert.equal(enriched.rate_up, 12_500);
  });

  it('prefers Wi-Fi station stats over zero access_point rates and sums MLO stations sharing the same MAC', () => {
    const tracker = new DeviceRateTracker();
    const host = makeHost({
      id: 'wifi-phone',
      mac: '11:22:33:44:55:66',
      access_point: {
        connectivity_type: 'wifi',
        tx_rate: 0,
        rx_rate: 0,
      },
    });

    const wifiStations: WifiStationRateLike[] = [
      {
        mac: '11:22:33:44:55:66',
        tx_rate: 120_000,
        rx_rate: 20_000,
        tx_bytes: 1_000_000,
        rx_bytes: 200_000,
      },
      {
        mac: '11:22:33:44:55:66', // second MLO link
        tx_rate: 80_000,
        rx_rate: 5_000,
        tx_bytes: 500_000,
        rx_bytes: 100_000,
      },
    ];

    const [enriched] = tracker.enrichHosts([host], { wifiStations }, 10_000);
    assert.equal(enriched.rate_down, 200_000);
    assert.equal(enriched.rate_up, 25_000);
  });

  it('matches unambiguous single-host and repeater-uplink switch ports and ignores shared or down ports', () => {
    const nas = makeHost({ id: 'ether-nas', mac: 'AA:00:00:00:00:01' });
    const repeater = makeHost({
      id: 'ether-repeater',
      mac: 'AA:00:00:00:00:02',
      is_repeater: true,
    });
    const repClient = makeHost({
      id: 'wifi-rep-client',
      mac: 'AA:00:00:00:00:03',
      parent_id: 'ether-repeater',
    });
    const switchHostA = makeHost({ id: 'ether-a', mac: 'AA:00:00:00:00:04' });
    const switchHostB = makeHost({ id: 'ether-b', mac: 'AA:00:00:00:00:05' });
    const downHost = makeHost({ id: 'ether-down', mac: 'AA:00:00:00:00:06' });

    const hosts = [nas, repeater, repClient, switchHostA, switchHostB, downHost];

    const switchPorts: SwitchPortStatusLike[] = [
      { id: 1, link: 'up', mac_list: [{ mac: 'aa:00:00:00:00:01' }] },
      {
        id: 2,
        link: 'up',
        mac_list: [{ mac: 'AA:00:00:00:00:02' }, { mac: 'AA:00:00:00:00:03' }],
      },
      {
        id: 3,
        link: 'up',
        mac_list: [{ mac: 'AA:00:00:00:00:04' }, { mac: 'AA:00:00:00:00:05' }],
      },
      { id: 4, link: 'down', mac_list: [{ mac: 'AA:00:00:00:00:06' }] },
    ];

    const matched = matchSwitchPortsToHosts(hosts, switchPorts);
    assert.equal(matched.get(1), 'ether-nas');
    assert.equal(matched.get(2), 'ether-repeater');
    assert.equal(matched.has(3), false);
    assert.equal(matched.has(4), false);

    const switchPortStatsById = new Map<number, SwitchPortStatsLike>([
      [1, { tx_bytes_rate: 512_000, rx_bytes_rate: 64_000 }],
      [2, { tx_bytes_rate: 250_000, rx_bytes_rate: 50_000 }],
      [3, { tx_bytes_rate: 999_999, rx_bytes_rate: 999_999 }],
      [4, { tx_bytes_rate: 100_000, rx_bytes_rate: 100_000 }],
    ]);

    const tracker = new DeviceRateTracker();
    const enriched = tracker.enrichHosts(
      hosts,
      { switchPorts, switchPortStatsById },
      10_000
    );
    const byId = new Map(enriched.map((h) => [h.id, h]));

    assert.equal(byId.get('ether-nas')?.rate_down, 512_000);
    assert.equal(byId.get('ether-nas')?.rate_up, 64_000);
    assert.equal(byId.get('ether-repeater')?.rate_down, 250_000);
    assert.equal(byId.get('ether-repeater')?.rate_up, 50_000);
    assert.equal(byId.get('ether-a')?.rate_down, 0);
    assert.equal(byId.get('ether-b')?.rate_down, 0);
    assert.equal(byId.get('ether-down')?.rate_down, 0);
  });

  it('computes accurate low-speed byte-counter delta rates when native tx_rate/rx_rate are 0 or omitted', () => {
    const tracker = new DeviceRateTracker();
    const makePollHost = (txBytes: number, rxBytes: number) =>
      makeHost({
        id: 'camera-1',
        mac: 'CC:CC:CC:CC:CC:01',
        access_point: {
          connectivity_type: 'wifi',
          tx_rate: 0,
          rx_rate: 0,
          tx_bytes: txBytes,
          rx_bytes: rxBytes,
        },
      });

    // Initial poll establishes baseline (0 rate)
    const [poll1] = tracker.enrichHosts([makePollHost(100_000, 500_000)], {}, 10_000);
    assert.equal(poll1.rate_down, 0);
    assert.equal(poll1.rate_up, 0);

    // 3 seconds later: +4,500 tx_bytes (1,500 B/s = 12 kb/s), +9,000 rx_bytes (3,000 B/s = 24 kb/s)
    const [poll2] = tracker.enrichHosts([makePollHost(104_500, 509_000)], {}, 13_000);
    assert.equal(poll2.rate_down, 1_500);
    assert.equal(poll2.rate_up, 3_000);
  });

  it('drops cleanly to 0 when byte counters stop changing', () => {
    const tracker = new DeviceRateTracker();
    const makePollHost = (txBytes: number, rxBytes: number) =>
      makeHost({
        id: 'laptop-1',
        mac: 'DD:DD:DD:DD:DD:01',
        access_point: {
          connectivity_type: 'wifi',
          tx_bytes: txBytes,
          rx_bytes: rxBytes,
        },
      });

    tracker.enrichHosts([makePollHost(10_000, 10_000)], {}, 10_000);
    const [activePoll] = tracker.enrichHosts([makePollHost(40_000, 25_000)], {}, 13_000);
    assert.equal(activePoll.rate_down, 10_000);
    assert.equal(activePoll.rate_up, 5_000);

    const [idlePoll] = tracker.enrichHosts([makePollHost(40_000, 25_000)], {}, 16_000);
    assert.equal(idlePoll.rate_down, 0);
    assert.equal(idlePoll.rate_up, 0);
  });

  it('handles counter reset without producing negative rates or spikes and resumes on next poll', () => {
    const tracker = new DeviceRateTracker();
    const makePollHost = (txBytes: number, rxBytes: number) =>
      makeHost({
        id: 'reset-host',
        mac: 'EE:EE:EE:EE:EE:01',
        access_point: {
          connectivity_type: 'ethernet',
          tx_bytes: txBytes,
          rx_bytes: rxBytes,
        },
      });

    tracker.enrichHosts([makePollHost(1_000_000, 500_000)], {}, 10_000);

    // Counter resets to lower value
    const [resetPoll] = tracker.enrichHosts([makePollHost(2_000, 1_000)], {}, 13_000);
    assert.equal(resetPoll.rate_down, 0);
    assert.equal(resetPoll.rate_up, 0);

    // Subsequent poll tracks delta from the post-reset baseline
    const [nextPoll] = tracker.enrichHosts([makePollHost(14_000, 7_000)], {}, 16_000);
    assert.equal(nextPoll.rate_down, 4_000);
    assert.equal(nextPoll.rate_up, 2_000);
  });

  it('reuses cached delta rates on rapid duplicate polls (< 500ms) without overwriting baseline', () => {
    const tracker = new DeviceRateTracker();
    const makePollHost = (txBytes: number, rxBytes: number) =>
      makeHost({
        id: 'rapid-host',
        mac: 'FF:FF:FF:FF:FF:01',
        access_point: {
          connectivity_type: 'wifi',
          tx_bytes: txBytes,
          rx_bytes: rxBytes,
        },
      });

    tracker.enrichHosts([makePollHost(0, 0)], {}, 10_000);
    const [poll2] = tracker.enrichHosts([makePollHost(30_000, 15_000)], {}, 13_000);
    assert.equal(poll2.rate_down, 10_000);
    assert.equal(poll2.rate_up, 5_000);

    // Duplicate poll 200ms later: returns cached rate and keeps t=13_000 baseline intact
    const [rapidPoll] = tracker.enrichHosts([makePollHost(32_000, 16_000)], {}, 13_200);
    assert.equal(rapidPoll.rate_down, 10_000);
    assert.equal(rapidPoll.rate_up, 5_000);

    // Next normal poll at t=16_000 calculates delta from t=13_000 (3s window)
    const [poll3] = tracker.enrichHosts([makePollHost(60_000, 30_000)], {}, 16_000);
    assert.equal(poll3.rate_down, 10_000);
    assert.equal(poll3.rate_up, 5_000);
  });

  it('returns zero and clears baseline when a host becomes inactive or unreachable', () => {
    const tracker = new DeviceRateTracker();
    const makePollHost = (
      txBytes: number,
      rxBytes: number,
      active = true,
      reachable = true
    ) =>
      makeHost({
        id: 'sleepy-phone',
        mac: '12:34:56:78:9A:BC',
        active,
        reachable,
        access_point: {
          connectivity_type: 'wifi',
          tx_rate: active ? 0 : 99_999,
          rx_rate: active ? 0 : 99_999,
          tx_bytes: txBytes,
          rx_bytes: rxBytes,
        },
      });

    tracker.enrichHosts([makePollHost(10_000, 10_000)], {}, 10_000);
    const [active] = tracker.enrichHosts([makePollHost(40_000, 20_000)], {}, 13_000);
    assert.equal(active.rate_down, 10_000);

    const [inactive] = tracker.enrichHosts([makePollHost(40_000, 20_000, false, false)], {}, 16_000);
    assert.equal(inactive.rate_down, 0);
    assert.equal(inactive.rate_up, 0);

    // Waking back up starts fresh with baseline (0 on first wake poll, then delta on next)
    const [rejoin1] = tracker.enrichHosts([makePollHost(100_000, 50_000, true, true)], {}, 19_000);
    assert.equal(rejoin1.rate_down, 0);
    const [rejoin2] = tracker.enrichHosts([makePollHost(115_000, 56_000, true, true)], {}, 22_000);
    assert.equal(rejoin2.rate_down, 5_000);
    assert.equal(rejoin2.rate_up, 2_000);
  });

  it('prunes stale samples older than 5 minutes and restarts cleanly when re-seen', () => {
    const tracker = new DeviceRateTracker();
    const makePollHost = (id: string, mac: string, txBytes: number, rxBytes: number) =>
      makeHost({
        id,
        mac,
        access_point: {
          connectivity_type: 'ethernet',
          tx_bytes: txBytes,
          rx_bytes: rxBytes,
        },
      });

    const idleHost = makePollHost('old-host', '00:11:22:33:44:01', 100_000, 50_000);
    const steadyHost = (tOffsetBytes: number) =>
      makePollHost('steady-host', '00:11:22:33:44:02', tOffsetBytes, 0);

    tracker.enrichHosts([idleHost, steadyHost(1_000)], {}, 10_000);

    // Advance by 6 minutes (360_000ms > 5 min prune threshold) while idleHost is absent
    tracker.enrichHosts([steadyHost(2_000)], {}, 370_000);

    // idleHost reappears: should establish fresh baseline without mega-delta spike
    const [reappeared] = tracker.enrichHosts(
      [makePollHost('old-host', '00:11:22:33:44:01', 500_000, 100_000)],
      {},
      373_000
    );
    assert.equal(reappeared.rate_down, 0);
    assert.equal(reappeared.rate_up, 0);

    // Subsequent poll tracks normally
    const [next] = tracker.enrichHosts(
      [makePollHost('old-host', '00:11:22:33:44:01', 515_000, 103_000)],
      {},
      376_000
    );
    assert.equal(next.rate_down, 5_000);
    assert.equal(next.rate_up, 1_000);
  });
});
