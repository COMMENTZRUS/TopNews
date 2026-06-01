/// <reference types="vite/client" />

declare const __GIT_COMMIT__: string;

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_PRIVY_APP_ID?: string;
  readonly NEXT_PUBLIC_PRIVY_APP_ID?: string;
  readonly VITE_DISABLE_PRIVY?: string;
  readonly VITE_PANORAMA_MARKET_API?: string;
  readonly VITE_PANORAMA_LOADER_ORIGIN?: string;
  readonly VITE_PANORAMA_ASSET_ORIGIN?: string;
  readonly NEXT_PUBLIC_PANORAMA_MARKET_API?: string;
  readonly NEXT_PUBLIC_PANORAMA_LOADER_ORIGIN?: string;
  readonly VITE_PANORAMA_DISPLAY_ADS_KEY?: string;
  readonly NEXT_PUBLIC_PANORAMA_DISPLAY_ADS_KEY?: string;
  readonly VITE_PANORAMA_CREATOR_VIDEO_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "emoji-picker-element/picker.js";
