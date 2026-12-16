import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNetworkLayout,
  CARD_WIDTH,
  CARD_HEIGHT,
  REPEATER_CARD_HEIGHT,
  type NetworkLayoutResult,
} from '../networkLayout.js';
import type { Device } from '../../types';

function makeDevice(overrides: Partial<Device> & { id: string }): Device {
  return {
    name: overrides.id,
    type: 'iot',
    connection: 'wifi',
    speedDown: 0,
    speedUp: 0,
    active: true,
    ...overrides,
  };
}

interface Box {
  label: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function assertNoOverlaps(layout: NetworkLayoutResult) {
  const boxes: Box[] = [
    {
      label: 'ISP',
      left: layout.ispPos.x - 45,
      right: layout.ispPos.x + 45,
      top: layout.ispPos.y - 35,
      bottom: layout.ispPos.y + 45,
    },
    {
      label: 'FreeboxHub',
      left: layout.hubPos.x - 60,
      right: layout.hubPos.x + 60,
      top: layout.hubPos.y - 50,
      bottom: layout.hubPos.y + 60,
    },
  ];

  for (const node of layout.nodes) {
    const h = node.isRepeaterNode ? REPEATER_CARD_HEIGHT : CARD_HEIGHT;
    boxes.push({
      label: node.device.id,
      left: node.x - CARD_WIDTH / 2,
      right: node.x + CARD_WIDTH / 2,
      top: node.y - h / 2,
      bottom: node.y + h / 2,
    });
  }

  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      const xOverlap = a.left < b.right && a.right > b.left;
      const yOverlap = a.top < b.bottom && a.bottom > b.top;
      assert.equal(
        xOverlap && yOverlap,
        false,
        `Bounding boxes overlap between "${a.label}" (${JSON.stringify(a)}) and "${b.label}" (${JSON.stringify(b)})`
      );
    }
  }

  // Also ensure distinct repeater group frames do not overlap each other
  // (when neither repeater is an ancestor of the other)
  const parentById = new Map(layout.nodes.map((n) => [n.device.id, n.parentId]));
  const isAncestor = (anc: string, desc: string): boolean => {
    let curr = parentById.get(desc);
    while (curr && curr !== 'hub') {
      if (curr === anc) return true;
      curr = parentById.get(curr);
    }
    return false;
  };

  for (let i = 0; i < layout.repeaterGroups.length; i++) {
    for (let j = i + 1; j < layout.repeaterGroups.length; j++) {
      const ga = layout.repeaterGroups[i];
      const gb = layout.repeaterGroups[j];
      if (isAncestor(ga.repeaterId, gb.repeaterId) || isAncestor(gb.repeaterId, ga.repeaterId)) {
        continue;
      }
      const xOverlap = ga.x < gb.x + gb.width && ga.x + ga.width > gb.x;
      const yOverlap = ga.y < gb.y + gb.height && ga.y + ga.height > gb.y;
      assert.equal(
        xOverlap && yOverlap,
        false,
        `Repeater group boxes overlap: ${ga.repeaterId} vs ${gb.repeaterId}`
      );
    }
  }
}

