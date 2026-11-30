import type { CapacitorConfig } from "@capacitor/cli";
const config: CapacitorConfig = {
  appId: "app.zoocam",
  appName: "Zoo Cam",
  webDir: "dist",
  android: { allowMixedContent: false },
};
export default config;
