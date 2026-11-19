/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_FLOW_SERVICE_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
