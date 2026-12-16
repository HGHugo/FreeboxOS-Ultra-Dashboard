export interface RepeaterBackhaulEntry {
  type?: string;
  active?: boolean;
  connected?: boolean;
  band?: string;
  signal?: number;
  rssi?: number;
  mac?: string;
  bssid?: string;
}

export interface RepeaterFronthaulEntry {
  bssid?: string;
  mac?: string;
  band?: string;
  ssid?: string;
}

export interface FreeboxRepeater {
  id: number;
  name?: string;
  main_mac?: string;
  mac?: string;
  model?: string;
  status?: string;
  connection?: string;
  backhaul?: RepeaterBackhaulEntry[];
  fronthaul?: RepeaterFronthaulEntry[];
}

export interface GatewayInfo {
  mac?: string;
  ip?: string;
}

export interface RawLanHost {
  id: string;
  primary_name?: string;
  default_name?: string;
  host_type?: string;
  model?: string;
  vendor_name?: string;
  active?: boolean;
  reachable?: boolean;
  l2ident?: {
    id?: string;
    type?: string;
  };
  l3connectivities?: Array<{
    addr?: string;
    af?: string;
    active?: boolean;
    reachable?: boolean;
  }>;
  access_point?: {
    mac?: string;
    type?: string;
    uid?: string;
    connectivity_type?: string;
    rx_rate?: number;
    tx_rate?: number;
    rx_bytes?: number;
    tx_bytes?: number;
    wifi_information?: {
      bssid?: string;
      ssid?: string;
      band?: string;
      signal?: number;
    };
  };
  is_repeater?: boolean;
  repeater_id?: number;
  parent_id?: string;
  [key: string]: unknown;
}

const GATEWAY_HOST_TYPES = new Set([
  'freebox_hd',
  'freebox_delta',
  'freebox_pop',
  'freebox_crystal',
  'freebox_mini',
  'freebox_one',
  'freebox_ultra',
]);

const REPEATER_HOST_TYPES = new Set([
  'freebox_wifi',
  'repeater',
  'wifi_repeater',
  'freebox_repeater',
]);

export function normalizeMac(mac?: string | null): string {
  if (!mac || typeof mac !== 'string') return '';
  const cleaned = mac.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
  return cleaned.length === 12 ? cleaned : '';
}

export function ulTwinMac(normMac: string): string | null {
  if (!normMac || normMac.length !== 12) return null;
  const firstByte = parseInt(normMac.slice(0, 2), 16);
  if (Number.isNaN(firstByte)) return null;
  const flipped = (firstByte ^ 0x02).toString(16).toUpperCase().padStart(2, '0');
  return `${flipped}${normMac.slice(2)}`;
}

function expandIpv6Bytes(ipv6: string): Uint8Array | null {
  const clean = ipv6.split('%')[0]?.trim();
  if (!clean || !clean.includes(':')) return null;

  const parts = clean.split('::');
  if (parts.length > 2) return null;

  const left = parts[0] ? parts[0].split(':').filter(Boolean) : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':').filter(Boolean) : [];

  // Handle IPv4-mapped suffix if ever encountered
  if (clean.includes('.')) return null;

  const missing = 8 - (left.length + right.length);
  if (parts.length === 1 && missing !== 0) return null;
  if (parts.length === 2 && missing < 1) return null;

  const groups = [
    ...left,
    ...Array<string>(parts.length === 2 ? missing : 0).fill('0'),
    ...right,
  ];
  if (groups.length !== 8) return null;

  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    const g = groups[i];
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    const val = parseInt(g, 16);
    bytes[i * 2] = (val >> 8) & 0xff;
    bytes[i * 2 + 1] = val & 0xff;
  }
  return bytes;
}

export function extractEui64Mac(ipv6: string): string | null {
  const bytes = expandIpv6Bytes(ipv6);
  if (!bytes) return null;
  if (bytes[11] !== 0xff || bytes[12] !== 0xfe) return null;

  const macBytes = [
    bytes[8] ^ 0x02,
    bytes[9],
    bytes[10],
    bytes[13],
    bytes[14],
    bytes[15],
  ];
  return macBytes
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join('');
}

