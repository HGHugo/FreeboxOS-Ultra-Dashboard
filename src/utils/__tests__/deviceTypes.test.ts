import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDeviceType,
  inferDeviceTypeFromNameAndVendor,
  DEVICE_TYPE_LABELS,
} from '../deviceTypes.js';

describe('classifyDeviceType', () => {
  it('maps explicit Freebox host_type values accurately', () => {
    assert.equal(classifyDeviceType({ hostType: 'ip_camera', name: 'Cam' }), 'camera');
    assert.equal(classifyDeviceType({ hostType: 'vg_console', name: 'Switch' }), 'console');
    assert.equal(classifyDeviceType({ hostType: 'printer', name: 'Device' }), 'printer');
    assert.equal(classifyDeviceType({ hostType: 'nas', name: 'Box' }), 'nas');
    assert.equal(classifyDeviceType({ hostType: 'freebox_player', name: 'Player' }), 'tv');
    assert.equal(classifyDeviceType({ hostType: 'television', name: '2C1B3A509B5D' }), 'tv');
    assert.equal(classifyDeviceType({ hostType: 'smartphone', name: 'Tel' }), 'phone');
    assert.equal(classifyDeviceType({ hostType: 'tablet', name: 'Tab' }), 'tablet');
    assert.equal(classifyDeviceType({ hostType: 'workstation', name: 'PC' }), 'desktop');
    assert.equal(classifyDeviceType({ hostType: 'laptop', name: 'Laptop' }), 'laptop');
    assert.equal(classifyDeviceType({ hostType: 'freebox_wifi', name: 'AP' }), 'repeater');
    assert.equal(classifyDeviceType({ hostType: 'car', name: 'EV' }), 'car');
    assert.equal(
      classifyDeviceType({ hostType: 'multimedia_device', name: 'Home Theater' }),
      'tv'
    );
    assert.equal(
      classifyDeviceType({ hostType: 'multimedia_device', name: 'Sonos Salon' }),
      'speaker'
    );
    assert.equal(
      classifyDeviceType({ hostType: 'networking_device', name: 'Generic Node' }),
      'network'
    );
  });

  it('classifies all real-world smart home and network devices from the user topology', () => {
    const cases: Array<[Parameters<typeof classifyDeviceType>[0], string]> = [
      [{ hostType: 'other', name: 'Camera-E1-0BEB' }, 'camera'],
      [{ hostType: 'other', name: 'Camera-G100-4C7A' }, 'camera'],
      [{ hostType: 'networking_device', name: 'Camera-Hub-G5Pro-017F' }, 'camera'],
      [{ hostType: 'other', name: 'Volet cour' }, 'shutter'],
      [{ hostType: 'other', name: 'Volet cuisine' }, 'shutter'],
      [{ hostType: 'other', name: 'Volet garage' }, 'shutter'],
      [{ hostType: 'other', name: 'CLE LINKY' }, 'energy'],
      [{ hostType: 'other', name: 'EPSON654CD3' }, 'printer'],
      [{ hostType: 'other', name: 'roborock-vacuum-a117' }, 'vacuum'],
      [{ hostType: 'other', name: 'Google-Nest-Mini' }, 'speaker'],
      [{ hostType: 'other', name: 'Tele' }, 'tv'],
      [{ hostType: 'other', name: 'Gateway' }, 'network'],
      [{ hostType: 'vg_console', name: 'Switch' }, 'console'],
      [{ hostType: 'networking_device', name: 'Switch' }, 'network'],
      [{ hostType: 'freebox_wifi', name: 'Repeteur Wifi Freebox', isRepeater: true }, 'repeater'],
      [{ hostType: 'other', name: 'iPhone JF' }, 'phone'],
      [{ hostType: 'other', name: 'iPad jeanflo' }, 'tablet'],
      [{ hostType: 'other', name: 'HONOR-Pad-10' }, 'tablet'],
    ];

    for (const [input, expected] of cases) {
      assert.equal(
        classifyDeviceType(input),
        expected,
        `Expected ${JSON.stringify(input)} -> ${expected}`
      );
    }
  });

  it('respects precedence of isRepeater and explicit host_type over name inference', () => {
    assert.equal(
      classifyDeviceType({
        hostType: 'other',
        name: 'Camera Gateway',
        isRepeater: true,
      }),
      'repeater'
    );
    assert.equal(
      classifyDeviceType({
        hostType: 'television',
        name: 'Camera Viewer TV',
      }),
      'tv'
    );
  });

  it('classifies vendor-based IoT, lights, plugs, thermostats, and provides French labels', () => {
    assert.equal(inferDeviceTypeFromNameAndVendor('esp-01', 'Espressif Inc.'), 'iot');
    assert.equal(inferDeviceTypeFromNameAndVendor('Hue Salon', 'Signify'), 'light');
    assert.equal(inferDeviceTypeFromNameAndVendor('Prise TV', ''), 'plug');
    assert.equal(inferDeviceTypeFromNameAndVendor('Thermostat Chambre', ''), 'thermostat');
    assert.equal(inferDeviceTypeFromNameAndVendor('unknown-box', ''), null);

    assert.equal(DEVICE_TYPE_LABELS.camera, 'Caméra');
    assert.equal(DEVICE_TYPE_LABELS.shutter, 'Volet');
    assert.equal(DEVICE_TYPE_LABELS.energy, 'Énergie');
    assert.equal(DEVICE_TYPE_LABELS.vacuum, 'Aspirateur');
  });
});
