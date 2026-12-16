import type { Device } from '../types';

export const CARD_WIDTH = 156;
export const CARD_HEIGHT = 112;
export const REPEATER_CARD_HEIGHT = 124;
export const HUB_HALF_WIDTH = 60;
export const ISP_HALF_WIDTH = 45;

const PADDING = 56;
const SECTION_GAP = 64;
const REPEATER_GAP = 76;
const SUBTREE_GAP = 64;
const COL_GAP = 36;
const COL_STEP_X = CARD_WIDTH + COL_GAP;
const ROW_GAP = 34;
const ROW_STEP_Y = CARD_HEIGHT + ROW_GAP;
const REPEATER_CHILD_OFFSET_X = 290;
const TRUNK_OFFSET_X = 18;
const CORNER_RADIUS = 10;

const ISP_X = 80;
const HUB_X = 260;
const ROOT_DEVICES_X = 500;

export interface PositionedNode {
  device: Device;
  x: number;
  y: number;
  isRepeaterNode: boolean;
  childCount: number;
  parentId: string;
  depth: number;
}

export interface TopologyEdge {
  id: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  pathD: string;
  parentId: string;
  targetId: string;
  isWifi: boolean;
  active: boolean;
  isRepeaterBackhaul: boolean;
}

export interface RepeaterGroupBox {
  repeaterId: string;
  repeaterName: string;
  clientCount: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface NetworkLayoutResult {
  width: number;
  height: number;
  ispPos: { x: number; y: number };
  hubPos: { x: number; y: number };
  nodes: PositionedNode[];
  edges: TopologyEdge[];
  repeaterGroups: RepeaterGroupBox[];
  stats: {
    repeaterCount: number;
    repeaterClientCount: number;
  };
}

interface PlacedBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

interface TempNode {
  device: Device;
  x: number;
  y: number;
  col: number;
  groupCol0LeftX: number;
  isRepeaterNode: boolean;
  childCount: number;
  parentId: string;
  depth: number;
}

function compareDevices(a: Device, b: Device, preferEthernet = false): number {
  if (preferEthernet && a.connection !== b.connection) {
    return a.connection === 'ethernet' ? -1 : 1;
  }
  if (a.active !== b.active) {
    return a.active ? -1 : 1;
  }
  return a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
}

function getLeafGridParams(count: number): { cols: number } {
  if (count <= 3) return { cols: 1 };
  if (count <= 8) return { cols: 2 };
  return { cols: 3 };
}

function computeLeafGroupHeight(count: number): number {
  if (count <= 0) return 0;
  const { cols } = getLeafGridParams(count);
  const rows = Math.ceil(count / cols);
  return rows * CARD_HEIGHT + (rows - 1) * ROW_GAP;
}

function placeLeafGroup(
  items: Device[],
  firstCenterX: number,
  topY: number,
  parentId: string,
  depth: number
): { nodes: TempNode[]; box: PlacedBox } {
  const count = items.length;
  if (count === 0) {
    return {
      nodes: [],
      box: {
        minX: firstCenterX - CARD_WIDTH / 2,
        maxX: firstCenterX + CARD_WIDTH / 2,
        minY: topY,
        maxY: topY,
        width: CARD_WIDTH,
        height: 0,
      },
    };
  }

  const { cols } = getLeafGridParams(count);
  const usedCols = Math.min(count, cols);
  const rows = Math.ceil(count / cols);
  const groupCol0LeftX = firstCenterX - CARD_WIDTH / 2;

  const nodes: TempNode[] = items.map((device, i) => {
    const row = Math.floor(i / cols);
    const col = i % cols;
    return {
      device,
      x: firstCenterX + col * COL_STEP_X,
      y: topY + CARD_HEIGHT / 2 + row * ROW_STEP_Y,
      col,
      groupCol0LeftX,
      isRepeaterNode: false,
      childCount: 0,
      parentId,
      depth,
    };
  });

  const minX = groupCol0LeftX;
  const maxX = firstCenterX + (usedCols - 1) * COL_STEP_X + CARD_WIDTH / 2;
  const height = rows * CARD_HEIGHT + (rows - 1) * ROW_GAP;
  const maxY = topY + height;

  return {
    nodes,
    box: {
      minX,
      maxX,
      minY: topY,
      maxY,
      width: maxX - minX,
      height,
    },
  };
}

function countAllDescendants(
  nodeId: string,
  childrenByParent: Map<string, Device[]>
): number {
  const direct = childrenByParent.get(nodeId) ?? [];
  let total = direct.length;
  for (const child of direct) {
    total += countAllDescendants(child.id, childrenByParent);
  }
  return total;
}

interface SubtreePlacement {
  nodes: TempNode[];
  groups: RepeaterGroupBox[];
  box: PlacedBox;
}

function measureSubtreeHeight(
  repeater: Device,
  childrenByParent: Map<string, Device[]>
): number {
  const directChildren = childrenByParent.get(repeater.id) ?? [];
  const subRepeaters = directChildren.filter(
    (c) => Boolean(c.isRepeater) || (childrenByParent.get(c.id)?.length ?? 0) > 0
  );
  const leafChildren = directChildren.filter(
    (c) => !c.isRepeater && (childrenByParent.get(c.id)?.length ?? 0) === 0
  );

  let childrenHeight = 0;
  if (leafChildren.length > 0) {
    childrenHeight += computeLeafGroupHeight(leafChildren.length);
  }
  for (const sub of subRepeaters) {
    if (childrenHeight > 0) childrenHeight += SUBTREE_GAP;
    childrenHeight += measureSubtreeHeight(sub, childrenByParent);
  }

  return Math.max(REPEATER_CARD_HEIGHT, childrenHeight);
}

function placeRepeaterSubtree(
  repeater: Device,
  colX: number,
  topY: number,
  parentId: string,
  depth: number,
  childrenByParent: Map<string, Device[]>
): SubtreePlacement {
  const directChildren = [...(childrenByParent.get(repeater.id) ?? [])].sort((a, b) =>
    compareDevices(a, b, true)
  );
  const subRepeaters = directChildren.filter(
    (c) => Boolean(c.isRepeater) || (childrenByParent.get(c.id)?.length ?? 0) > 0
  );
  const leafChildren = directChildren.filter(
    (c) => !c.isRepeater && (childrenByParent.get(c.id)?.length ?? 0) === 0
  );

  let childrenBlockHeight = 0;
  if (leafChildren.length > 0) {
    childrenBlockHeight += computeLeafGroupHeight(leafChildren.length);
  }
  for (const sub of subRepeaters) {
    if (childrenBlockHeight > 0) childrenBlockHeight += SUBTREE_GAP;
    childrenBlockHeight += measureSubtreeHeight(sub, childrenByParent);
  }

  const subtreeHeight = Math.max(REPEATER_CARD_HEIGHT, childrenBlockHeight);
  const repeaterCenterY = topY + subtreeHeight / 2;
  const totalDescendants = countAllDescendants(repeater.id, childrenByParent);

  const repeaterNode: TempNode = {
    device: repeater,
    x: colX,
    y: repeaterCenterY,
    col: 0,
    groupCol0LeftX: colX - CARD_WIDTH / 2,
    isRepeaterNode: true,
    childCount: directChildren.length,
    parentId,
    depth,
  };

  const placedNodes: TempNode[] = [repeaterNode];
  const groups: RepeaterGroupBox[] = [];

  if (directChildren.length === 0) {
    return {
      nodes: placedNodes,
      groups,
      box: {
        minX: colX - CARD_WIDTH / 2,
        maxX: colX + CARD_WIDTH / 2,
        minY: topY,
        maxY: topY + subtreeHeight,
        width: CARD_WIDTH,
        height: subtreeHeight,
      },
    };
  }

  const childStartX = colX + REPEATER_CHILD_OFFSET_X;
  let cursorY = topY + (subtreeHeight - childrenBlockHeight) / 2;

  let descMinX = Infinity;
  let descMaxX = -Infinity;
  let descMinY = Infinity;
  let descMaxY = -Infinity;

  if (leafChildren.length > 0) {
    const leafPlaced = placeLeafGroup(
      leafChildren,
      childStartX,
      cursorY,
      repeater.id,
      depth + 1
    );
    placedNodes.push(...leafPlaced.nodes);
    descMinX = Math.min(descMinX, leafPlaced.box.minX);
    descMaxX = Math.max(descMaxX, leafPlaced.box.maxX);
    descMinY = Math.min(descMinY, leafPlaced.box.minY);
    descMaxY = Math.max(descMaxY, leafPlaced.box.maxY);
    cursorY = leafPlaced.box.maxY + SUBTREE_GAP;
  }

  for (const sub of subRepeaters) {
    const subPlaced = placeRepeaterSubtree(
      sub,
      childStartX,
      cursorY,
      repeater.id,
      depth + 1,
      childrenByParent
    );
    placedNodes.push(...subPlaced.nodes);
    groups.push(...subPlaced.groups);
    descMinX = Math.min(descMinX, subPlaced.box.minX);
    descMaxX = Math.max(descMaxX, subPlaced.box.maxX);
    descMinY = Math.min(descMinY, subPlaced.box.minY);
    descMaxY = Math.max(descMaxY, subPlaced.box.maxY);
    cursorY = subPlaced.box.maxY + SUBTREE_GAP;
  }

  const groupPadX = 28;
  const groupPadTop = 48;
  const groupPadBottom = 20;

  groups.unshift({
    repeaterId: repeater.id,
    repeaterName: repeater.name,
    clientCount: totalDescendants,
    x: descMinX - groupPadX,
    y: descMinY - groupPadTop,
    width: descMaxX - descMinX + groupPadX * 2,
    height: descMaxY - descMinY + groupPadTop + groupPadBottom,
  });

  const minX = colX - CARD_WIDTH / 2;
  const maxX = Math.max(colX + CARD_WIDTH / 2, descMaxX);

  return {
    nodes: placedNodes,
    groups,
    box: {
      minX,
      maxX,
      minY: topY,
      maxY: topY + subtreeHeight,
      width: maxX - minX,
      height: subtreeHeight,
    },
  };
}

function buildEdgePath(params: {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  col: number;
  groupCol0LeftX: number;
  nodeTopY: number;
}): string {
  const { fromX, fromY, toX, toY, col, groupCol0LeftX, nodeTopY } = params;

  if (col === 0) {
    const dx = toX - fromX;
    return `M${fromX},${fromY} C${fromX + dx * 0.45},${fromY} ${fromX + dx * 0.55},${toY} ${toX},${toY}`;
  }

  const trunkX = groupCol0LeftX - TRUNK_OFFSET_X;
  const entryX = toX - TRUNK_OFFSET_X;
  const laneOffset = col === 1 ? 11 : 23;
  const laneY = nodeTopY - laneOffset;
  const r = CORNER_RADIUS;
  const midTrunkX = fromX + (trunkX - fromX) * 0.5;

  return `M${fromX},${fromY} C${midTrunkX},${fromY} ${midTrunkX},${laneY} ${trunkX},${laneY} L${entryX - r},${laneY} Q${entryX},${laneY} ${entryX},${laneY + r} L${entryX},${toY - r} Q${entryX},${toY} ${entryX + r},${toY} L${toX},${toY}`;
}

export function computeNetworkLayout(
  allDevices: Device[],
  filter: 'active' | 'all'
): NetworkLayoutResult {
  const allById = new Map<string, Device>(allDevices.map((d) => [d.id, d]));

  // 1. Determine visible devices; under 'active', retain any ancestor repeaters of active devices
  let visibleDevices: Device[];
  if (filter === 'active') {
    const visibleIds = new Set<string>(
      allDevices.filter((d) => d.active).map((d) => d.id)
    );
    const initialIds = Array.from(visibleIds);
    for (const id of initialIds) {
      const visited = new Set<string>([id]);
      let curr = allById.get(id);
      while (curr?.parentId) {
        if (visited.has(curr.parentId)) break;
        visited.add(curr.parentId);
        const parent = allById.get(curr.parentId);
        if (!parent) break;
        visibleIds.add(parent.id);
        curr = parent;
      }
    }
    visibleDevices = allDevices.filter((d) => visibleIds.has(d.id));
  } else {
    visibleDevices = [...allDevices];
  }

  const visibleById = new Map<string, Device>(visibleDevices.map((d) => [d.id, d]));

  // 2. Resolve effectiveParentId safely (must exist in visibleDevices, no self/cycles)
  const effectiveParentById = new Map<string, string | null>();
  for (const d of visibleDevices) {
    if (!d.parentId || d.parentId === d.id || !visibleById.has(d.parentId)) {
      effectiveParentById.set(d.id, null);
    } else {
      effectiveParentById.set(d.id, d.parentId);
    }
  }

  for (const d of visibleDevices) {
    const visited = new Set<string>([d.id]);
    let curr = effectiveParentById.get(d.id) ?? null;
    while (curr) {
      if (visited.has(curr)) {
        effectiveParentById.set(d.id, null);
        break;
      }
      visited.add(curr);
      curr = effectiveParentById.get(curr) ?? null;
    }
  }

  // Group children by effective parent
  const childrenByParent = new Map<string, Device[]>();
  for (const d of visibleDevices) {
    const pid = effectiveParentById.get(d.id);
    if (pid) {
      let list = childrenByParent.get(pid);
      if (!list) {
        list = [];
        childrenByParent.set(pid, list);
      }
      list.push(d);
    }
  }

  // 3. Separate root repeaters, direct Ethernet, and direct Wi-Fi devices
  const rootDevices = visibleDevices.filter((d) => effectiveParentById.get(d.id) === null);
  const rootRepeaters = rootDevices
    .filter((d) => Boolean(d.isRepeater) || (childrenByParent.get(d.id)?.length ?? 0) > 0)
    .sort((a, b) => compareDevices(a, b));

  const rootRepeaterIds = new Set(rootRepeaters.map((r) => r.id));

  const directEthernet = rootDevices
    .filter((d) => !rootRepeaterIds.has(d.id) && d.connection === 'ethernet')
    .sort((a, b) => compareDevices(a, b));

  const directWifi = rootDevices
    .filter((d) => !rootRepeaterIds.has(d.id) && d.connection === 'wifi')
    .sort((a, b) => compareDevices(a, b));

  // 4. Stack bands vertically starting at y = 0, then center within total height
  let currentY = 0;
  let maxRightX = ROOT_DEVICES_X + CARD_WIDTH / 2;
  const tempNodes: TempNode[] = [];
  const repeaterGroups: RepeaterGroupBox[] = [];

  if (directEthernet.length > 0) {
    const ethPlaced = placeLeafGroup(directEthernet, ROOT_DEVICES_X, currentY, 'hub', 1);
    tempNodes.push(...ethPlaced.nodes);
    maxRightX = Math.max(maxRightX, ethPlaced.box.maxX);
    currentY = ethPlaced.box.maxY + SECTION_GAP;
  }

  if (rootRepeaters.length > 0) {
    rootRepeaters.forEach((rep, idx) => {
      const subPlaced = placeRepeaterSubtree(
        rep,
        ROOT_DEVICES_X,
        currentY,
        'hub',
        1,
        childrenByParent
      );
      tempNodes.push(...subPlaced.nodes);
      repeaterGroups.push(...subPlaced.groups);
      maxRightX = Math.max(maxRightX, subPlaced.box.maxX);
      currentY = subPlaced.box.maxY + (idx < rootRepeaters.length - 1 ? REPEATER_GAP : SECTION_GAP);
    });
  }

  if (directWifi.length > 0) {
    const wifiPlaced = placeLeafGroup(directWifi, ROOT_DEVICES_X, currentY, 'hub', 1);
    tempNodes.push(...wifiPlaced.nodes);
    maxRightX = Math.max(maxRightX, wifiPlaced.box.maxX);
    currentY = wifiPlaced.box.maxY;
  } else if (currentY > 0) {
    // Remove trailing SECTION_GAP from previous band
    currentY -= SECTION_GAP;
  }

  const contentHeight = Math.max(0, currentY);
  const width = Math.max(820, Math.ceil(maxRightX + PADDING));
  const height = Math.max(460, Math.ceil(contentHeight + PADDING * 2));
  const offsetY = (height - contentHeight) / 2;

  const ispPos = { x: ISP_X, y: height / 2 };
  const hubPos = { x: HUB_X, y: height / 2 };

  const nodes: PositionedNode[] = tempNodes.map(({ col: _col, groupCol0LeftX: _col0, ...n }) => ({
    ...n,
    y: n.y + offsetY,
  }));

  const metaById = new Map<string, { col: number; groupCol0LeftX: number }>(
    tempNodes.map((n) => [n.device.id, { col: n.col, groupCol0LeftX: n.groupCol0LeftX }])
  );

  const adjustedGroups: RepeaterGroupBox[] = repeaterGroups.map((g) => ({
    ...g,
    y: g.y + offsetY,
  }));

  const nodeById = new Map<string, PositionedNode>(nodes.map((n) => [n.device.id, n]));

  const edges: TopologyEdge[] = nodes.map((node) => {
    const parentNode = node.parentId === 'hub' ? undefined : nodeById.get(node.parentId);
    const from = parentNode
      ? { x: parentNode.x + CARD_WIDTH / 2, y: parentNode.y }
      : { x: hubPos.x + HUB_HALF_WIDTH, y: hubPos.y };
    const to = { x: node.x - CARD_WIDTH / 2, y: node.y };
    const nodeHeight = node.isRepeaterNode ? REPEATER_CARD_HEIGHT : CARD_HEIGHT;
    const meta = metaById.get(node.device.id) ?? {
      col: 0,
      groupCol0LeftX: node.x - CARD_WIDTH / 2,
    };
    const pathD = buildEdgePath({
      fromX: from.x,
      fromY: from.y,
      toX: to.x,
      toY: to.y,
      col: meta.col,
      groupCol0LeftX: meta.groupCol0LeftX,
      nodeTopY: node.y - nodeHeight / 2,
    });

    return {
      id: `${node.parentId}->${node.device.id}`,
      from,
      to,
      pathD,
      parentId: node.parentId,
      targetId: node.device.id,
      isWifi: node.device.connection === 'wifi',
      active: node.device.active && node.device.connection !== 'unknown',
      isRepeaterBackhaul: node.parentId === 'hub' && node.isRepeaterNode,
    };
  });

  const repeaterCount = nodes.filter((n) => n.isRepeaterNode).length;
  const repeaterClientCount = nodes.filter((n) => n.parentId !== 'hub').length;

  return {
    width,
    height,
    ispPos,
    hubPos,
    nodes,
    edges,
    repeaterGroups: adjustedGroups,
    stats: {
      repeaterCount,
      repeaterClientCount,
    },
  };
}
