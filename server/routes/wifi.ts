import { Router } from 'express';
import { freeboxApi } from '../services/freeboxApi.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { modelDetection } from '../services/modelDetection.js';
import type { RawLanHost } from '../services/repeaterTopology.js';
import {
  countWifiDevicesByBand,
  normalizeWifiBandKey,
  type WifiApLike,
  type WifiBssLike,
  type WifiStationWithBandLike,
} from '../services/wifiBandUtils.js';

const router = Router();

// GET /api/wifi/config - Get global WiFi config
router.get('/config', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWifiConfig();
  res.json(result);
}));

// PUT /api/wifi/config - Enable/disable WiFi
router.put('/config', asyncHandler(async (req, res) => {
  const { enabled } = req.body;
  const result = await freeboxApi.setWifiConfig(enabled);
  res.json(result);
}));

// GET /api/wifi/aps - Get all access points
router.get('/aps', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWifiAps();
  res.json(result);
}));

// GET /api/wifi/aps/:id/stations - Get stations for specific AP
router.get('/aps/:id/stations', asyncHandler(async (req, res) => {
  const apId = parseInt(req.params.id, 10);
  const result = await freeboxApi.getWifiApStations(apId);
  res.json(result);
}));

// GET /api/wifi/bss - Get all BSS (SSIDs)
router.get('/bss', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWifiBss();
  res.json(result);
}));

// PUT /api/wifi/bss/:id - Enable/disable a specific BSS
router.put('/bss/:id', asyncHandler(async (req, res) => {
  const { enabled } = req.body;
  console.log(`[WiFi] Toggle BSS ${req.params.id} -> enabled: ${enabled}`);
  const result = await freeboxApi.updateWifiBss(req.params.id, { enabled });
  console.log(`[WiFi] Toggle BSS result:`, result.success ? 'OK' : 'FAILED');
  res.json(result);
}));

// GET /api/wifi/full - Get complete WiFi status (APs + BSS combined)
router.get('/full', asyncHandler(async (_req, res) => {
  // Fetch all WiFi data + model capabilities in parallel
  const [config, aps, bss, lanDevices, detectedCapsResult] = await Promise.allSettled([
    freeboxApi.getWifiConfig(),
    freeboxApi.getWifiAps(),
    freeboxApi.getWifiBss(),
    freeboxApi.getLanHosts('pub'),  // Main LAN interface
    modelDetection.detectModel()
  ]);

  // Extract results, with safe fallbacks
  const configData = config.status === 'fulfilled' && config.value.success ? config.value.result : null;
  const apsData: WifiApLike[] =
    aps.status === 'fulfilled' && aps.value.success && Array.isArray(aps.value.result)
      ? (aps.value.result as WifiApLike[])
      : [];
  const bssData: WifiBssLike[] =
    bss.status === 'fulfilled' && bss.value.success && Array.isArray(bss.value.result)
      ? (bss.value.result as WifiBssLike[])
      : [];
  const lanHosts: RawLanHost[] =
    lanDevices.status === 'fulfilled' && lanDevices.value.success && Array.isArray(lanDevices.value.result)
      ? (lanDevices.value.result as RawLanHost[])
      : [];

  const detectedCaps =
    detectedCapsResult.status === 'fulfilled' ? detectedCapsResult.value : null;
  const supports6ghz = detectedCaps?.wifi6ghz ?? modelDetection.supportsWifi6ghz();

  // Best-effort fetch of per-AP stations to resolve band when missing on LAN hosts
  const wifiStations: WifiStationWithBandLike[] = [];
  const validAps = apsData.filter((ap): ap is WifiApLike & { id: number } => typeof ap?.id === 'number');
  if (validAps.length > 0) {
    const stationsSettled = await Promise.allSettled(
      validAps.map(async (ap) => ({
        apBand: ap.config?.band || ap.status?.band || ap.band,
        response: await freeboxApi.getWifiApStations(ap.id)
      }))
    );

    for (const item of stationsSettled) {
      if (
        item.status === 'fulfilled' &&
        item.value.response.success &&
        Array.isArray(item.value.response.result)
      ) {
        for (const station of item.value.response.result as WifiStationWithBandLike[]) {
          wifiStations.push({
            ...station,
            ...(item.value.apBand ? { apBand: item.value.apBand } : {})
          });
        }
      }
    }
  }

  const { wifiDeviceCount, devicesByBand } = countWifiDevicesByBand(lanHosts, {
    wifiStations,
    bssList: bssData,
    aps: apsData,
    supports6ghz
  });

  let filteredAps: WifiApLike[] = apsData;
  let filteredBss: WifiBssLike[] = bssData;

  // NOTE: Inactive/disabled WiFi bands (e.g., 5GHz power-saving mode on Ultra)
  // are NOT returned by the Freebox API, so we cannot display them.
  // This is an API limitation, not a dashboard issue.

  if (!supports6ghz) {
    const apBandById = new Map<number, ReturnType<typeof normalizeWifiBandKey>>();
    for (const ap of apsData) {
      if (typeof ap?.id !== 'number') continue;
      apBandById.set(ap.id, normalizeWifiBandKey(ap.config?.band || ap.status?.band || ap.band));
    }

    // Filter out 6GHz APs (for Pop v8, Revolution v6)
    filteredAps = apsData.filter(
      (ap) => normalizeWifiBandKey(ap.config?.band || ap.status?.band || ap.band) !== '6g'
    );
    // Filter out 6GHz BSS
    filteredBss = bssData.filter((b) => {
      const bandKey =
        normalizeWifiBandKey(b.status?.band || b.band) ??
        (typeof b.phy_id === 'number' ? apBandById.get(b.phy_id) ?? null : null);
      return bandKey !== '6g';
    });
  }

  res.json({
    success: true,
    result: {
      config: configData,
      aps: filteredAps,
      bss: filteredBss,
      wifiDeviceCount,
      devicesByBand
    }
  });
}));

