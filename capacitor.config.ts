import type { CapacitorConfig } from '@capacitor/cli';

// Android app: the same build as the web version, served from inside the APK.
const config: CapacitorConfig = {
  appId: 'io.github.jugkritsopng.webmixlite',
  appName: 'WebMix Lite',
  webDir: 'dist',
  android: {
    // keep media playing and the switcher painting while the app is in front
    backgroundColor: '#090b0f',
  },
  server: { androidScheme: 'https' },
};

export default config;