function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function fiveByteUniversalPrefix(normMac: string): string | null {
  if (!normMac || normMac.length !== 12) return null;
  const firstByte = parseInt(normMac.slice(0, 2), 16);
  if (Number.isNaN(firstByte)) return null;
  const universalFirst = (firstByte & ~0x02).toString(16).toUpperCase().padStart(2, '0');
  return `${universalFirst}${normMac.slice(2, 10)}`;
}

function collectApiRepeaterMacs(rep: FreeboxRepeater): string[] {
  const macs: string[] = [];
  const push = (m?: string) => {
    const n = normalizeMac(m);
    if (n && !macs.includes(n)) macs.push(n);
  };
  push(rep.main_mac);
  push(rep.mac);
  for (const b of rep.backhaul ?? []) {
    push(b?.mac);
    push(b?.bssid);
  }
  for (const f of rep.fronthaul ?? []) {
    push(f?.bssid);
    push(f?.mac);
  }
  return macs;
}

export function isRepeaterHost(
  host: RawLanHost,
  apiRepeaterMacSet: Set<string>,
  repeaterApMacSet: Set<string>
): boolean {
  const hostType = (host.host_type || '').toLowerCase();
  if (GATEWAY_HOST_TYPES.has(hostType)) {
    return false;
  }

  const mac = normalizeMac(host.l2ident?.id);
  if (mac && apiRepeaterMacSet.has(mac)) {
    return true;
  }

  if (REPEATER_HOST_TYPES.has(hostType)) {
    return true;
  }

  const model = (host.model || '').toLowerCase();
  if (model.startsWith('fbxwmr')) {
    return true;
  }

  const primary = stripAccents(host.primary_name || '').toLowerCase();
  const def = stripAccents(host.default_name || '').toLowerCase();
  if (/repeteur|repeater|\brp01\b/i.test(primary) || /repeteur|repeater|\brp01\b/i.test(def)) {
    return true;
  }

  if (hostType === 'networking_device') {
    const vendor = (host.vendor_name || '').toLowerCase();
    if (/freebox|free\s*sas/i.test(vendor) || (mac && repeaterApMacSet.has(mac))) {
      return true;
    }
  }

  if (mac && repeaterApMacSet.has(mac)) {
    return true;
  }

  return false;
}

function isHostActive(host: RawLanHost): boolean {
  if (!host.active) return false;
  return host.reachable !== false;
}

function extractActiveIpv4s(host: RawLanHost): string[] {
  const addrs: string[] = [];
  for (const l3 of host.l3connectivities ?? []) {
    if (l3?.af === 'ipv4' && l3?.active && l3.addr) {
      addrs.push(l3.addr);
    }
  }
  return addrs;
}

function extractMacFromUid(uid: string): string | null {
  const colonMatch = uid.match(/([0-9a-fA-F]{2}(?::[0-9a-fA-F]{2}){5})/);
  if (colonMatch) return normalizeMac(colonMatch[1]);
  const dashMatch = uid.match(/([0-9a-fA-F]{2}(?:-[0-9a-fA-F]{2}){5})/);
  if (dashMatch) return normalizeMac(dashMatch[1]);
  const hexMatch = uid.match(/([0-9a-fA-F]{12})/);
  if (hexMatch) return normalizeMac(hexMatch[1]);
  return null;
}

function isUnnamedFreeboxHost(host: RawLanHost): boolean {
  return !host.primary_name?.trim() && /freebox|free\s*sas/i.test(host.vendor_name || '');
}