// GET /api/wifi/stations - Get all WiFi stations (connected devices)
router.get('/stations', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWifiStations();
  res.json(result);
}));

// GET /api/wifi/mac-filter - Get MAC filtering rules
router.get('/mac-filter', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWifiMacFilter();
  res.json(result);
}));

// GET /api/wifi/planning - Get WiFi scheduling/planning
router.get('/planning', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWifiPlanning();
  res.json(result);
}));

// PUT /api/wifi/planning - Update WiFi scheduling/planning
router.put('/planning', asyncHandler(async (req, res) => {
  const result = await freeboxApi.updateWifiPlanning(req.body);
  res.json(result);
}));

// POST /api/wifi/wps/start - Start WPS session
router.post('/wps/start', asyncHandler(async (_req, res) => {
  // Check if we have settings permission (required for WPS)
  const permissions = freeboxApi.getPermissions();
  console.log('[WiFi WPS] Current permissions:', permissions);

  if (!permissions.settings) {
    console.log('[WiFi WPS] Missing settings permission');
    res.json({
      success: false,
      error: {
        code: 'insufficient_rights',
        message: 'Permission "Modification des réglages de la Freebox" requise. Supprimez freebox_token.json et réenregistrez l\'application en accordant tous les droits sur l\'écran LCD de la Freebox.'
      }
    });
    return;
  }

  const result = await freeboxApi.startWps();
  console.log('[WiFi WPS] Start result:', result);

  // Add helpful error message if WPS fails
  if (!result.success) {
    const errorMsg = result.msg || result.error_code || '';
    let errorResponse: { code: string; message: string };

    if (errorMsg.includes('insuff') || result.error_code === 'insufficient_rights') {
      errorResponse = {
        code: 'insufficient_rights',
        message: 'Permission insuffisante. Supprimez le fichier freebox_token.json et réenregistrez l\'application avec tous les droits.'
      };
    } else if (errorMsg.includes('disabled') || result.error_code === 'wps_disabled') {
      errorResponse = {
        code: 'wps_disabled',
        message: 'WPS est désactivé sur la Freebox. Activez-le dans les paramètres WiFi de Freebox OS.'
      };
    } else {
      errorResponse = {
        code: result.error_code || 'wps_error',
        message: result.msg || 'Erreur lors du démarrage WPS'
      };
    }

    res.json({
      success: false,
      error: errorResponse
    });
    return;
  }

  res.json(result);
}));

// POST /api/wifi/wps/stop - Stop WPS session
router.post('/wps/stop', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.stopWps();
  res.json(result);
}));

// GET /api/wifi/wps/status - Get WPS status
router.get('/wps/status', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWpsStatus();
  res.json(result);
}));

// ==================== WiFi Temporary Disable (v13.0+) ====================

// GET /api/wifi/temp-disable - Get temporary disable status
router.get('/temp-disable', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWifiTempDisableStatus();
  res.json(result);
}));

// POST /api/wifi/temp-disable - Temporarily disable WiFi
router.post('/temp-disable', asyncHandler(async (req, res) => {
  const { duration } = req.body; // Duration in seconds
  const result = await freeboxApi.setWifiTempDisable(duration);
  res.json(result);
}));

// DELETE /api/wifi/temp-disable - Cancel temporary disable
router.delete('/temp-disable', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.cancelWifiTempDisable();
  res.json(result);
}));

// ==================== WiFi Guest Network (v14.0+) ====================

// GET /api/wifi/guest/config - Get guest network config
router.get('/guest/config', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWifiCustomKeyConfig();
  res.json(result);
}));

// PUT /api/wifi/guest/config - Update guest network config
router.put('/guest/config', asyncHandler(async (req, res) => {
  const result = await freeboxApi.updateWifiCustomKeyConfig(req.body);
  res.json(result);
}));

// GET /api/wifi/guest/keys - Get guest network keys
router.get('/guest/keys', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWifiCustomKeys();
  res.json(result);
}));

// POST /api/wifi/guest/keys - Create guest network key
router.post('/guest/keys', asyncHandler(async (req, res) => {
  const result = await freeboxApi.createWifiCustomKey(req.body);
  res.json(result);
}));

// DELETE /api/wifi/guest/keys/:id - Delete guest network key
router.delete('/guest/keys/:id', asyncHandler(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const result = await freeboxApi.deleteWifiCustomKey(id);
  res.json(result);
}));

// ==================== WiFi MLO - Multi Link Operation (v14.0+ WiFi 7) ====================

// GET /api/wifi/mlo/config - Get MLO config
router.get('/mlo/config', asyncHandler(async (_req, res) => {
  const result = await freeboxApi.getWifiMloConfig();
  res.json(result);
}));

// PUT /api/wifi/mlo/config - Update MLO config
router.put('/mlo/config', asyncHandler(async (req, res) => {
  const result = await freeboxApi.updateWifiMloConfig(req.body);
  res.json(result);
}));

export default router;