describe('computeNetworkLayout', () => {
  it('links repeater clients to the repeater node coordinates instead of the Freebox hub', () => {
    const devices: Device[] = [
      makeDevice({ id: 'eth-1', name: 'Gateway', connection: 'ethernet', type: 'desktop' }),
      makeDevice({
        id: 'rep-1',
        name: 'Repeteur Wifi Freebox',
        connection: 'ethernet',
        type: 'repeater',
        isRepeater: true,
      }),
      makeDevice({
        id: 'rep-client-wifi',
        name: 'iPhone JF',
        connection: 'wifi',
        type: 'phone',
        parentId: 'rep-1',
      }),
      makeDevice({
        id: 'rep-client-eth',
        name: 'Apple TV',
        connection: 'ethernet',
        type: 'tv',
        parentId: 'rep-1',
      }),
      makeDevice({
        id: 'direct-wifi',
        name: 'Google-Nest-Mini',
        connection: 'wifi',
        type: 'iot',
      }),
    ];

    const layout = computeNetworkLayout(devices, 'active');
    assertNoOverlaps(layout);

    assert.equal(layout.stats.repeaterCount, 1);
    assert.equal(layout.stats.repeaterClientCount, 2);
    assert.equal(layout.repeaterGroups.length, 1);

    const repNode = layout.nodes.find((n) => n.device.id === 'rep-1');
    const repEdge = layout.edges.find((e) => e.targetId === 'rep-1');
    const clientWifiEdge = layout.edges.find((e) => e.targetId === 'rep-client-wifi');
    const clientEthEdge = layout.edges.find((e) => e.targetId === 'rep-client-eth');
    const directEdge = layout.edges.find((e) => e.targetId === 'direct-wifi');

    assert.ok(repNode);
    assert.equal(repNode.childCount, 2);
    assert.deepEqual(repEdge?.from, layout.hubPos);
    assert.deepEqual(clientWifiEdge?.from, { x: repNode.x, y: repNode.y });
    assert.deepEqual(clientEthEdge?.from, { x: repNode.x, y: repNode.y });
    assert.deepEqual(directEdge?.from, layout.hubPos);
  });

  it('retains an inactive ancestor repeater under active filter when its children are active', () => {
    const devices: Device[] = [
      makeDevice({
        id: 'rep-inactive',
        name: 'Repeteur Wifi Freebox',
        connection: 'ethernet',
        type: 'repeater',
        isRepeater: true,
        active: false,
      }),
      makeDevice({
        id: 'child-active',
        name: 'Camera-E1',
        connection: 'wifi',
        active: true,
        parentId: 'rep-inactive',
      }),
      makeDevice({
        id: 'child-inactive',
        name: 'Old-Phone',
        connection: 'wifi',
        active: false,
        parentId: 'rep-inactive',
      }),
    ];

    const layout = computeNetworkLayout(devices, 'active');
    assertNoOverlaps(layout);
    const ids = new Set(layout.nodes.map((n) => n.device.id));
    assert.equal(ids.has('rep-inactive'), true);
    assert.equal(ids.has('child-active'), true);
    assert.equal(ids.has('child-inactive'), false);
  });

  it('guarantees zero overlap on a 23-device home network matching the user topology', () => {
    const devices: Device[] = [
      makeDevice({ id: 'eth-tv', name: '2C1B3A509B5D', connection: 'ethernet', type: 'tv' }),
      makeDevice({ id: 'eth-gw', name: 'Gateway', connection: 'ethernet', type: 'desktop' }),
      makeDevice({ id: 'eth-rob', name: 'robinetflix', connection: 'ethernet', type: 'desktop' }),
      makeDevice({ id: 'eth-zom', name: 'Zombi', connection: 'ethernet', type: 'desktop' }),
      makeDevice({
        id: 'rep-main',
        name: 'Repeteur Wifi Freebox',
        connection: 'ethernet',
        type: 'repeater',
        isRepeater: true,
      }),
      // 10 devices attached to repeater
      ...[
        'Camera-E1-0BEB',
        'Camera-G100-4C7A',
        'Camera-Hub-G5Pro-017F',
        'CLE LINKY',
        'roborock-vacuum-a117',
        'Volet cour',
        'Volet cuisine',
        'Volet garage',
        'Tele',
        'Switch',
      ].map((name, i) =>
        makeDevice({
          id: `rep-c-${i}`,
          name,
          connection: 'wifi',
          parentId: 'rep-main',
        })
      ),
      // 8 direct Wi-Fi devices on Freebox
      ...[
        'EPSON654CD3',
        'Google-Nest-Mini',
        'HONOR-Pad-10',
        'iPad jeanflo',
        'Ipad-de-Louann',
        'iPhone JF',
        'wlan0',
        'zombi-AQ756',
      ].map((name, i) =>
        makeDevice({
          id: `wifi-d-${i}`,
          name,
          connection: 'wifi',
        })
      ),
    ];

    const layout = computeNetworkLayout(devices, 'active');
    assertNoOverlaps(layout);
    assert.equal(layout.nodes.length, 23);
    assert.equal(layout.stats.repeaterClientCount, 10);
  });

  it('guarantees zero overlap on a 50-device multi-repeater network with daisy-chained repeater', () => {
    const devices: Device[] = [];
    for (let i = 0; i < 6; i++) {
      devices.push(makeDevice({ id: `eth-${i}`, name: `Eth-${i}`, connection: 'ethernet' }));
    }
    devices.push(
      makeDevice({ id: 'rep-1', name: 'Rep-1', connection: 'ethernet', isRepeater: true }),
      makeDevice({ id: 'rep-2', name: 'Rep-2', connection: 'wifi', isRepeater: true }),
      makeDevice({
        id: 'rep-3-daisy',
        name: 'Rep-3-Mesh',
        connection: 'wifi',
        isRepeater: true,
        parentId: 'rep-1',
      })
    );
    for (let i = 0; i < 14; i++) {
      devices.push(makeDevice({ id: `r1-c-${i}`, name: `R1-Client-${i}`, parentId: 'rep-1' }));
    }
    for (let i = 0; i < 9; i++) {
      devices.push(makeDevice({ id: `r2-c-${i}`, name: `R2-Client-${i}`, parentId: 'rep-2' }));
    }
    for (let i = 0; i < 4; i++) {
      devices.push(makeDevice({ id: `r3-c-${i}`, name: `R3-Client-${i}`, parentId: 'rep-3-daisy' }));
    }
    for (let i = 0; i < 14; i++) {
      devices.push(makeDevice({ id: `dw-${i}`, name: `Direct-Wifi-${i}`, connection: 'wifi' }));
    }

    const layout = computeNetworkLayout(devices, 'all');
    assertNoOverlaps(layout);
    assert.equal(layout.nodes.length, 50);
  });

  it('guarantees zero overlap on a 20-device network without repeaters', () => {
    const devices: Device[] = Array.from({ length: 20 }, (_, i) =>
      makeDevice({
        id: `dev-${i}`,
        name: `Device-${i}`,
        connection: i < 5 ? 'ethernet' : 'wifi',
      })
    );

    const layout = computeNetworkLayout(devices, 'active');
    assertNoOverlaps(layout);
    assert.equal(layout.stats.repeaterCount, 0);
    assert.equal(layout.repeaterGroups.length, 0);
  });

  it('handles repeater with 0 clients and empty network cleanly', () => {
    const singleEmptyRep = computeNetworkLayout(
      [makeDevice({ id: 'rep-empty', name: 'Repeteur', connection: 'ethernet', isRepeater: true })],
      'active'
    );
    assertNoOverlaps(singleEmptyRep);
    assert.equal(singleEmptyRep.stats.repeaterCount, 1);
    assert.equal(singleEmptyRep.stats.repeaterClientCount, 0);
    assert.equal(singleEmptyRep.repeaterGroups.length, 0);

    const empty = computeNetworkLayout([], 'active');
    assert.equal(empty.nodes.length, 0);
    assert.equal(empty.edges.length, 0);
    assert.ok(empty.width >= 820 && empty.height >= 460);
  });
});