export function enrichHostsWithRepeaterTopology<T extends RawLanHost>(
  hosts: T[],
  apiRepeaters: FreeboxRepeater[] = [],
  repeaterHostsByRepeaterId: Map<number, RawLanHost[]> = new Map(),
  gatewayInfo?: GatewayInfo
): Array<T & { is_repeater?: boolean; parent_id?: string }> {
  // 1. Collect known repeater AP MACs and gateway AP MACs
  const repeaterApMacSet = new Set<string>();
  const gatewayApMacSet = new Set<string>();
  for (const h of hosts) {
    if (h.access_point?.type === 'repeater') {
      const apMac = normalizeMac(h.access_point.mac);
      if (apMac) repeaterApMacSet.add(apMac);
      const bssid = normalizeMac(h.access_point.wifi_information?.bssid);
      if (bssid) repeaterApMacSet.add(bssid);
    } else if (h.access_point?.type === 'gateway') {
      const apMac = normalizeMac(h.access_point.mac);
      if (apMac) gatewayApMacSet.add(apMac);
      const bssid = normalizeMac(h.access_point.wifi_information?.bssid);
      if (bssid) gatewayApMacSet.add(bssid);
    }
  }

  const gwMac = normalizeMac(gatewayInfo?.mac);
  if (gwMac) {
    gatewayApMacSet.add(gwMac);
    const gwTwin = ulTwinMac(gwMac);
    if (gwTwin) gatewayApMacSet.add(gwTwin);
  }

  const apiRepeaterMacSet = new Set<string>();
  for (const rep of apiRepeaters) {
    for (const m of collectApiRepeaterMacs(rep)) {
      apiRepeaterMacSet.add(m);
    }
  }

  const isGatewaySelfHost = (h: RawLanHost): boolean => {
    const hostType = (h.host_type || '').toLowerCase();
    if (GATEWAY_HOST_TYPES.has(hostType)) {
      return true;
    }
    const ips = extractActiveIpv4s(h);
    if (gatewayInfo?.ip && ips.includes(gatewayInfo.ip)) {
      return true;
    }
    const mac = normalizeMac(h.l2ident?.id);
    if (mac && gwMac && (mac === gwMac || mac === ulTwinMac(gwMac))) {
      return true;
    }
    if (isUnnamedFreeboxHost(h) && ips.length === 0 && mac && !apiRepeaterMacSet.has(mac)) {
      if (gatewayApMacSet.has(mac)) {
        return true;
      }
      if (gwMac && fiveByteUniversalPrefix(mac) === fiveByteUniversalPrefix(gwMac)) {
        return true;
      }
    }
    return false;
  };

  // 2. Filter gateway self-entries and identify repeater hosts in LAN browser list
  const workingHosts: Array<RawLanHost> = hosts
    .filter((h) => !isGatewaySelfHost(h))
    .map((h) => ({ ...h }));
  const repeaterHostSet = new Set<string>();
  for (const h of workingHosts) {
    if (isRepeaterHost(h, apiRepeaterMacSet, repeaterApMacSet)) {
      repeaterHostSet.add(h.id);
    }
  }

  // Sort candidate hosts so active+reachable hosts win when matching an API repeater
  const sortedRepeaterHosts = workingHosts
    .filter((h) => repeaterHostSet.has(h.id))
    .sort((a, b) => Number(isHostActive(b)) - Number(isHostActive(a)));

  // 3. Match each /repeater/ entry to its canonical LanHost (or synthesize one)
  const apiRepeaterToHostId = new Map<number, string>();
  const hostIdToApiRepeater = new Map<string, FreeboxRepeater>();
  const usedIds = new Set(workingHosts.map((h) => h.id));

  for (const rep of apiRepeaters) {
    const mainMac = normalizeMac(rep.main_mac || rep.mac);
    const repMacs = collectApiRepeaterMacs(rep);
    const repNameNorm = stripAccents(rep.name || '').trim().toLowerCase();

    let matched: RawLanHost | undefined;

    if (mainMac) {
      matched = sortedRepeaterHosts.find((h) => normalizeMac(h.l2ident?.id) === mainMac);
    }
    if (!matched && repMacs.length > 0) {
      const repMacSet = new Set(repMacs);
      matched = sortedRepeaterHosts.find((h) => repMacSet.has(normalizeMac(h.l2ident?.id)));
    }
    if (!matched && repMacs.length > 0) {
      const twinSet = new Set(
        repMacs.map((m) => ulTwinMac(m)).filter((m): m is string => Boolean(m))
      );
      matched = sortedRepeaterHosts.find((h) => twinSet.has(normalizeMac(h.l2ident?.id)));
    }
    if (!matched && repNameNorm) {
      const nameMatches = sortedRepeaterHosts.filter(
        (h) => stripAccents(h.primary_name || '').trim().toLowerCase() === repNameNorm
      );
      if (nameMatches.length === 1) {
        matched = nameMatches[0];
      }
    }

    if (!matched) {
      const isConnected =
        (rep.connection || '').toLowerCase() === 'connected' ||
        (rep.status || '').toLowerCase() === 'running' ||
        (repeaterHostsByRepeaterId.get(rep.id)?.length ?? 0) > 0;

      if (isConnected) {
        let synthId = `repeater-${rep.id}`;
        if (usedIds.has(synthId)) {
          synthId = `repeater-${rep.id}-${mainMac || 'synth'}`;
        }
        usedIds.add(synthId);
        const synthHost: RawLanHost = {
          id: synthId,
          primary_name: rep.name?.trim() || 'Répéteur Wi-Fi',
          host_type: 'freebox_wifi',
          model: rep.model,
          vendor_name: 'Freebox SAS',
          active: true,
          reachable: true,
          l2ident: rep.main_mac ? { id: rep.main_mac, type: 'mac_address' } : undefined,
          is_repeater: true,
        };
        workingHosts.push(synthHost);
        repeaterHostSet.add(synthId);
        sortedRepeaterHosts.push(synthHost);
        matched = synthHost;
      }
    }

    if (matched) {
      apiRepeaterToHostId.set(rep.id, matched.id);
      if (!hostIdToApiRepeater.has(matched.id)) {
        hostIdToApiRepeater.set(matched.id, rep);
      }
    }
  }

  // Canonicalize dual-interface repeater LAN hosts sharing an API repeater or active IPv4
  const canonicalRepeaterId = new Map<string, string>();
  for (const h of sortedRepeaterHosts) {
    canonicalRepeaterId.set(h.id, h.id);
  }

  // Group by active IPv4 among repeater hosts
  const ipv4ToCanonical = new Map<string, string>();
  for (const h of sortedRepeaterHosts) {
    for (const ip of extractActiveIpv4s(h)) {
      const existingCanon = ipv4ToCanonical.get(ip);
      if (!existingCanon) {
        ipv4ToCanonical.set(ip, canonicalRepeaterId.get(h.id) || h.id);
      } else {
        // Prefer the host that matches an API repeater's main_mac if any
        const currentCanon = canonicalRepeaterId.get(h.id) || h.id;
        if (currentCanon !== existingCanon) {
          const existingHost = workingHosts.find((x) => x.id === existingCanon);
          const existingHasMain =
            existingHost &&
            hostIdToApiRepeater.has(existingHost.id) &&
            normalizeMac(existingHost.l2ident?.id) ===
              normalizeMac(hostIdToApiRepeater.get(existingHost.id)?.main_mac);
          const newHasMain =
            hostIdToApiRepeater.has(h.id) &&
            normalizeMac(h.l2ident?.id) ===
              normalizeMac(hostIdToApiRepeater.get(h.id)?.main_mac);
          if (newHasMain && !existingHasMain) {
            for (const [k, v] of canonicalRepeaterId.entries()) {
              if (v === existingCanon) canonicalRepeaterId.set(k, currentCanon);
            }
            ipv4ToCanonical.set(ip, currentCanon);
          } else {
            canonicalRepeaterId.set(h.id, existingCanon);
          }
        }
      }
    }
  }

  // Group repeater hosts matching the same API repeater MAC set
  for (const rep of apiRepeaters) {
    const canonId = apiRepeaterToHostId.get(rep.id);
    if (!canonId) continue;
    const resolvedCanon = canonicalRepeaterId.get(canonId) || canonId;
    const repMacSet = new Set(collectApiRepeaterMacs(rep));
    for (const h of sortedRepeaterHosts) {
      const mac = normalizeMac(h.l2ident?.id);
      if (mac && repMacSet.has(mac)) {
        canonicalRepeaterId.set(h.id, resolvedCanon);
      }
    }
  }

  const getCanonicalId = (id: string): string => {
    const visited = new Set<string>([id]);
    let curr = canonicalRepeaterId.get(id) || id;
    while (curr !== id) {
      const next = canonicalRepeaterId.get(curr) || curr;
      if (next === curr || visited.has(next)) {
        return next;
      }
      visited.add(next);
      curr = next;
    }
    return curr;
  };

  // 3b. Collapse unnamed "Freebox SAS" secondary repeater interface hosts into their canonical repeater
  const canonIds = Array.from(
    new Set(sortedRepeaterHosts.map((h) => getCanonicalId(h.id)))
  );
  const namedPrimaryCanonIds = new Set<string>();
  for (const cid of canonIds) {
    const ch = workingHosts.find((x) => x.id === cid);
    if (ch && (Boolean(ch.primary_name?.trim()) || hostIdToApiRepeater.has(cid))) {
      namedPrimaryCanonIds.add(cid);
    }
  }

  const namedDirectOwners = new Map<string, string>();
  const namedTwinOwners = new Map<string, Set<string>>();
  const namedPrefixOwners = new Map<string, Set<string>>();

  const registerNamedRepeaterMac = (rawMac: string, canonId: string) => {
    const mac = normalizeMac(rawMac);
    if (!mac) return;
    if (!namedDirectOwners.has(mac)) {
      namedDirectOwners.set(mac, canonId);
    }
    const twin = ulTwinMac(mac);
    if (twin) {
      let set = namedTwinOwners.get(twin);
      if (!set) {
        set = new Set<string>();
        namedTwinOwners.set(twin, set);
      }
      set.add(canonId);
    }
    const prefix = fiveByteUniversalPrefix(mac);
    if (prefix) {
      let set = namedPrefixOwners.get(prefix);
      if (!set) {
        set = new Set<string>();
        namedPrefixOwners.set(prefix, set);
      }
      set.add(canonId);
    }
  };

  for (const h of sortedRepeaterHosts) {
    const cid = getCanonicalId(h.id);
    if (!namedPrimaryCanonIds.has(cid)) continue;
    if (h.l2ident?.id) registerNamedRepeaterMac(h.l2ident.id, cid);
    for (const l3 of h.l3connectivities ?? []) {
      if (l3?.af === 'ipv6' && l3.addr) {
        const euiMac = extractEui64Mac(l3.addr);
        if (euiMac) registerNamedRepeaterMac(euiMac, cid);
      }
    }
    const apiRep = hostIdToApiRepeater.get(h.id);
    if (apiRep) {
      for (const m of collectApiRepeaterMacs(apiRep)) {
        registerNamedRepeaterMac(m, cid);
      }
    }
  }

  const activeNamedCanonRepeaters = Array.from(namedPrimaryCanonIds).filter((cid) => {
    const ch = workingHosts.find((x) => x.id === cid);
    return ch && isHostActive(ch);
  });

  for (const h of workingHosts) {
    if (!isUnnamedFreeboxHost(h) || extractActiveIpv4s(h).length > 0) continue;
    if (hostIdToApiRepeater.has(h.id)) continue;
    const currentCanon = getCanonicalId(h.id);
    if (canonicalRepeaterId.has(h.id) && currentCanon !== h.id) continue;

    const mac = normalizeMac(h.l2ident?.id);
    if (!mac) continue;

    let targetCanonId: string | undefined = namedDirectOwners.get(mac);
    if (!targetCanonId) {
      const twinSet = namedTwinOwners.get(mac);
      if (twinSet && twinSet.size === 1) {
        targetCanonId = twinSet.values().next().value;
      }
    }
    if (!targetCanonId) {
      const prefix = fiveByteUniversalPrefix(mac);
      const prefSet = prefix ? namedPrefixOwners.get(prefix) : undefined;
      if (prefSet && prefSet.size === 1) {
        targetCanonId = prefSet.values().next().value;
      }
    }
    if (!targetCanonId && repeaterApMacSet.has(mac)) {
      if (activeNamedCanonRepeaters.length === 1) {
        targetCanonId = activeNamedCanonRepeaters[0];
      } else if (namedPrimaryCanonIds.size === 1) {
        targetCanonId = namedPrimaryCanonIds.values().next().value;
      }
    }

    if (targetCanonId && targetCanonId !== h.id) {
      for (const [k, v] of canonicalRepeaterId.entries()) {
        if (v === h.id) canonicalRepeaterId.set(k, targetCanonId);
      }
      canonicalRepeaterId.set(h.id, targetCanonId);
      repeaterHostSet.add(h.id);
      if (!sortedRepeaterHosts.includes(h)) {
        sortedRepeaterHosts.push(h);
      }
    }
  }

  const collapsedAliasIds = new Set<string>();
  const workingById = new Map<string, RawLanHost>(workingHosts.map((h) => [h.id, h]));
  for (const h of workingHosts) {
    const cid = getCanonicalId(h.id);
    if (cid !== h.id) {
      collapsedAliasIds.add(h.id);
      const canonHost = workingById.get(cid);
      if (canonHost) {
        if (extractActiveIpv4s(canonHost).length === 0 && extractActiveIpv4s(h).length > 0) {
          canonHost.l3connectivities = h.l3connectivities;
        }
        if (!canonHost.active && h.active) {
          canonHost.active = true;
          canonHost.reachable = h.reachable;
        }
      }
    }
  }

  // 4. Build direct MAC ownership first so U/L twins never overwrite another repeater
  const directMacOwner = new Map<string, string>();
  const registerDirectMac = (mac: string, hostId: string) => {
    if (!mac) return;
    const canon = getCanonicalId(hostId);
    if (!directMacOwner.has(mac)) {
      directMacOwner.set(mac, canon);
    }
  };

  for (const h of sortedRepeaterHosts) {
    const mac = normalizeMac(h.l2ident?.id);
    if (mac) registerDirectMac(mac, h.id);
    for (const l3 of h.l3connectivities ?? []) {
      if (l3?.af === 'ipv6' && l3.addr) {
        const euiMac = extractEui64Mac(l3.addr);
        if (euiMac) registerDirectMac(euiMac, h.id);
      }
    }
  }

  for (const rep of apiRepeaters) {
    const matchedId = apiRepeaterToHostId.get(rep.id);
    if (!matchedId) continue;
    for (const m of collectApiRepeaterMacs(rep)) {
      registerDirectMac(m, matchedId);
    }
  }

  const aliasToRepeaterHostId = new Map<string, string>(directMacOwner);
  for (const [mac, ownerId] of directMacOwner.entries()) {
    const twin = ulTwinMac(mac);
    if (twin && !directMacOwner.has(twin) && !aliasToRepeaterHostId.has(twin)) {
      aliasToRepeaterHostId.set(twin, ownerId);
    }
  }

  // 5. Build uid -> repeaterHostId map
  const uidToRepeaterHostId = new Map<string, string>();
  const ambiguousUids = new Set<string>();
  const recordUid = (uid: string, repeaterId: string) => {
    if (ambiguousUids.has(uid)) return;
    const existing = uidToRepeaterHostId.get(uid);
    if (existing && existing !== repeaterId) {
      uidToRepeaterHostId.delete(uid);
      ambiguousUids.add(uid);
      return;
    }
    uidToRepeaterHostId.set(uid, repeaterId);
  };

  for (const h of workingHosts) {
    const ap = h.access_point;
    if (ap?.type !== 'repeater' || !ap.uid) continue;

    const apMac = normalizeMac(ap.mac);
    const bssid = normalizeMac(ap.wifi_information?.bssid);
    const resolved =
      (apMac ? aliasToRepeaterHostId.get(apMac) : undefined) ||
      (bssid ? aliasToRepeaterHostId.get(bssid) : undefined);
    if (resolved) {
      recordUid(ap.uid, resolved);
      continue;
    }

    const uidMac = extractMacFromUid(ap.uid);
    if (uidMac && aliasToRepeaterHostId.has(uidMac)) {
      recordUid(ap.uid, aliasToRepeaterHostId.get(uidMac)!);
    }
  }

  // 6. Build client MAC -> repeaterHostId from /repeater/{id}/host
  const repeaterHostMembership = new Map<string, string>();
  for (const [repId, repClients] of repeaterHostsByRepeaterId.entries()) {
    const matchedId = apiRepeaterToHostId.get(repId);
    if (!matchedId) continue;
    const canonId = getCanonicalId(matchedId);
    for (const client of repClients ?? []) {
      const clientMac = normalizeMac(
        client?.l2ident?.id || (typeof client?.mac === 'string' ? client.mac : undefined)
      );
      if (clientMac && !repeaterHostMembership.has(clientMac)) {
        repeaterHostMembership.set(clientMac, canonId);
      }
    }
  }

  // Precompute 5-byte prefix -> set of distinct canonical repeater IDs
  const prefixToRepeaterIds = new Map<string, Set<string>>();
  for (const [mac, ownerId] of aliasToRepeaterHostId.entries()) {
    const prefix = fiveByteUniversalPrefix(mac);
    if (!prefix) continue;
    let set = prefixToRepeaterIds.get(prefix);
    if (!set) {
      set = new Set<string>();
      prefixToRepeaterIds.set(prefix, set);
    }
    set.add(ownerId);
  }

  // Canonical repeater hosts for single-repeater fallback
  const canonicalRepeaters = Array.from(
    new Set(sortedRepeaterHosts.map((h) => getCanonicalId(h.id)))
  )
    .map((id) => workingHosts.find((h) => h.id === id))
    .filter((h): h is RawLanHost => Boolean(h));
  const activeCanonicalRepeaters = canonicalRepeaters.filter((h) => isHostActive(h));

  // 7. Resolve parent_id for every host
  const parentById = new Map<string, string | undefined>();
  for (const h of workingHosts) {
    const ap = h.access_point;

    // Explicit gateway attachment: never attach to a repeater
    if (ap?.type === 'gateway') {
      parentById.set(h.id, undefined);
      continue;
    }

    const clientMac = normalizeMac(h.l2ident?.id);
    const apMac = normalizeMac(ap?.mac);
    const bssid = normalizeMac(ap?.wifi_information?.bssid);

    let parentId: string | undefined;

    // Priority 1: access_point.mac
    if (apMac && aliasToRepeaterHostId.has(apMac)) {
      parentId = aliasToRepeaterHostId.get(apMac);
    }
    // Priority 2: access_point.wifi_information.bssid
    else if (bssid && aliasToRepeaterHostId.has(bssid)) {
      parentId = aliasToRepeaterHostId.get(bssid);
    }
    // Priority 3: access_point.uid when type === 'repeater'
    else if (ap?.type === 'repeater' && ap.uid && uidToRepeaterHostId.has(ap.uid)) {
      parentId = uidToRepeaterHostId.get(ap.uid);
    }
    // Priority 4: /repeater/{id}/host membership
    else if (clientMac && repeaterHostMembership.has(clientMac)) {
      parentId = repeaterHostMembership.get(clientMac);
    }
    // Priority 5: unique 5-byte prefix match when access_point.type === 'repeater'
    else if (ap?.type === 'repeater' && (apMac || bssid)) {
      const prefix = fiveByteUniversalPrefix(apMac || bssid);
      if (prefix) {
        const candidates = prefixToRepeaterIds.get(prefix);
        if (candidates && candidates.size === 1) {
          parentId = candidates.values().next().value;
        }
      }
    }

    // Priority 6: single-repeater fallback for active hosts reporting access_point.type === 'repeater'
    if (!parentId && ap?.type === 'repeater' && isHostActive(h)) {
      const single =
        activeCanonicalRepeaters.length === 1
          ? activeCanonicalRepeaters[0]
          : canonicalRepeaters.length === 1
            ? canonicalRepeaters[0]
            : undefined;
      if (single && single.id !== h.id) {
        parentId = single.id;
      }
    }

    if (parentId) {
      parentId = getCanonicalId(parentId);
    }

    // Self-parent or missing-parent guard
    if (parentId === h.id || (parentId && collapsedAliasIds.has(parentId))) {
      parentId = undefined;
    }

    parentById.set(h.id, parentId);
  }

  // Cycle-breaking check across all parent_id chains
  for (const h of workingHosts) {
    const visited = new Set<string>([h.id]);
    let curr = parentById.get(h.id);
    while (curr) {
      if (visited.has(curr)) {
        parentById.set(h.id, undefined);
        break;
      }
      visited.add(curr);
      curr = parentById.get(curr);
    }
  }

  // Resolve API IDs after merging LAN aliases. Never offer an action for an ambiguous match.
  const byCanonicalId = new Map<string, FreeboxRepeater | null>();
  for (const rep of apiRepeaters) {
    const matched = apiRepeaterToHostId.get(rep.id);
    if (!matched) continue;
    const id = getCanonicalId(matched);
    byCanonicalId.set(id, byCanonicalId.has(id) ? null : rep);
  }

  // 8. Return enriched hosts (excluding collapsed alias duplicates) preserving all existing fields
  return workingHosts
    .filter((h) => !collapsedAliasIds.has(h.id))
    .map((h) => {
      const isRepeater = repeaterHostSet.has(h.id);
      const parentId = parentById.get(h.id);
      return {
        ...(h as T),
        ...(isRepeater ? { is_repeater: true } : {}),
        ...(isRepeater && byCanonicalId.get(h.id) ? { repeater_id: byCanonicalId.get(h.id)!.id } : {}),
        ...(parentId ? { parent_id: parentId } : {}),
      };
    });
}
