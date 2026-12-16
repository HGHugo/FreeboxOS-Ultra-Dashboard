import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNetworkLayout,
  CARD_WIDTH,
  CARD_HEIGHT,
  REPEATER_CARD_HEIGHT,
  HUB_HALF_WIDTH,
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

function sampleEdgePathPoints(pathD: string): Array<{ x: number; y: number }> {
  const tokens = pathD.match(/[MLQC]|-?\d+(?:\.\d+)?/g) ?? [];
  const points: Array<{ x: number; y: number }> = [];
  let idx = 0;
  let curr = { x: 0, y: 0 };
  const SAMPLES = 25;

  while (idx < tokens.length) {
    const cmd = tokens[idx++];
    if (cmd === 'M') {
      curr = { x: parseFloat(tokens[idx++]), y: parseFloat(tokens[idx++]) };
      points.push(curr);
    } else if (cmd === 'L') {
      const target = { x: parseFloat(tokens[idx++]), y: parseFloat(tokens[idx++]) };
      for (let s = 1; s <= SAMPLES; s++) {
        const t = s / SAMPLES;
        points.push({
          x: curr.x + (target.x - curr.x) * t,
          y: curr.y + (target.y - curr.y) * t,
        });
      }
      curr = target;
    } else if (cmd === 'Q') {
      const ctrl = { x: parseFloat(tokens[idx++]), y: parseFloat(tokens[idx++]) };
      const target = { x: parseFloat(tokens[idx++]), y: parseFloat(tokens[idx++]) };
      for (let s = 1; s <= SAMPLES; s++) {
        const t = s / SAMPLES;
        const mt = 1 - t;
        points.push({
          x: mt * mt * curr.x + 2 * mt * t * ctrl.x + t * t * target.x,
          y: mt * mt * curr.y + 2 * mt * t * ctrl.y + t * t * target.y,
        });
      }
      curr = target;
    } else if (cmd === 'C') {
      const c1 = { x: parseFloat(tokens[idx++]), y: parseFloat(tokens[idx++]) };
      const c2 = { x: parseFloat(tokens[idx++]), y: parseFloat(tokens[idx++]) };
      const target = { x: parseFloat(tokens[idx++]), y: parseFloat(tokens[idx++]) };
      for (let s = 1; s <= SAMPLES; s++) {
        const t = s / SAMPLES;
        const mt = 1 - t;
        points.push({
          x:
            mt * mt * mt * curr.x +
            3 * mt * mt * t * c1.x +
            3 * mt * t * t * c2.x +
            t * t * t * target.x,
          y:
            mt * mt * mt * curr.y +
            3 * mt * mt * t * c1.y +
            3 * mt * t * t * c2.y +
            t * t * t * target.y,
        });
      }
      curr = target;
    }
  }

  return points;
}

function assertNoEdgeCrossesAnyCard(layout: NetworkLayoutResult, boxes: Box[]) {
  for (const edge of layout.edges) {
    const pts = sampleEdgePathPoints(edge.pathD);
    assert.ok(pts.length >= 2, `Edge ${edge.id} produced no path points`);
    for (const pt of pts) {
      const distFromStart = Math.hypot(pt.x - edge.from.x, pt.y - edge.from.y);
      const distFromEnd = Math.hypot(pt.x - edge.to.x, pt.y - edge.to.y);
      if (distFromStart <= 1 || distFromEnd <= 1) continue;

      for (const box of boxes) {
        const inside =
          pt.x > box.left + 0.01 &&
          pt.x < box.right - 0.01 &&
          pt.y > box.top + 0.01 &&
          pt.y < box.bottom - 0.01;
        assert.equal(
          inside,
          false,
          `Edge "${edge.id}" crosses card "${box.label}" at (${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`
        );
      }
    }
  }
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

  // Geometric guarantee: no routed edge crosses through any card box
  assertNoEdgeCrossesAnyCard(layout, boxes);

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
    const clientWifiNode = layout.nodes.find((n) => n.device.id === 'rep-client-wifi');
    const clientWifiEdge = layout.edges.find((e) => e.targetId === 'rep-client-wifi');
    const clientEthEdge = layout.edges.find((e) => e.targetId === 'rep-client-eth');
    const directEdge = layout.edges.find((e) => e.targetId === 'direct-wifi');

    assert.ok(repNode);
    assert.ok(clientWifiNode);
    assert.equal(repNode.childCount, 2);
    assert.deepEqual(repEdge?.from, { x: layout.hubPos.x + HUB_HALF_WIDTH, y: layout.hubPos.y });
    assert.deepEqual(repEdge?.to, { x: repNode.x - CARD_WIDTH / 2, y: repNode.y });
    assert.deepEqual(clientWifiEdge?.from, { x: repNode.x + CARD_WIDTH / 2, y: repNode.y });
    assert.deepEqual(clientWifiEdge?.to, { x: clientWifiNode.x - CARD_WIDTH / 2, y: clientWifiNode.y });
    assert.deepEqual(clientEthEdge?.from, { x: repNode.x + CARD_WIDTH / 2, y: repNode.y });
    assert.deepEqual(directEdge?.from, { x: layout.hubPos.x + HUB_HALF_WIDTH, y: layout.hubPos.y });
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

  it('routes 3-column leaf grids with dedicated gutters and zero edge-card intersections', () => {
    const devices: Device[] = [
      ...Array.from({ length: 12 }, (_, i) =>
        makeDevice({ id: `eth-${i}`, name: `Eth-${i}`, connection: 'ethernet' })
      ),
      makeDevice({ id: 'rep-dense', name: 'Répéteur Dense', connection: 'ethernet', isRepeater: true }),
      ...Array.from({ length: 15 }, (_, i) =>
        makeDevice({ id: `rep-c-${i}`, name: `RepClient-${i}`, connection: 'wifi', parentId: 'rep-dense' })
      ),
      ...Array.from({ length: 12 }, (_, i) =>
        makeDevice({ id: `wifi-${i}`, name: `Wifi-${i}`, connection: 'wifi' })
      ),
    ];

    const layout = computeNetworkLayout(devices, 'active');
    assertNoOverlaps(layout);
    for (const edge of layout.edges) {
      assert.ok(edge.pathD.startsWith('M'), `Expected valid SVG pathD for edge ${edge.id}`);
    }
  });
});
