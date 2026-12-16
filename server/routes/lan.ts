import { Router } from 'express';
import { freeboxApi } from '../services/freeboxApi.js';
import { asyncHandler, createError } from '../middleware/errorHandler.js';
import {
  enrichHostsWithRepeaterTopology,
  type FreeboxRepeater,
  type RawLanHost
} from '../services/repeaterTopology.js';

const router = Router();

const REPEATER_API_COOLDOWN_MS = 5 * 60 * 1000;
let repeaterApiCooldownUntil = 0;
let repeaterHostsCooldownUntil = 0;

// GET /api/lan/config - Get LAN config
router.get('/config', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getLanConfig();
  res.json(result);
}));

// GET /api/lan/interfaces - Get all LAN interfaces
router.get('/interfaces', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getLanBrowserInterfaces();
  res.json(result);
}));

// GET /api/lan/devices - Get all devices on all interfaces
router.get('/devices', asyncHandler(async (_req, res) => {
  const now = Date.now();
  const shouldFetchRepeaters = now >= repeaterApiCooldownUntil;

  // First get interfaces (and best-effort repeaters in parallel)
  const [interfaces, repeatersResponse] = await Promise.all([
    freeboxApi.getLanBrowserInterfaces(),
    shouldFetchRepeaters ? freeboxApi.getRepeaters() : Promise.resolve(null)
  ]);

  if (!interfaces.success || !Array.isArray(interfaces.result)) {
    res.json(interfaces);
    return;
  }

  let apiRepeaters: FreeboxRepeater[] = [];
  if (repeatersResponse) {
    if (repeatersResponse.success && Array.isArray(repeatersResponse.result)) {
      apiRepeaters = repeatersResponse.result as FreeboxRepeater[];
    } else if (!repeatersResponse.success) {
      repeaterApiCooldownUntil = Date.now() + REPEATER_API_COOLDOWN_MS;
    }
  }

  // Then get hosts for each interface
  const allHosts: Record<string, unknown>[] = [];
  for (const iface of interfaces.result) {
    const hosts = await freeboxApi.getLanHosts(iface.name);
    if (hosts.success && Array.isArray(hosts.result)) {
      for (const host of hosts.result) {
        allHosts.push({
          ...host,
          interface: iface.name
        });
      }
    }
  }

  // Deduplicate by MAC address (l2ident.id).
  // The Freebox API returns the same device on multiple interfaces
  // (e.g. "pub" bridge + "wifiguest"/"wifi0"). We keep the best entry:
  //   1. Active+reachable wins over inactive
  //   2. WiFi connectivity_type wins over ethernet (more specific info)
  //   3. Entry with access_point (especially type === 'repeater') wins over one without
  //   4. Most recent last_activity wins as tiebreaker
  const byMac = new Map<string, Record<string, unknown>>();

  for (const host of allHosts) {
    const l2 = host.l2ident as { id?: string } | undefined;
    const macKey = typeof l2?.id === 'string' && l2.id.trim()
      ? l2.id.trim().toUpperCase()
      : '';
    if (!macKey) {
      // No MAC — keep as-is (shouldn't happen but be safe)
      byMac.set(`no-mac-${byMac.size}`, host);
      continue;
    }

    const existing = byMac.get(macKey);
    if (!existing) {
      byMac.set(macKey, host);
      continue;
    }

    // Compare: pick the better entry
    const existingActive = !!(existing.active && existing.reachable);
    const newActive = !!(host.active && host.reachable);

    // Active always wins over inactive
    if (newActive && !existingActive) {
      byMac.set(macKey, host);
      continue;
    }
    if (!newActive && existingActive) {
      continue;
    }

    // Both same active state: prefer WiFi connectivity_type (more precise)
    const existingAp = existing.access_point as { connectivity_type?: string; type?: string } | undefined;
    const newAp = host.access_point as { connectivity_type?: string; type?: string } | undefined;
    const existingIsWifi = existingAp?.connectivity_type === 'wifi';
    const newIsWifi = newAp?.connectivity_type === 'wifi';

    if (newIsWifi && !existingIsWifi) {
      byMac.set(macKey, host);
      continue;
    }
    if (!newIsWifi && existingIsWifi) {
      continue;
    }

    // Same connectivity: prefer entry with access_point (especially repeater)
    const existingApScore = existingAp ? (existingAp.type === 'repeater' ? 2 : 1) : 0;
    const newApScore = newAp ? (newAp.type === 'repeater' ? 2 : 1) : 0;
    if (newApScore > existingApScore) {
      byMac.set(macKey, host);
      continue;
    }
    if (newApScore < existingApScore) {
      continue;
    }

    // Same access_point status: keep the one with most recent activity
    const existingActivity = (existing.last_activity as number) || 0;
    const newActivity = (host.last_activity as number) || 0;
    if (newActivity > existingActivity) {
      byMac.set(macKey, host);
    }
  }

  // Best-effort fetch of /repeater/{id}/host for connected repeaters
  const repeaterHostsByRepeaterId = new Map<number, RawLanHost[]>();
  const connectedRepeaters = apiRepeaters.filter(
    (rep) => typeof rep.id === 'number' && (rep.connection || '').toLowerCase() !== 'disconnected'
  );

  if (connectedRepeaters.length > 0 && Date.now() >= repeaterHostsCooldownUntil) {
    const settled = await Promise.allSettled(
      connectedRepeaters.map(async (rep) => ({
        id: rep.id,
        response: await freeboxApi.getRepeaterHosts(rep.id)
      }))
    );

    let anySuccess = false;
    for (const item of settled) {
      if (item.status === 'fulfilled' && item.value.response.success && Array.isArray(item.value.response.result)) {
        anySuccess = true;
        repeaterHostsByRepeaterId.set(item.value.id, item.value.response.result as RawLanHost[]);
      }
    }

    if (!anySuccess) {
      repeaterHostsCooldownUntil = Date.now() + REPEATER_API_COOLDOWN_MS;
    }
  }

  const dedupedHosts = Array.from(byMac.values()) as RawLanHost[];
  const enrichedHosts = enrichHostsWithRepeaterTopology(
    dedupedHosts,
    apiRepeaters,
    repeaterHostsByRepeaterId
  );

  res.json({
    success: true,
    result: enrichedHosts
  });
}));

// GET /api/lan/devices/:interface - Get devices on specific interface
router.get('/devices/:interface', asyncHandler(async (req, res) => {
  const interfaceName = req.params.interface;
  const result = await freeboxApi.getLanHosts(interfaceName);
  res.json(result);
}));

// POST /api/lan/wol - Wake on LAN
router.post('/wol', asyncHandler(async (req, res) => {
  const { interface: interfaceName, mac, password } = req.body;

  if (!interfaceName || !mac) {
    throw createError('interface and mac are required', 400, 'MISSING_PARAMS');
  }

  const result = await freeboxApi.wakeOnLan(interfaceName, mac, password);
  res.json(result);
}));

export default router;