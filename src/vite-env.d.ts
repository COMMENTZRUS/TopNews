/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_PRIVY_APP_ID?: string;
  readonly NEXT_PUBLIC_PRIVY_APP_ID?: string;
  readonly VITE_DISABLE_PRIVY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
