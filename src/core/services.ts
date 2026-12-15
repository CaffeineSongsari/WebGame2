import type Phaser from 'phaser';
import type { AudioService } from './audio/AudioService';
import type { InputService } from './input/InputService';
import type { SaveService } from './save/SaveService';

export interface GameServices {
  save: SaveService;
  input: InputService;
  audio: AudioService;
  version: string;
}

export const SERVICES_REGISTRY_KEY = 'services';

/** Typed access to the singleton services stored in the Phaser game registry. */
export function getServices(scene: Phaser.Scene): GameServices {
  const services = scene.registry.get(SERVICES_REGISTRY_KEY) as GameServices | undefined;
  if (!services) throw new Error('Game services have not been registered.');
  return services;
}
