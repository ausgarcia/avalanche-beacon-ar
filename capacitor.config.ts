import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.ausgarcia.beaconar',
  appName: 'BeaconAR',
  webDir: 'dist',
  android: {
    backgroundColor: '#00000000',
    allowMixedContent: true,
  },
};

export default config;
